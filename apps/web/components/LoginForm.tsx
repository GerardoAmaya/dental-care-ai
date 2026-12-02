'use client';

import { loginRequestSchema, sessionUserSchema } from '@dental/shared';
import { Button, Field, Icon } from '@dental/ui';
import { useTranslations } from 'next-intl';
import { type FormEvent, useLayoutEffect, useRef, useState } from 'react';
import { useRouter } from '@/i18n/navigation';
import { ApiRequestError, apiFetch } from '@/lib/api';
import { DemoButton } from './DemoButton';
import styles from './login.module.css';

export function LoginForm() {
  const t = useTranslations('Login');
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [badCredentials, setBadCredentials] = useState(false);
  const form = useRef<HTMLFormElement>(null);

  // Al ocultarse la página (Activity de Next 16, por ejemplo al entrar a la
  // app), el formulario vuelve a cero: sin "cargando" pegado al regresar tras
  // cerrar sesión, sin errores viejos y sin la contraseña escrita en el DOM.
  useLayoutEffect(() => {
    const element = form.current;
    return () => {
      setBusy(false);
      setError(null);
      setBadCredentials(false);
      element?.reset();
    };
  }, []);

  function messageFor(caught: unknown): string {
    if (caught instanceof ApiRequestError) {
      if (caught.code === 'unauthorized') return t('errors.invalidCredentials');
      if (caught.code === 'rate_limited') return t('errors.rateLimited');
      if (caught.code === 'invalid_request') return t('errors.invalidRequest');
    }
    return t('errors.generic');
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const parsed = loginRequestSchema.safeParse({ email: data.get('email'), password: data.get('password') });
    if (!parsed.success) {
      setError(t('errors.invalidRequest'));
      setBadCredentials(true);
      return;
    }
    setBusy(true);
    setError(null);
    setBadCredentials(false);
    try {
      await apiFetch('/auth/login', sessionUserSchema, { method: 'POST', body: JSON.stringify(parsed.data) });
      router.push('/app');
    } catch (caught) {
      setError(messageFor(caught));
      setBadCredentials(
        caught instanceof ApiRequestError && (caught.code === 'unauthorized' || caught.code === 'invalid_request'),
      );
      setBusy(false);
    }
  }

  return (
    <div className={styles.panel}>
      <section className={styles.demo} aria-labelledby="demo-heading">
        <h2 id="demo-heading" className={styles.sectionTitle}>
          {t('demoTitle')}
        </h2>
        <p className={styles.hint}>{t('demoHint')}</p>
        <DemoButton
          size="regular"
          onError={(caught) => {
            setBadCredentials(false);
            setError(messageFor(caught));
          }}
        />
      </section>

      <section className={styles.account} aria-labelledby="account-heading">
        <h2 id="account-heading" className={styles.sectionTitle}>
          {t('formTitle')}
        </h2>
        <form ref={form} className={styles.form} onSubmit={(event) => void onSubmit(event)} noValidate>
          <Field
            label={t('email')}
            id="email"
            type="email"
            autoComplete="username"
            required
            aria-invalid={badCredentials || undefined}
            aria-describedby={error ? 'login-error' : undefined}
          />
          <Field
            label={t('password')}
            id="password"
            type="password"
            autoComplete="current-password"
            required
            aria-invalid={badCredentials || undefined}
            aria-describedby={error ? 'login-error' : undefined}
          />
          <p id="login-error" className={styles.error} role="alert">
            {error}
          </p>
          <Button type="submit" variant="secondary" busy={busy}>
            <Icon name="logIn" size={18} />
            {t('submit')}
          </Button>
        </form>
      </section>
    </div>
  );
}
