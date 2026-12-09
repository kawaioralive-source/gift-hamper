import type { Metadata, Viewport } from 'next';
import { KawaioraStorefront } from '@/components/home/KawaioraStorefront';

export const metadata: Metadata = {
  title: {
    absolute: 'Kawaiora · Gift hampers and keepsakes',
  },
  description:
    'Little things. Bigger happiness. Gift hampers and keepsakes, packed with love.',
};

export const viewport: Viewport = {
  themeColor: '#75051d',
  width: 'device-width',
  initialScale: 1,
};

export default function HomePage() {
  return <KawaioraStorefront />;
}
