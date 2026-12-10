import { createAdminClient, isSupabaseAdminOffline } from '@/lib/supabase/admin';
import { querySqlite } from '@/lib/sqlite';
import { isSafeMediaUrl } from '@/lib/sanitize';
import { normalizeStorefrontHref } from '@/lib/storefront-routes';
import {
  DEFAULT_FREE_SHIPPING_THRESHOLD,
  DEFAULT_STOREFRONT_BRAND,
  DEFAULT_STOREFRONT_HERO,
  DEFAULT_STOREFRONT_PRODUCTS,
  DEFAULT_STOREFRONT_PROMO,
  LiveStorefrontData,
  OccasionName,
  STANDARD_SHIPPING_FEE,
  StorefrontBrand,
  StorefrontHero,
  StorefrontProduct,
  StorefrontPromo,
} from '@/lib/storefront-defaults';

export type {
  LiveStorefrontData,
  OccasionName,
  StorefrontBrand,
  StorefrontHero,
  StorefrontProduct,
  StorefrontPromo,
};

const CANONICAL_SLUG_TO_ID: Record<string, string> = {
  'bloom-hamper': 'bloom',
  'pink-crystal-tulip-bracelet': 'tulip',
  'daisy-necklace': 'daisy',
  'earrings-duo-gift-set': 'earrings',
  'mini-camera-keychain': 'camera',
};

const CANONICAL_ORDER: Record<string, number> = {
  bloom: 1,
  tulip: 2,
  daisy: 3,
  earrings: 4,
  camera: 5,
};

const CANONICAL_FALLBACK_IMAGE: Record<string, string> = {
  bloom: '/images/storefront/bloom.jpg',
  tulip: '/images/storefront/tulip.jpg',
  daisy: '/images/storefront/daisy.jpg',
  earrings: '/images/storefront/earrings.jpg',
  camera: '/images/storefront/camera.jpg',
};

function resolveImageFromRow(row: any, canonicalId: string): string {
  const candidates: unknown[] = [];
  if (isSafeMediaUrl(row.image)) candidates.push(row.image);
  if (row.images) {
    try {
      const parsed = typeof row.images === 'string' ? JSON.parse(row.images) : row.images;
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (isSafeMediaUrl(item)) candidates.push(item);
        }
      }
    } catch {}
  }
  const usable = candidates.find(isSafeMediaUrl);
  if (usable) return usable;
  return CANONICAL_FALLBACK_IMAGE[canonicalId] || '/images/storefront/bloom.jpg';
}

function parseOccasions(row: any): OccasionName[] {
  const haystack = `${row.tag || ''} ${row.category || ''} ${row.short_description || ''} ${row.description || ''}`.toLowerCase();
  const occasions: OccasionName[] = [];
  if (haystack.includes('birthday')) occasions.push('Birthday');
  if (haystack.includes('anniversary')) occasions.push('Anniversary');
  if (haystack.includes('wedding')) occasions.push('Wedding');
  return occasions.length > 0 ? occasions : ['Birthday'];
}

function mapDbProduct(row: any): StorefrontProduct {
  const slug = String(row.slug || '')
    .trim()
    .toLowerCase();
  const canonicalId =
    CANONICAL_SLUG_TO_ID[slug] ||
    slug ||
    String(row.name || 'gift')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') ||
    `product-${row.id}`;

  const rawPrice = Number(row.price);
  const price = Number.isFinite(rawPrice) && rawPrice >= 0 ? rawPrice : 0;
  const stock = Number.isFinite(Number(row.stock)) ? Number(row.stock) : 10;
  const tagStr = String(row.tag || '');
  const categoryStr = String(row.category || '');
  const detail = String(row.short_description || row.description || row.name || '').trim();

  return {
    id: canonicalId,
    dbId: String(row.id),
    slug: slug || canonicalId,
    name: String(row.name || 'Gift Item'),
    price,
    words: [row.name, categoryStr, tagStr, detail].filter(Boolean).join(' ').toLowerCase(),
    occasions: parseOccasions(row),
    detail,
    estimated: /\bestimated\b/i.test(tagStr),
    stock,
    image: resolveImageFromRow(row, canonicalId),
  };
}

