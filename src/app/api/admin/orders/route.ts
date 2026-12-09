import { NextRequest, NextResponse } from 'next/server';
import { createClient, isSupabaseOffline } from '@/lib/supabase/server';
import { querySqlite } from '@/lib/sqlite';
import { getSessionUser } from '@/lib/auth';
import { parseOrderItemsSummary, SettledOrderItemSummary } from '@/lib/razorpay-order-settlement';

export const dynamic = 'force-dynamic';

function parseRecipientAddress(raw: unknown): Record<string, string> {
  const fallback = {
    address_line_1: '',
    address_line_2: '',
    landmark: '',
    city: '',
    state: '',
    postal_code: '',
    country: 'India',
  };
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return { ...fallback, ...(raw as Record<string, string>) };
  }
  if (typeof raw === 'string' && raw.trim()) {
    if (raw.trim().startsWith('{')) {
      try {
        return { ...fallback, ...JSON.parse(raw) };
      } catch {
        return { ...fallback, address_line_1: raw };
      }
    }
    return { ...fallback, address_line_1: raw };
  }
  return fallback;
}

function parsePaymentDetailsSummary(raw: unknown): Record<string, any> | null {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as Record<string, any>;
  }
  if (typeof raw === 'string' && raw.trim().startsWith('{')) {
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }
  return null;
}

function formatOrderRow(o: any, normalizedOrderItems?: SettledOrderItemSummary[]) {
  const normalizedAmount = Number(o.total_amount) || 0;
  const orderStatus = (o.order_status || 'confirmed').toLowerCase();
  const pStatus = (o.payment_status || 'pending').toLowerCase();
  const parsedFromJson = parseOrderItemsSummary(o.items);
  const items = parsedFromJson.length > 0 ? parsedFromJson : (normalizedOrderItems || []);
  const paymentDetails = parsePaymentDetailsSummary(o.payment_details);

  return {
    id: String(o.id),
    order_number: o.order_number,
    created_at: o.created_at || new Date().toISOString(),
    confirmed_at: o.confirmed_at || null,
    shipped_at: o.shipped_at || null,
    delivered_at: o.delivered_at || null,
    cancelled_at: o.cancelled_at || null,
    total_amount: Math.round(normalizedAmount),
    subtotal: Number(o.subtotal) || normalizedAmount,
    shipping_amount: Number(o.shipping_amount) || 0,
    packaging_amount: Number(o.packaging_amount) || 0,
    discount_amount: Number(paymentDetails?.discount_amount || 0),
    promo_code: paymentDetails?.promo_code ? String(paymentDetails.promo_code) : null,
    order_status: orderStatus,
    payment_status: pStatus,
    payment_method: o.payment_method || null,
    payment_id: o.payment_id || paymentDetails?.id || null,
    payment_details: paymentDetails
      ? {
          id: paymentDetails.id || o.payment_id || null,
          order_id: paymentDetails.order_id || null,
          status: paymentDetails.status || pStatus,
          method: paymentDetails.method || o.payment_method || null,
          vpa: paymentDetails.vpa || null,
          bank: paymentDetails.bank || null,
          card: paymentDetails.card
            ? {
                last4: paymentDetails.card.last4,
                network: paymentDetails.card.network,
              }
            : null,
          rrn:
            paymentDetails.acquirer_data?.rrn ||
            paymentDetails.acquirer_data?.upi_transaction_id ||
            null,
        }
      : null,
    customer_name: o.customer_name || 'Customer',
    customer_email: o.customer_email || '',
    customer_phone: o.customer_phone || '',
    recipient_name: o.recipient_name || o.customer_name || 'Customer',
    recipient_phone: o.recipient_phone || o.customer_phone || '',
    recipient_address: parseRecipientAddress(o.recipient_address),
    delivery_date: o.delivery_date || null,
    delivery_slot: o.delivery_time_slot || o.delivery_slot || null,
    gift_message: o.gift_message || null,
    notes: o.notes || null,
    tracking_number: o.tracking_number || null,
    tracking_url: o.tracking_url || null,
    items,
    profiles: {
      name: o.customer_name || 'Customer',
      email: o.customer_email || '',
      avatar_url: null,
    },
  };
}

function getOrderSortConfig(sort: string): { column: 'created_at' | 'total_amount'; ascending: boolean } {
  switch (sort) {
    case 'created_at.asc':
      return { column: 'created_at', ascending: true };
    case 'total_amount.desc':
      return { column: 'total_amount', ascending: false };
    case 'total_amount.asc':
      return { column: 'total_amount', ascending: true };
    case 'created_at.desc':
    default:
      return { column: 'created_at', ascending: false };
  }
}

