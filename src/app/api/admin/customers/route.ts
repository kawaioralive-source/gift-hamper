import { NextRequest, NextResponse } from 'next/server';
import { createClient, isSupabaseOffline } from '@/lib/supabase/server';
import { querySqlite } from '@/lib/sqlite';
import { getSessionUser } from '@/lib/auth';

export const dynamic = 'force-dynamic';

type CustomerStats = { orders: number; total_spent: number; last_order_date?: string };

function buildCustomerStats(users: any[], orders: any[]): Map<string, CustomerStats> {
  const ordersByUserId = new Map<string, any[]>();
  const ordersByEmail = new Map<string, any[]>();

  for (const order of orders) {
    if (order.user_id != null) {
      const uid = String(order.user_id);
      const list = ordersByUserId.get(uid) || [];
      list.push(order);
      ordersByUserId.set(uid, list);
    }
    if (order.customer_email) {
      const em = String(order.customer_email).toLowerCase().trim();
      const list = ordersByEmail.get(em) || [];
      list.push(order);
      ordersByEmail.set(em, list);
    }
  }

  const result = new Map<string, CustomerStats>();
  for (const u of users) {
    const uid = String(u.id);
    const email = String(u.email || '').toLowerCase().trim();
    const deduped = new Map<string, any>();
    for (const o of [...(ordersByUserId.get(uid) || []), ...(email ? ordersByEmail.get(email) || [] : [])]) {
      deduped.set(String(o.id), o);
    }
    const matchedOrders = Array.from(deduped.values()).sort((a, b) =>
      String(b.created_at || '').localeCompare(String(a.created_at || ''))
    );
    const totalSpent = matchedOrders.reduce((sum, o) => {
      return sum + (String(o.payment_status || '').toLowerCase() === 'paid' ? Number(o.total_amount) || 0 : 0);
    }, 0);
    result.set(uid, {
      orders: matchedOrders.length,
      total_spent: totalSpent,
      last_order_date: matchedOrders[0]?.created_at || undefined,
    });
  }
  return result;
}

function formatCustomer(user: any, stats: Map<string, CustomerStats>) {
  const id = String(user.id);
  const record = stats.get(id) || { orders: 0, total_spent: 0 };
  return {
    id,
    name: user.name || '',
    email: user.email || '',
    phone: user.phone || '',
    role: user.role || 'user',
    is_active: user.is_active !== false && user.is_active !== 0,
    email_verified: true,
    phone_verified: Boolean(user.phone_verified),
    created_at: user.created_at || null,
    avatar_url: user.avatar_url || null,
    last_login: record.last_order_date || user.created_at || null,
    _count: { orders: record.orders, total_spent: record.total_spent },
  };
}

function filterAndSortCustomers(
  customers: ReturnType<typeof formatCustomer>[],
  {
    search,
    role,
    status,
    sort,
  }: { search: string; role: string; status: string; sort: string }
) {
  const term = search.toLowerCase();
  const filtered = customers.filter((c) => {
    if (role && c.role.toLowerCase() !== role.toLowerCase()) return false;
    if (status === 'active' && !c.is_active) return false;
    if (status === 'inactive' && c.is_active) return false;
    if (term) {
      const hay = `${c.name} ${c.email} ${c.phone}`.toLowerCase();
      if (!hay.includes(term)) return false;
    }
    return true;
  });

  filtered.sort((a, b) => {
    switch (sort) {
      case 'created_at.asc':
        return String(a.created_at || '').localeCompare(String(b.created_at || ''));
      case 'name.asc':
        return String(a.name || '').localeCompare(String(b.name || ''));
      case 'total_spent.desc':
        return (b._count?.total_spent || 0) - (a._count?.total_spent || 0);
      case 'created_at.desc':
      default:
        return String(b.created_at || '').localeCompare(String(a.created_at || ''));
    }
  });

  return filtered;
}

export async function GET(request: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user || user.role !== 'admin') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const page = Math.max(1, Number.parseInt(searchParams.get('page') || '1', 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(searchParams.get('limit') || '20', 10) || 20));
    const search = searchParams.get('search')?.trim() || '';
    const role = searchParams.get('role')?.trim() || '';
    const status = searchParams.get('status')?.trim() || '';
    const sort = searchParams.get('sort')?.trim() || 'created_at.desc';

    let rawUsers: any[] = [];
    let rawOrders: any[] = [];

    if (!isSupabaseOffline()) {
      const supabase = createClient();
      const [usersRes, ordersRes] = await Promise.all([
        supabase.from('users').select('*').order('created_at', { ascending: false }),
        supabase.from('orders').select('id,user_id,customer_email,total_amount,payment_status,created_at'),
      ]);
      if (usersRes.error) throw usersRes.error;
      if (ordersRes.error) throw ordersRes.error;
      rawUsers = usersRes.data || [];
      rawOrders = ordersRes.data || [];
    } else {
      rawUsers = await querySqlite(`SELECT * FROM users ORDER BY created_at DESC`);
      rawOrders = await querySqlite('SELECT id,user_id,customer_email,total_amount,payment_status,created_at FROM orders');
    }

    const stats = buildCustomerStats(rawUsers, rawOrders);
    const allFormatted = rawUsers.map((u) => formatCustomer(u, stats));
    const customersCount = allFormatted.filter((u) => u.role !== 'admin').length;
    const adminsCount = allFormatted.filter((u) => u.role === 'admin').length;

    const filtered = filterAndSortCustomers(allFormatted, { search, role, status, sort });
    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const start = (page - 1) * limit;
    const paged = filtered.slice(start, start + limit);

    const response = NextResponse.json({
      success: true,
      data: paged,
      summary: {
        customers_count: customersCount,
        admins_count: adminsCount,
        total_accounts: allFormatted.length,
      },
      pagination: { page, limit, total, total_pages: totalPages },
    });
    response.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    return response;
  } catch (error) {
    console.error('Admin customers API error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to fetch customers from the active database.' },
      { status: 500 }
    );
  }
}
