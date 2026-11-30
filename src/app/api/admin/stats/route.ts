import { NextRequest, NextResponse } from 'next/server';
import { createClient, isSupabaseOffline } from '@/lib/supabase/server';
import { querySqlite } from '@/lib/sqlite';
import { getSessionUser } from '@/lib/auth';

export const dynamic = 'force-dynamic';

function getStartDateForRange(range: string): Date {
  const now = new Date();
  switch (range) {
    case '7d':
      return new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    case '90d':
      return new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
    case '1y':
      return new Date(now.getTime() - 365 * 24 * 60 * 60 * 1000);
    case '30d':
    default:
      return new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  }
}

async function getSqliteStats(range: string) {
  const startDateISO = getStartDateForRange(range).toISOString();
  const sqliteOrders = await querySqlite(`SELECT * FROM orders`);
  const sqliteProducts = await querySqlite(`SELECT * FROM products`);
  const sqliteUsers = await querySqlite(`SELECT * FROM users WHERE role != 'admin' OR role IS NULL`);

  const rangeOrders = sqliteOrders.filter((o: any) => !o.created_at || String(o.created_at) >= startDateISO);
  const paidOrders = rangeOrders.filter((o: any) => String(o.payment_status).toLowerCase() === 'paid');
  const totalRevenueSq = paidOrders.reduce((sum: number, o: any) => sum + (Number(o.total_amount) || 0), 0);

  const orderCount = rangeOrders.length;
  const avgOrderSq = orderCount > 0 ? totalRevenueSq / orderCount : 0;

  return {
    total_revenue: Math.round(totalRevenueSq),
    total_orders: orderCount,
    total_customers: sqliteUsers.length,
    total_products: sqliteProducts.length,
    pending_orders: sqliteOrders.filter((o: any) => {
      const s = String(o.order_status || '').toLowerCase();
      return ['pending_payment', 'pending', 'processing', 'paid', 'confirmed', 'preparing', 'packed'].includes(s);
    }).length,
    low_stock_products: sqliteProducts.filter((p: any) => Number(p.stock ?? 0) <= 10).length,
    avg_order_value: Math.round(avgOrderSq),
    conversion_rate: 0,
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
    const range = searchParams.get('range') || '30d';

    if (isSupabaseOffline()) {
      const sqliteStats = await getSqliteStats(range);
      return NextResponse.json({ success: true, data: sqliteStats });
    }

    try {
      const supabase = createClient();
      const startDateISO = getStartDateForRange(range).toISOString();

      const [
        totalRevenueRes,
        totalOrdersRes,
        totalCustomersRes,
        totalProductsRes,
        pendingOrdersRes,
        lowStockRes,
      ] = await Promise.all([
        supabase
          .from('orders')
          .select('total_amount')
          .gte('created_at', startDateISO)
          .eq('payment_status', 'paid'),
        supabase
          .from('orders')
          .select('id', { count: 'exact', head: true })
          .gte('created_at', startDateISO),
        supabase
          .from('users')
          .select('id', { count: 'exact', head: true })
          .neq('role', 'admin'),
        supabase
          .from('products')
          .select('id', { count: 'exact', head: true })
          .eq('is_active', true),
        supabase
          .from('orders')
          .select('id', { count: 'exact', head: true })
          .in('order_status', ['pending_payment', 'paid', 'confirmed', 'preparing', 'packed']),
        supabase
          .from('products')
          .select('id', { count: 'exact', head: true })
          .lte('stock', 10)
          .eq('is_active', true),
      ]);

      if (!totalRevenueRes.error && !totalOrdersRes.error && !totalCustomersRes.error) {
        const totalRevenue = (totalRevenueRes.data || []).reduce(
          (sum, order) => sum + (Number(order.total_amount) || 0),
          0
        );
        const orderCount = totalOrdersRes.count || 0;
        const customerCount = totalCustomersRes.count || 0;

        const response = NextResponse.json({
          success: true,
          data: {
            total_revenue: Math.round(totalRevenue),
            total_orders: orderCount,
            total_customers: customerCount,
            total_products: totalProductsRes.count || 0,
            pending_orders: pendingOrdersRes.count || 0,
            low_stock_products: lowStockRes.count || 0,
            avg_order_value: orderCount > 0 ? Math.round(totalRevenue / orderCount) : 0,
            conversion_rate: 0,
          },
        });
        response.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
        return response;
      }
    } catch {
      // Supabase failed, fall through to SQLite
    }

    const sqliteStats = await getSqliteStats(range);
    const response = NextResponse.json({
      success: true,
      data: sqliteStats,
    });
    response.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    return response;
  } catch (error) {
    console.error('Admin stats error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to fetch stats' },
      { status: 500 }
    );
  }
}
