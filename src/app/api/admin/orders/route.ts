import { NextRequest, NextResponse } from 'next/server';
import { createClient, isSupabaseOffline } from '@/lib/supabase/server';
import { querySqlite } from '@/lib/sqlite';
import { getSessionUser } from '@/lib/auth';

export const dynamic = 'force-dynamic';

function formatOrderRow(o: any) {
  const normalizedAmount = Number(o.total_amount) || 0;
  const orderStatus = (o.order_status || 'confirmed').toLowerCase();
  const pStatus = o.payment_status || 'pending';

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
    customer_name: o.customer_name || 'Customer',
    customer_email: o.customer_email || '',
    tracking_number: o.tracking_number || null,
    tracking_url: o.tracking_url || null,
    profiles: {
      name: o.customer_name || 'Customer',
      email: o.customer_email || '',
      avatar_url: null,
    },
  };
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
    const page = parseInt(searchParams.get('page') || '1');
    const limit = parseInt(searchParams.get('limit') || '20');
    const search = searchParams.get('search');

    if (isSupabaseOffline()) {
      let where = '1=1';
      const params: any[] = [];
      if (search) {
        where += ' AND (order_number LIKE ? OR customer_name LIKE ? OR customer_email LIKE ?)';
        params.push(`%${search}%`, `%${search}%`, `%${search}%`);
      }
      const countRows = await querySqlite<{ total: number }>(`SELECT COUNT(*) AS total FROM orders WHERE ${where}`, params);
      const orders = await querySqlite(
        `SELECT * FROM orders WHERE ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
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
        .order('id', { ascending: false })
        .range((page - 1) * limit, page * limit - 1);

      if (search) {
        const safeSearch = search.replace(/[^A-Za-z0-9@._ -]/g, '').trim();
        if (safeSearch) query = query.or(`order_number.ilike.%${safeSearch}%,customer_name.ilike.%${safeSearch}%,customer_email.ilike.%${safeSearch}%`);
      }

      const { data: orders, error, count } = await query;
      if (error) throw error;
      if (orders) {
        return NextResponse.json({
          success: true,
          data: orders.map(formatOrderRow),
          pagination: {
            page,
            limit,
            total: count || orders.length,
            total_pages: Math.ceil((count || orders.length) / limit) || 1,
          },
        });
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
