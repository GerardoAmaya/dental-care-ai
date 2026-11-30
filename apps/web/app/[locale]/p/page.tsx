import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { use } from 'react';
import { PatientLinkView } from '@/components/share/PatientLinkView';

export async function generateMetadata({ params }: PageProps<'/[locale]/p'>): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'PatientLink' });
  // Nunca en buscadores ni en el Referer de enlaces salientes.
  return { title: t('title'), robots: { index: false, follow: false }, referrer: 'no-referrer' };
}

// Página pública del paciente. El token viene en el fragmento (#...), que el
// navegador no manda al servidor: lo lee el componente en el navegador.
export default function PatientLinkPage({ params }: PageProps<'/[locale]/p'>) {
  const { locale } = use(params);
  setRequestLocale(locale);
  return <PatientLinkView />;
}
