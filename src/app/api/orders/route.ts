import { NextRequest, NextResponse } from 'next/server';
import { createClient, isSupabaseOffline } from '@/lib/supabase/server';
import { querySqlite, executeSqlite } from '@/lib/sqlite';
import { getSessionUser } from '@/lib/auth';
import { sanitizeText, sanitizeEmail } from '@/lib/sanitize';
import { checkIdempotency, completeIdempotency, releaseIdempotency } from '@/lib/idempotency';
import { backgroundQueue } from '@/lib/queue';
import {
  DEFAULT_FREE_SHIPPING_THRESHOLD,
  STANDARD_SHIPPING_FEE,
  calculateOrderTotals,
  normalizeIndianPhone,
} from '@/lib/storefront-defaults';
import { cookies } from 'next/headers';
import { v4 as uuidv4 } from 'uuid';

export const dynamic = 'force-dynamic';

interface ServerCatalogProduct {
  id: number;
  name: string;
  slug: string;
  price: number;
  stock: number | null;
  images: string[];
}

function parseJsonArray<T = any>(raw: unknown): T[] {
  if (Array.isArray(raw)) return raw as T[];
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

async function loadAuthoritativeProducts(): Promise<{
  byId: Map<string, ServerCatalogProduct>;
  bySlug: Map<string, ServerCatalogProduct>;
}> {
  const byId = new Map<string, ServerCatalogProduct>();
  const bySlug = new Map<string, ServerCatalogProduct>();

  const rows: any[] = isSupabaseOffline()
    ? await querySqlite('SELECT id, name, price, stock, images FROM products')
    : ((await createClient().from('products').select('id, name, slug, price, stock, images')).data || []);

  for (const row of rows) {
    const slug = String(row.slug || row.name || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
    const product: ServerCatalogProduct = {
      id: Number(row.id),
      name: String(row.name || 'Gift item'),
      slug,
      price: Number(row.price || 0),
      stock: row.stock === null || row.stock === undefined ? null : Number(row.stock),
      images: parseJsonArray<string>(row.images),
    };
    byId.set(String(product.id), product);
    if (slug) bySlug.set(slug, product);
  }

  return { byId, bySlug };
}

function resolveCatalogProduct(
  rawId: unknown,
  rawSlug: unknown,
  catalog: { byId: Map<string, ServerCatalogProduct>; bySlug: Map<string, ServerCatalogProduct> }
): ServerCatalogProduct | null {
  if (rawId !== undefined && rawId !== null && String(rawId).trim()) {
    const byId = catalog.byId.get(String(rawId).trim());
    if (byId) return byId;
    const byIdSlug = catalog.bySlug.get(String(rawId).trim().toLowerCase());
    if (byIdSlug) return byIdSlug;
  }
  if (rawSlug !== undefined && rawSlug !== null && String(rawSlug).trim()) {
    return catalog.bySlug.get(String(rawSlug).trim().toLowerCase()) || null;
  }
  return null;
}

async function loadFreeShippingThreshold(): Promise<number> {
  if (isSupabaseOffline()) return DEFAULT_FREE_SHIPPING_THRESHOLD;
  try {
    const supabase = createClient();
    const { data } = await supabase
      .from('homepage_config')
      .select('site_images_data')
      .order('id', { ascending: true })
      .limit(1)
      .maybeSingle();
    let siteData: any = data?.site_images_data;
    if (typeof siteData === 'string') {
      try {
        siteData = JSON.parse(siteData);
      } catch {
        siteData = null;
      }
    }
    const rawThreshold = Number(siteData?.store_settings?.free_shipping_threshold);
    if (Number.isFinite(rawThreshold) && rawThreshold >= 0) {
      return Math.round(rawThreshold);
    }
  } catch {
    // Fall back to default threshold if config lookup fails
  }
  return DEFAULT_FREE_SHIPPING_THRESHOLD;
}

async function computePromoDiscount(codeRaw: string, subtotal: number): Promise<{
  code: string | null;
  discountAmount: number;
  error?: string;
}> {
  const code = sanitizeText(codeRaw).toUpperCase().trim();
  if (!code) return { code: null, discountAmount: 0 };

  let coupon: any = null;
  if (isSupabaseOffline()) {
    const rows = await querySqlite(
      'SELECT * FROM discounts WHERE UPPER(code) = ? AND is_active = 1 LIMIT 1',
      [code]
    );
    coupon = rows[0] || null;
  } else {
    const supabase = createClient();
    const { data, error } = await supabase
      .from('coupons')
      .select('*')
      .eq('is_active', 1)
      .ilike('code', code)
      .limit(1);
    if (error) throw error;
    coupon = data?.[0] || null;
  }

  if (!coupon) {
    return { code: null, discountAmount: 0, error: 'Promo code is invalid or inactive.' };
  }
  if (coupon.expiry_date) {
    const expiry = new Date(coupon.expiry_date);
    if (!Number.isNaN(expiry.getTime()) && expiry.getTime() < Date.now()) {
      return { code: null, discountAmount: 0, error: 'This promo code has expired.' };
    }
  }
  if (Number(coupon.max_uses) > 0 && Number(coupon.times_used) >= Number(coupon.max_uses)) {
    return { code: null, discountAmount: 0, error: 'This promo code has reached its usage limit.' };
  }

  const minSpend = Number(coupon.min_spend) || 0;
  if (subtotal < minSpend) {
    return {
      code: null,
      discountAmount: 0,
      error: `Promo code ${coupon.code} requires a minimum order of Rs. ${minSpend}.`,
    };
  }

  const discountType = String(coupon.discount_type || 'percentage').toLowerCase();
  const discountValue = Number(coupon.discount_value ?? coupon.percentage ?? 0);
  const rawDiscount =
    discountType === 'percentage'
      ? Math.round(subtotal * (discountValue / 100))
      : Math.round(discountValue);

  return {
    code: String(coupon.code || code).toUpperCase(),
    discountAmount: Math.min(subtotal, Math.max(0, rawDiscount)),
  };
}

function generateOrderNumber(): string {
  const date = new Date();
  const year = date.getFullYear().toString().slice(-2);
  const month = (date.getMonth() + 1).toString().padStart(2, '0');
  const day = date.getDate().toString().padStart(2, '0');
  const random = Math.floor(Math.random() * 10000).toString().padStart(4, '0');
  return `KAW${year}${month}${day}${random}`;
}

async function ensureSqliteOrderSessionColumn() {
  const columns = await querySqlite<{ name?: string }>('PRAGMA table_info(orders)');
  if (columns.some((column) => column.name === 'session_id')) return;
  const result = await executeSqlite('ALTER TABLE orders ADD COLUMN session_id TEXT');
  if (!result.success) {
    const refreshedColumns = await querySqlite<{ name?: string }>('PRAGMA table_info(orders)');
    if (!refreshedColumns.some((column) => column.name === 'session_id')) {
      throw new Error('Could not add the guest-order session column');
    }
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await getSessionUser();
    const cookieStore = cookies();
    const body = await request.json();

    const customer_name = sanitizeText(body.customer_name || user?.name || (user as any)?.full_name || '');
    const customer_email = sanitizeEmail(body.customer_email || user?.email || '');
    const rawCustomerPhone = sanitizeText(body.customer_phone || user?.phone || '');
    const normalizedPhone = normalizeIndianPhone(rawCustomerPhone);
    const customer_phone = normalizedPhone.valid ? normalizedPhone.digits : rawCustomerPhone;
    const recipient_name = sanitizeText(body.recipient_name || customer_name);
    const recipient_phone = sanitizeText(body.recipient_phone || customer_phone);

    let addressLine1 = '';
    let normalizedAddressObj: Record<string, string> = {
      address_line_1: '',
      address_line_2: '',
      landmark: '',
      city: '',
      state: '',
      postal_code: '',
      country: 'India',
    };

    if (typeof body.recipient_address === 'string') {
      const trimmedAddr = sanitizeText(body.recipient_address);
      addressLine1 = trimmedAddr;
      normalizedAddressObj.address_line_1 = trimmedAddr;
    } else if (body.recipient_address && typeof body.recipient_address === 'object') {
      normalizedAddressObj = {
        address_line_1: sanitizeText(body.recipient_address.address_line_1 || ''),
        address_line_2: sanitizeText(body.recipient_address.address_line_2 || ''),
        landmark: sanitizeText(body.recipient_address.landmark || ''),
        city: sanitizeText(body.recipient_address.city || ''),
        state: sanitizeText(body.recipient_address.state || ''),
        postal_code: sanitizeText(body.recipient_address.postal_code || ''),
        country: sanitizeText(body.recipient_address.country || 'India') || 'India',
      };
      addressLine1 = normalizedAddressObj.address_line_1;
    }

    if (!customer_name || customer_name.length < 2) {
      return NextResponse.json({ success: false, error: 'Please enter your full name.' }, { status: 400 });
    }
    if (!customer_email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customer_email)) {
      return NextResponse.json({ success: false, error: 'Please enter a valid email address.' }, { status: 400 });
    }
    if (!normalizedPhone.valid) {
      return NextResponse.json(
        { success: false, error: 'Please enter a valid 10-digit mobile number.' },
        { status: 400 }
      );
    }
    if (!addressLine1 || addressLine1.length < 5) {
      return NextResponse.json({ success: false, error: 'Please enter a complete delivery address.' }, { status: 400 });
    }

    const rawItems = Array.isArray(body.items) ? body.items : [];
    if (rawItems.length === 0) {
      return NextResponse.json({ success: false, error: 'Your cart is empty.' }, { status: 400 });
    }

    const catalog = await loadAuthoritativeProducts();
    const requestedStock = new Map<number, { product: ServerCatalogProduct; qty: number }>();
    const authoritativeItems: any[] = [];
    let computedSubtotal = 0;

    for (const rawItem of rawItems) {
      const qty = Math.floor(Number(rawItem?.quantity ?? rawItem?.qty ?? 1));
      if (!Number.isFinite(qty) || qty <= 0 || qty > 50) {
        return NextResponse.json({ success: false, error: 'Invalid item quantity in cart.' }, { status: 400 });
      }

      const customParts = Array.isArray(rawItem?.custom_hamper?.parts)
        ? rawItem.custom_hamper.parts
        : Array.isArray(rawItem?.parts)
          ? rawItem.parts
          : null;

      if (customParts && customParts.length > 0) {
        const resolvedParts: any[] = [];
        let boxUnitPrice = 0;

        for (const rawPart of customParts) {
          const partQty = Math.max(1, Math.floor(Number(rawPart?.quantity ?? rawPart?.qty ?? 1)));
          const partProduct = resolveCatalogProduct(
            rawPart?.product_id ?? rawPart?.dbId ?? rawPart?.id,
            rawPart?.slug,
            catalog
          );
          if (!partProduct) {
            return NextResponse.json(
              { success: false, error: 'One or more custom box items are no longer available.' },
              { status: 400 }
            );
          }
          const needQty = partQty * qty;
          const prev = requestedStock.get(partProduct.id)?.qty || 0;
          requestedStock.set(partProduct.id, { product: partProduct, qty: prev + needQty });

          boxUnitPrice += partProduct.price * partQty;
          resolvedParts.push({
            product_id: partProduct.id,
            slug: partProduct.slug,
            name: partProduct.name,
            price: partProduct.price,
            quantity: partQty,
            image: partProduct.images[0] || '',
          });
        }

        const lineTotal = boxUnitPrice * qty;
        computedSubtotal += lineTotal;
        const boxName = sanitizeText(rawItem?.name || rawItem?.custom_hamper?.name || 'Custom Gift Box');
        const boxMessage = sanitizeText(
          rawItem?.custom_hamper?.message || rawItem?.message || ''
        );

        authoritativeItems.push({
          id: sanitizeText(rawItem?.id || `custom-${Date.now()}-${authoritativeItems.length + 1}`),
          product_id: null,
          quantity: qty,
          price: boxUnitPrice,
          price_at_purchase: boxUnitPrice,
          total_price: lineTotal,
          name: boxName,
          image: resolvedParts[0]?.image || '',
          custom_hamper: {
            name: boxName,
            boxId: sanitizeText(rawItem?.custom_hamper?.boxId || rawItem?.boxId || ''),
            message: boxMessage,
            parts: resolvedParts,
          },
        });
      } else {
        const product = resolveCatalogProduct(
          rawItem?.product_id ?? rawItem?.dbId ?? rawItem?.product?.id ?? rawItem?.id,
          rawItem?.slug ?? rawItem?.product?.slug,
          catalog
        );
        if (!product) {
          return NextResponse.json(
            { success: false, error: 'One or more products in your cart could not be verified.' },
            { status: 400 }
          );
        }

        const prev = requestedStock.get(product.id)?.qty || 0;
        requestedStock.set(product.id, { product, qty: prev + qty });

        const lineTotal = product.price * qty;
        computedSubtotal += lineTotal;

        authoritativeItems.push({
          id: sanitizeText(rawItem?.id || `item-${product.id}`),
          product_id: product.id,
          quantity: qty,
          price: product.price,
          price_at_purchase: product.price,
          total_price: lineTotal,
          name: product.name,
          image: product.images[0] || '',
          product: {
            id: String(product.id),
            name: product.name,
            slug: product.slug,
            price: product.price,
            images: product.images,
          },
          custom_hamper: null,
        });
      }
    }

    for (const { product, qty } of Array.from(requestedStock.values())) {
      if (product.stock !== null && product.stock < qty) {
        return NextResponse.json(
          {
            success: false,
            error:
              product.stock <= 0
                ? `${product.name} is currently out of stock.`
                : `Only ${product.stock} left in stock for ${product.name}.`,
          },
          { status: 400 }
        );
      }
    }

    const promoResult = await computePromoDiscount(String(body.promo_code || ''), computedSubtotal);
    if (promoResult.error) {
      return NextResponse.json({ success: false, error: promoResult.error }, { status: 400 });
    }

    const freeShippingThreshold = await loadFreeShippingThreshold();
    const totals = calculateOrderTotals({
      subtotal: computedSubtotal,
      discountAmount: promoResult.discountAmount,
      freeShippingThreshold,
      standardShippingFee: STANDARD_SHIPPING_FEE,
    });

    if (!Number.isFinite(totals.totalAmount) || totals.totalAmount <= 0) {
      return NextResponse.json({ success: false, error: 'Invalid order amount.' }, { status: 400 });
    }

    const subtotal = totals.subtotal;
    const shipping_amount = totals.shippingAmount;
    const packaging_amount = 0;
    const total_amount = totals.totalAmount;
    const recipient_address = JSON.stringify(normalizedAddressObj);
    const payment_method = sanitizeText(body.payment_method || 'razorpay');
    const normalizedPaymentMethod = payment_method.toLowerCase();
    const initialOrderStatus = normalizedPaymentMethod.includes('razorpay') ? 'pending_payment' : 'confirmed';
    const delivery_date = sanitizeText(
      body.delivery_date || new Date(Date.now() + 86400000 * 2).toISOString().split('T')[0]
    );
    const delivery_slot = sanitizeText(body.delivery_slot || 'morning');
    const gift_message = sanitizeText(body.gift_message || '');
    const packaging_type = sanitizeText(body.packaging_type || 'standard');
    const baseNotes = sanitizeText(body.notes || '');
    const promoNote = promoResult.code
      ? `Promo: ${promoResult.code} (-INR ${promoResult.discountAmount})`
      : '';
    const notes = [baseNotes, promoNote].filter(Boolean).join(' | ');

    const orderNumber = generateOrderNumber();
    const sessionId = cookieStore.get('session_id')?.value || uuidv4();

    // Only deduplicate retries that pass an explicit request idempotency key
    const explicitIdempKey = request.headers.get('idempotency-key')?.trim() || '';
    if (explicitIdempKey) {
      const idempCheck = checkIdempotency(explicitIdempKey);
      if (idempCheck.isDuplicate && idempCheck.entry?.status === 'completed' && idempCheck.entry.response) {
        return NextResponse.json(idempCheck.entry.response);
      }
    }

    const deliveryDateVal = delivery_date || new Date(Date.now() + 86400000 * 2).toISOString().split('T')[0];
    const orderItems = authoritativeItems;
    const itemsJson = JSON.stringify(orderItems);
    const initialPaymentDetails = JSON.stringify({
      promo_code: promoResult.code,
      discount_amount: promoResult.discountAmount,
      free_shipping_threshold: freeShippingThreshold,
      created_source: 'storefront_checkout',
    });
    const numericUserId = user?.id != null && /^\d+$/.test(String(user.id)) ? Number(user.id) : null;

    // Use the configured backend as the single source of truth.
    if (!isSupabaseOffline()) {
    try {
      const supabase = createClient();
      const { data: order, error: orderError } = await supabase
        .from('orders')
        .insert({
          order_number: orderNumber,
          user_id: numericUserId,
          session_id: numericUserId ? null : sessionId,
          customer_name,
          customer_email,
          customer_phone,
          subtotal,
          shipping_amount,
          packaging_amount,
          total_amount,
          payment_method,
          payment_status: 'pending',
          order_status: initialOrderStatus,
          payment_details: initialPaymentDetails,
          recipient_name,
          recipient_phone,
          recipient_address,
          delivery_date: deliveryDateVal,
          delivery_slot,
          delivery_time_slot: delivery_slot,
          gift_message,
          packaging_type,
          notes,
          items: itemsJson,
        })
        .select()
        .single();

      if (!orderError && order) {
        if (orderItems.length > 0) {
          try {
            const itemRows = orderItems.map((it: any) => {
              const qty = Number(it.quantity || 1);
              const unitPrice = Number(it.price_at_purchase ?? it.price ?? 0);
              const totalPrice = Number(it.total_price || unitPrice * qty);
              const rawPid = it.product_id ?? it.product?.id;
              const numericPid = rawPid != null && /^\d+$/.test(String(rawPid)) ? Number(rawPid) : null;
              return {
                order_id: order.id,
                product_id: numericPid,
                quantity: qty,
                price: unitPrice,
                total_price: totalPrice,
                name: sanitizeText(it.name || it.product?.name || it.custom_hamper?.name || 'Gift item'),
                image: it.image || it.product?.images?.[0] || null,
                custom_items: it.custom_hamper ? JSON.stringify(it.custom_hamper) : null,
              };
            });
            await supabase.from('order_items').insert(itemRows);
          } catch (oiErr) {
            console.warn('Could not sync normalized order_items rows:', oiErr);
          }
        }
        const productsMap = await getProductsMap();
        const formatted = formatOrderRecord(order, productsMap);
        const successPayload = {
          success: true,
          message: 'Order created successfully',
          data: {
            ...formatted,
            discount_amount: promoResult.discountAmount,
            promo_code: promoResult.code,
          },
        };
        if (explicitIdempKey) completeIdempotency(explicitIdempKey, successPayload);
        backgroundQueue.enqueue('send_order_email', {
          orderNumber,
          customer_email,
          total_amount,
        });
        const response = NextResponse.json(successPayload);
        if (!numericUserId) response.cookies.set('session_id', sessionId, {
          httpOnly: true,
          sameSite: 'lax',
          secure: process.env.NODE_ENV === 'production',
          maxAge: 60 * 60 * 24 * 30,
          path: '/',
        });
        return response;
      } else if (orderError) {
        console.warn('Supabase order insert error:', orderError.message);
      }
    } catch (err) {
      console.warn('Supabase client error:', err);
    }
    if (explicitIdempKey) releaseIdempotency(explicitIdempKey);
    return NextResponse.json({ success: false, error: 'The order could not be saved. Please try again.' }, { status: 500 });
    }

    // SQLite is used only when explicitly selected for this deployment.
    await ensureSqliteOrderSessionColumn();
    const sqliteResult = await executeSqlite(
      `INSERT INTO orders (
        order_number, user_id, session_id, customer_name, customer_email, recipient_name,
        recipient_address, delivery_date, gift_message, items, total_amount,
        payment_status, order_status, created_at, delivery_time_slot,
        payment_method
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), ?, ?)`,
      [
        orderNumber,
        numericUserId,
        numericUserId ? null : sessionId,
        customer_name,
        customer_email,
        recipient_name,
        recipient_address,
        delivery_date,
        gift_message,
        itemsJson,
        total_amount,
        'Pending',
        initialOrderStatus,
        delivery_slot,
        payment_method,
      ]
    );
    if (!sqliteResult.success) throw new Error('SQLite order save failed');

    const sqliteRows = await querySqlite(`SELECT * FROM orders WHERE order_number = ?`, [orderNumber]);
    const createdOrder = sqliteRows[0];
    if (!createdOrder) throw new Error('Saved SQLite order could not be read back');

    const formattedOrder = {
      id: String(createdOrder.id),
      order_number: createdOrder.order_number,
      customer_name: createdOrder.customer_name,
      customer_email: createdOrder.customer_email,
      customer_phone: customer_phone,
      recipient_name: createdOrder.recipient_name,
      recipient_address: normalizedAddressObj,
      delivery_date: createdOrder.delivery_date,
      delivery_slot: createdOrder.delivery_time_slot,
      gift_message: createdOrder.gift_message,
      total_amount: createdOrder.total_amount,
      subtotal,
      discount_amount: promoResult.discountAmount,
      promo_code: promoResult.code,
      shipping_amount,
      packaging_amount,
      currency: 'INR',
      payment_status: createdOrder.payment_status?.toLowerCase().includes('paid') ? 'paid' : 'pending',
      order_status: initialOrderStatus,
      tracking_number: createdOrder.tracking_number || null,
      tracking_url: null,
      created_at: createdOrder.created_at || new Date().toISOString(),
      items: orderItems,
    };

    const successPayload = {
      success: true,
      message: 'Order created successfully',
      data: formattedOrder,
    };
    if (explicitIdempKey) completeIdempotency(explicitIdempKey, successPayload);
    backgroundQueue.enqueue('send_order_email', {
      orderNumber,
      customer_email,
      total_amount,
    });
    const response = NextResponse.json(successPayload);
    if (!numericUserId) response.cookies.set('session_id', sessionId, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      maxAge: 60 * 60 * 24 * 30,
      path: '/',
    });
    return response;
  } catch (error) {
    console.error('Create order API error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to process order' },
      { status: 500 }
    );
  }
}

