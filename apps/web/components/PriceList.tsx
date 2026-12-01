'use client';

import {
  priceListSchema,
  sessionUserSchema,
  TREATMENTS,
  type PriceList as Prices,
  type SessionUser,
  type Treatment,
} from '@dental/shared';
import { Button, buttonClass, Icon } from '@dental/ui';
import { useLocale, useTranslations } from 'next-intl';
import { type FormEvent, useEffect, useState } from 'react';
import { Link, useRouter } from '@/i18n/navigation';
import { ApiRequestError, apiFetch } from '@/lib/api';
import { formatCents, parseDollars } from '@/lib/format';
import styles from './app.module.css';
import prices from './prices.module.css';

type State = { kind: 'loading' } | { kind: 'error' } | { kind: 'ready'; user: SessionUser; list: Prices };

function toDollars(cents: number): string {
  return cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2);
}

// Lista de precios de la clínica. El dueño la edita; el resto la ve.
export function PriceList() {
  const t = useTranslations('Prices');
  const o = useTranslations('Odontogram');
  const a = useTranslations('Patient');
  const explain = useTranslations('PatientLink');
  const router = useRouter();
  const locale = useLocale();
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [values, setValues] = useState<Record<Treatment, string>>({} as Record<Treatment, string>);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    Promise.all([apiFetch('/auth/me', sessionUserSchema), apiFetch('/prices', priceListSchema)])
      .then(([user, list]) => {
        if (!active) return;
        setState({ kind: 'ready', user, list });
        setValues(
          Object.fromEntries(
            TREATMENTS.map((treatment) => {
              const item = list.items.find((candidate) => candidate.treatment === treatment);
              return [treatment, item ? toDollars(item.priceCents) : ''];
            }),
          ) as Record<Treatment, string>,
        );
      })
      .catch((caught: unknown) => {
        if (!active) return;
        if (caught instanceof ApiRequestError && caught.status === 401) router.replace('/login');
        else setState({ kind: 'error' });
      });
    return () => {
      active = false;
    };
  }, [attempt, router]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const items = TREATMENTS.filter((treatment) => values[treatment]?.trim()).map((treatment) => ({
      treatment,
      priceCents: parseDollars(values[treatment]),
    }));
    if (items.length === 0 || items.some((item) => item.priceCents === null)) {
      setMessage({ tone: 'error', text: t('invalid') });
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const list = await apiFetch('/prices', priceListSchema, { method: 'PUT', body: JSON.stringify({ items }) });
      setState((current) => (current.kind === 'ready' ? { ...current, list } : current));
      setMessage({ tone: 'ok', text: t('saved') });
    } catch {
      setMessage({ tone: 'error', text: t('error') });
    } finally {
      setBusy(false);
    }
  }

  const back = (
    <Link href="/app" className={buttonClass({ variant: 'ghost' }, styles.back)}>
      <Icon name="chevronLeft" size={18} />
      {a('back')}
    </Link>
  );

  if (state.kind === 'loading') {
    return (
      <div className={styles.page} aria-busy="true">
        {back}
        <span className={styles.skeleton} style={{ width: '10rem', height: '2rem' }} />
      </div>
    );
  }
  if (state.kind === 'error') {
    return (
      <div className={styles.page}>
        {back}
        <div className={styles.state} role="alert">
          <p>{t('loadError')}</p>
          <Button onClick={() => (setState({ kind: 'loading' }), setAttempt((n) => n + 1))}>{t('retry')}</Button>
        </div>
      </div>
    );
  }

  const canEdit = state.user.role === 'owner';
  const money = (treatment: Treatment) => {
    const item = state.list.items.find((candidate) => candidate.treatment === treatment);
    return item ? formatCents(item.priceCents, locale) : t('noPrice');
  };
  return (
    <div className={styles.page}>
      {back}
      <header>
        <h1 className={styles.recordName}>{t('title')}</h1>
        <p className={styles.who}>{t('lead')}</p>
      </header>
      <div className={`${prices.layout} ${styles.wide}`}>
        <form className={prices.card} onSubmit={(event) => void onSubmit(event)} noValidate>
          {!canEdit ? <p className={prices.note}>{t('readOnly')}</p> : null}
          <ul className={prices.list}>
            {TREATMENTS.map((treatment) => (
              <li key={treatment} className={prices.row}>
                <div className={prices.what}>
                  {canEdit ? (
                    <label htmlFor={`price-${treatment}`} className={prices.name}>
                      {o(`treatments.${treatment}`)}
                    </label>
                  ) : (
                    <span className={prices.name}>{o(`treatments.${treatment}`)}</span>
                  )}
                  <span className={prices.explain}>{explain(`explain.${treatment}`)}</span>
                </div>
                {canEdit ? (
                  <div className={prices.money}>
                    <span aria-hidden="true">$</span>
                    <input
                      id={`price-${treatment}`}
                      inputMode="decimal"
                      autoComplete="off"
                      value={values[treatment] ?? ''}
                      onChange={(event) => setValues((current) => ({ ...current, [treatment]: event.target.value }))}
                    />
                  </div>
                ) : (
                  <span className={prices.amount}>{money(treatment)}</span>
                )}
              </li>
            ))}
          </ul>
          <p
            className={message?.tone === 'error' ? prices.error : prices.ok}
            role={message?.tone === 'error' ? 'alert' : 'status'}
          >
            {message?.text}
          </p>
          {canEdit ? (
            <Button type="submit" variant="primary" busy={busy}>
              {t('save')}
            </Button>
          ) : null}
        </form>

        <aside className={prices.aside} aria-labelledby="prices-how">
          <h2 id="prices-how" className={prices.asideTitle}>
            {t('how.title')}
          </h2>
          <ul className={prices.how}>
            {(['quote', 'stage', 'patient'] as const).map((key) => (
              <li key={key}>{t(`how.${key}`)}</li>
            ))}
          </ul>
        </aside>
      </div>
    </div>
  );
}
