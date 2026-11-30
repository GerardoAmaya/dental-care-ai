'use client';

import { loginRequestSchema, sessionUserSchema } from '@dental/shared';
import { useTranslations } from 'next-intl';
import { type FormEvent, useState } from 'react';
import { useRouter } from '@/i18n/navigation';
import { ApiRequestError, apiFetch } from '@/lib/api';
import styles from './forms.module.css';

type Pending = 'login' | 'demo' | null;

export function LoginForm() {
  const t = useTranslations('Login');
  const router = useRouter();
  const [pending, setPending] = useState<Pending>(null);
  const [error, setError] = useState<string | null>(null);

  function messageFor(caught: unknown): string {
    if (caught instanceof ApiRequestError) {
      if (caught.code === 'unauthorized') return t('errors.invalidCredentials');
      if (caught.code === 'rate_limited') return t('errors.rateLimited');
      if (caught.code === 'invalid_request') return t('errors.invalidRequest');
    }
    return t('errors.generic');
  }

  async function run(kind: Exclude<Pending, null>, work: () => Promise<unknown>) {
    setPending(kind);
    setError(null);
    try {
      await work();
      router.push('/app');
    } catch (caught) {
      setError(messageFor(caught));
      setPending(null);
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const parsed = loginRequestSchema.safeParse({ email: data.get('email'), password: data.get('password') });
    if (!parsed.success) {
      setError(t('errors.invalidRequest'));
      return;
    }
    void run('login', () =>
      apiFetch('/auth/login', sessionUserSchema, { method: 'POST', body: JSON.stringify(parsed.data) }),
    );
  }

  return (
    <div className={styles.card}>
      <p className={styles.hint}>{t('demoHint')}</p>
      <button
        type="button"
        className={styles.primary}
        disabled={pending !== null}
        onClick={() => void run('demo', () => apiFetch('/auth/demo', sessionUserSchema, { method: 'POST' }))}
      >
        {pending === 'demo' ? t('signingIn') : t('demo')}
      </button>

      <hr className={styles.divider} />

      <form className={styles.form} onSubmit={onSubmit} noValidate>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="email">
            {t('email')}
          </label>
          <input className={styles.input} id="email" name="email" type="email" autoComplete="username" required />
        </div>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="password">
            {t('password')}
          </label>
          <input
            className={styles.input}
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
          />
        </div>
        <p className={styles.error} role="alert" aria-live="polite">
          {error}
        </p>
        <button type="submit" className={styles.secondary} disabled={pending !== null}>
          {pending === 'login' ? t('signingIn') : t('submit')}
        </button>
      </form>
    </div>
  );
}