// Helper to load products for enriching order items
async function getProductsMap(): Promise<Map<string, any>> {
  const map = new Map<string, any>();
  if (isSupabaseOffline()) {
    const sqliteProds = await querySqlite(`SELECT id, name, price, images FROM products`);
    for (const product of sqliteProds || []) {
      let images: string[] = [];
      try { images = typeof product.images === 'string' ? JSON.parse(product.images) : (product.images || []); } catch {}
      map.set(String(product.id), { ...product, slug: product.name?.toLowerCase().replace(/[^a-z0-9]+/g, '-'), images: Array.isArray(images) ? images : [] });
    }
    return map;
  }

  {
    const supabase = createClient();
    const { data: prods, error } = await supabase.from('products').select('id, name, slug, price, images');
    if (error) throw error;
    if (prods) {
      for (const p of prods) {
        let imgs: string[] = [];
        try {
          imgs = typeof p.images === 'string' ? JSON.parse(p.images) : (p.images || []);
        } catch {}
        map.set(String(p.id), { ...p, images: imgs });
      }
    }
  }

  return map;
}

function formatOrderRecord(o: any, productsMap: Map<string, any>) {
  // Parse address
  let addr = {
    address_line_1: '',
    address_line_2: '',
    landmark: '',
    city: '',
    state: '',
    postal_code: '',
    country: 'India',
  };
  try {
    if (typeof o.recipient_address === 'string') {
      if (o.recipient_address.startsWith('{')) {
        addr = { ...addr, ...JSON.parse(o.recipient_address) };
      } else {
        addr.address_line_1 = o.recipient_address;
      }
    } else if (typeof o.recipient_address === 'object' && o.recipient_address !== null) {
      addr = { ...addr, ...o.recipient_address };
    }
  } catch {}

  // Parse items
  let rawItems: any[] = [];
  try {
    if (typeof o.items === 'string') {
      rawItems = JSON.parse(o.items);
    } else if (Array.isArray(o.items)) {
      rawItems = o.items;
    }
  } catch {}

  const rawAmount = Number(o.total_amount) || 0;

  const normalizedItems = (rawItems || []).map((it: any, idx: number) => {
    const pId = String(it.product_id || it.product?.id || it.id || '');
    const matched = productsMap.get(pId) || null;

    const itemName = (it.name && it.name !== 'Custom Hamper')
      ? it.name
      : (it.product?.name || matched?.name || it.custom_hamper?.name || 'Gift item');

    const itemPrice = Number(it.price_at_purchase ?? it.price ?? matched?.price ?? 0);
    const itemQty = Number(it.quantity || it.qty || 1);

    let itemImgs: string[] = [];
    if (Array.isArray(it.product?.images) && it.product.images.length > 0) {
      itemImgs = it.product.images;
    } else if (matched && Array.isArray(matched.images) && matched.images.length > 0) {
      itemImgs = matched.images;
    } else if (it.image) {
      itemImgs = [it.image];
    }

    return {
      id: it.id || `item-${o.id}-${idx + 1}`,
      quantity: itemQty,
      price_at_purchase: itemPrice,
      total_price: Number(it.total_price || (itemPrice * itemQty)),
      product: {
        id: pId || String(idx + 1),
        name: itemName,
        slug: matched?.slug || it.product?.slug || '',
        images: itemImgs,
        price: itemPrice,
      },
      custom_hamper: it.custom_hamper || null,
    };
  });

  // Parse payment details & receipt
  let paymentDetails: any = null;
  try {
    if (typeof o.payment_details === 'string' && o.payment_details.startsWith('{')) {
      paymentDetails = JSON.parse(o.payment_details);
    } else if (typeof o.payment_details === 'object') {
      paymentDetails = o.payment_details;
    }
  } catch {}

  const paymentStatus = String(paymentDetails?.status || o.payment_status || 'pending').toLowerCase();
  const isPaid = paymentStatus === 'paid' || paymentStatus === 'captured';
  const actualPaymentId = o.payment_id || paymentDetails?.id || null;

  const receipt = isPaid && actualPaymentId ? {
    receipt_id: `REC-${String(actualPaymentId).slice(-8).toUpperCase()}`,
    order_id: String(o.id),
    order_number: o.order_number,
    payment_id: actualPaymentId,
    razorpay_order_id: paymentDetails?.order_id || null,
    gateway: 'Razorpay',
    amount: rawAmount,
    currency: 'INR',
    status: paymentStatus,
    payment_method: o.payment_method || paymentDetails?.method || 'Not recorded',
    upi: {
      vpa: paymentDetails?.vpa || null,
      rrn: paymentDetails?.acquirer_data?.rrn || null,
      upi_transaction_id: paymentDetails?.acquirer_data?.upi_transaction_id || null,
    },
    customer: {
      name: o.customer_name || o.recipient_name || 'Valued Customer',
      email: o.customer_email || null,
      contact: o.customer_phone || o.recipient_phone || null,
    },
    merchant: {
      name: 'Kawaiora Hampers',
    },
    paid_at: o.confirmed_at || o.created_at || new Date().toISOString(),
  } : null;

  return {
    id: String(o.id),
    order_number: o.order_number,
    created_at: o.created_at || new Date().toISOString(),
    confirmed_at: o.confirmed_at || o.created_at || new Date().toISOString(),
    shipped_at: o.shipped_at || null,
    delivered_at: o.delivered_at || (o.order_status?.toLowerCase().includes('deliver') ? o.created_at : null),
    cancelled_at: o.cancelled_at || (o.order_status?.toLowerCase().includes('cancel') ? (o.cancelled_at || o.created_at) : null),
    total_amount: rawAmount,
    subtotal: Number(o.subtotal) || rawAmount,
    shipping_amount: Number(o.shipping_amount) || 0,
    packaging_amount: Number(o.packaging_amount) || 0,
    customization_amount: Number(o.cod_fee) || 0,
    currency: 'INR',
    payment_status: isPaid ? 'paid' : paymentStatus,
    payment_method: o.payment_method || paymentDetails?.method || null,
    payment_id: o.payment_id || null,
    payment_details: paymentDetails,
    receipt,
    order_status: (o.order_status ? o.order_status.toLowerCase() : 'confirmed'),
    customer_name: o.customer_name || 'Valued Customer',
    customer_email: o.customer_email || '',
    customer_phone: o.customer_phone || '',
    recipient_name: o.recipient_name || o.customer_name || 'Valued Customer',
    recipient_phone: o.recipient_phone || o.customer_phone || '',
    recipient_address: addr,
    delivery_date: o.delivery_date || new Date(Date.now() + 86400000 * 2).toISOString().split('T')[0],
    delivery_slot: o.delivery_time_slot || o.delivery_slot || 'morning',
    gift_message: o.gift_message || null,
    packaging_type: o.packaging_type || 'standard',
    tracking_number: o.tracking_number || null,
    tracking_url: o.tracking_url || null,
    notes: o.notes || null,
    items: normalizedItems,
  };
}

