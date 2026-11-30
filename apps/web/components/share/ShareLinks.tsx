'use client';

import { createdShareLinkSchema, sessionUserSchema, shareLinkListSchema, type ShareLink } from '@dental/shared';
import { Button } from '@dental/ui';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { apiFetch, apiSend } from '@/lib/api';
import styles from './share.module.css';

// Link del paciente desde la ficha: crear, copiar, mandar por WhatsApp
// (wa.me, ADR 0007) y revocar. El token viaja en el fragmento de la URL
// (#...): el navegador no lo manda al servidor, así no queda en los logs.
export function ShareLinks({ patientId }: { patientId: string }) {
  const t = useTranslations('Share');
  const format = useFormatter();
  const locale = useLocale();
  const [links, setLinks] = useState<ShareLink[] | null>(null);
  const [clinic, setClinic] = useState('');
  const [fresh, setFresh] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  // Momento de la última carga: con él se decide qué links vencieron.
  const [now, setNow] = useState(0);

  useEffect(() => {
    let active = true;
    Promise.all([
      apiFetch(`/patients/${patientId}/share-links`, shareLinkListSchema),
      apiFetch('/auth/me', sessionUserSchema),
    ])
      .then(([list, me]) => {
        if (!active) return;
        setLinks(list.items);
        setClinic(me.clinic.name);
        setNow(Date.now());
      })
      .catch(() => active && setMessage(t('error')));
    return () => {
      active = false;
    };
  }, [patientId, t]);

  async function create() {
    setBusy(true);
    setMessage(null);
    try {
      const link = await apiFetch(`/patients/${patientId}/share-links`, createdShareLinkSchema, { method: 'POST' });
      setFresh(`${window.location.origin}/${locale}/p#${link.token}`);
      setLinks((current) => [link, ...(current ?? [])]);
      setNow(Date.now());
    } catch {
      setMessage(t('error'));
    } finally {
      setBusy(false);
    }
  }

  async function revoke(id: string) {
    try {
      await apiSend(`/share-links/${id}/revoke`, { method: 'POST' });
      setLinks(
        (current) =>
          current?.map((link) => (link.id === id ? { ...link, revokedAt: new Date().toISOString() } : link)) ?? null,
      );
    } catch {
      setMessage(t('error'));
    }
  }

  async function copy() {
    if (!fresh) return;
    try {
      await navigator.clipboard.writeText(fresh);
      setMessage(t('copied'));
    } catch {
      setMessage(t('copyFailed'));
    }
  }

  const when = (iso: string) => format.dateTime(new Date(iso), { dateStyle: 'medium' });
  const whatsapp = fresh
    ? `https://wa.me/?text=${encodeURIComponent(t('whatsappText', { clinic, url: fresh }))}`
    : null;

  return (
    <section className={styles.panel} aria-labelledby="share-title">
      <h2 id="share-title" className={styles.title}>
        {t('title')}
      </h2>
      <p className={styles.lead}>{t('lead')}</p>
      <div className={styles.actions}>
        <Button variant="secondary" busy={busy} onClick={() => void create()}>
          {t('create')}
        </Button>
      </div>

      {fresh && whatsapp ? (
        <div className={styles.fresh}>
          <p className={styles.note}>{t('created')}</p>
          <input
            className={styles.url}
            readOnly
            value={fresh}
            aria-label={t('copy')}
            onFocus={(event) => event.target.select()}
          />
          <div className={styles.actions}>
            <Button variant="secondary" onClick={() => void copy()}>
              {t('copy')}
            </Button>
            <a className={styles.whatsapp} href={whatsapp} target="_blank" rel="noopener noreferrer">
              {t('whatsapp')}
            </a>
          </div>
        </div>
      ) : null}

      <p className={styles.status} role="status">
        {message}
      </p>

      <h3 className={styles.subtitle}>{t('links')}</h3>
      {links && links.length === 0 ? <p className={styles.note}>{t('none')}</p> : null}
      {links && links.length > 0 ? (
        <ul className={styles.list}>
          {links.map((link) => {
            const expired = new Date(link.expiresAt).getTime() <= now;
            const state = link.revokedAt
              ? t('revoked')
              : expired
                ? t('expired')
                : t('active', { date: when(link.expiresAt) });
            return (
              <li key={link.id}>
                <span>
                  {state}
                  {link.lastOpenedAt ? `, ${t('opened', { date: when(link.lastOpenedAt) })}` : ''}
                </span>
                {!link.revokedAt && !expired ? (
                  <Button variant="ghost" onClick={() => void revoke(link.id)}>
                    {t('revoke')}
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}
