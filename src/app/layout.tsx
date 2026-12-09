import type { Metadata, Viewport } from 'next';
import './globals.css';
import { Providers } from './providers';
import { Toaster } from 'react-hot-toast';

const organizationSchema = {
  '@context': 'https://schema.org',
  '@type': 'Organization',
  name: 'Kawaiora',
  url: 'https://www.kawaiora.in',
  logo: 'https://www.kawaiora.in/images/storefront/wordmark.png',
  contactPoint: [
    {
      '@type': 'ContactPoint',
      telephone: '+91-98935-50915',
      contactType: 'customer service',
      availableLanguage: ['English', 'Hindi'],
    },
  ],
};

const getMetadataBaseUrl = () => {
  try {
    const rawUrl = process.env.NEXT_PUBLIC_APP_URL || process.env.VERCEL_URL || 'https://www.kawaiora.in';
    const cleanUrl = rawUrl.replace(/^["']|["']$/g, '').trim();
    const fullUrl = cleanUrl.startsWith('http://') || cleanUrl.startsWith('https://') ? cleanUrl : `https://${cleanUrl}`;
    return new URL(fullUrl);
  } catch {
    return new URL('https://www.kawaiora.in');
  }
};

export const metadata: Metadata = {
  title: {
    default: 'Kawaiora Hampers | Premium Gift Hampers for Every Occasion',
    template: '%s | Kawaiora Hampers',
  },
  description: 'Discover thoughtfully curated artisan gift hampers for birthdays, anniversaries, weddings, corporate gifting, and more. Premium packaging, personalized messages, and reliable delivery across India.',
  keywords: ['gift hampers', 'birthday gifts', 'anniversary gifts', 'corporate gifts', 'wedding hampers', 'personalized gifts', 'luxury gift boxes', 'online gifting India', 'Kawaiora Hampers'],
  authors: [{ name: 'Kawaiora Hampers' }],
  creator: 'Kawaiora Hampers',
  publisher: 'Kawaiora Hampers',
  formatDetection: {
    email: false,
    address: false,
    telephone: false,
  },
  metadataBase: getMetadataBaseUrl(),
  openGraph: {
    type: 'website',
    locale: 'en_IN',
    url: '/',
    siteName: 'Kawaiora',
    title: 'Kawaiora · Gift hampers and keepsakes',
    description: 'Curated gift hampers, jewellery keepsakes and personalised gift boxes from Prayagraj, with delivery across India.',
    images: [
      {
        url: '/images/storefront/hero-desktop.jpg',
        width: 1200,
        height: 630,
        alt: 'Kawaiora · Gift hampers and keepsakes',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Kawaiora · Gift hampers and keepsakes',
    description: 'Gift hampers and keepsakes delivered across India.',
    images: ['/images/storefront/hero-desktop.jpg'],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-video-preview': -1,
      'max-image-preview': 'large',
      'max-snippet': -1,
    },
  },
  icons: {
    icon: [
      { url: '/favicon.ico' },
      { url: '/images/kawaiora-logo.png', type: 'image/png' },
    ],
    shortcut: '/favicon.ico',
    apple: '/apple-touch-icon.png',
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#0f172a' },
  ],
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
  viewportFit: 'cover',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(organizationSchema) }}
        />
      </head>
      <body className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 antialiased">
        <Providers>
          {children}
          <Toaster
            position="bottom-right"
            toastOptions={{
              duration: 4000,
              style: {
                background: '#1e293b',
                color: '#f8fafc',
                border: '1px solid #334155',
                borderRadius: '1rem',
                padding: '1rem 1.5rem',
              },
              success: {
                iconTheme: {
                  primary: '#f59e0b',
                  secondary: '#f8fafc',
                },
              },
              error: {
                iconTheme: {
                  primary: '#e11d48',
                  secondary: '#f8fafc',
                },
              },
            }}
          />
        </Providers>
      </body>
    </html>
  );
}
