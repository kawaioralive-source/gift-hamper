'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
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
  StorefrontProduct,
  StorefrontPromo,
  calculateOrderTotals,
  normalizeIndianPhone,
} from '@/lib/storefront-defaults';
import {
  STOREFRONT_INFO_VIEWS,
  normalizeStorefrontHref,
  parseStorefrontPathname,
  storefrontRouteToPath,
} from '@/lib/storefront-routes';
import './KawaioraStorefront.css';

type ProductId = string;

interface BagLine {
  parts: ProductId[];
  note: string;
  box: boolean;
  quantity: number;
}

interface AppliedPromoState {
  code: string;
  discountType: string;
  discountValue: number;
  minSpend: number;
}

interface CompletedPaymentSummary {
  orderId: string;
  orderNumber: string;
  paymentId: string;
  receiptId: string;
  method: string;
  paymentStatus: string;
  orderStatus: string;
  totalAmount: number;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  deliveryAddress: string;
  items: Array<{
    id: string;
    name: string;
    quantity: number;
    price: number;
    total_price: number;
    image?: string;
    custom_hamper?: {
      name?: string;
      message?: string;
      parts?: Array<{ name: string }>;
    } | null;
  }>;
}

interface AuthSessionUser {
  id: string;
  name: string;
  email: string;
  role: string;
}

const RAZORPAY_CHECKOUT_JS = 'https://checkout.razorpay.com/v1/checkout.js';
let razorpayLoaderPromise: Promise<void> | null = null;

function loadRazorpayCheckoutScript(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Checkout requires a browser environment.'));
  }
  if ((window as any).Razorpay) {
    return Promise.resolve();
  }
  if (razorpayLoaderPromise) {
    return razorpayLoaderPromise;
  }
  razorpayLoaderPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${RAZORPAY_CHECKOUT_JS}"]`
    );
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener(
        'error',
        () => {
          razorpayLoaderPromise = null;
          reject(new Error('Could not load Razorpay checkout script.'));
        },
        { once: true }
      );
      return;
    }
    const script = document.createElement('script');
    script.src = RAZORPAY_CHECKOUT_JS;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      razorpayLoaderPromise = null;
      reject(new Error('Could not load Razorpay checkout script.'));
    };
    document.head.appendChild(script);
  });
  return razorpayLoaderPromise;
}

const OCCASION_NAMES: OccasionName[] = ['Birthday', 'Anniversary', 'Wedding'];
const STORAGE_KEY = 'kawaiora-shop-v1';

interface LookItem {
  image: string;
  alt: string;
  objectPosition: string;
  productId?: ProductId;
}

const LOOKS: LookItem[] = [
  {
    image: '/images/storefront/look-01.jpg',
    alt: 'Camera charm on a burgundy bag',
    objectPosition: '50% 45%',
    productId: 'camera',
  },
  {
    image: '/images/storefront/look-02.jpg',
    alt: 'Daisy Necklace close-up',
    objectPosition: '55% 70%',
    productId: 'daisy',
  },
  {
    image: '/images/storefront/look-03.jpg',
    alt: 'Pink Crystal Tulip Bracelet close-up',
    objectPosition: '63% 48%',
    productId: 'tulip',
  },
  {
    image: '/images/storefront/look-04.jpg',
    alt: 'Black shell hair clip',
    objectPosition: '55% 38%',
  },
  {
    image: '/images/storefront/look-05.jpg',
    alt: 'Camera keychain in hand',
    objectPosition: '45% 42%',
    productId: 'camera',
  },
  {
    image: '/images/storefront/look-06.jpg',
    alt: 'Daisy Necklace styled with pink',
    objectPosition: '59% 75%',
    productId: 'daisy',
  },
  {
    image: '/images/storefront/look-07.jpg',
    alt: 'Camera charm on a black bag',
    objectPosition: '50% 40%',
    productId: 'camera',
  },
  {
    image: '/images/storefront/look-08.jpg',
    alt: 'Olive shell hair clip',
    objectPosition: '45% 37%',
  },
  {
    image: '/images/storefront/look-09.jpg',
    alt: 'Tulip Bracelet styled with pink',
    objectPosition: '45% 43%',
    productId: 'tulip',
  },
  {
    image: '/images/storefront/look-10.jpg',
    alt: 'Camera charm on a shoulder bag',
    objectPosition: '65% 55%',
    productId: 'camera',
  },
  {
    image: '/images/storefront/look-11.jpg',
    alt: 'Black shell clip close-up',
    objectPosition: '60% 40%',
  },
  {
    image: '/images/storefront/look-12.jpg',
    alt: 'Tulip Bracelet outdoors',
    objectPosition: '38% 44%',
    productId: 'tulip',
  },
];

function money(amount: number) {
  return '₹' + amount.toLocaleString('en-IN');
}

function priceLabel(product: StorefrontProduct) {
  return money(product.price) + (product.estimated ? ' estimated' : '');
}

function toWhatsappDigits(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length === 10) return `91${digits}`;
  return digits || '919893550915';
}

function AnnouncementGroup({
  hidden = false,
  announcementText,
  promo,
}: {
  hidden?: boolean;
  announcementText: string;
  promo: StorefrontPromo | null;
}) {
  return (
    <div aria-hidden={hidden || undefined} className="announcement-group">
      <span>{announcementText}</span>
      {promo ? (
        <span className="announcement-offer">
          <svg aria-hidden="true" viewBox="0 0 24 24">
            <path d="M3 3h8l10 10-8 8L3 11z" />
            <circle cx="7.5" cy="7.5" r="1" />
          </svg>
          {promo.offerLabel} with <b>{promo.code}</b>
        </span>
      ) : null}
      <span aria-hidden="true">{announcementText}</span>
      {promo ? (
        <span aria-hidden="true" className="announcement-offer">
          <svg aria-hidden="true" viewBox="0 0 24 24">
            <path d="M3 3h8l10 10-8 8L3 11z" />
            <circle cx="7.5" cy="7.5" r="1" />
          </svg>
          {promo.offerLabel} with <b>{promo.code}</b>
        </span>
      ) : null}
    </div>
  );
}

function buildInfoContent(brand: StorefrontBrand, waDigits: string): Record<
  string,
  {
    title: string;
    paragraphs: string[];
    primaryCta?: { label: string; href: string; external?: boolean };
  }
> {
  return {
    delivery: {
      title: 'Delivery & shipping',
      paragraphs: [
        `Most hampers dispatch within 24–48 hours from ${brand.supportAddress}. Standard pan-India courier delivery typically arrives within 3–6 working days depending on your destination.`,
        `${brand.brandName} confirms stock, luxury ribbon packaging, delivery availability, and exact courier charges before you complete payment.`,
      ],
      primaryCta: { label: 'Build a gift box', href: '/builder' },
    },
    about: {
      title: `About ${brand.brandName}`,
      paragraphs: [
        `${brand.tagline} ${brand.brandName} crafts thoughtful gift hampers, keepsake jewellery boxes, and custom gifting suites designed to arrive ready to gift.`,
        `Every hamper is packed in-house in ${brand.supportAddress} with signature wine-and-ivory presentation and optional handwritten gift notes.`,
      ],
      primaryCta: { label: 'Shop gifts', href: '/shop' },
    },
    returns: {
      title: 'Returns & refunds',
      paragraphs: [
        `If an item arrives damaged or incorrect, share an unboxing photo with ${brand.brandName} on WhatsApp or email within 48 hours of delivery for a prompt replacement or refund.`,
        'Personalised gift notes and custom-curated hamper combinations are prepared to order and reviewed with you prior to dispatch.',
      ],
      primaryCta: {
        label: 'Contact support on WhatsApp',
        href: `https://wa.me/${waDigits}?text=${encodeURIComponent(`Hello ${brand.brandName}, I need help with a return or refund.`)}`,
        external: true,
      },
    },
    privacy: {
      title: 'Privacy policy',
      paragraphs: [
        `${brand.brandName} collects only the contact, recipient, and delivery details required to prepare and deliver your gift hamper or process your inquiry.`,
        'Your bag and wishlist stay saved on your device locally until you choose to send a request or sign in. We never sell customer data to third parties.',
      ],
      primaryCta: { label: 'Back to store', href: '/' },
    },
    terms: {
      title: 'Terms of service',
      paragraphs: [
        'Product prices listed are inclusive of curated presentation unless custom corporate quantities or express couriers are requested.',
        'All custom box orders and estimated keepsake prices are confirmed with exact stock availability and shipping fees before payment.',
      ],
      primaryCta: { label: 'Shop gifts', href: '/shop' },
    },
    corporate: {
      title: 'Corporate & bulk gifting',
      paragraphs: [
        `Planning client welcome kits, festive employee hampers, or wedding favour boxes? ${brand.brandName} handles custom branding, curated inserts, and multi-address dispatch across India.`,
        'Share your quantity, budget per box, and target delivery date on WhatsApp for a tailored proposal.',
      ],
      primaryCta: {
        label: 'Request bulk quote on WhatsApp',
        href: `https://wa.me/${waDigits}?text=${encodeURIComponent(`Hello ${brand.brandName}, I would like a quote for corporate / bulk gifting.`)}`,
        external: true,
      },
    },
    track: {
      title: 'Track an order',
      paragraphs: [
        `Enter your ${brand.brandName} order ID or registered phone number to check live courier status directly on WhatsApp.`,
      ],
    },
    contact: {
      title: `Contact ${brand.brandName}`,
      paragraphs: [
        `Have a question about jewellery care, gift combinations, custom notes, or delivery timelines? Reach ${brand.brandName} directly:`,
        `Phone & WhatsApp: ${brand.supportPhone} · Email: ${brand.supportEmail} · ${brand.supportAddress}.`,
      ],
      primaryCta: {
        label: 'Message on WhatsApp',
        href: `https://wa.me/${waDigits}`,
        external: true,
      },
    },
  };
}

function toAbsoluteAssetUrl(urlOrPath: string): string | undefined {
  const raw = String(urlOrPath || '').trim();
  if (!raw) return undefined;
  if (raw.startsWith('http://') || raw.startsWith('https://')) return raw;
  if (typeof window !== 'undefined') {
    try {
      return new URL(raw, window.location.origin).href;
    } catch {
      return undefined;
    }
  }
  return undefined;
}

