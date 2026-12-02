'use client';

import { patientViewSchema, shareTokenSchema, surfaceName, type PatientView } from '@dental/shared';
import { Button, Icon } from '@dental/ui';
import { useLocale, useTranslations } from 'next-intl';
import { type FormEvent, useEffect, useState, useSyncExternalStore } from 'react';
import { ApiRequestError, apiFetch } from '@/lib/api';
import { formatCents } from '@/lib/format';
import { MouthViewer } from '../mouth/MouthViewer';
import { Presentation } from '../mouth/Presentation';
import { PatientStages } from '../plan/PatientStages';
import styles from './patient.module.css';

// El token vive en el fragmento de la URL; se lee en el navegador.
function readToken(): string | null {
  const raw = window.location.hash.slice(1);
  return shareTokenSchema.safeParse(raw).success ? raw : null;
}
const subscribe = (onChange: () => void) => {
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
};

type Problem = 'wrong' | 'locked' | 'gone' | 'invalid' | 'generic';

// Lo que ve el paciente: confirma su fecha de nacimiento y después su
// odontograma, cada tratamiento en palabras simples, el precio y el total.
export function PatientLinkView() {
  const t = useTranslations('PatientLink');
  const o = useTranslations('Odontogram');
  const m = useTranslations('Mouth');
  const pr = useTranslations('Presentation');
  const locale = useLocale();
  const token = useSyncExternalStore(subscribe, readToken, () => undefined);
  const [view, setView] = useState<PatientView | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [busy, setBusy] = useState(false);
  const [presenting, setPresenting] = useState(false);
  const [restoring, setRestoring] = useState(true);
  // Vuelta desde la página de pago (?pago=ok|cancelado): sin token en la URL,
  // la sesión del paciente (cookie de 30 minutos) basta para seguir.
  const [returned] = useState<'ok' | 'cancelled' | null>(() => {
    if (typeof window === 'undefined') return null;
    const value = new URLSearchParams(window.location.search).get('pago');
    return value === 'ok' ? 'ok' : value === 'cancelado' ? 'cancelled' : null;
  });

  useEffect(() => {
    let active = true;
    apiFetch('/public/view', patientViewSchema)
      .then((value) => active && setView(value))
      .catch(() => undefined)
      .finally(() => active && setRestoring(false));
    return () => {
      active = false;
    };
  }, []);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token) return;
    const birthDate = String(new FormData(event.currentTarget).get('birthDate') ?? '');
    setBusy(true);
    setProblem(null);
    try {
      setView(
        await apiFetch('/public/links/verify', patientViewSchema, {
          method: 'POST',
          body: JSON.stringify({ token, birthDate }),
        }),
      );
    } catch (caught) {
      const status = caught instanceof ApiRequestError ? caught.status : 0;
      setProblem(
        status === 401
          ? 'wrong'
          : status === 429
            ? 'locked'
            : status === 410
              ? 'gone'
              : status === 404 || status === 400
                ? 'invalid'
                : 'generic',
      );
    } finally {
      setBusy(false);
    }
  }

  if (token === undefined || (restoring && !view)) return <div className={styles.page} aria-busy="true" />;

  if (!view) {
    return (
      <div className={styles.page}>
        <div className={styles.gate}>
          <span className={styles.gateIcon}>
            <Icon name="lock" size={22} />
          </span>
          <h1 className={styles.title}>{t('title')}</h1>
          {token === null ? (
            <p className={styles.problem} role="alert">
              {t('invalid')}
            </p>
          ) : (
            <form className={styles.verify} onSubmit={(event) => void onSubmit(event)}>
              <p className={styles.lead}>{t('verifyLead')}</p>
              <label className={styles.label} htmlFor="birthDate">
                {t('birthDate')}
              </label>
              <input
                className={styles.input}
                id="birthDate"
                name="birthDate"
                type="date"
                required
                autoComplete="bday"
                aria-describedby={problem ? 'link-problem' : undefined}
              />
              <p id="link-problem" className={styles.problem} role="alert">
                {problem ? t(problem) : ''}
              </p>
              <Button type="submit" variant="primary" size="large" busy={busy}>
                {t('open')}
              </Button>
              <p className={styles.note}>{t('verifyNote')}</p>
            </form>
          )}
        </div>
      </div>
    );
  }

  const where = (item: PatientView['quote']['items'][number]) =>
    item.finding.scope === 'surface'
      ? `${t('on', { tooth: item.finding.tooth })}, ${o(`surfaces.${surfaceName(item.finding.tooth, item.finding.surface)}`)}`
      : t('on', { tooth: item.finding.tooth });

  return (
    <div className={styles.page}>
      {/* Resumen arriba, en la placa oscura de la marca: cuánto es y qué sigue. */}
      <header className={styles.summary}>
        <p className={styles.from}>{t('from', { clinic: view.clinicName })}</p>
        <h1 className={styles.title}>{t('hello', { name: view.firstName })}</h1>
        {view.quote.items.length > 0 ? (
          <>
            <p className={styles.sumTotal}>
              <span>{t('total')}</span>
              <span className={styles.sumAmount}>{formatCents(view.quote.totalCents, locale)}</span>
            </p>
            <p className={styles.sumCount}>{t('count', { count: view.quote.items.length })}</p>
            <div className={styles.sumActions}>
              <Button variant="primary" onClick={() => setPresenting(true)}>
                <Icon name="play" size={18} />
                {pr('start')}
              </Button>
              <Button
                variant="secondary"
                onClick={() =>
                  document.getElementById('stages-title')?.scrollIntoView({
                    behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
                  })
                }
              >
                {t('toStages')}
              </Button>
            </div>
          </>
        ) : null}
      </header>

      {presenting ? (
        <Presentation items={view.quote.items} findings={view.findings} onClose={() => setPresenting(false)} />
      ) : (
        <MouthViewer findings={view.findings} title={m('title')} chartLabel={t('chartLabel')} callouts />
      )}

      <section aria-labelledby="treatments-title" className={styles.treatments}>
        <h2 id="treatments-title" className={styles.subtitle}>
          {t('treatmentsTitle')}
        </h2>
        {view.quote.items.length === 0 ? (
          <p className={styles.lead}>{t('noTreatments')}</p>
        ) : (
          <ol className={styles.list}>
            {view.quote.items.map((item) => (
              <li key={item.key} className={styles.item}>
                <div className={styles.itemHead}>
                  <h3 className={styles.itemTitle}>{o(`treatments.${item.treatment}`)}</h3>
                  <span className={styles.price}>
                    {item.priceCents === null ? '' : formatCents(item.priceCents, locale)}
                  </span>
                </div>
                <p className={styles.where}>{where(item)}</p>
                <p className={styles.explain}>{t(`explain.${item.treatment}`)}</p>
                {item.priceCents === null ? <p className={styles.where}>{t('missingPrice')}</p> : null}
              </li>
            ))}
          </ol>
        )}
        <p className={styles.total}>
          <span>{t('total')}</span>
          <span className={styles.price}>{formatCents(view.quote.totalCents, locale)}</span>
        </p>
        <p className={styles.note}>{t('note')}</p>
      </section>

      <PatientStages returned={returned} />
    </div>
  );
}
