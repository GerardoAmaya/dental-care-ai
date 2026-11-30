import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Suspense, use } from 'react';
import { PatientRecord } from '@/components/PatientRecord';

export async function generateMetadata({ params }: PageProps<'/[locale]/app/patients/[id]'>): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'Patient' });
  return { title: t('title'), robots: { index: false } };
}

// El id solo se conoce al pedir la página: con Cache Components, leerlo va
// dentro de Suspense. Los datos del expediente se piden en el navegador contra
// la API (cookies HttpOnly): el HTML prerenderizado no lleva datos de pacientes.
export default function PatientPage({ params }: PageProps<'/[locale]/app/patients/[id]'>) {
  return (
    <Suspense>
      <Record params={params} />
    </Suspense>
  );
}

function Record({ params }: { params: PageProps<'/[locale]/app/patients/[id]'>['params'] }) {
  const { locale, id } = use(params);
  setRequestLocale(locale);
  return <PatientRecord id={id} />;
}