export function KawaioraStorefront({
  initialData,
  initialRoute,
}: {
  initialData?: LiveStorefrontData;
  initialRoute?: { view: string; id: string; scrollTarget?: string };
}) {
  const products = initialData ? initialData.products : DEFAULT_STOREFRONT_PRODUCTS;
  const brand = initialData?.brand ?? DEFAULT_STOREFRONT_BRAND;
  const promo = initialData !== undefined ? initialData.promo : DEFAULT_STOREFRONT_PROMO;
  const hero = initialData?.hero ?? DEFAULT_STOREFRONT_HERO;
  const freeShippingThreshold =
    initialData?.freeShippingThreshold ?? DEFAULT_FREE_SHIPPING_THRESHOLD;
  const shippingFee = initialData?.shippingFee ?? STANDARD_SHIPPING_FEE;

  const waDigits = useMemo(() => toWhatsappDigits(brand.supportPhone), [brand.supportPhone]);
  const infoContent = useMemo(() => buildInfoContent(brand, waDigits), [brand, waDigits]);
  const productMap = useMemo(
    () => new Map<ProductId, StorefrontProduct>(products.map((p) => [p.id, p])),
    [products]
  );

  const validParts = useCallback(
    (parts: unknown): parts is ProductId[] =>
      Array.isArray(parts) &&
      parts.length > 0 &&
      parts.length <= Math.max(products.length, 20) &&
      parts.every((id): id is ProductId => {
        if (typeof id !== 'string') return false;
        const p = productMap.get(id);
        return Boolean(p && p.stock > 0);
      }) &&
      new Set(parts).size === parts.length,
    [productMap, products.length]
  );

  const validLine = useCallback(
    (line: unknown): line is BagLine => {
      if (!line || typeof line !== 'object') return false;
      const candidate = line as Record<string, unknown>;
      return (
        validParts(candidate.parts) &&
        typeof candidate.note === 'string' &&
        candidate.note.length <= 200 &&
        typeof candidate.box === 'boolean' &&
        typeof candidate.quantity === 'number' &&
        Number.isInteger(candidate.quantity) &&
        candidate.quantity > 0 &&
        candidate.quantity <= 99
      );
    },
    [validParts]
  );

  const lineUnit = useCallback(
    (parts: ProductId[]) => parts.reduce((sum, id) => sum + (productMap.get(id)?.price || 0), 0),
    [productMap]
  );

  const lineName = useCallback(
    (line: Pick<BagLine, 'parts' | 'box'>) =>
      (line.box ? 'Custom box · ' : '') + line.parts.map((id) => productMap.get(id)?.name || '').join(' + '),
    [productMap]
  );

  const buildOrderMessage = useCallback(
    (lines: BagLine[]) => {
      const total = lines.reduce((sum, line) => sum + lineUnit(line.parts) * line.quantity, 0);
      const hasEstimated = lines.some((line) => line.parts.some((id) => productMap.get(id)?.estimated));
      const rows = [
        `Hello ${brand.brandName}! Please confirm this order request:`,
        ...lines.map(
          (line) =>
            `${line.quantity} × ${lineName(line)} — ${money(line.quantity * lineUnit(line.parts))}${
              line.note ? `\nGift note: ${line.note}` : ''
            }`
        ),
        `Gift subtotal${hasEstimated ? ' (includes estimated prices)' : ''}: ${money(total)}`,
      ];
      if (promo) {
        rows.push(`Promo code to verify: ${promo.code} (${promo.offerLabel})`);
      }
      rows.push('Please confirm availability, delivery and the final price.');
      return rows.join('\n');
    },
    [brand.brandName, lineName, lineUnit, productMap, promo]
  );
  const [bag, setBag] = useState<BagLine[]>([]);
  const [wishes, setWishes] = useState<ProductId[]>([]);
  const [hydrated, setHydrated] = useState(false);

  const [headerQuery, setHeaderQuery] = useState('');
  const [updatesEmail, setUpdatesEmail] = useState('');
  const [giftFeedback, setGiftFeedback] = useState('');

  // Store panel dialog state (path-driven URL routing)
  const [storeRoute, setStoreRoute] = useState<{ view: string; id: string }>(() =>
    initialRoute ? { view: initialRoute.view, id: initialRoute.id } : { view: '', id: '' }
  );
  const pendingOrderRef = useRef<{ fingerprint: string; order: any } | null>(null);
  const [panelQuery, setPanelQuery] = useState('');
  const [panelFeedback, setPanelFeedback] = useState('');
  const [builderParts, setBuilderParts] = useState<ProductId[]>([]);
  const [builderNote, setBuilderNote] = useState('');
  const [builderStatus, setBuilderStatus] = useState('');
  const [deliveryPin, setDeliveryPin] = useState('');
  const [deliveryCheckStatus, setDeliveryCheckStatus] = useState('');
  const [deliveryChecking, setDeliveryChecking] = useState(false);
  const [trackOrderId, setTrackOrderId] = useState('');

  // In-cart checkout & Razorpay state
  const [checkoutName, setCheckoutName] = useState('');
  const [checkoutPhone, setCheckoutPhone] = useState('');
  const [checkoutEmail, setCheckoutEmail] = useState('');
  const [checkoutAddress, setCheckoutAddress] = useState('');
  const [checkoutCity, setCheckoutCity] = useState('');
  const [checkoutPin, setCheckoutPin] = useState('');
  const [checkoutGiftNote, setCheckoutGiftNote] = useState('');
  const [promoCodeInput, setPromoCodeInput] = useState('');
  const [appliedPromo, setAppliedPromo] = useState<AppliedPromoState | null>(null);
  const [promoFeedback, setPromoFeedback] = useState('');
  const [applyingPromo, setApplyingPromo] = useState(false);
  const [checkoutError, setCheckoutError] = useState('');
  const [checkoutStatus, setCheckoutStatus] = useState('');
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [completedPayment, setCompletedPayment] = useState<CompletedPaymentSummary | null>(null);
  const completedPaymentRef = useRef<CompletedPaymentSummary | null>(null);

  // Lookbook carousel buttons
  const [prevDisabled, setPrevDisabled] = useState(true);
  const [nextDisabled, setNextDisabled] = useState(false);

  // Authenticated user check for account popup
  const [authUser, setAuthUser] = useState<AuthSessionUser | null>(null);

  const occasionMenuRef = useRef<HTMLDetailsElement>(null);
  const storePanelRef = useRef<HTMLDialogElement>(null);
  const panelTitleRef = useRef<HTMLHeadingElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const accountPopupRef = useRef<HTMLDialogElement>(null);
  const openAccountRef = useRef<HTMLButtonElement>(null);
  const looksTrackRef = useRef<HTMLDivElement>(null);
  const pendingSearchRef = useRef<string | null>(null);

  const wishSet = useMemo(() => new Set<ProductId>(wishes), [wishes]);
  const bagCount = useMemo(() => bag.reduce((n, line) => n + line.quantity, 0), [bag]);
  const wishlistCount = wishes.length;

  const persistState = useCallback((nextBag: BagLine[], nextWishes: ProductId[]) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ bag: nextBag, wishes: nextWishes }));
    } catch {
      // Ignore storage errors
    }
  }, []);

  const applyRouteState = useCallback(
    (view: string, id: string, scrollTarget?: string) => {
      if (occasionMenuRef.current) occasionMenuRef.current.open = false;

      const isPanelView =
        view === 'shop' ||
        view === 'occasion' ||
        (view === 'product' && productMap.has(id as ProductId)) ||
        view === 'wishlist' ||
        view === 'search' ||
        view === 'builder' ||
        view === 'bag' ||
        view === 'review' ||
        (view === 'payment-success' && Boolean(completedPaymentRef.current)) ||
        STOREFRONT_INFO_VIEWS.has(view) ||
        (view === 'buy' &&
          productMap.has(id as ProductId) &&
          (productMap.get(id as ProductId)?.stock ?? 0) > 0);

      if (!isPanelView) {
        setStoreRoute({ view: '', id: '' });
        if (storePanelRef.current?.open) {
          storePanelRef.current.close();
        }
        if (scrollTarget) {
          requestAnimationFrame(() => {
            document.getElementById(scrollTarget)?.scrollIntoView({ behavior: 'smooth' });
          });
        }
        return;
      }

      setPanelFeedback('');
      if (view === 'search') {
        if (pendingSearchRef.current !== null) {
          setPanelQuery(pendingSearchRef.current);
          pendingSearchRef.current = null;
        } else {
          setPanelQuery('');
        }
      }
      if (view === 'builder') {
        setBuilderParts([]);
        setBuilderNote('');
        setBuilderStatus('');
      }

      setStoreRoute({ view, id });

      requestAnimationFrame(() => {
        const dialog = storePanelRef.current;
        if (!dialog) return;
        if (!dialog.open) {
          dialog.showModal();
        }
        dialog.scrollTop = 0;
        if (view === 'search') {
          searchInputRef.current?.focus();
        } else {
          panelTitleRef.current?.focus();
        }
      });
    },
    [productMap]
  );

  const syncFromLocation = useCallback(() => {
    if (typeof window === 'undefined') return;

    // Normalize any legacy #hash URL (e.g. from bookmarks or old links) to a clean path
    const rawHash = window.location.hash;
    if (rawHash && rawHash.length > 1) {
      const legacyTarget = normalizeStorefrontHref(rawHash, '');
      if (legacyTarget && legacyTarget.startsWith('/')) {
        window.history.replaceState(null, '', legacyTarget);
      }
    }

    const parsed = parseStorefrontPathname(window.location.pathname, products);
    if (!parsed) {
      applyRouteState('', '');
      return;
    }
    if (parsed.canonicalPath !== window.location.pathname) {
      window.history.replaceState(null, '', parsed.canonicalPath);
    }
    applyRouteState(parsed.view, parsed.id, parsed.scrollTarget);
  }, [applyRouteState, products]);

  const navigateTo = useCallback(
    (rawTarget: string, replace = false) => {
      const normalized = normalizeStorefrontHref(rawTarget);
      if (
        normalized.startsWith('http://') ||
        normalized.startsWith('https://') ||
        normalized.startsWith('mailto:') ||
        normalized.startsWith('tel:')
      ) {
        window.location.href = normalized;
        return;
      }
      if (accountPopupRef.current?.open) {
        accountPopupRef.current.close();
      }
      if (typeof window !== 'undefined') {
        if (normalized === '/' && window.location.pathname === '/' && !storePanelRef.current?.open) {
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
        if (window.location.pathname !== normalized || window.location.hash) {
          window.history[replace ? 'replaceState' : 'pushState'](null, '', normalized);
        }
      }
      syncFromLocation();
    },
    [syncFromLocation]
  );

  // Load saved bag/wishlist, auth state, and current path route on mount
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed?.bag)) {
          setBag(parsed.bag.filter(validLine));
        }
        if (Array.isArray(parsed?.wishes)) {
          setWishes(
            Array.from(
              new Set(
                parsed.wishes.filter(
                  (id: unknown): id is ProductId =>
                    typeof id === 'string' && productMap.has(id as ProductId)
                )
              )
            )
          );
        }
      }
    } catch {
      // Ignore invalid localStorage
    }
    setHydrated(true);
    syncFromLocation();

    if (typeof document !== 'undefined' && document.cookie.includes('auth_user=')) {
      fetch('/api/auth/me')
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data?.success && data?.user) {
            setAuthUser(data.user);
            setCheckoutName((prev) => prev || data.user.name || '');
            setCheckoutEmail((prev) => prev || data.user.email || '');
          }
        })
        .catch(() => {});
    }
  }, [productMap, syncFromLocation, validLine]);

  useEffect(() => {
    const onPopOrHash = () => syncFromLocation();
    window.addEventListener('popstate', onPopOrHash);
    window.addEventListener('hashchange', onPopOrHash);
    return () => {
      window.removeEventListener('popstate', onPopOrHash);
      window.removeEventListener('hashchange', onPopOrHash);
    };
  }, [syncFromLocation]);

  // Close Shop <details> menu on outside click or Escape
  useEffect(() => {
    const handleDocClick = (e: MouseEvent) => {
      const menu = occasionMenuRef.current;
      if (menu && !menu.contains(e.target as Node)) {
        menu.open = false;
      }
    };
    const handleDocKey = (e: KeyboardEvent) => {
      const menu = occasionMenuRef.current;
      if (e.key === 'Escape' && menu?.open) {
        menu.open = false;
        menu.querySelector('summary')?.focus();
      }
    };
    document.addEventListener('click', handleDocClick);
    document.addEventListener('keydown', handleDocKey);
    return () => {
      document.removeEventListener('click', handleDocClick);
      document.removeEventListener('keydown', handleDocKey);
    };
  }, []);

  // Dialog native cancel/close handlers
  const goHome = useCallback(() => {
    navigateTo('/');
  }, [navigateTo]);

  const handleStorefrontClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
        return;
      }
      const anchor = (e.target as HTMLElement | null)?.closest('a');
      if (!anchor) return;
      if (anchor.getAttribute('target') === '_blank' || anchor.hasAttribute('download')) return;
      const href = anchor.getAttribute('href') || '';
      if (!href || href.startsWith('http://') || href.startsWith('https://') || href.startsWith('mailto:') || href.startsWith('tel:')) {
        return;
      }
      if (href.startsWith('/admin') || href.startsWith('/login') || href.startsWith('/register')) {
        return;
      }
      const normalized = normalizeStorefrontHref(href, '');
      if (!normalized) return;
      if (normalized === '/' || parseStorefrontPathname(normalized, products)) {
        e.preventDefault();
        navigateTo(normalized);
      }
    },
    [navigateTo, products]
  );

  useEffect(() => {
    const panel = storePanelRef.current;
    if (!panel) return;
    const onCancel = (e: Event) => {
      e.preventDefault();
      goHome();
    };
    panel.addEventListener('cancel', onCancel);
    return () => panel.removeEventListener('cancel', onCancel);
  }, [goHome]);

  useEffect(() => {
    const popup = accountPopupRef.current;
    if (!popup) return;
    const onClose = () => {
      openAccountRef.current?.focus();
    };
    popup.addEventListener('close', onClose);
    return () => popup.removeEventListener('close', onClose);
  }, []);

  // Lookbook scroll controls sync
  const updateLookControls = useCallback(() => {
    const track = looksTrackRef.current;
    if (!track) return;
    setPrevDisabled(track.scrollLeft <= 1);
    setNextDisabled(track.scrollLeft + track.clientWidth >= track.scrollWidth - 1);
  }, []);

  useEffect(() => {
    updateLookControls();
    window.addEventListener('resize', updateLookControls);
    return () => window.removeEventListener('resize', updateLookControls);
  }, [updateLookControls]);

  const scrollLooks = (direction: number) => {
    const track = looksTrackRef.current;
    if (!track || track.children.length < 2) return;
    const first = track.children[0] as HTMLElement;
    const second = track.children[1] as HTMLElement;
    const distance = second.offsetLeft - first.offsetLeft;
    const behavior: ScrollBehavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      ? 'instant'
      : 'smooth';
    track.scrollBy({ left: direction * distance, behavior });
  };

  // Cart & wishlist mutators
  const toggleWish = useCallback(
    (id: ProductId) => {
      const next = wishSet.has(id)
        ? wishes.filter((w) => w !== id)
        : [...wishes, id];
      setWishes(next);
      persistState(bag, next);
      return !wishSet.has(id);
    },
    [bag, persistState, wishSet, wishes]
  );

  const addLine = useCallback(
    (parts: ProductId[], note = '', box = false): number => {
      const key = parts.join();
      let resultingQty = 1;
      const existing = bag.find(
        (line) => line.box === box && line.note === note && line.parts.join() === key
      );
      let nextBag: BagLine[];
      if (existing) {
        resultingQty = Math.min(99, existing.quantity + 1);
        nextBag = bag.map((line) =>
          line === existing ? { ...line, quantity: resultingQty } : line
        );
      } else {
        nextBag = [...bag, { parts, note, box, quantity: 1 }];
      }
      setBag(nextBag);
      pendingOrderRef.current = null;
      persistState(nextBag, wishes);
      return resultingQty;
    },
    [bag, persistState, wishes]
  );

  const changeLineQty = (index: number, delta: number) => {
    const target = bag[index];
    if (!target) return;
    const nextQty = Math.min(99, target.quantity + delta);
    const nextBag =
      nextQty <= 0
        ? bag.filter((_, i) => i !== index)
        : bag.map((line, i) => (i === index ? { ...line, quantity: nextQty } : line));
    setBag(nextBag);
    pendingOrderRef.current = null;
    persistState(nextBag, wishes);
  };

  const removeBagLine = (index: number) => {
    if (!bag[index]) return;
    const nextBag = bag.filter((_, i) => i !== index);
    setBag(nextBag);
    pendingOrderRef.current = null;
    persistState(nextBag, wishes);
  };

  const handleHeaderSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    pendingSearchRef.current = headerQuery.trim();
    navigateTo('/search');
  };

  const handleUpdatesSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const email = updatesEmail.trim();
    const body = `Please sign me up for ${brand.brandName} gifting updates at ${email}.`;
    window.location.href =
      `mailto:${brand.supportEmail}?subject=Gifting%20updates&body=` + encodeURIComponent(body);
  };

  const handleDialogBackdropClick = (
    e: React.MouseEvent<HTMLDialogElement>,
    onDismiss: () => void
  ) => {
    const dialog = e.currentTarget;
    if (e.target !== dialog) return;
    const b = dialog.getBoundingClientRect();
    if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) {
      onDismiss();
    }
  };

  const handleBuilderSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!validParts(builderParts)) {
      setBuilderStatus('Choose at least one gift.');
      return;
    }
    addLine(builderParts, builderNote.trim().slice(0, 200), true);
    navigateTo('/bag');
  };

  const handleSignOut = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setAuthUser(null);
    accountPopupRef.current?.close();
    window.dispatchEvent(new Event('auth-change'));
  };

  const handleDeliveryPinCheck = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanPin = deliveryPin.trim();
    if (!/^[1-9][0-9]{5}$/.test(cleanPin)) {
      setDeliveryCheckStatus('Enter a valid 6-digit Indian PIN code.');
      return;
    }
    setDeliveryChecking(true);
    setDeliveryCheckStatus('');
    try {
      const res = await fetch(`/api/delivery/check?pincode=${encodeURIComponent(cleanPin)}`);
      const data = await res.json();
      if (data?.serviceable) {
        const place = [data.city, data.state].filter(Boolean).join(', ');
        const eta = data.estimated_days ? ` · Est. ${data.estimated_days} working days` : '';
        setDeliveryCheckStatus(`Delivery available to ${place || cleanPin}${eta}.`);
      } else {
        setDeliveryCheckStatus(data?.message || 'Confirm delivery availability for this PIN on WhatsApp.');
      }
    } catch {
      setDeliveryCheckStatus('Unable to check PIN right now. Please confirm on WhatsApp.');
    } finally {
      setDeliveryChecking(false);
    }
  };

  const computeCheckoutPricing = useCallback(
    (lines: BagLine[]) => {
      const subtotal = lines.reduce((sum, line) => sum + lineUnit(line.parts) * line.quantity, 0);
      let discountAmount = 0;
      if (appliedPromo && subtotal >= appliedPromo.minSpend) {
        discountAmount =
          appliedPromo.discountType === 'percentage'
            ? Math.round(subtotal * (appliedPromo.discountValue / 100))
            : Math.round(appliedPromo.discountValue);
      }
      return calculateOrderTotals({
        subtotal,
        discountAmount,
        freeShippingThreshold,
        standardShippingFee: shippingFee,
      });
    },
    [appliedPromo, freeShippingThreshold, lineUnit, shippingFee]
  );

  const handleApplyPromoCode = async (subtotal: number) => {
    const code = promoCodeInput.trim().toUpperCase();
    if (!code) {
      setAppliedPromo(null);
      setPromoFeedback('');
      return;
    }
    setApplyingPromo(true);
    setPromoFeedback('');
    try {
      const res = await fetch(`/api/discounts?code=${encodeURIComponent(code)}`);
      const data = await res.json();
      if (!res.ok || !data?.valid || !data?.data) {
        setAppliedPromo(null);
        setPromoFeedback(data?.error || 'Promo code is invalid or expired.');
        return;
      }
      const d = data.data;
      const minSpend = Number(d.min_spend || 0);
      if (subtotal < minSpend) {
        setAppliedPromo(null);
        setPromoFeedback(`Minimum order of ${money(minSpend)} required for ${d.code}.`);
        return;
      }
      setAppliedPromo({
        code: String(d.code || code).toUpperCase(),
        discountType: String(d.discount_type || 'percentage'),
        discountValue: Number(d.discount_value ?? d.percentage ?? 0),
        minSpend,
      });
      setPromoCodeInput(String(d.code || code).toUpperCase());
      setPromoFeedback(`Code ${String(d.code || code).toUpperCase()} applied.`);
    } catch {
      setPromoFeedback('Could not check promo code right now.');
    } finally {
      setApplyingPromo(false);
    }
  };

  const handleRazorpayCheckout = async (
    e: React.FormEvent,
    lines: BagLine[],
    isDirectBuy: boolean
  ) => {
    e.preventDefault();
    if (checkoutBusy || lines.length === 0) return;

    const cleanName = checkoutName.trim();
    const phoneCheck = normalizeIndianPhone(checkoutPhone);
    const cleanPhone = phoneCheck.digits;
    const cleanEmail = checkoutEmail.trim();
    const cleanAddr = checkoutAddress.trim();
    const cleanCity = checkoutCity.trim();
    const cleanPin = checkoutPin.trim();
    const cleanNote = checkoutGiftNote.trim();

    if (cleanName.length < 2) {
      setCheckoutError('Please enter your full name.');
      return;
    }
    if (!phoneCheck.valid) {
      setCheckoutError('Please enter a valid 10-digit mobile number.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setCheckoutError('Please enter a valid email address.');
      return;
    }
    if (cleanAddr.length < 5) {
      setCheckoutError('Please enter your complete delivery street address.');
      return;
    }
    if (cleanPin && !/^[1-9][0-9]{5}$/.test(cleanPin)) {
      setCheckoutError('Please enter a valid 6-digit PIN code.');
      return;
    }

    setCheckoutError('');
    setCheckoutStatus('Creating your order...');
    setCheckoutBusy(true);

    try {
      const apiItems = lines.map((line) => {
        if (line.box || line.parts.length > 1) {
          return {
            name: lineName(line),
            quantity: line.quantity,
            custom_hamper: {
              name: lineName(line),
              message: line.note,
              parts: line.parts.map((id) => {
                const p = productMap.get(id)!;
                return {
                  product_id: p.dbId ?? p.id,
                  slug: p.slug,
                  name: p.name,
                  quantity: 1,
                };
              }),
            },
          };
        }
        const p = productMap.get(line.parts[0])!;
        return {
          product_id: p.dbId ?? p.id,
          slug: p.slug,
          name: p.name,
          quantity: line.quantity,
        };
      });

      const idempotencyKey =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `kaw_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

      const inlineNotes = lines
        .map((l) => l.note)
        .filter(Boolean)
        .join(' | ');
      const mergedGiftMessage = [cleanNote, inlineNotes].filter(Boolean).join(' · ');
      const activePromoCode =
        appliedPromo && computeCheckoutPricing(lines).subtotal >= appliedPromo.minSpend
          ? appliedPromo.code
          : '';

      const fingerprint = JSON.stringify({
        items: apiItems,
        cleanName,
        cleanPhone,
        cleanEmail,
        cleanAddr,
        cleanCity,
        cleanPin,
        mergedGiftMessage,
        activePromoCode,
      });

      let savedOrder =
        pendingOrderRef.current?.fingerprint === fingerprint ? pendingOrderRef.current.order : null;

      if (!savedOrder) {
        const orderRes = await fetch('/api/orders', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            'Idempotency-Key': idempotencyKey,
          },
          body: JSON.stringify({
            customer_name: cleanName,
            customer_email: cleanEmail,
            customer_phone: cleanPhone,
            recipient_name: cleanName,
            recipient_phone: cleanPhone,
            recipient_address: {
              address_line_1: cleanAddr,
              city: cleanCity,
              postal_code: cleanPin,
              country: 'India',
            },
            gift_message: mergedGiftMessage,
            promo_code: activePromoCode,
            payment_method: 'razorpay',
            items: apiItems,
          }),
        });
        const orderJson = await orderRes.json();
        if (!orderRes.ok || !orderJson?.success || !orderJson?.data) {
          throw new Error(orderJson?.error || 'Could not create your order. Please check your details.');
        }
        savedOrder = orderJson.data;
        pendingOrderRef.current = { fingerprint, order: savedOrder };
      }

      setCheckoutStatus('Opening Razorpay payment...');

      const rzpOrderRes = await fetch('/api/payments/razorpay/create-order', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId: savedOrder.id,
          amount: Math.round(Number(savedOrder.total_amount) * 100),
          currency: 'INR',
        }),
      });
      const rzpOrderJson = await rzpOrderRes.json();
      if (!rzpOrderRes.ok || !rzpOrderJson?.success || !rzpOrderJson?.data?.order_id) {
        throw new Error(rzpOrderJson?.error || 'Could not start Razorpay checkout.');
      }

      await loadRazorpayCheckoutScript();
      const RazorpayCtor = (window as any).Razorpay;
      if (!RazorpayCtor) {
        throw new Error('Razorpay payment gateway failed to initialize.');
      }

      const {
        order_id: razorpayOrderId,
        amount,
        currency,
        key_id: keyId,
        order_number: orderNumber,
      } = rzpOrderJson.data;

      const displayAddress = [cleanAddr, cleanCity, cleanPin].filter(Boolean).join(', ');

      // Close top-layer native <dialog> before launching Razorpay overlay so Razorpay iframe is always on top
      storePanelRef.current?.close();

      const rzp = new RazorpayCtor({
        key: keyId,
        amount,
        currency: currency || 'INR',
        name: brand.brandName,
        description: `Order #${orderNumber}`,
        image: toAbsoluteAssetUrl(brand.logoUrl),
        order_id: razorpayOrderId,
        prefill: {
          name: cleanName,
          email: cleanEmail,
          contact: phoneCheck.e164,
        },
        retry: {
          enabled: true,
          max_count: 3,
        },
        theme: { color: '#72051b' },
        modal: {
          ondismiss: () => {
            setCheckoutBusy(false);
            setCheckoutStatus('');
            setCheckoutError('Payment window was closed before finishing. Your bag is saved — click Pay to retry.');
            if (storePanelRef.current && !storePanelRef.current.open) {
              storePanelRef.current.showModal();
            }
          },
        },
        handler: async (rzpResponse: {
          razorpay_payment_id: string;
          razorpay_order_id: string;
          razorpay_signature: string;
        }) => {
          setCheckoutStatus('Verifying your payment...');
          if (storePanelRef.current && !storePanelRef.current.open) {
            storePanelRef.current.showModal();
          }
          try {
            const verifyRes = await fetch('/api/payments/razorpay/verify', {
              method: 'POST',
              credentials: 'same-origin',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                order_id: savedOrder.id,
                razorpay_payment_id: rzpResponse.razorpay_payment_id,
                razorpay_order_id: rzpResponse.razorpay_order_id,
                razorpay_signature: rzpResponse.razorpay_signature,
              }),
            });
            const verifyJson = await verifyRes.json();
            if (!verifyRes.ok || !verifyJson?.success || !verifyJson?.data) {
              throw new Error(verifyJson?.error || 'Payment verification failed.');
            }

            const summary: CompletedPaymentSummary = {
              orderId: String(verifyJson.data.order_id || savedOrder.id),
              orderNumber: String(verifyJson.data.order_number || orderNumber),
              paymentId: String(verifyJson.data.payment_id || rzpResponse.razorpay_payment_id),
              receiptId: String(
                verifyJson.data.receipt?.receipt_id ||
                  `REC-${String(rzpResponse.razorpay_payment_id).slice(-8).toUpperCase()}`
              ),
              method: String(verifyJson.data.receipt?.method || 'Razorpay'),
              paymentStatus: 'paid',
              orderStatus: 'confirmed',
              totalAmount: Number(verifyJson.data.receipt?.amount ?? savedOrder.total_amount ?? 0),
              customerName: cleanName,
              customerEmail: cleanEmail,
              customerPhone: cleanPhone,
              deliveryAddress: displayAddress,
              items: Array.isArray(verifyJson.data.items)
                ? verifyJson.data.items
                : savedOrder.items || [],
            };

            completedPaymentRef.current = summary;
            pendingOrderRef.current = null;
            setCompletedPayment(summary);
            if (!isDirectBuy) {
              setBag([]);
              persistState([], wishes);
            }
            setAppliedPromo(null);
            setPromoCodeInput('');
            setPromoFeedback('');
            setCheckoutStatus('');
            setCheckoutError('');
            setCheckoutBusy(false);
            navigateTo('/payment-success');
          } catch (verifyErr) {
            setCheckoutBusy(false);
            setCheckoutStatus('');
            setCheckoutError(
              verifyErr instanceof Error
                ? verifyErr.message
                : 'Payment was deducted, but verification hit an error. Contact support with your Payment ID.'
            );
          }
        },
      });

      rzp.on('payment.failed', (failRes: any) => {
        const desc = failRes?.error?.description || 'Payment did not complete. Please try again.';
        const code = failRes?.error?.code || '';
        const reason = failRes?.error?.reason || '';
        const failedPaymentId = failRes?.error?.metadata?.payment_id || '';
        const failedOrderId = failRes?.error?.metadata?.order_id || razorpayOrderId;

        fetch('/api/payments/razorpay/failed', {
          method: 'POST',
          credentials: 'same-origin',
          keepalive: true,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            order_id: savedOrder.id,
            razorpay_payment_id: failedPaymentId,
            razorpay_order_id: failedOrderId,
            error_code: code,
            error_description: desc,
            error_reason: reason,
          }),
        }).catch(() => {});

        setCheckoutBusy(false);
        setCheckoutStatus('');
        setCheckoutError(
          reason === 'payment_risk_check_failed' && desc.toLowerCase().includes('website')
            ? `${desc} Please retry on ${typeof window !== 'undefined' ? window.location.origin : 'https://www.kawaiora.in'}.`
            : desc
        );
        if (storePanelRef.current && !storePanelRef.current.open) {
          storePanelRef.current.showModal();
        }
      });

      rzp.open();
    } catch (err) {
      setCheckoutBusy(false);
      setCheckoutStatus('');
      setCheckoutError(
        err instanceof Error ? err.message : 'Unable to process checkout right now.'
      );
      if (storePanelRef.current && !storePanelRef.current.open) {
        storePanelRef.current.showModal();
      }
    }
  };

  // Compute panel view content
  const activeView = storeRoute.view;
  const activeId = storeRoute.id;
  const effectiveView = activeView === 'review' && bag.length === 0 ? 'bag' : activeView;
  const infoKey = effectiveView === 'shipping' ? 'delivery' : effectiveView;

  let panelHeading = '';
  if (effectiveView === 'shop' || effectiveView === 'occasion') {
    const occ =
      effectiveView === 'occasion' && OCCASION_NAMES.includes(activeId as OccasionName)
        ? (activeId as OccasionName)
        : null;
    panelHeading = occ ? `${occ} gifts` : 'Shop gifts';
  } else if (effectiveView === 'product' && productMap.has(activeId as ProductId)) {
    panelHeading = productMap.get(activeId as ProductId)!.name;
  } else if (effectiveView === 'wishlist') {
    panelHeading = 'Your wishlist';
  } else if (effectiveView === 'search') {
    panelHeading = 'Search gifts';
  } else if (effectiveView === 'builder') {
    panelHeading = 'Build your box';
  } else if (effectiveView === 'bag') {
    panelHeading = bag.length > 0 ? 'Your bag & checkout' : 'Your bag';
  } else if (effectiveView === 'buy' && productMap.has(activeId as ProductId)) {
    panelHeading = `Checkout · ${productMap.get(activeId as ProductId)!.name}`;
  } else if (effectiveView === 'payment-success') {
    panelHeading = 'Payment complete';
  } else if (effectiveView === 'review') {
    panelHeading = 'Review your request';
  } else if (infoContent[infoKey]) {
    panelHeading = infoContent[infoKey].title;
  }

  const searchWords = panelQuery.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const searchHits = products.filter((p) =>
    searchWords.every((w) => (p.name + ' ' + p.words).toLowerCase().includes(w))
  );

  const renderCheckoutArea = (lines: BagLine[], isDirectBuy: boolean) => {
    const totals = computeCheckoutPricing(lines);
    const amountToFree = Math.max(0, freeShippingThreshold - totals.discountedSubtotal);
    const shippingProgress =
      freeShippingThreshold > 0
        ? Math.min(100, Math.round((totals.discountedSubtotal / freeShippingThreshold) * 100))
        : 100;

    return (
      <div className="checkout-box" data-checkout-area="razorpay">
        <div className="checkout-header">
          <div>
            <h3 className="checkout-heading">Order Summary &amp; Checkout</h3>
            <p className="checkout-subtitle">Handpacked in ivory &amp; wine ribbon packaging</p>
          </div>
          <span className="checkout-secure-pill">
            <svg aria-hidden="true" viewBox="0 0 24 24">
              <rect x="4" y="11" width="16" height="10" rx="2" />
              <path d="M8 11V7a4 4 0 0 1 8 0v4" />
            </svg>
            Razorpay Secured
          </span>
        </div>

        <div className="checkout-shipping-meter">
          <div className="checkout-shipping-label">
            <span>
              {amountToFree === 0 ? (
                <strong className="free-unlocked">✓ Free delivery unlocked on your order</strong>
              ) : (
                <>
                  Add <strong>{money(amountToFree)}</strong> more for free pan-India delivery
                </>
              )}
            </span>
            <span>{shippingProgress}%</span>
          </div>
          <div aria-hidden="true" className="checkout-progress-track">
            <div className="checkout-progress-fill" style={{ width: `${shippingProgress}%` }} />
          </div>
        </div>

        <div className="promo-card">
          <div className="promo-row">
            <input
              aria-label="Promo code"
              disabled={checkoutBusy}
              onChange={(e) => setPromoCodeInput(e.target.value.toUpperCase())}
              placeholder={promo ? `Have a code? Try ${promo.code}` : 'Enter promo code (optional)'}
              type="text"
              value={promoCodeInput}
            />
            {appliedPromo ? (
              <button
                className="promo-remove-btn"
                disabled={checkoutBusy}
                onClick={() => {
                  setAppliedPromo(null);
                  setPromoCodeInput('');
                  setPromoFeedback('Promo code removed.');
                }}
                type="button"
              >
                Remove
              </button>
            ) : (
              <button
                disabled={applyingPromo || checkoutBusy}
                onClick={() => handleApplyPromoCode(totals.subtotal)}
                type="button"
              >
                {applyingPromo ? 'Checking...' : 'Apply'}
              </button>
            )}
          </div>
          {promoFeedback ? (
            <p className={appliedPromo ? 'promo-feedback ok' : 'promo-feedback'} role="status">
              {promoFeedback}
            </p>
          ) : null}
        </div>

        <div className="checkout-summary">
          <div className="checkout-row">
            <span>Gift subtotal</span>
            <span className="tabular">{money(totals.subtotal)}</span>
          </div>
          {totals.discountAmount > 0 && appliedPromo ? (
            <div className="checkout-row discount-row">
              <span>Promo ({appliedPromo.code})</span>
              <span className="tabular">−{money(totals.discountAmount)}</span>
            </div>
          ) : null}
          <div className="checkout-row">
            <span>Courier delivery ({money(freeShippingThreshold)}+ free)</span>
            <span className="tabular">
              {totals.shippingAmount === 0 ? (
                <em className="free-tag">Free</em>
              ) : (
                money(totals.shippingAmount)
              )}
            </span>
          </div>
          <div className="checkout-row total-row">
            <span>Total to pay</span>
            <strong className="tabular">{money(totals.totalAmount)}</strong>
          </div>
        </div>

        <form className="checkout-form-card" onSubmit={(e) => handleRazorpayCheckout(e, lines, isDirectBuy)}>
          <div className="checkout-section-title">Delivery &amp; Contact Details</div>
          <label className="field">
            Full name
            <input
              autoComplete="name"
              disabled={checkoutBusy}
              onChange={(e) => setCheckoutName(e.target.value)}
              placeholder="Recipient or buyer full name"
              required
              type="text"
              value={checkoutName}
            />
          </label>
          <div className="checkout-grid">
            <label className="field">
              Phone number
              <input
                autoComplete="tel"
                disabled={checkoutBusy}
                onChange={(e) => setCheckoutPhone(e.target.value)}
                placeholder="10-digit mobile number"
                required
                type="tel"
                value={checkoutPhone}
              />
            </label>
            <label className="field">
              Email address
              <input
                autoComplete="email"
                disabled={checkoutBusy}
                onChange={(e) => setCheckoutEmail(e.target.value)}
                placeholder="you@example.com"
                required
                type="email"
                value={checkoutEmail}
              />
            </label>
          </div>
          <label className="field">
            Delivery address
            <textarea
              autoComplete="street-address"
              disabled={checkoutBusy}
              onChange={(e) => setCheckoutAddress(e.target.value)}
              placeholder="House / Flat no., Building, Street, Locality"
              required
              rows={2}
              value={checkoutAddress}
            />
          </label>
          <div className="checkout-grid">
            <label className="field">
              City
              <input
                autoComplete="address-level2"
                disabled={checkoutBusy}
                onChange={(e) => setCheckoutCity(e.target.value)}
                placeholder="e.g. Prayagraj"
                type="text"
                value={checkoutCity}
              />
            </label>
            <label className="field">
              PIN code
              <input
                autoComplete="postal-code"
                disabled={checkoutBusy}
                inputMode="numeric"
                maxLength={6}
                onChange={(e) => setCheckoutPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="e.g. 211001"
                type="text"
                value={checkoutPin}
              />
            </label>
          </div>
          <label className="field">
            Personal gift message (optional)
            <input
              disabled={checkoutBusy}
              maxLength={200}
              onChange={(e) => setCheckoutGiftNote(e.target.value)}
              placeholder="Handwritten note tucked inside your box"
              type="text"
              value={checkoutGiftNote}
            />
          </label>

          {checkoutError ? (
            <p className="checkout-error" role="alert">
              {checkoutError}
            </p>
          ) : null}
          {checkoutStatus ? (
            <p className="checkout-live-status" role="status">
              {checkoutStatus}
            </p>
          ) : null}

          <button className="primary pay-btn" disabled={checkoutBusy} type="submit">
            <svg aria-hidden="true" viewBox="0 0 24 24">
              <rect x="4" y="11" width="16" height="10" rx="2" />
              <path d="M8 11V7a4 4 0 0 1 8 0v4" />
            </svg>
            <span>
              {checkoutBusy
                ? checkoutStatus || 'Processing payment...'
                : `Pay ${money(totals.totalAmount)} with Razorpay`}
            </span>
          </button>

          <div className="payment-methods-strip" aria-label="Accepted payment methods">
            <span>UPI</span>
            <span>Cards</span>
            <span>NetBanking</span>
            <span>Wallets</span>
          </div>
        </form>

        <div className="checkout-footer-links">
          {isDirectBuy ? (
            <a className="inline" href={`/product/${activeId}`}>
              ← Back to product
            </a>
          ) : (
            <a className="inline" href="/review">
              Need custom delivery coordination? Order via WhatsApp
            </a>
          )}
        </div>
      </div>
    );
  };

  const renderListings = (items: StorefrontProduct[]) =>
    items.map((p) => (
      <a className="itemrow" href={`/product/${p.id}`} key={p.id}>
        <img alt="" src={p.image} />
        <span>
          <strong>{p.name}</strong>
          <br />
          {priceLabel(p)}
        </span>
        <span aria-hidden="true">→</span>
      </a>
    ));

  return (
    <div className="kawaiora-front" id="top" onClick={handleStorefrontClick}>
      <a className="skip" href="/gifts">
        Skip to gifts
      </a>

      <div aria-label="Store announcements" className="announcement" role="region" tabIndex={0}>
        <div className="announcement-track">
          <AnnouncementGroup announcementText={brand.announcementText} promo={promo} />
          <AnnouncementGroup announcementText={brand.announcementText} hidden promo={promo} />
        </div>
      </div>

      <header>
        <a aria-label={`${brand.brandName} home`} className="brand" href="/">
          <img alt={brand.brandName} height={190} src={brand.logoUrl} width={605} />
        </a>

        <nav aria-label="Store">
          <details id="occasion" ref={occasionMenuRef}>
            <summary>
              <span aria-hidden="true" className="menu-mark" /> Shop
            </summary>
            <div className="menu">
              <a href="/shop">All gifts</a>
              <a href="/occasion/birthday">Birthday gifts</a>
              <a href="/occasion/anniversary">Anniversary gifts</a>
              <a href="/occasion/wedding">Wedding gifts</a>
              <a href="/builder">Build a box</a>
            </div>
          </details>
          <a className="delivery" href="/delivery">
            Delivery info
          </a>
        </nav>

        <div className="tools">
          <a aria-label="Search gifts" className="icon" href="/search">
            <svg aria-hidden="true" viewBox="0 0 24 24">
              <circle cx="10.5" cy="10.5" r="7.5" />
              <path d="m16 16 5.5 5.5" />
            </svg>
          </a>

          <a
            aria-label={hydrated ? `wishlist (${wishlistCount})` : 'Open your Kawaiora wishlist'}
            className="icon"
            href="/wishlist"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24">
              <path d="M12 21 3.5 12.5C-2 6 5 0 10 5l2 2 2-2c5-5 12 1 6.5 7.5Z" />
            </svg>
            <small className="badge" data-count="wishlist" hidden={wishlistCount === 0}>
              {wishlistCount || ''}
            </small>
          </a>

          <button
            aria-controls="account-popup"
            aria-haspopup="dialog"
            aria-label="Kawaiora account"
            className="icon"
            id="open-account"
            onClick={() => accountPopupRef.current?.showModal()}
            ref={openAccountRef}
            title="Account"
            type="button"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24">
              <circle cx="12" cy="7.5" r="3.6" />
              <path d="M3.8 21v-1.2a8.2 8.2 0 0 1 16.4 0V21" />
            </svg>
          </button>

          <a
            aria-label={hydrated ? `bag (${bagCount})` : 'Open your Kawaiora shopping bag'}
            className="icon"
            href="/bag"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24">
              <path d="M4 7h16l1 15H3L4 7Zm4 2V6a4 4 0 0 1 8 0v3" />
            </svg>
            <small className="badge" data-count="bag" hidden={bagCount === 0}>
              {bagCount || ''}
            </small>
          </a>
        </div>
      </header>

      <div className="search-band">
        <form className="header-search" id="header-search" onSubmit={handleHeaderSearchSubmit} role="search">
          <input
            aria-label="Search the Kawaiora catalogue"
            autoComplete="off"
            id="header-query"
            onChange={(e) => setHeaderQuery(e.target.value)}
            placeholder="Search hampers, bracelets and gifts…"
            type="search"
            value={headerQuery}
          />
          <button aria-label="Search catalogue" type="submit">
            <span aria-hidden="true" className="search-lens" />
          </button>
        </form>
      </div>

      <main>
        <section aria-labelledby="hero-heading" className="hero-poster">
          <picture className="poster-picture">
            {hero.imageUrl === '/images/storefront/hero-desktop.jpg' ? (
              <source media="(max-width: 650px)" srcSet="/images/storefront/hero-mobile.jpg" />
            ) : null}
            <img
              alt={`An open ${brand.brandName} gift hamper on pink satin`}
              src={hero.imageUrl}
              {...({ fetchPriority: 'high' } as Record<string, string>)}
            />
          </picture>
          <div className="poster-copy">
            <div className="poster-heading">
              <h1 id="hero-heading">
                {hero.headlineLines.map((line, idx) => (
                  <React.Fragment key={idx}>
                    {idx > 0 ? (
                      <>
                        <br />{' '}
                      </>
                    ) : null}
                    {line}
                  </React.Fragment>
                ))}
              </h1>
              <p>{hero.subtitle}</p>
            </div>
            <div className="actions">
              <a className="primary" href={normalizeStorefrontHref(hero.primaryButtonLink, '/shop')}>
                {hero.primaryButtonText}
              </a>{' '}
              <a className="text-link" href={normalizeStorefrontHref(hero.secondaryButtonLink, '/builder')}>
                {hero.secondaryButtonText}
              </a>
            </div>
          </div>
        </section>

        <section aria-labelledby="edit-heading" className="edit" id="gifts">
          <h2 id="edit-heading">Kawaiora Collections</h2>
          <div className="cards">
            {products.map((product) => {
              const wished = wishSet.has(product.id);
              const outOfStock = product.stock <= 0;
              return (
                <article className="gift-card" key={product.id}>
                  <div className="gift-photo">
                    <a
                      aria-label={`View ${product.name}`}
                      className="gift-image-link"
                      href={`/product/${product.id}`}
                    >
                      <img
                        alt=""
                        data-photo={product.id}
                        decoding="async"
                        loading="lazy"
                        src={product.image}
                      />
                    </a>
                    <button
                      aria-label={
                        wished
                          ? `Remove ${product.name} from wishlist`
                          : `Save ${product.name} to wishlist`
                      }
                      aria-pressed={wished}
                      className="gift-button gift-save"
                      data-card-wish={product.id}
                      onClick={() => {
                        const nowWished = toggleWish(product.id);
                        setGiftFeedback(
                          product.name +
                            (nowWished ? ' saved to your wishlist.' : ' removed from your wishlist.')
                        );
                      }}
                      type="button"
                    >
                      <span aria-hidden="true" />
                    </button>
                  </div>
                  <div className="gift-info">
                    <h3>
                      <a href={`/product/${product.id}`}>{product.name}</a>
                    </h3>
                    <p className="price">
                      {money(product.price)}
                      {product.estimated ? (
                        <>
                          {' '}
                          <small className="estimated-price">Estimated</small>
                        </>
                      ) : null}
                    </p>
                    <div className="card-actions">
                      {outOfStock ? (
                        <button className="primary" disabled type="button">
                          Out of stock
                        </button>
                      ) : (
                        <>
                          <a className="primary" href={`/buy/${product.id}`}>
                            Buy now
                          </a>
                          <button
                            aria-label={`Add ${product.name} to bag`}
                            data-card-add={product.id}
                            onClick={() => {
                              const qty = addLine([product.id]);
                              setGiftFeedback(`${product.name} in your bag · ${qty}`);
                            }}
                            type="button"
                          >
                            Add to bag
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
          <p className="gift-feedback" id="gift-feedback" role="status">
            {giftFeedback}
          </p>
        </section>

        <section aria-labelledby="styled-heading" className="style-gallery" id="styled">
          <div className="style-heading">
            <h2 id="styled-heading">Kawaiora in real life</h2>
            <div aria-label="Gallery controls" className="look-controls">
              <button
                aria-controls="looks-track"
                aria-label="Previous photos"
                disabled={prevDisabled}
                id="looks-prev"
                onClick={() => scrollLooks(-1)}
                type="button"
              >
                ←
              </button>
              <button
                aria-controls="looks-track"
                aria-label="Next photos"
                disabled={nextDisabled}
                id="looks-next"
                onClick={() => scrollLooks(1)}
                type="button"
              >
                →
              </button>
            </div>
          </div>
          <div
            aria-label="Product photo gallery"
            className="looks-track"
            id="looks-track"
            onScroll={updateLookControls}
            ref={looksTrackRef}
            tabIndex={0}
          >
            {LOOKS.map((look) => (
              <figure className="look-card" key={look.image}>
                <img
                  alt={look.alt}
                  decoding="async"
                  loading="lazy"
                  src={look.image}
                  style={{ objectPosition: look.objectPosition }}
                />
                <figcaption>
                  <strong>{look.alt}</strong>
                  {look.productId && productMap.has(look.productId) ? (
                    <a href={`/product/${look.productId}`}>View product</a>
                  ) : null}
                </figcaption>
              </figure>
            ))}
          </div>
        </section>

        <section aria-label="Gifting at Kawaiora" className="service-strip">
          <a href="/builder">
            <span>Make it personal</span>
            <strong>Add a gift note to your box</strong>
            <b aria-hidden="true">↗</b>
          </a>
          <a href="/offers">
            <span>{promo ? 'Welcome offer' : 'Signature finish'}</span>
            <strong>{promo ? `${promo.offerLabel} with ${promo.code}` : 'Handcrafted gift wrapping'}</strong>
            <b aria-hidden="true">↓</b>
          </a>
        </section>

        <section aria-labelledby="why-heading" className="why-kawaiora" id="why-kawaiora">
          <div className="why-inner">
            <div className="why-heading">
              <span className="why-eyebrow">The Kawaiora difference</span>
              <h2 id="why-heading">A little more thought in every gift.</h2>
              <p>
                From the first detail to the final delivery, we make gifting feel personal,
                thoughtful and special.
              </p>
            </div>
            <div className="why-grid">
              <article className="why-card">
                <div aria-hidden="true" className="why-icon">
                  <svg viewBox="0 0 24 24">
                    <rect height="12" rx="2" width="18" x="3" y="9" />
                    <path d="M12 9v12M3 13h18M12 9H7.5a2.5 2.5 0 1 1 2.5-2.5C10 8 12 9 12 9Zm0 0h4.5A2.5 2.5 0 1 0 14 6.5C14 8 12 9 12 9Z" />
                  </svg>
                </div>
                <h3>Thoughtfully Curated</h3>
                <p>
                  Discover carefully chosen hampers and keepsakes, brought together to make every
                  occasion feel memorable.
                </p>
              </article>

              <article className="why-card">
                <div aria-hidden="true" className="why-icon">
                  <svg viewBox="0 0 24 24">
                    <path d="M12 3 14 8l5 2-5 2-2 5-2-5-5-2 5-2 2-5Z" />
                    <path d="m19 16 .9 2.1L22 19l-2.1.9L19 22l-.9-2.1L16 19l2.1-.9L19 16Z" />
                  </svg>
                </div>
                <h3>Beautiful Packaging</h3>
                <p>
                  Elegant boxes, thoughtful finishing touches and lovely presentation make the
                  unboxing part of the gift.
                </p>
              </article>

              <article className="why-card">
                <div aria-hidden="true" className="why-icon">
                  <svg viewBox="0 0 24 24">
                    <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21l7.8-7.5 1.1-1.1a5.5 5.5 0 0 0-.1-7.8Z" />
                  </svg>
                </div>
                <h3>Personal Touches</h3>
                <p>
                  Add a personal note and thoughtful details to make your present feel truly one of
                  a kind.
                </p>
              </article>

              <article className="why-card">
                <div aria-hidden="true" className="why-icon">
                  <svg viewBox="0 0 24 24">
                    <path d="M3 7h11v12H3zM14 11h4l3 3v5h-7z" />
                    <circle cx="7.5" cy="19" r="1.8" />
                    <circle cx="17.5" cy="19" r="1.8" />
                  </svg>
                </div>
                <h3>Delivery Made Clear</h3>
                <p>
                  Check delivery availability with your PIN code and choose from the dates shown at
                  checkout.
                </p>
              </article>

              <article className="why-card">
                <div aria-hidden="true" className="why-icon">
                  <svg viewBox="0 0 24 24">
                    <path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z" />
                    <path d="m9 12 2 2 4-4" />
                  </svg>
                </div>
                <h3>Checkout with Confidence</h3>
                <p>Choose from the payment methods presented securely during checkout.</p>
              </article>

              <article className="why-card">
                <div aria-hidden="true" className="why-icon">
                  <svg viewBox="0 0 24 24">
                    <path d="M12 3v3m0 12v3M3 12h3m12 0h3M5.6 5.6l2.1 2.1m8.6 8.6 2.1 2.1m0-12.8-2.1 2.1m-8.6 8.6-2.1 2.1" />
                    <circle cx="12" cy="12" r="4" />
                  </svg>
                </div>
                <h3>Create Your Own Box</h3>
                <p>
                  Choose your favourite gifts, add a note and put together a box that feels just
                  right.
                </p>
              </article>

              <article className="why-card">
                <div aria-hidden="true" className="why-icon">
                  <svg viewBox="0 0 24 24">
                    <path d="M12 3v18M3 12h18M5.6 5.6l12.8 12.8M18.4 5.6 5.6 18.4" />
                    <circle cx="12" cy="12" r="8.5" />
                  </svg>
                </div>
                <h3>Gifts for Every Occasion</h3>
                <p>
                  Find thoughtful picks for birthdays, anniversaries, celebrations and those
                  just-because moments.
                </p>
              </article>

              <article className="why-card">
                <div aria-hidden="true" className="why-icon">
                  <svg viewBox="0 0 24 24">
                    <path d="m12 3 2.7 5.5 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1-4.4-4.3 6.1-.9L12 3Z" />
                  </svg>
                </div>
                <h3>Here to Help</h3>
                <p>
                  Need a hand choosing a hamper or planning a gift? Get in touch with the Kawaiora
                  team.
                </p>
              </article>
            </div>
          </div>
        </section>

        <section aria-label="Kawaiora service promises" className="kawaiora-promises">
          <article className="kawaiora-promise">
            <svg aria-label="Delivery truck" role="img" viewBox="0 0 64 64">
              <path d="M5 17h34v29H5zM39 27h11l9 10v9H39z" />
              <path d="M45 28v10h12M12 24h20v14H12zM18 24v8h8v-8" />
              <circle cx="17" cy="49" r="5" />
              <circle cx="49" cy="49" r="5" />
              <path d="M22 49h22" />
            </svg>
            <h2>
              Same day
              <br />
              dispatch
            </h2>
          </article>

          <article className="kawaiora-promise">
            <svg aria-label="Quality badge in a hand" role="img" viewBox="0 0 64 64">
              <path d="M18 28c-4-3-8-1-10 2l-4 7 17 15c3 3 7 4 11 2l25-14c3-2 4-6 1-8-2-2-5-1-8 0L35 40" />
              <path d="M22 45l-8-7M27 49l-6-6" />
              <path d="M39 7l5 3 6-1 2 6 5 4-3 6 1 6-6 2-4 5-6-3-6 1-2-6-5-4 3-6-1-6 6-2z" />
              <circle cx="42" cy="21" r="9" />
              <path d="M38 21l3 3 5-6" />
            </svg>
            <h2>
              High quality
              <br />
              material
            </h2>
          </article>

          <article className="kawaiora-promise">
            <svg aria-label="Handshake and exchange" role="img" viewBox="0 0 64 64">
              <path d="M8 25l10-10 12 8-8 9-8-2-6 5-7-7zM56 25L46 15l-12 8 8 9 8-2 6 5 7-7z" />
              <path d="M18 31l9 10c2 2 5 1 6-1 2 2 5 1 6-2 2 1 5 0 5-3l-8-9-7 4-6-3" />
              <path d="M26 40l5 5c2 2 5 0 5-2M33 42l4 4c2 2 5 0 5-2" />
              <path d="M25 8a14 14 0 0 1 22-2l3 3M50 3l1 6-7 1" />
              <path d="M48 12a14 14 0 0 1-22 2l-3-3M23 17l-1-6 7-1" />
            </svg>
            <h2>
              7 days exchange
              <br />
              and return
            </h2>
          </article>
        </section>

        <section aria-labelledby="faq-heading" className="questions" id="faqs">
          <h2 id="faq-heading">Frequently asked questions</h2>
          <details>
            <summary>How should I care for my jewellery?</summary>
            <p>
              Store each piece separately in a dry pouch. Wipe it gently with a soft cloth after
              wearing it and keep perfume and water away from the finish.
            </p>
          </details>
          <details>
            <summary>Can I wear the bracelet every day?</summary>
            <p>
              Take it off before swimming, showering or exercising. For details about the finish of
              a particular piece, <a href="/contact">ask Kawaiora</a>.
            </p>
          </details>
          <details>
            <summary>Can I send a gift outside India?</summary>
            <p>
              <a href={`https://wa.me/${waDigits}`}>Share the destination with {brand.brandName}</a> to
              confirm delivery availability and the shipping cost before ordering.
            </p>
          </details>
          <details>
            <summary>How can I contact customer support?</summary>
            <p>
              Reach {brand.brandName} on <a href={`https://wa.me/${waDigits}`}>WhatsApp</a> or email{' '}
              <a href={`mailto:${brand.supportEmail}`}>{brand.supportEmail}</a>.
            </p>
          </details>
          <details>
            <summary>When will my order arrive?</summary>
            <p>
              Delivery depends on the destination and the gifts you select. Include your PIN code
              when requesting an estimate. For an existing order, use{' '}
              <a href="/track">order tracking</a>.
            </p>
          </details>
          <details>
            <summary>How do I build my own gift box?</summary>
            <p>
              Open <a href="/builder">Build a Box</a>, select your gifts, add a personal note and
              add the box to your bag. Review the items and quantities before sending your order
              request.
            </p>
          </details>
        </section>
      </main>

      <footer className="store-footer">
        <div className="footer-brand">
          <a aria-label="Kawaiora home" className="footer-home" href="/">
            <img
              alt={brand.brandName}
              height={52}
              id="footer-wordmark"
              src={brand.logoUrl}
              width={165}
            />
          </a>
          <h3>Gifting updates</h3>
          <p>Request email updates about gifts and offers.</p>
          <form id="updates-form" onSubmit={handleUpdatesSubmit}>
            <label htmlFor="updates-email">Email address</label>
            <div className="email-row">
              <input
                autoComplete="email"
                id="updates-email"
                name="email"
                onChange={(e) => setUpdatesEmail(e.target.value)}
                placeholder="you@example.com"
                required
                type="email"
                value={updatesEmail}
              />
              <button type="submit">Prepare email</button>
            </div>
          </form>
          <p className="footer-hint">Send the request from your email app.</p>
          <h3>Contact {brand.brandName}</h3>
          <a href={`tel:${brand.supportPhone.replace(/[^+\d]/g, '')}`}>{brand.supportPhone}</a>
          <a href={`mailto:${brand.supportEmail}`}>{brand.supportEmail}</a>
          <a href={`https://wa.me/${waDigits}`}>Chat on WhatsApp</a>
          <p>{brand.supportAddress}</p>
        </div>

        <div className="footer-right">
          <div className="footer-columns">
            <section>
              <h3>Shop</h3>
              <a href="/shop">All gifts</a>
              {products.slice(0, 2).map((p) => (
                <a href={`/product/${p.id}`} key={p.id}>
                  {p.name === 'Pink Crystal Tulip Bracelet' ? 'Tulip Bracelet' : p.name}
                </a>
              ))}
              <a href="/builder">Build a box</a>
              <a href="/wishlist">Wishlist</a>
            </section>
            <section id="offer-info">
              <h3>Reviews &amp; offers</h3>
              <a href={`/product/${products[0]?.id || 'bloom'}`}>Bloom Hamper reviews</a>
              {promo ? (
                <>
                  <p>
                    Welcome code
                    <br />
                    <strong>{promo.code}</strong>
                  </p>
                  <p>Ask {brand.brandName} to confirm the offer with your order.</p>
                </>
              ) : (
                <p>No active promo codes right now.</p>
              )}
            </section>
            <section>
              <h3>Community</h3>
              <a href="https://www.instagram.com/kawaiora/">Instagram</a>
              <a href="https://www.facebook.com/kawaiora">Facebook</a>
              <a href="https://www.youtube.com/kawaiora">YouTube</a>
            </section>
            <section>
              <h3>Quick links</h3>
              <a href="/about">About us</a>
              <a href="/delivery">Shipping</a>
              <a href="/returns">Returns &amp; refunds</a>
              <a href="/privacy">Privacy policy</a>
              <a href="/terms">Terms of service</a>
              <a href="/corporate">Corporate gifting</a>
              <a href="/track">Track an order</a>
              <a href="/faqs">FAQs</a>
            </section>
          </div>
          <details>
            <summary>Shop by colour</summary>
            <a href="/product/tulip">Pink &amp; gold · Tulip Bracelet</a>
          </details>
          <details>
            <summary>Shop by occasion</summary>
            <a href="/occasion/birthday">Birthday</a>
            <a href="/occasion/anniversary">Anniversary</a>
            <a href="/occasion/wedding">Wedding</a>
          </details>
        </div>
      </footer>

      <dialog
        aria-labelledby="account-heading"
        id="account-popup"
        onClick={(e) => handleDialogBackdropClick(e, () => accountPopupRef.current?.close())}
        ref={accountPopupRef}
      >
        <div className="account-layout">
          <div aria-hidden="true" className="account-brand">
            <img
              alt=""
              height={190}
              id="account-wordmark"
              src={brand.logoUrl}
              width={605}
            />
            <p>Little things. Bigger happiness.</p>
          </div>
          <div className="account-content">
            <button
              aria-label="Close sign-in"
              autoFocus
              className="icon close"
              id="close-account"
              onClick={() => accountPopupRef.current?.close()}
              type="button"
            >
              ×
            </button>
            {authUser ? (
              <>
                <h2 id="account-heading">{authUser.name || 'Kawaiora Account'}</h2>
                <p>{authUser.email}</p>
                {authUser.role === 'admin' ? (
                  <Link className="primary" href="/admin">
                    Open Admin Dashboard
                  </Link>
                ) : (
                  <a className="primary" href="/track" onClick={() => accountPopupRef.current?.close()}>
                    Track an order
                  </a>
                )}
                <button className="account-privacy" onClick={handleSignOut} type="button">
                  Sign out
                </button>
              </>
            ) : (
              <>
                <h2 id="account-heading">Sign in to Kawaiora</h2>
                <p>Continue to your account on the Kawaiora store.</p>
                <Link className="primary" href="/login">
                  Continue to sign in
                </Link>
                <a className="account-privacy" href="/privacy" onClick={() => accountPopupRef.current?.close()}>
                  Privacy policy
                </a>
              </>
            )}
          </div>
        </div>
      </dialog>

      <dialog
        aria-labelledby="panel-title"
        id="store-panel"
        onClick={(e) => handleDialogBackdropClick(e, goHome)}
        ref={storePanelRef}
      >
        <div className="dialog-head">
          <h2 id="panel-title" ref={panelTitleRef} tabIndex={-1}>
            {panelHeading}
          </h2>
          <button aria-label="Close" className="icon close" onClick={goHome} type="button">
            ×
          </button>
        </div>

        <div id="panel-content">
          {(effectiveView === 'shop' || effectiveView === 'occasion') && (() => {
            const occasion =
              effectiveView === 'occasion' && OCCASION_NAMES.includes(activeId as OccasionName)
                ? (activeId as OccasionName)
                : null;
            const filtered = products.filter((p) => !occasion || p.occasions.includes(occasion));
            return filtered.length ? renderListings(filtered) : <p>No gifts currently available in this category.</p>;
          })()}

          {effectiveView === 'product' && productMap.has(activeId as ProductId) && (() => {
            const p = productMap.get(activeId as ProductId)!;
            const wished = wishSet.has(p.id);
            const outOfStock = p.stock <= 0;
            return (
              <>
                <img alt={p.name} className="detail-photo" src={p.image} />
                <p className="price">{priceLabel(p)}</p>
                <p className="more">{p.detail}</p>
                <div className="choices">
                  {outOfStock ? (
                    <button className="primary" disabled type="button">
                      Out of stock
                    </button>
                  ) : (
                    <>
                      <button
                        className="primary"
                        data-add={p.id}
                        onClick={() => {
                          addLine([p.id]);
                          setPanelFeedback('Added to your bag.');
                        }}
                        type="button"
                      >
                        Add to bag
                      </button>
                      <a className="primary" href={`/buy/${p.id}`}>
                        Buy now
                      </a>
                    </>
                  )}
                  <button
                    aria-pressed={wished}
                    className="inline"
                    data-wish={p.id}
                    onClick={() => {
                      const nowWished = toggleWish(p.id);
                      setPanelFeedback(
                        nowWished ? 'Saved to your wishlist.' : 'Removed from your wishlist.'
                      );
                    }}
                    type="button"
                  >
                    {wished ? 'Remove from wishlist' : 'Save to wishlist'}
                  </button>
                </div>
                <p id="feedback" role="status">
                  {panelFeedback}
                </p>
                <a className="inline more" href="/bag">
                  View bag
                </a>
              </>
            );
          })()}

          {effectiveView === 'wishlist' &&
            (wishes.length > 0 ? (
              renderListings(products.filter((p) => wishSet.has(p.id)))
            ) : (
              <>
                <p>Save a gift from its product page to find it here.</p>
                <a className="primary more" href="/shop">
                  Explore gifts
                </a>
              </>
            ))}

          {effectiveView === 'search' && (
            <>
              <label className="field">
                Product name or keyword
                <input
                  id="query"
                  onChange={(e) => setPanelQuery(e.target.value)}
                  placeholder="Try hamper or bracelet"
                  ref={searchInputRef}
                  type="search"
                  value={panelQuery}
                />
              </label>
              <div id="hits">{renderListings(searchHits)}</div>
              <p className="small" id="search-status" role="status">
                {searchHits.length ? '' : 'No matching gifts. Try another search.'}
              </p>
            </>
          )}

          {effectiveView === 'builder' && (
            <form id="custom" onSubmit={handleBuilderSubmit}>
              <fieldset>
                <legend>Choose your gifts</legend>
                {products.filter((p) => p.stock > 0).map((p) => {
                  const checked = builderParts.includes(p.id);
                  return (
                    <label className="choice" key={p.id}>
                      <input
                        checked={checked}
                        name="part"
                        onChange={(e) => {
                          setBuilderStatus('');
                          setBuilderParts((prev) =>
                            e.target.checked
                              ? [...prev, p.id]
                              : prev.filter((item) => item !== p.id)
                          );
                        }}
                        type="checkbox"
                        value={p.id}
                      />
                      {p.name} · {priceLabel(p)}
                    </label>
                  );
                })}
              </fieldset>
              <label className="field">
                Personal gift note (optional)
                <textarea
                  maxLength={200}
                  name="note"
                  onChange={(e) => setBuilderNote(e.target.value)}
                  rows={3}
                  value={builderNote}
                />
              </label>
              <p className="total" id="box-sub">
                Gift subtotal <strong>{money(lineUnit(builderParts))}</strong>
              </p>
              <p id="box-status" role="status">
                {builderStatus}
              </p>
              <button className="primary" type="submit">
                Add box to bag
              </button>
            </form>
          )}

          {effectiveView === 'bag' &&
            (bag.length === 0 ? (
              <>
                <p>Your bag is empty.</p>
                <a className="primary more" href="/shop">
                  Shop gifts
                </a>
              </>
            ) : (
              <>
                <div className="bag-items">
                  {bag.map((line, i) => {
                    const thumbProduct = productMap.get(line.parts[0]);
                    return (
                      <article className="bagline" key={`${line.parts.join('-')}-${line.box}-${line.note}-${i}`}>
                        <div className="bagline-top">
                          {thumbProduct?.image ? (
                            <img alt="" className="bagline-thumb" src={thumbProduct.image} />
                          ) : null}
                          <div className="bagline-info">
                            <strong>{lineName(line)}</strong>
                            {line.note ? <p className="bagline-note">Note: {line.note}</p> : null}
                          </div>
                          <span className="bagline-price">{money(lineUnit(line.parts) * line.quantity)}</span>
                        </div>
                        <div className="qty">
                          <button
                            aria-label="Decrease quantity"
                            data-change="-1"
                            data-line={i}
                            disabled={checkoutBusy}
                            onClick={() => changeLineQty(i, -1)}
                            type="button"
                          >
                            −
                          </button>
                          <span>Qty {line.quantity}</span>
                          <button
                            aria-label="Increase quantity"
                            data-change="1"
                            data-line={i}
                            disabled={checkoutBusy || line.quantity >= 99}
                            onClick={() => changeLineQty(i, 1)}
                            type="button"
                          >
                            +
                          </button>
                          <button
                            className="inline remove"
                            data-remove={i}
                            disabled={checkoutBusy}
                            onClick={() => removeBagLine(i)}
                            type="button"
                          >
                            Remove
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
                {renderCheckoutArea(bag, false)}
              </>
            ))}

          {effectiveView === 'buy' &&
            productMap.has(activeId as ProductId) &&
            (productMap.get(activeId as ProductId)?.stock ?? 0) > 0 && (() => {
              const p = productMap.get(activeId as ProductId)!;
              const directLines: BagLine[] = [{ parts: [p.id], quantity: 1, note: '', box: false }];
              return (
                <>
                  <div className="bag-items">
                    <article className="bagline">
                      <div className="bagline-top">
                        {p.image ? <img alt="" className="bagline-thumb" src={p.image} /> : null}
                        <div className="bagline-info">
                          <strong>{p.name}</strong>
                          <p className="bagline-note">Direct checkout · Qty 1</p>
                        </div>
                        <span className="bagline-price">{money(p.price)}</span>
                      </div>
                    </article>
                  </div>
                  {renderCheckoutArea(directLines, true)}
                </>
              );
            })()}

          {effectiveView === 'payment-success' && completedPayment && (
            <div className="payment-done" id="payment-confirmation">
              <div className="payment-banner" role="status">
                <div className="payment-check" aria-hidden="true">✓</div>
                <div>
                  <strong>Payment Done ✓</strong>
                  Your payment was received and order #{completedPayment.orderNumber} is confirmed with Kawaiora.
                </div>
              </div>

              <div className="receipt-card">
                <div className="checkout-row">
                  <span>Order number</span>
                  <strong>#{completedPayment.orderNumber}</strong>
                </div>
                <div className="checkout-row">
                  <span>Payment status</span>
                  <span className="paid-pill">Paid</span>
                </div>
                <div className="checkout-row">
                  <span>Payment method</span>
                  <span>{completedPayment.method}</span>
                </div>
                <div className="checkout-row">
                  <span>Razorpay Payment ID</span>
                  <span className="mono">{completedPayment.paymentId}</span>
                </div>
                <div className="checkout-row">
                  <span>Receipt</span>
                  <span className="mono">{completedPayment.receiptId}</span>
                </div>
                <div className="checkout-row total-row">
                  <span>Amount paid</span>
                  <strong className="tabular">{money(completedPayment.totalAmount)}</strong>
                </div>
              </div>

              <div className="receipt-card">
                <div className="checkout-section-title">Ordered Products</div>
                {completedPayment.items.map((item, idx) => (
                  <div className="receipt-item" key={`${item.id}-${idx}`}>
                    <div className="receipt-item-main">
                      {item.image ? <img alt="" className="bagline-thumb" src={item.image} /> : null}
                      <div>
                        <strong>{item.name}</strong>
                        <p className="small">Qty {item.quantity}</p>
                        {item.custom_hamper?.parts?.length ? (
                          <p className="small">
                            Includes: {item.custom_hamper.parts.map((pt) => pt.name).join(', ')}
                          </p>
                        ) : null}
                      </div>
                    </div>
                    <strong className="tabular">{money(item.total_price)}</strong>
                  </div>
                ))}
                {completedPayment.deliveryAddress ? (
                  <p className="receipt-address">Delivering to: {completedPayment.deliveryAddress}</p>
                ) : null}
              </div>

              <div className="choices">
                <a className="primary" href="/shop">
                  Continue shopping
                </a>
                <button className="inline" onClick={goHome} type="button">
                  Close
                </button>
              </div>
            </div>
          )}

          {effectiveView === 'review' && (() => {
            const message = buildOrderMessage(bag);
            const url = new URL(`https://wa.me/${waDigits}`);
            url.searchParams.set('text', message);
            return (
              <>
                <p className="order-preview">{message}</p>
                <p className="small more">
                  Continue to WhatsApp to review and send this request to {brand.brandName}.
                </p>
                <div className="choices">
                  <a className="primary" href={url.href} rel="noopener" target="_blank">
                    Continue to WhatsApp
                  </a>
                  <a className="inline" href="/bag">
                    Back to bag &amp; checkout
                  </a>
                </div>
              </>
            );
          })()}

          {infoContent[infoKey] && (
            <>
              {infoContent[infoKey].paragraphs.map((text, idx) => (
                <p className={idx === 0 ? undefined : 'small more'} key={idx}>
                  {text}
                </p>
              ))}

              {infoKey === 'delivery' && (
                <form className="more" onSubmit={handleDeliveryPinCheck}>
                  <label className="field">
                    Check 6-digit delivery PIN code
                    <input
                      inputMode="numeric"
                      maxLength={6}
                      onChange={(e) => setDeliveryPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="e.g. 211001"
                      type="text"
                      value={deliveryPin}
                    />
                  </label>
                  <button className="primary" disabled={deliveryChecking} type="submit">
                    {deliveryChecking ? 'Checking...' : 'Check PIN availability'}
                  </button>
                  {deliveryCheckStatus ? (
                    <p className="small more" role="status">
                      {deliveryCheckStatus}
                    </p>
                  ) : null}
                </form>
              )}

              {infoKey === 'track' && (
                <div className="more">
                  <label className="field">
                    Order ID or registered phone number
                    <input
                      onChange={(e) => setTrackOrderId(e.target.value)}
                      placeholder="e.g. KAW-1024"
                      type="text"
                      value={trackOrderId}
                    />
                  </label>
                  <div className="choices">
                    <a
                      className="primary"
                      href={`https://wa.me/${waDigits}?text=${encodeURIComponent(
                        trackOrderId.trim()
                          ? `Hello ${brand.brandName}, please share a tracking update for order ${trackOrderId.trim()}.`
                          : `Hello ${brand.brandName}, I would like to check the delivery status of my order.`
                      )}`}
                      rel="noopener"
                      target="_blank"
                    >
                      Check status on WhatsApp
                    </a>
                    <a className="inline" href="/delivery">
                      Delivery info
                    </a>
                  </div>
                </div>
              )}

              {infoContent[infoKey].primaryCta && (
                <div className="choices more">
                  {infoContent[infoKey].primaryCta!.external ? (
                    <a
                      className="primary"
                      href={infoContent[infoKey].primaryCta!.href}
                      rel="noopener"
                      target="_blank"
                    >
                      {infoContent[infoKey].primaryCta!.label}
                    </a>
                  ) : (
                    <a className="primary" href={infoContent[infoKey].primaryCta!.href}>
                      {infoContent[infoKey].primaryCta!.label}
                    </a>
                  )}
                  <a className="inline" href="/shop">
                    Browse gifts
                  </a>
                </div>
              )}
            </>
          )}
        </div>
      </dialog>
    </div>
  );
}
