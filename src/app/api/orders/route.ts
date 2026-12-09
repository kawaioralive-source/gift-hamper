import { NextRequest, NextResponse } from 'next/server';
import { createClient, isSupabaseOffline } from '@/lib/supabase/server';
import { querySqlite, executeSqlite } from '@/lib/sqlite';
import { getSessionUser } from '@/lib/auth';
import { sanitizeText, sanitizeEmail } from '@/lib/sanitize';
import { checkIdempotency, completeIdempotency, releaseIdempotency } from '@/lib/idempotency';
import { backgroundQueue } from '@/lib/queue';
import { cookies } from 'next/headers';
import { v4 as uuidv4 } from 'uuid';

export const dynamic = 'force-dynamic';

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

    const customer_name = sanitizeText(body.customer_name || user?.name || (user as any)?.full_name || 'Customer');
    const customer_email = sanitizeEmail(body.customer_email || user?.email || '');
    const customer_phone = sanitizeText(body.customer_phone || user?.phone || '');
    const recipient_name = sanitizeText(body.recipient_name || customer_name);
    const recipient_phone = sanitizeText(body.recipient_phone || customer_phone);
    const recipient_address = typeof body.recipient_address === 'string'
      ? sanitizeText(body.recipient_address)
      : JSON.stringify(body.recipient_address || {});

    const rawSubtotal = Number(body.subtotal);
    const rawShipping = Number(body.shipping_amount);
    const rawPackaging = Number(body.packaging_amount);
    const subtotal = Number.isFinite(rawSubtotal) && rawSubtotal >= 0 ? rawSubtotal : 0;
    const shipping_amount = Number.isFinite(rawShipping) && rawShipping >= 0 ? rawShipping : 0;
    const packaging_amount = Number.isFinite(rawPackaging) && rawPackaging >= 0 ? rawPackaging : 0;
    const rawTotal = body.total_amount !== undefined ? Number(body.total_amount) : subtotal + shipping_amount + packaging_amount;
    if (!Number.isFinite(rawTotal) || rawTotal <= 0) {
      return NextResponse.json({ success: false, error: 'Invalid order amount.' }, { status: 400 });
    }
    const total_amount = rawTotal;
    const payment_method = sanitizeText(body.payment_method || 'razorpay');
    const delivery_date = body.delivery_date || new Date(Date.now() + 86400000 * 2).toISOString().split('T')[0];
    const delivery_slot = sanitizeText(body.delivery_slot || 'morning');
    const gift_message = sanitizeText(body.gift_message || '');
    const packaging_type = sanitizeText(body.packaging_type || 'standard');
    const notes = sanitizeText(body.notes || '');

    const orderNumber = generateOrderNumber();
    const sessionId = cookieStore.get('session_id')?.value || uuidv4();

    // Idempotency check: prevent duplicate submissions of identical orders within 30s
    const idempotencyKey = request.headers.get('idempotency-key') || `${user?.id || sessionId}_${total_amount}_${customer_email}`;
    const idempCheck = checkIdempotency(idempotencyKey);
    if (idempCheck.isDuplicate && idempCheck.entry?.status === 'completed' && idempCheck.entry.response) {
      return NextResponse.json(idempCheck.entry.response);
    }

    const deliveryDateVal = delivery_date || new Date(Date.now() + 86400000 * 2).toISOString().split('T')[0];
    const orderItems = Array.isArray(body.items) ? body.items : [];
    const itemsJson = JSON.stringify(orderItems);

    // Use the configured backend as the single source of truth.
    if (!isSupabaseOffline()) {
    try {
      const supabase = createClient();
      const { data: order, error: orderError } = await supabase
        .from('orders')
        .insert({
          order_number: orderNumber,
          user_id: user?.id || null,
          session_id: user ? null : sessionId,
          customer_name,
          customer_email,
          customer_phone,
          subtotal,
          shipping_amount,
          packaging_amount,
          total_amount,
          payment_method,
          payment_status: 'pending',
          order_status: 'confirmed',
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
              const qty = Number(it.quantity || it.qty || 1);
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
          data: formatted,
        };
        completeIdempotency(idempotencyKey, successPayload);
        backgroundQueue.enqueue('send_order_email', {
          orderNumber,
          customer_email,
          total_amount,
        });
        const response = NextResponse.json(successPayload);
        if (!user) response.cookies.set('session_id', sessionId, {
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
    releaseIdempotency(idempotencyKey);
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
        user?.id || null,
        user ? null : sessionId,
        customer_name,
        customer_email,
        recipient_name,
        recipient_address,
        delivery_date,
        gift_message,
        itemsJson,
        total_amount,
        'Pending',
        'Confirmed',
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
      recipient_address: typeof recipient_address === 'string' && recipient_address.startsWith('{')
        ? JSON.parse(recipient_address)
        : { address_line_1: recipient_address, city: '', state: '', postal_code: '', country: 'India' },
      delivery_date: createdOrder.delivery_date,
      delivery_slot: createdOrder.delivery_time_slot,
      gift_message: createdOrder.gift_message,
      total_amount: createdOrder.total_amount,
      subtotal,
      shipping_amount,
      packaging_amount,
      currency: 'INR',
      payment_status: createdOrder.payment_status?.toLowerCase().includes('paid') ? 'paid' : 'pending',
      order_status: 'confirmed',
      tracking_number: createdOrder.tracking_number || null,
      tracking_url: null,
      created_at: createdOrder.created_at || new Date().toISOString(),
      items: orderItems.map((it: any, idx: number) => ({
            id: it.id || `item-${idx + 1}`,
            quantity: it.quantity || 1,
            price_at_purchase: it.price_at_purchase ?? it.price ?? it.total_price ?? (total_amount / (orderItems.length || 1)),
            total_price: (it.price ?? it.total_price ?? 0) * (it.quantity || 1),
            product: it.product || {
              id: it.product_id || String(idx + 1),
              name: it.name || it.product_name || (it.custom_hamper?.name || 'Artisan Hamper'),
              price: it.price ?? it.total_price ?? 0,
            },
            custom_hamper: it.custom_hamper,
          })),
    };

    const successPayload = {
      success: true,
      message: 'Order created successfully',
      data: formattedOrder,
    };
    completeIdempotency(idempotencyKey, successPayload);
    backgroundQueue.enqueue('send_order_email', {
      orderNumber,
      customer_email,
      total_amount,
    });
    const response = NextResponse.json(successPayload);
    if (!user) response.cookies.set('session_id', sessionId, {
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