export async function GET(request: NextRequest) {
  try {
    const user = await getSessionUser();

    if (!user || user.role !== 'admin') {
      return NextResponse.json(
        { success: false, error: 'Unauthorized' },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(request.url);
    const page = Math.max(1, parseInt(searchParams.get('page') || '1') || 1);
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get('limit') || '20') || 20));
    const search = searchParams.get('search')?.trim() || '';
    const status = searchParams.get('status')?.trim().toLowerCase() || '';
    const paymentStatus = searchParams.get('payment_status')?.trim().toLowerCase() || '';
    const sort = searchParams.get('sort')?.trim() || 'created_at.desc';
    const { column, ascending } = getOrderSortConfig(sort);

    if (isSupabaseOffline()) {
      let where = '1=1';
      const params: any[] = [];
      if (search) {
        where += ' AND (order_number LIKE ? OR customer_name LIKE ? OR customer_email LIKE ?)';
        params.push(`%${search}%`, `%${search}%`, `%${search}%`);
      }
      if (status) {
        where += ' AND LOWER(order_status) = ?';
        params.push(status);
      }
      if (paymentStatus) {
        where += ' AND LOWER(payment_status) = ?';
        params.push(paymentStatus);
      }
      const orderClause = `${column} ${ascending ? 'ASC' : 'DESC'}`;
      const countRows = await querySqlite<{ total: number }>(`SELECT COUNT(*) AS total FROM orders WHERE ${where}`, params);
      const orders = await querySqlite(
        `SELECT * FROM orders WHERE ${where} ORDER BY ${orderClause} LIMIT ? OFFSET ?`,
        [...params, limit, (page - 1) * limit]
      );
      const total = Number(countRows[0]?.total) || 0;
      return NextResponse.json({
        success: true,
        data: orders.map((order) => formatOrderRow(order)),
        pagination: { page, limit, total, total_pages: Math.ceil(total / limit) || 1 },
      });
    }

    try {
      const supabase = createClient();
      let query = supabase
        .from('orders')
        .select('*', { count: 'exact' })
        .order(column, { ascending })
        .range((page - 1) * limit, page * limit - 1);

      if (search) {
        const safeSearch = search.replace(/[^A-Za-z0-9@._ -]/g, '').trim();
        if (safeSearch) query = query.or(`order_number.ilike.%${safeSearch}%,customer_name.ilike.%${safeSearch}%,customer_email.ilike.%${safeSearch}%`);
      }
      if (status) {
        query = query.eq('order_status', status);
      }
      if (paymentStatus) {
        query = query.eq('payment_status', paymentStatus);
      }

      const { data: orders, error, count } = await query;
      if (error) throw error;
      if (orders) {
        const orderItemsByOrderId = new Map<string, SettledOrderItemSummary[]>();
        const numericIds = orders
          .map((o: any) => Number(o.id))
          .filter((id: number) => Number.isFinite(id));
        if (numericIds.length > 0) {
          try {
            const { data: itemRows } = await supabase
              .from('order_items')
              .select('id, order_id, product_id, quantity, price, total_price, name, image, custom_items')
              .in('order_id', numericIds);
            for (const row of itemRows || []) {
              const key = String(row.order_id);
              const existing = orderItemsByOrderId.get(key) || [];
              let customHamper = null;
              if (typeof row.custom_items === 'string' && row.custom_items.trim().startsWith('{')) {
                try {
                  customHamper = JSON.parse(row.custom_items);
                } catch {
                  customHamper = null;
                }
              }
              existing.push({
                id: String(row.id),
                product_id: row.product_id != null ? Number(row.product_id) : null,
                name: String(row.name || 'Gift item'),
                quantity: Number(row.quantity || 1),
                price: Number(row.price || 0),
                total_price: Number(row.total_price || 0),
                image: String(row.image || ''),
                custom_hamper: customHamper,
              });
              orderItemsByOrderId.set(key, existing);
            }
          } catch (itemsErr) {
            console.warn('Could not load order_items enrichment:', itemsErr);
          }
        }

        const total = count != null ? count : orders.length;
        const response = NextResponse.json({
          success: true,
          data: orders.map((order: any) =>
            formatOrderRow(order, orderItemsByOrderId.get(String(order.id)))
          ),
          pagination: {
            page,
            limit,
            total,
            total_pages: Math.ceil(total / limit) || 1,
          },
        });
        response.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
        return response;
      }
    } catch (error) {
      console.error('Admin orders query failed:', error);
      return NextResponse.json({ success: false, error: 'Could not load orders from the configured database.' }, { status: 500 });
    }
  } catch (error) {
    console.error('Admin orders API error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to fetch orders' },
      { status: 500 }
    );
  }
}