function normalizePromo(coupons: any[]): StorefrontPromo | null {
  const now = Date.now();
  const valid = (coupons || []).find((c: any) => {
    const active = c.is_active === 1 || c.is_active === true;
    if (!active) return false;
    if (c.expiry_date) {
      const exp = new Date(c.expiry_date).getTime();
      if (!Number.isNaN(exp) && exp < now) return false;
    }
    const maxUses = Number(c.max_uses || 0);
    const used = Number(c.times_used || 0);
    if (maxUses > 0 && used >= maxUses) return false;
    return true;
  });

  if (!valid) return null;
  const discountType = String(valid.discount_type || 'percentage').toLowerCase();
  const value = Number(valid.discount_value ?? valid.percentage ?? 0);
  if (!Number.isFinite(value) || value <= 0) return null;
  const offerLabel =
    discountType === 'percentage'
      ? `${value}% off`
      : `₹${value.toLocaleString('en-IN')} off`;

  return {
    code: String(valid.code || '').toUpperCase().trim(),
    discountType,
    discountValue: value,
    offerLabel,
  };
}

export async function getLiveStorefrontData(): Promise<LiveStorefrontData> {
  try {
    if (isSupabaseAdminOffline()) {
      const [rows, discRows] = await Promise.all([
        querySqlite<any>('SELECT * FROM products WHERE is_active IS NULL OR is_active != 0 ORDER BY id ASC'),
        querySqlite<any>('SELECT * FROM discounts WHERE is_active = 1 ORDER BY id DESC'),
      ]);
      const products = Array.isArray(rows)
        ? rows.map(mapDbProduct).sort((a, b) => (CANONICAL_ORDER[a.id] ?? 999) - (CANONICAL_ORDER[b.id] ?? 999))
        : DEFAULT_STOREFRONT_PRODUCTS;
      return {
        products,
        brand: DEFAULT_STOREFRONT_BRAND,
        promo: discRows.length > 0 ? normalizePromo(discRows) : null,
        hero: DEFAULT_STOREFRONT_HERO,
        freeShippingThreshold: DEFAULT_FREE_SHIPPING_THRESHOLD,
        shippingFee: STANDARD_SHIPPING_FEE,
      };
    }

    const supabase = createAdminClient();
    const [productsRes, brandRes, homeRes, couponsRes] = await Promise.all([
      supabase.from('products').select('*').eq('is_active', true).order('id', { ascending: true }),
      supabase
        .from('brand_config')
        .select('*')
        .eq('is_active', true)
        .order('id', { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase.from('homepage_config').select('*').order('id', { ascending: false }).limit(1).maybeSingle(),
      supabase.from('coupons').select('*').eq('is_active', 1).order('id', { ascending: false }),
    ]);

    const products = !productsRes.error && Array.isArray(productsRes.data)
      ? productsRes.data
          .map(mapDbProduct)
          .sort((a, b) => (CANONICAL_ORDER[a.id] ?? 999) - (CANONICAL_ORDER[b.id] ?? 999))
      : DEFAULT_STOREFRONT_PRODUCTS;

    const brandRow = !brandRes.error ? brandRes.data : null;
    const homeRow = !homeRes.error ? homeRes.data : null;

    const brandTime = brandRow?.updated_at ? new Date(brandRow.updated_at).getTime() : 0;
    const homeTime = homeRow?.updated_at ? new Date(homeRow.updated_at).getTime() : 0;
    const announcementText =
      (homeTime > brandTime ? homeRow?.promotional_banner_text : brandRow?.announcement_text) ||
      brandRow?.announcement_text ||
      homeRow?.promotional_banner_text ||
      DEFAULT_STOREFRONT_BRAND.announcementText;

    const brand: StorefrontBrand = {
      brandName: String(brandRow?.brand_name || DEFAULT_STOREFRONT_BRAND.brandName).trim(),
      tagline: String(brandRow?.brand_tagline || DEFAULT_STOREFRONT_BRAND.tagline).trim(),
      logoUrl: isSafeMediaUrl(brandRow?.logo_url) ? brandRow.logo_url : DEFAULT_STOREFRONT_BRAND.logoUrl,
      supportPhone: String(brandRow?.support_phone || DEFAULT_STOREFRONT_BRAND.supportPhone).trim(),
      supportEmail: String(brandRow?.support_email || DEFAULT_STOREFRONT_BRAND.supportEmail).trim(),
      supportAddress: String(brandRow?.support_address || DEFAULT_STOREFRONT_BRAND.supportAddress).trim(),
      announcementText: String(announcementText).trim(),
    };

    const promo = !couponsRes.error && Array.isArray(couponsRes.data)
      ? normalizePromo(couponsRes.data)
      : DEFAULT_STOREFRONT_PROMO;

    const rawHeadline = String(homeRow?.hero_headline || 'Little things.\nBigger happiness.');
    const headlineLines = rawHeadline
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);

    const hero: StorefrontHero = {
      headlineLines: headlineLines.length > 0 ? headlineLines : DEFAULT_STOREFRONT_HERO.headlineLines,
      subtitle: String(
        homeRow?.hero_subheadline || homeRow?.hero_badge_text || DEFAULT_STOREFRONT_HERO.subtitle
      ).trim(),
      primaryButtonText: String(
        homeRow?.hero_primary_button_text || DEFAULT_STOREFRONT_HERO.primaryButtonText
      ).trim(),
      primaryButtonLink: homeRow?.hero_primary_button_link
        ? normalizeStorefrontHref(String(homeRow.hero_primary_button_link), DEFAULT_STOREFRONT_HERO.primaryButtonLink)
        : DEFAULT_STOREFRONT_HERO.primaryButtonLink,
      secondaryButtonText: String(
        homeRow?.hero_secondary_button_text || DEFAULT_STOREFRONT_HERO.secondaryButtonText
      ).trim(),
      secondaryButtonLink: homeRow?.hero_secondary_button_link
        ? normalizeStorefrontHref(String(homeRow.hero_secondary_button_link), DEFAULT_STOREFRONT_HERO.secondaryButtonLink)
        : DEFAULT_STOREFRONT_HERO.secondaryButtonLink,
      imageUrl: isSafeMediaUrl(homeRow?.hero_image_url)
        ? homeRow.hero_image_url
        : DEFAULT_STOREFRONT_HERO.imageUrl,
    };

    const storedSiteImages = homeRow?.site_images_data
      ? typeof homeRow.site_images_data === 'string'
        ? (() => {
            try {
              return JSON.parse(homeRow.site_images_data);
            } catch {
              return null;
            }
          })()
        : homeRow.site_images_data
      : null;
    const rawThreshold = Number(storedSiteImages?.store_settings?.free_shipping_threshold);
    const freeShippingThreshold =
      Number.isFinite(rawThreshold) && rawThreshold > 0
        ? rawThreshold
        : DEFAULT_FREE_SHIPPING_THRESHOLD;

    return {
      products,
      brand,
      promo,
      hero,
      freeShippingThreshold,
      shippingFee: STANDARD_SHIPPING_FEE,
    };
  } catch (error) {
    console.error('Failed to load live storefront data:', error);
    return {
      products: DEFAULT_STOREFRONT_PRODUCTS,
      brand: DEFAULT_STOREFRONT_BRAND,
      promo: DEFAULT_STOREFRONT_PROMO,
      hero: DEFAULT_STOREFRONT_HERO,
      freeShippingThreshold: DEFAULT_FREE_SHIPPING_THRESHOLD,
      shippingFee: STANDARD_SHIPPING_FEE,
    };
  }
}
