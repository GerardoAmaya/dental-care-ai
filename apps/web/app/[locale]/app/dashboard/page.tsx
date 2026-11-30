import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { use } from 'react';
import { ClinicDashboard } from '@/components/dashboard/ClinicDashboard';

export async function generateMetadata({ params }: PageProps<'/[locale]/app/dashboard'>): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'Dashboard' });
  return { title: t('title'), robots: { index: false } };
}

export default function DashboardPage({ params }: PageProps<'/[locale]/app/dashboard'>) {
  const { locale } = use(params);
  setRequestLocale(locale);
  return <ClinicDashboard />;
}
