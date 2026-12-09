import type { Metadata, Viewport } from 'next';
import { KawaioraStorefront } from '@/components/home/KawaioraStorefront';
import { getLiveStorefrontData } from '@/lib/storefront-data';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function generateMetadata(): Promise<Metadata> {
  const { brand } = await getLiveStorefrontData();
  const title =
    brand.brandName === 'Kawaiora'
      ? 'Kawaiora · Gift hampers and keepsakes'
      : `${brand.brandName} · Gift hampers and keepsakes`;

  return {
    title: {
      absolute: title,
    },
    description:
      `${brand.tagline} Gift hampers and keepsakes, packed with love.`.trim(),
  };
}

export const viewport: Viewport = {
  themeColor: '#75051d',
  width: 'device-width',
  initialScale: 1,
};

export default async function HomePage() {
  const storefrontData = await getLiveStorefrontData();
  return <KawaioraStorefront initialData={storefrontData} />;
}
