import type { Metadata, Viewport } from 'next';
import { IBM_Plex_Mono, Instrument_Sans } from 'next/font/google';
import { notFound } from 'next/navigation';
import { hasLocale, NextIntlClientProvider } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { THEME_BOOT_SCRIPT } from '@dental/ui';
import { SiteHeader } from '@/components/SiteHeader';
import { routing } from '@/i18n/routing';
import styles from '@/components/site.module.css';
import '@dental/ui/tokens.css';
import '@/styles/base.css';

// Tipografía de la dirección Porcelana. next/font las aloja en el propio sitio
// (sin pedir nada a Google en ejecución, la CSP sigue siendo de mismo origen) y
// publica las variables que tokens.css convierte en --font-body y --font-mono.
const instrument = Instrument_Sans({ subsets: ['latin'], variable: '--font-body-loaded', display: 'swap' });
const plexMono = IBM_Plex_Mono({
  subsets: ['latin'],
  weight: ['400', '500'],
  variable: '--font-mono-loaded',
  display: 'swap',
});

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: LayoutProps<'/[locale]'>): Promise<Metadata> {
  const { locale } = await params;
  const code = hasLocale(routing.locales, locale) ? locale : routing.defaultLocale;
  const t = await getTranslations({ locale: code, namespace: 'Metadata' });
  return {
    title: { default: t('title'), template: t('titleTemplate') },
    description: t('description'),
  };
}

export const viewport: Viewport = {
  // Barra del navegador según el tema (mismos valores que --color-background).
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#fbfcfb' },
    { media: '(prefers-color-scheme: dark)', color: '#0e1513' },
  ],
};

export default async function LocaleLayout({ children, params }: LayoutProps<'/[locale]'>) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations('Layout');

  return (
    // data-theme lo fija el script antes de pintar; por eso el aviso de
    // hidratación se silencia solo en <html>.
    <html
      lang={locale}
      className={`${instrument.variable} ${plexMono.variable}`}
      data-scroll-behavior="smooth"
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
      </head>
      <body>
        <NextIntlClientProvider>
          <a className="skip-link" href="#content">
            {t('skipToContent')}
          </a>
          <SiteHeader />
          <main id="content" className={styles.main}>
            {children}
          </main>
          <footer className={styles.footer}>
            <div className={styles.footerInner}>
              <p className={styles.footerNote}>{t('disclaimer')}</p>
              <p className={styles.footerLinks}>
                <span>{t('by')}</span>
                <a href="https://github.com/GerardoAmaya/dental-care-ai" className={styles.footerLink}>
                  {t('repo')}
                </a>
              </p>
            </div>
          </footer>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