export async function GET(request: NextRequest) {
  try {
    const user = await getSessionUser();
    const { searchParams } = new URL(request.url);
    const orderId = searchParams.get('id');
    const sessionId = cookies().get('session_id')?.value;
    const productsMap = await getProductsMap();

    if (orderId) {
      let rawOrder: any = null;
      if (isSupabaseOffline()) {
        const sqliteOrders = await querySqlite(
          `SELECT * FROM orders WHERE id = ? OR order_number = ? LIMIT 1`,
          [orderId, orderId]
        );
        rawOrder = sqliteOrders[0] || null;
      } else {
        const supabase = createClient();
        const isNumericId = /^\d+$/.test(orderId);
        const { data, error } = await supabase
          .from('orders')
          .select('*')
          .eq(isNumericId ? 'id' : 'order_number', isNumericId ? Number(orderId) : orderId)
          .limit(1);
        if (error) throw error;
        rawOrder = data?.[0] || null;
      }

      if (!rawOrder) return NextResponse.json({ success: false, error: 'Order not found' }, { status: 404 });
      const ownsOrder = user
        ? user.role === 'admin' || String(rawOrder.user_id || '') === String(user.id) || Boolean(user.email && String(rawOrder.customer_email || '').toLowerCase() === user.email.toLowerCase())
        : Boolean(sessionId && rawOrder.session_id && String(rawOrder.session_id) === sessionId);
      if (!ownsOrder) return NextResponse.json({ success: false, error: 'Order not found' }, { status: 404 });

      return NextResponse.json({ success: true, data: formatOrderRecord(rawOrder, productsMap) });
    }

    let rawOrders: any[] = [];
    if (isSupabaseOffline()) {
      if (user?.role === 'admin') {
        rawOrders = await querySqlite(`SELECT * FROM orders ORDER BY created_at DESC LIMIT 100`);
      } else if (user) {
        rawOrders = await querySqlite(
          `SELECT * FROM orders WHERE user_id = ? OR LOWER(customer_email) = LOWER(?) ORDER BY created_at DESC LIMIT 100`,
          [user.id, user.email || '']
        );
      } else if (sessionId) {
        await ensureSqliteOrderSessionColumn();
        rawOrders = await querySqlite(
          `SELECT * FROM orders WHERE session_id = ? ORDER BY created_at DESC LIMIT 100`,
          [sessionId]
        );
      }
    } else {
      const supabase = createClient();
      if (user?.role === 'admin') {
        const { data, error } = await supabase.from('orders').select('*').order('created_at', { ascending: false }).limit(100);
        if (error) throw error;
        rawOrders = data || [];
      } else if (user) {
        const userQuery = supabase.from('orders').select('*').eq('user_id', user.id).order('created_at', { ascending: false }).limit(100);
        const emailQuery = user.email
          ? supabase.from('orders').select('*').eq('customer_email', user.email).order('created_at', { ascending: false }).limit(100)
          : Promise.resolve({ data: [], error: null });
        const [byUser, byEmail] = await Promise.all([userQuery, emailQuery]);
        if (byUser.error) throw byUser.error;
        if (byEmail.error) throw byEmail.error;
        rawOrders = Array.from(new Map([...(byUser.data || []), ...(byEmail.data || [])].map((order: any) => [String(order.id), order])).values());
      } else if (sessionId) {
        const { data, error } = await supabase
          .from('orders')
          .select('*')
          .eq('session_id', sessionId)
          .order('created_at', { ascending: false })
          .limit(100);
        if (error) throw error;
        rawOrders = data || [];
      }
    }

    return NextResponse.json({
      success: true,
      data: rawOrders.map((order) => formatOrderRecord(order, productsMap)),
    });
  } catch (error) {
    console.error('Get orders API error:', error);
    return NextResponse.json({ success: false, error: 'Failed to retrieve orders' }, { status: 500 });
  }
}
