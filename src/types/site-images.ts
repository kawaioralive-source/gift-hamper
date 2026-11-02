export interface SiteImagesConfig {
  header: {
    logo_url: string;
    logo_mobile_url: string;
    cart_icon_url: string;
    favicon_url: string;
    navigation_items: Array<{ href: string; label: string }>;
  };
  halloween_banner: {
    active: boolean;
    banner_text: string;
    banner_code: string;
    banner_discount: string;
    banner_image_url: string;
  };
  hero_slides: Array<{
    id: string;
    title: string;
    tag: string;
    price: number;
    original_price?: number;
    image_url: string;
    slug: string;
    description: string;
  }>;
  circular_products: {
    use_live_products: boolean;
    items: Array<{
      id: string;
      name: string;
      image_url: string;
      href: string;
      tag?: string;
    }>;
  };
  shop_by_mood: Array<{
    id: string;
    title: string;
    tagline: string;
    tag: string;
    image_url: string;
    href: string;
  }>;
  feature_banners: {
    custom_builder_image: string;
    brand_story_image: string;
    corporate_banner_image: string;
  };
  store_settings: {
    free_shipping_threshold: number;
  };
}

export function mergeSiteImagesConfig(
  base: SiteImagesConfig,
  value: unknown
): SiteImagesConfig {
  const incoming = value && typeof value === 'object'
    ? value as Partial<SiteImagesConfig>
    : {};
  const storedTheme = JSON.stringify(value ?? '');
  const containsLegacyHalloweenTheme = /spooky|witch|gothic|haunt|pumpkin|halloween\s+(special|limited|sale)/i.test(storedTheme);

  return {
    ...base,
    ...incoming,
    header: { ...base.header, ...incoming.header },
    halloween_banner: containsLegacyHalloweenTheme
      ? { ...base.halloween_banner, active: false }
      : { ...base.halloween_banner, ...incoming.halloween_banner },
    hero_slides: Array.isArray(incoming.hero_slides)
      ? incoming.hero_slides.map((slide) => ({ ...slide }))
      : base.hero_slides.map((slide) => ({ ...slide })),
    circular_products: {
      ...base.circular_products,
      ...incoming.circular_products,
      items: Array.isArray(incoming.circular_products?.items)
        ? incoming.circular_products.items.map((item) => ({ ...item }))
        : base.circular_products.items.map((item) => ({ ...item })),
    },
    shop_by_mood: Array.isArray(incoming.shop_by_mood)
      ? incoming.shop_by_mood.map((item) => ({ ...item }))
      : base.shop_by_mood.map((item) => ({ ...item })),
    feature_banners: { ...base.feature_banners, ...incoming.feature_banners },
    store_settings: { ...base.store_settings, ...incoming.store_settings },
  };
}

