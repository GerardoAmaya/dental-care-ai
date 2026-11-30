import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { use } from 'react';
import { ClinicHome } from '@/components/ClinicHome';

export async function generateMetadata({ params }: PageProps<'/[locale]/app'>): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'App' });
  return { title: t('title'), robots: { index: false } };
}

// La sesión se comprueba en el navegador contra la API (cookies HttpOnly):
// la página no guarda datos de pacientes en el HTML prerenderizado.
export default function AppPage({ params }: PageProps<'/[locale]/app'>) {
  const { locale } = use(params);
  setRequestLocale(locale);
  return <ClinicHome />;
}
