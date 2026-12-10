import type { OccasionName, StorefrontProduct } from '@/lib/storefront-defaults';

export interface ParsedStorefrontRoute {
  view: string;
  id: string;
  canonicalPath: string;
  scrollTarget?: string;
}

export const STOREFRONT_INFO_VIEWS = new Set([
  'delivery',
  'about',
  'returns',
  'privacy',
  'terms',
  'corporate',
  'track',
  'contact',
]);

const SCROLL_PATH_MAP: Record<string, string> = {
  '/gifts': 'gifts',
  '/faqs': 'faq-heading',
  '/offers': 'offer-info',
  '/offer-info': 'offer-info',
};

const CANONICAL_OCCASIONS: Record<string, OccasionName> = {
  birthday: 'Birthday',
  anniversary: 'Anniversary',
  wedding: 'Wedding',
};

export function normalizeOccasionSlug(raw: string): OccasionName | null {
  return CANONICAL_OCCASIONS[String(raw || '').trim().toLowerCase()] || null;
}

export function resolveStorefrontProduct(
  rawIdOrSlug: string,
  products: StorefrontProduct[]
): StorefrontProduct | null {
  const key = String(rawIdOrSlug || '').trim().toLowerCase();
  if (!key) return null;
  return (
    products.find(
      (p) =>
        p.id.toLowerCase() === key ||
        p.slug.toLowerCase() === key ||
        (p.dbId && String(p.dbId).toLowerCase() === key)
    ) || null
  );
}

/**
 * Convert legacy hash anchors (e.g. from DB homepage_config or bookmarks) to clean paths.
 */
export function normalizeStorefrontHref(rawHref: string | null | undefined, fallback = '/shop'): string {
  const value = String(rawHref || '').trim();
  if (!value) return fallback;
  if (value.startsWith('http://') || value.startsWith('https://') || value.startsWith('mailto:') || value.startsWith('tel:')) {
    return value;
  }

  let normalized = value;
  if (normalized.startsWith('/#')) {
    normalized = normalized.slice(1);
  }
  if (normalized.startsWith('#')) {
    const rawHash = normalized.slice(1);
    const [head = '', tail = ''] = rawHash.split('/');
    const lowerHead = head.toLowerCase();
    if (!lowerHead || lowerHead === 'top') return '/';
    if (lowerHead === 'shipping') return '/delivery';
    if (lowerHead === 'cart' || lowerHead === 'checkout') return '/bag';
    if (lowerHead === 'faq') return '/faqs';
    if (lowerHead === 'offer-info') return '/offers';
    if (lowerHead === 'occasion' && tail) {
      const occ = normalizeOccasionSlug(tail);
      return occ ? `/occasion/${occ.toLowerCase()}` : '/shop';
    }
    return tail ? `/${lowerHead}/${tail}` : `/${lowerHead}`;
  }

  return normalized.startsWith('/') ? normalized : `/${normalized}`;
}

export function storefrontRouteToPath(view: string, id = ''): string {
  const v = String(view || '').trim().toLowerCase();
  if (!v || v === 'top') return '/';
  if (v === 'occasion' && id) {
    const occ = normalizeOccasionSlug(id);
    return occ ? `/occasion/${occ.toLowerCase()}` : '/shop';
  }
  if ((v === 'product' || v === 'buy') && id) {
    return `/${v}/${id}`;
  }
  if (v === 'shipping') return '/delivery';
  return `/${v}`;
}

export function parseStorefrontPathname(
  pathname: string,
  products: StorefrontProduct[]
): ParsedStorefrontRoute | null {
  const cleanPath = '/' + String(pathname || '').replace(/^\/+|\/+$/g, '');
  if (cleanPath === '/') {
    return { view: '', id: '', canonicalPath: '/' };
  }

  if (SCROLL_PATH_MAP[cleanPath.toLowerCase()]) {
    return {
      view: '',
      id: '',
      canonicalPath: cleanPath.toLowerCase(),
      scrollTarget: SCROLL_PATH_MAP[cleanPath.toLowerCase()],
    };
  }

  const segments = cleanPath.slice(1).split('/').filter(Boolean);
  const head = (segments[0] || '').toLowerCase();
  const tail = segments[1] || '';

  if (segments.length === 1) {
    if (head === 'shop' || head === 'wishlist' || head === 'search' || head === 'builder' || head === 'bag' || head === 'review' || head === 'payment-success') {
      return { view: head, id: '', canonicalPath: `/${head}` };
    }
    if (head === 'shipping' || head === 'delivery') {
      return { view: 'delivery', id: '', canonicalPath: '/delivery' };
    }
    if (head === 'cart' || head === 'checkout') {
      return { view: 'bag', id: '', canonicalPath: '/bag' };
    }
    if (head === 'customize') {
      return { view: 'builder', id: '', canonicalPath: '/builder' };
    }
    if (STOREFRONT_INFO_VIEWS.has(head)) {
      return { view: head, id: '', canonicalPath: `/${head}` };
    }
    return null;
  }

  if (segments.length === 2) {
    if (head === 'occasion') {
      const occ = normalizeOccasionSlug(tail);
      if (!occ) return null;
      return { view: 'occasion', id: occ, canonicalPath: `/occasion/${occ.toLowerCase()}` };
    }
    if (head === 'product' || head === 'products') {
      const product = resolveStorefrontProduct(tail, products);
      if (!product) return null;
      return { view: 'product', id: product.id, canonicalPath: `/product/${product.id}` };
    }
    if (head === 'buy') {
      const product = resolveStorefrontProduct(tail, products);
      if (!product || product.stock <= 0) return null;
      return { view: 'buy', id: product.id, canonicalPath: `/buy/${product.id}` };
    }
  }

  return null;
}
