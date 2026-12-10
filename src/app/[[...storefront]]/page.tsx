import type { Metadata, Viewport } from 'next';
import { notFound } from 'next/navigation';
import { KawaioraStorefront } from '@/components/home/KawaioraStorefront';
import { getLiveStorefrontData } from '@/lib/storefront-data';
import { parseStorefrontPathname } from '@/lib/storefront-routes';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

interface StorefrontPageProps {
  params: Promise<{ storefront?: string[] }> | { storefront?: string[] };
}

const ROUTE_TITLES: Record<string, string> = {
  shop: 'Shop gifts',
  wishlist: 'Your wishlist',
  search: 'Search gifts',
  builder: 'Build your box',
  bag: 'Your bag & checkout',
  review: 'Review order request',
  delivery: 'Delivery & shipping',
  about: 'About',
  returns: 'Returns & refunds',
  privacy: 'Privacy policy',
  terms: 'Terms of service',
  corporate: 'Corporate & bulk gifting',
  track: 'Track an order',
  contact: 'Contact',
  'payment-success': 'Payment complete',
};

export async function generateMetadata({ params }: StorefrontPageProps): Promise<Metadata> {
  const resolved = await Promise.resolve(params);
  const segments = resolved?.storefront || [];
  const data = await getLiveStorefrontData();
  const baseTitle =
    data.brand.brandName === 'Kawaiora'
      ? 'Kawaiora · Gift hampers and keepsakes'
      : `${data.brand.brandName} · Gift hampers and keepsakes`;

  if (segments.length === 0) {
    return {
      title: { absolute: baseTitle },
      description: `${data.brand.tagline} Gift hampers and keepsakes, packed with love.`.trim(),
    };
  }

  const parsed = parseStorefrontPathname('/' + segments.join('/'), data.products);
  if (!parsed) {
    return { title: { absolute: baseTitle } };
  }

  let sectionTitle = '';
  if (parsed.view === 'product' || parsed.view === 'buy') {
    const prod = data.products.find((p) => p.id === parsed.id);
    sectionTitle = prod
      ? parsed.view === 'buy'
        ? `Checkout · ${prod.name}`
        : prod.name
      : 'Gift';
  } else if (parsed.view === 'occasion') {
    sectionTitle = `${parsed.id} gifts`;
  } else if (parsed.scrollTarget === 'faq-heading') {
    sectionTitle = 'Frequently asked questions';
  } else if (parsed.scrollTarget === 'offer-info') {
    sectionTitle = 'Welcome offers';
  } else if (parsed.view) {
    sectionTitle = ROUTE_TITLES[parsed.view] || '';
  }

  return {
    title: {
      absolute: sectionTitle ? `${sectionTitle} · ${data.brand.brandName}` : baseTitle,
    },
    description: `${data.brand.tagline} Gift hampers and keepsakes, packed with love.`.trim(),
  };
}

export const viewport: Viewport = {
  themeColor: '#75051d',
  width: 'device-width',
  initialScale: 1,
};

export default async function StorefrontPage({ params }: StorefrontPageProps) {
  const resolved = await Promise.resolve(params);
  const segments = resolved?.storefront || [];
  const storefrontData = await getLiveStorefrontData();

  const pathname = segments.length > 0 ? '/' + segments.join('/') : '/';
  const parsed = parseStorefrontPathname(pathname, storefrontData.products);
  if (!parsed) {
    notFound();
  }

  return (
    <KawaioraStorefront
      initialData={storefrontData}
      initialRoute={{
        view: parsed.view,
        id: parsed.id,
        scrollTarget: parsed.scrollTarget,
      }}
    />
  );
}
