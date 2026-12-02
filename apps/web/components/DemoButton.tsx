'use client';

import { sessionUserSchema } from '@dental/shared';
import { Button, Icon } from '@dental/ui';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { useRouter } from '@/i18n/navigation';
import { ApiRequestError, apiFetch } from '@/lib/api';
import styles from './login.module.css';

// Entra a la clínica ficticia con un clic y va directo a la app. Mientras
// espera, el botón muestra el progreso sin cambiar de tamaño. Si falla y quien
// lo usa no maneja el error (onError), el botón lo muestra debajo.
export function DemoButton({
  size = 'large',
  onError,
}: {
  size?: 'regular' | 'large';
  onError?: (caught: unknown) => void;
}) {
  const t = useTranslations('Login');
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // La app se descarga mientras se lee la portada: al entrar solo falta el
  // login y los datos, no la página ni su código.
  useEffect(() => {
    router.prefetch('/app');
  }, [router]);

  async function start() {
    setBusy(true);
    setError(null);
    try {
      await apiFetch('/auth/demo', sessionUserSchema, { method: 'POST' });
      router.push('/app');
    } catch (caught) {
      setBusy(false);
      if (onError) onError(caught);
      else
        setError(
          caught instanceof ApiRequestError && caught.code === 'rate_limited'
            ? t('errors.rateLimited')
            : t('errors.generic'),
        );
    }
  }

  return (
    <>
      <Button variant="primary" size={size} busy={busy} onClick={() => void start()}>
        <Icon name="play" size={18} />
        {t('demo')}
        <Icon name="arrowRight" size={18} className={styles.demoArrow} />
      </Button>
      {onError ? null : (
        <p className={styles.inlineError} role="alert">
          {error}
        </p>
      )}
    </>
  );
}
