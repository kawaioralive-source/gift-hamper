import { NextRequest, NextResponse } from 'next/server';
import { createClient, isSupabaseOffline } from '@/lib/supabase/server';
import { querySqlite } from '@/lib/sqlite';
import { getSessionUser } from '@/lib/auth';

export const dynamic = 'force-dynamic';

type CustomerStats = { orders: number; total_spent: number; last_order_date?: string };

function formatCustomer(user: any, stats: Map<string, CustomerStats>) {
  const id = String(user.id);
  const email = String(user.email || '').toLowerCase();
  const record = stats.get(id) || stats.get(email) || { orders: 0, total_spent: 0 };
  return {
    id,
    name: user.name || '',
    email: user.email || '',
    phone: user.phone || '',
    role: user.role || 'user',
    is_active: user.is_active !== false,
    created_at: user.created_at || null,
    avatar_url: user.avatar_url || null,
    last_login: record.last_order_date || user.created_at || null,
    _count: { orders: record.orders, total_spent: record.total_spent },
  };
}

function addOrderStats(stats: Map<string, CustomerStats>, orders: any[]) {
  for (const order of orders) {
    const id = order.user_id == null ? null : String(order.user_id);
    const email = String(order.customer_email || '').toLowerCase();
    const amount = Number(order.total_amount) || 0;
    for (const key of [id, email]) {
      if (!key) continue;
      const current = stats.get(key) || { orders: 0, total_spent: 0, last_order_date: order.created_at || undefined };
      stats.set(key, {
        orders: current.orders + 1,
        total_spent: current.total_spent + amount,
        last_order_date: current.last_order_date || order.created_at || undefined,
      });
    }
  }
}

export async function GET(request: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user || user.role !== 'admin') return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 403 });

    const { searchParams } = new URL(request.url);
    const page = Math.max(1, Number.parseInt(searchParams.get('page') || '1', 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(searchParams.get('limit') || '20', 10) || 20));
    const search = searchParams.get('search')?.trim() || '';
    const stats = new Map<string, CustomerStats>();

    if (!isSupabaseOffline()) {
      const supabase = createClient();
      let query = supabase.from('users').select('*', { count: 'exact' }).order('created_at', { ascending: false }).range((page - 1) * limit, page * limit - 1);
      if (search) query = query.or(`name.ilike.%${search}%,email.ilike.%${search}%`);
      const { data: customers, error, count } = await query;
      if (error) throw error;
      const { data: orders, error: ordersError } = await supabase.from('orders').select('user_id,customer_email,total_amount,created_at');
      if (ordersError) throw ordersError;
      addOrderStats(stats, orders || []);
      const total = count || 0;
      return NextResponse.json({
        success: true,
        data: (customers || []).map((customer) => formatCustomer(customer, stats)),
        pagination: { page, limit, total, total_pages: Math.ceil(total / limit) },
      });
    }

    const where = search ? ' WHERE name LIKE ? OR email LIKE ?' : '';
    const customerParams = search ? [`%${search}%`, `%${search}%`] : [];
    const countRows = await querySqlite<{ total: number }>(`SELECT COUNT(*) AS total FROM users${where}`, customerParams);
    const total = Number(countRows[0]?.total) || 0;
    const customers = await querySqlite(`SELECT * FROM users${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`, [...customerParams, limit, (page - 1) * limit]);
    const orders = await querySqlite('SELECT user_id,customer_email,total_amount,created_at FROM orders');
    addOrderStats(stats, orders || []);
    return NextResponse.json({
      success: true,
      data: customers.map((customer) => formatCustomer(customer, stats)),
      pagination: { page, limit, total, total_pages: Math.ceil(total / limit) },
    });
  } catch (error) {
    console.error('Admin customers API error:', error);
    return NextResponse.json({ success: false, error: 'Failed to fetch customers from the active database.' }, { status: 500 });
  }
}
