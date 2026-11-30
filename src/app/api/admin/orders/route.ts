import { NextRequest, NextResponse } from 'next/server';
import { createClient, isSupabaseOffline } from '@/lib/supabase/server';
import { querySqlite } from '@/lib/sqlite';
import { getSessionUser } from '@/lib/auth';

export const dynamic = 'force-dynamic';

function formatOrderRow(o: any) {
  const normalizedAmount = Number(o.total_amount) || 0;
  const orderStatus = (o.order_status || 'confirmed').toLowerCase();
  const pStatus = (o.payment_status || 'pending').toLowerCase();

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
    order_status: orderStatus,
    payment_status: pStatus,
    payment_method: o.payment_method || null,
    customer_name: o.customer_name || 'Customer',
    customer_email: o.customer_email || '',
    customer_phone: o.customer_phone || '',
    tracking_number: o.tracking_number || null,
    tracking_url: o.tracking_url || null,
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
        data: orders.map(formatOrderRow),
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
        const total = count != null ? count : orders.length;
        const response = NextResponse.json({
          success: true,
          data: orders.map(formatOrderRow),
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
