export type OccasionName = 'Birthday' | 'Anniversary' | 'Wedding';

export interface StorefrontProduct {
  id: string;
  dbId?: string;
  slug: string;
  name: string;
  price: number;
  words: string;
  occasions: OccasionName[];
  detail: string;
  estimated?: boolean;
  stock: number;
  image: string;
}

export interface StorefrontBrand {
  brandName: string;
  tagline: string;
  logoUrl: string;
  supportPhone: string;
  supportEmail: string;
  supportAddress: string;
  announcementText: string;
}

export interface StorefrontPromo {
  code: string;
  discountType: string;
  discountValue: number;
  offerLabel: string;
}

export interface StorefrontHero {
  headlineLines: string[];
  subtitle: string;
  primaryButtonText: string;
  primaryButtonLink: string;
  secondaryButtonText: string;
  secondaryButtonLink: string;
  imageUrl: string;
}

export interface LiveStorefrontData {
  products: StorefrontProduct[];
  brand: StorefrontBrand;
  promo: StorefrontPromo | null;
  hero: StorefrontHero;
  freeShippingThreshold: number;
  shippingFee: number;
}

export const DEFAULT_FREE_SHIPPING_THRESHOLD = 1999;
export const STANDARD_SHIPPING_FEE = 99;

export function normalizeIndianPhone(raw: string): { valid: boolean; digits: string; e164: string } {
  const cleaned = String(raw || '').trim();
  const digits = cleaned.replace(/\D/g, '');
  const localMatch = digits.match(/^(?:91|0)?([6-9]\d{9})$/);
  if (localMatch) {
    return { valid: true, digits: localMatch[1], e164: `+91${localMatch[1]}` };
  }
  if (cleaned.startsWith('+') && !digits.startsWith('91') && digits.length >= 8 && digits.length <= 15) {
    return { valid: true, digits, e164: `+${digits}` };
  }
  return { valid: false, digits, e164: '' };
}

export function calculateOrderTotals({
  subtotal,
  discountAmount = 0,
  freeShippingThreshold = DEFAULT_FREE_SHIPPING_THRESHOLD,
  standardShippingFee = STANDARD_SHIPPING_FEE,
}: {
  subtotal: number;
  discountAmount?: number;
  freeShippingThreshold?: number;
  standardShippingFee?: number;
}) {
  const safeSubtotal = Math.max(0, Math.round(Number(subtotal) || 0));
  const safeDiscount = Math.min(safeSubtotal, Math.max(0, Math.round(Number(discountAmount) || 0)));
  const discountedSubtotal = Math.max(0, safeSubtotal - safeDiscount);
  const shippingAmount =
    safeSubtotal <= 0 || discountedSubtotal >= freeShippingThreshold ? 0 : standardShippingFee;
  const totalAmount = Math.max(discountedSubtotal > 0 ? 1 : 0, discountedSubtotal + shippingAmount);

  return {
    subtotal: safeSubtotal,
    discountAmount: safeDiscount,
    discountedSubtotal,
    shippingAmount,
    totalAmount,
  };
}

export const DEFAULT_STOREFRONT_PRODUCTS: StorefrontProduct[] = [
  {
    id: 'bloom',
    slug: 'bloom-hamper',
    name: 'Bloom Hamper',
    price: 699,
    words: 'hamper box necklace keychain scrunchies hair clips',
    occasions: ['Birthday', 'Wedding'],
    detail:
      'A daisy necklace, tulip bracelet, camera keychain, scrunchies and hair clips, packed together in a gift box.',
    stock: 11,
    image: '/images/storefront/bloom.jpg',
  },
  {
    id: 'tulip',
    slug: 'pink-crystal-tulip-bracelet',
    name: 'Pink Crystal Tulip Bracelet',
    price: 299,
    words: 'bracelet jewellery jewelry crystal floral pink',
    occasions: ['Birthday', 'Anniversary'],
    detail: 'A delicate gold-tone bracelet with pink crystal tulips and a vine-inspired chain.',
    stock: 11,
    image: '/images/storefront/tulip.jpg',
  },
  {
    id: 'daisy',
    slug: 'daisy-necklace',
    name: 'Daisy Necklace',
    price: 349,
    words: 'necklace floral flower jewellery jewelry',
    occasions: ['Birthday'],
    detail: 'A floral necklace with daisy accents.',
    estimated: true,
    stock: 15,
    image: '/images/storefront/daisy.jpg',
  },
  {
    id: 'earrings',
    slug: 'earrings-duo-gift-set',
    name: 'Earrings Duo Gift Set',
    price: 399,
    words: 'earrings studs pair jewellery jewelry',
    occasions: ['Birthday'],
    detail: 'A coordinating duo of earrings for gifting.',
    estimated: true,
    stock: 15,
    image: '/images/storefront/earrings.jpg',
  },
  {
    id: 'camera',
    slug: 'mini-camera-keychain',
    name: 'Mini Camera Keychain',
    price: 199,
    words: 'camera keychain charm accessory bag',
    occasions: ['Birthday'],
    detail: 'A camera-shaped charm for keys or a bag.',
    estimated: true,
    stock: 15,
    image: '/images/storefront/camera.jpg',
  },
];

export const DEFAULT_STOREFRONT_BRAND: StorefrontBrand = {
  brandName: 'Kawaiora',
  tagline: 'Little things. Bigger happiness.',
  logoUrl: '/images/storefront/wordmark.png',
  supportPhone: '+91 98935 50915',
  supportEmail: 'kawaioralive@gmail.com',
  supportAddress: 'Prayagraj, Uttar Pradesh, India',
  announcementText: 'A personal gift message with every hamper',
};

export const DEFAULT_STOREFRONT_PROMO: StorefrontPromo = {
  code: 'WELCOME10',
  discountType: 'percentage',
  discountValue: 10,
  offerLabel: '10% off',
};

export const DEFAULT_STOREFRONT_HERO: StorefrontHero = {
  headlineLines: ['Little things.', 'Bigger happiness.'],
  subtitle: 'Gift hampers and keepsakes, packed with love.',
  primaryButtonText: 'Shop hampers',
  primaryButtonLink: '/shop',
  secondaryButtonText: 'Build your box',
  secondaryButtonLink: '/builder',
  imageUrl: '/images/storefront/hero-desktop.jpg',
};