export const DEFAULT_SITE_IMAGES: SiteImagesConfig = {
  header: {
    logo_url: '/images/kawaiora-logo.png',
    logo_mobile_url: '/images/kawaiora-logo.png',
    cart_icon_url: '/images/cart-icon.png',
    favicon_url: '/favicon.ico',
    navigation_items: [
      { href: '/shop', label: 'All Hampers' },
      { href: '/occasions', label: 'Occasions' },
      { href: '/categories', label: 'Collections' },
      { href: '/corporate', label: 'Corporate Gifting' },
    ],
  },
  halloween_banner: {
    active: false,
    banner_text: '🪔 A SEASON OF LOVE & LIGHT ✨ | Spread Love, Share the Sparkle 💫',
    banner_code: '',
    banner_discount: '',
    banner_image_url: 'https://images.unsplash.com/photo-1549465220-1a8b9238cd48?auto=format&fit=crop&w=1200&q=80',
  },
  hero_slides: [
    {
      id: '1',
      title: '🪔 Festival of Lights Hamper',
      tag: '✨ Diwali Favourite',
      price: 14999,
      original_price: 17999,
      image_url: 'https://images.unsplash.com/photo-1549465220-1a8b9238cd48?auto=format&fit=crop&w=1000&q=80',
      slug: 'grand-royal-celebration',
      description: 'A joyful assortment of gourmet treats, thoughtful surprises, and keepsakes wrapped for the season.',
    },
    {
      id: '2',
      title: '✨ Love & Light Celebration Box',
      tag: '🎀 Thoughtfully Curated',
      price: 11950,
      original_price: 13500,
      image_url: 'https://images.unsplash.com/photo-1513201099705-a9746e1e201f?auto=format&fit=crop&w=1000&q=80',
      slug: 'artisanal-chocolate-wine',
      description: 'Delightful treats and little touches of luxury, finished with a festive ribbon.',
    },
    {
      id: '3',
      title: '🎁 Golden Glow Keepsake Hamper',
      tag: 'VIP Choice',
      price: 18900,
      original_price: 21000,
      image_url: 'https://images.unsplash.com/photo-1513885535751-8b9238bd48?auto=format&fit=crop&w=1000&q=80',
      slug: 'executive-corporate-crate',
      description: 'A polished gifting collection for colleagues, clients, and special celebrations.',
    },
    {
      id: '4',
      title: '🍬 Sweet Diwali Celebration Box',
      tag: '🪔 Season of Sparkle',
      price: 8499,
      original_price: 9999,
      image_url: 'https://images.unsplash.com/photo-1512909006721-3d6018887383?auto=format&fit=crop&w=1000&q=80',
      slug: 'sweet-birthday-basket',
      description: 'A delicious mix of sweets and gourmet favourites for sharing with the people you love.',
    },
  ],
  circular_products: {
    use_live_products: true,
    items: [
      {
        id: '1',
        name: 'Grand Royal',
        image_url: 'https://images.unsplash.com/photo-1549465220-1a8b9238cd48?auto=format&fit=crop&w=250&q=80',
        href: '/products/grand-royal-celebration',
        tag: '✨ LOVED',
      },
      {
        id: '2',
        name: 'Artisan Truffles',
        image_url: 'https://images.unsplash.com/photo-1513201099705-a9746e1e201f?auto=format&fit=crop&w=250&q=80',
        href: '/products/artisanal-chocolate-wine',
        tag: '🍫 LUXE',
      },
      {
        id: '3',
        name: 'Executive Crate',
        image_url: 'https://images.unsplash.com/photo-1513885535751-8b9238bd48?auto=format&fit=crop&w=250&q=80',
        href: '/products/executive-corporate-crate',
        tag: 'VIP',
      },
      {
        id: '4',
        name: 'Build a Box',
        image_url: 'https://images.unsplash.com/photo-1527529482837-4698179dc6ce?auto=format&fit=crop&w=250&q=80',
        href: '/customize/new',
        tag: '🪄 BUILD',
      },
      {
        id: '5',
        name: 'Zen Spa',
        image_url: 'https://images.unsplash.com/photo-1608256246200-53e635b5b65f?auto=format&fit=crop&w=250&q=80',
        href: '/products/zen-wellness-spa',
        tag: '🕯️ RELAX',
      },
      {
        id: '6',
        name: 'Sweet Birthday',
        image_url: 'https://images.unsplash.com/photo-1543589077-47d51b3d4671?auto=format&fit=crop&w=250&q=80',
        href: '/products/sweet-birthday-basket',
        tag: '🎉 TREAT',
      },
      {
        id: '7',
        name: 'Corporate Luxe',
        image_url: 'https://images.unsplash.com/photo-1507679799987-c73779587ccf?auto=format&fit=crop&w=250&q=80',
        href: '/corporate',
        tag: '💼 BULK',
      },
      {
        id: '8',
        name: 'Under ₹2,999',
        image_url: 'https://images.unsplash.com/photo-1548907040-4baa42d10919?auto=format&fit=crop&w=250&q=80',
        href: '/shop?max_price=2999',
        tag: '⚡ VALUE',
      },
    ],
  },
  shop_by_mood: [
    {
      id: 'festival-of-lights',
      title: '🪔 Festival of Lights',
      tagline: 'Delightful sweets and gourmet treats to share around the table',
      tag: 'Diwali Favourites',
      image_url: 'https://images.unsplash.com/photo-1549465220-1a8b9238cd48?auto=format&fit=crop&w=800&q=80',
      href: '/shop?category=Gourmet',
    },
    {
      id: 'love-and-sparkle',
      title: '✨ Love & Sparkle',
      tagline: 'Thoughtful surprises and little touches of luxury',
      tag: 'Made to Delight',
      image_url: 'https://images.unsplash.com/photo-1513201099705-a9746e1e201f?auto=format&fit=crop&w=800&q=80',
      href: '/occasions/anniversary',
    },
    {
      id: 'sweet-celebrations',
      title: '🍬 Sweet Celebrations',
      tagline: 'A joyful collection of confectionery, chocolate, and festive treats',
      tag: 'Share a Little Joy',
      image_url: 'https://images.unsplash.com/photo-1527529482837-4698179dc6ce?auto=format&fit=crop&w=800&q=80',
      href: '/occasions/birthday',
    },
    {
      id: 'golden-keepsakes',
      title: '🎁 Golden Keepsakes',
      tagline: 'Elegant gift boxes and custom touches for memorable moments',
      tag: 'A Touch of Luxury',
      image_url: 'https://images.unsplash.com/photo-1513885535751-8b9238bd48?auto=format&fit=crop&w=800&q=80',
      href: '/shop?category=Luxury',
    },
  ],
  feature_banners: {
    custom_builder_image: 'https://images.unsplash.com/photo-1513885535751-8b9238bd48?auto=format&fit=crop&w=1000&q=80',
    brand_story_image: 'https://images.unsplash.com/photo-1513201099705-a9746e1e201f?auto=format&fit=crop&w=1000&q=80',
    corporate_banner_image: 'https://images.unsplash.com/photo-1507679799987-c73779587ccf?auto=format&fit=crop&w=1000&q=80',
  },
  store_settings: {
    free_shipping_threshold: 1999,
  },
};
