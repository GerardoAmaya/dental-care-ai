import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { use } from 'react';
import { PriceList } from '@/components/PriceList';

export async function generateMetadata({ params }: PageProps<'/[locale]/app/prices'>): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'Prices' });
  return { title: t('title'), robots: { index: false } };
}

export default function PricesPage({ params }: PageProps<'/[locale]/app/prices'>) {
  const { locale } = use(params);
  setRequestLocale(locale);
  return <PriceList />;
}
