import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getSessionUser } from '@/lib/auth';
import { querySqlite } from '@/lib/sqlite';

export const dynamic = 'force-dynamic';

function getEmptyAnalytics() {
  return {
    revenue_over_time: [],
    top_products: [],
    top_categories: [],
    top_occasions: [],
    customer_metrics: {
      total: 0,
      new_this_month: 0,
      returning_rate: 0,
      avg_lifetime_value: 0,
      repeat_purchase_rate: 0,
    },
    vip_customers: [],
    customer_segments: {
      vip: 0,
      loyal: 0,
      regular: 0,
      new: 0,
      at_risk: 0,
      lost: 0,
    },
    order_status_distribution: [],
    payment_method_distribution: [],
    low_stock_alerts: [],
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

    // Calculate date range
    const now = new Date();
    let startDate: Date;
    switch (range) {
      case '7d':
        startDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
        break;
      case '30d':
        startDate = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
        break;
      case '90d':
        startDate = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
        break;
      case '1y':
        startDate = new Date(now.getTime() - 365 * 24 * 60 * 60 * 1000);
        break;
      default:
        startDate = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    }

    const startDateISO = startDate.toISOString();
    const supabase = createClient();

    // Fetch all analytics data in parallel
    const [
      revenueOverTimeRes,
      orderItemsRes,
      usersRes,
      orderStatusRes,
      paymentMethodRes,
      lowStockRes,
      allOrdersRes,
    ] = await Promise.all([
      // Revenue over time
      supabase
        .from('orders')
        .select('created_at, total_amount')
        .gte('created_at', startDateISO)
        .eq('payment_status', 'paid')
        .order('created_at', { ascending: true }),

      // Top products / items
      supabase
        .from('order_items')
        .select('name, image, quantity, price, total_price, product_id, created_at')
        .gte('created_at', startDateISO),

      // Users
      supabase
        .from('users')
        .select('id, created_at, email, name')
        .eq('role', 'user'),

      // Order status distribution
      supabase
        .from('orders')
        .select('order_status')
        .gte('created_at', startDateISO),

      // Payment method distribution
      supabase
        .from('orders')
        .select('payment_method, total_amount')
        .gte('created_at', startDateISO)
        .eq('payment_status', 'paid'),

      // Low stock alerts - products below threshold
      supabase
        .from('products')
        .select('id, name, stock, price, images')
        .lte('stock', 10)
        .gt('stock', 0)
        .eq('is_active', true)
        .order('stock', { ascending: true })
        .limit(20),

      // Orders for customer lifetime value and VIP calculation
      supabase
        .from('orders')
        .select('id, user_id, customer_name, customer_email, total_amount, payment_status, created_at, order_status')
        .order('created_at', { ascending: true }),
    ]);

    // Process revenue over time (group by day)
    const revenueMap = new Map<string, { revenue: number; orders: number }>();
    if (revenueOverTimeRes.data && revenueOverTimeRes.data.length > 0) {
      for (const order of revenueOverTimeRes.data) {
        const date = order.created_at ? order.created_at.split('T')[0] : '';
        if (!date) continue;
        const existing = revenueMap.get(date) || { revenue: 0, orders: 0 };
        existing.revenue += Number(order.total_amount) || 0;
        existing.orders += 1;
        revenueMap.set(date, existing);
      }
    }
    const revenueOverTime = Array.from(revenueMap.entries())
      .map(([date, data]) => ({ date, ...data }))
      .sort((a, b) => a.date.localeCompare(b.date));

    // Process top products
    const productMap = new Map<string, { product: { name: string; images: string[]; price: number }; units_sold: number; revenue: number }>();
    if (orderItemsRes.data && orderItemsRes.data.length > 0) {
      for (const item of orderItemsRes.data) {
        const name = item.name || 'Product';
        const existing = productMap.get(name) || {
          product: {
            name,
            images: item.image ? [item.image] : [],
            price: Number(item.price) || 0,
          },
          units_sold: 0,
          revenue: 0,
        };
        existing.units_sold += Number(item.quantity) || 0;
        existing.revenue += Number(item.total_price) || 0;
        productMap.set(name, existing);
      }
    }
    const topProducts = Array.from(productMap.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 10);

    const topCategories: any[] = [];
    const topOccasions: any[] = [];

    // Process customer metrics & VIP identification
    let totalCustomers = 0;
    let newThisMonth = 0;
    let returningCustomers = 0;
    let totalLifetimeValue = 0;
    const vipCustomers: Array<{
      id: string;
      email: string;
      name: string;
      total_spent: number;
      order_count: number;
      avg_order_value: number;
      first_order_date: string;
      last_order_date: string;
      vip_tier: 'platinum' | 'gold' | 'silver' | 'bronze';
      vip_score: number;
    }> = [];

    const customerSegmentCounts = {
      vip: 0,
      loyal: 0,
      regular: 0,
      new: 0,
      at_risk: 0,
      lost: 0,
    };

    const monthAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();
    const usersList = usersRes.data || [];
    const allOrdersList = allOrdersRes.data || [];

    // Map orders by user_id
    const userOrdersMap = new Map<string, any[]>();
    for (const order of allOrdersList) {
      if (order.user_id) {
        const uid = String(order.user_id);
        const list = userOrdersMap.get(uid) || [];
        list.push(order);
        userOrdersMap.set(uid, list);
      }
    }

    totalCustomers = usersList.length;

    for (const customer of usersList) {
      if (customer.created_at >= monthAgo) newThisMonth++;

      const userOrders = userOrdersMap.get(String(customer.id)) || [];
      const paidOrders = userOrders.filter((o: any) => o.payment_status === 'paid');
      const orderCount = paidOrders.length;

      if (orderCount > 1) returningCustomers++;

      const customerTotal = paidOrders.reduce((sum: number, o: any) => sum + (Number(o.total_amount) || 0), 0);
      totalLifetimeValue += customerTotal;

      if (orderCount > 0) {
        const avgOrderValue = customerTotal / orderCount;
        const sortedOrders = [...paidOrders].sort(
          (a: any, b: any) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
        );
        const firstOrderDate = sortedOrders[0]?.created_at || customer.created_at;
        const lastOrderDate = sortedOrders[sortedOrders.length - 1]?.created_at || customer.created_at;

        const daysSinceLastOrder = (now.getTime() - new Date(lastOrderDate).getTime()) / (1000 * 60 * 60 * 24);
        const recencyScore = Math.max(0, 100 - daysSinceLastOrder * 2);

        const ltvScore = Math.min(100, (customerTotal / 50000) * 100);
        const frequencyScore = Math.min(100, (orderCount / 20) * 100);
        const aovScore = Math.min(100, (avgOrderValue / 5000) * 100);

        const vipScore = Math.round(
          ltvScore * 0.4 + frequencyScore * 0.3 + aovScore * 0.2 + recencyScore * 0.1
        );

        let vipTier: 'platinum' | 'gold' | 'silver' | 'bronze' = 'bronze';
        if (vipScore >= 80) vipTier = 'platinum';
        else if (vipScore >= 60) vipTier = 'gold';
        else if (vipScore >= 40) vipTier = 'silver';

        if (vipScore >= 60) customerSegmentCounts.vip++;
        else if (orderCount >= 5 && daysSinceLastOrder <= 90) customerSegmentCounts.loyal++;
        else if (orderCount >= 2 && daysSinceLastOrder <= 90) customerSegmentCounts.regular++;
        else if (customer.created_at >= monthAgo && orderCount >= 1) customerSegmentCounts.new++;
        else if (daysSinceLastOrder > 90 && daysSinceLastOrder <= 180) customerSegmentCounts.at_risk++;
        else customerSegmentCounts.lost++;

        vipCustomers.push({
          id: String(customer.id),
          email: customer.email || '',
          name: customer.name || customer.email || 'Customer',
          total_spent: customerTotal,
          order_count: orderCount,
          avg_order_value: Math.round(avgOrderValue),
          first_order_date: firstOrderDate,
          last_order_date: lastOrderDate,
          vip_tier: vipTier,
          vip_score: vipScore,
        });
      }
    }

    const returningRate = totalCustomers > 0 ? Math.round((returningCustomers / totalCustomers) * 100) : 0;
    const avgLifetimeValue = totalCustomers > 0 ? Math.round(totalLifetimeValue / totalCustomers) : 0;

    vipCustomers.sort((a, b) => b.vip_score - a.vip_score);
    const topVipCustomers = vipCustomers.slice(0, 20);

    // Order status distribution
    const statusMap = new Map<string, number>();
    if (orderStatusRes.data && orderStatusRes.data.length > 0) {
      for (const order of orderStatusRes.data) {
        const status = order.order_status || 'unknown';
        statusMap.set(status, (statusMap.get(status) || 0) + 1);
      }
    }
    const orderStatusDistribution = Array.from(statusMap.entries())
      .map(([status, count]) => ({ status, count }))
      .sort((a, b) => b.count - a.count);

    // Payment method distribution
    const paymentMap = new Map<string, { count: number; revenue: number }>();
    if (paymentMethodRes.data && paymentMethodRes.data.length > 0) {
      for (const order of paymentMethodRes.data) {
        const method = order.payment_method || 'unknown';
        const existing = paymentMap.get(method) || { count: 0, revenue: 0 };
        existing.count += 1;
        existing.revenue += Number(order.total_amount) || 0;
        paymentMap.set(method, existing);
      }
    }
    const paymentMethodDistribution = Array.from(paymentMap.entries())
      .map(([method, data]) => ({ method, ...data }))
      .sort((a, b) => b.revenue - a.revenue);

    // Low stock alerts
    const lowStockAlerts = (lowStockRes.data || []).map((item) => {
      const threshold = 10;
      const severity =
        item.stock === 0
          ? 'out_of_stock'
          : item.stock <= threshold * 0.3
          ? 'critical'
          : item.stock <= threshold * 0.6
          ? 'high'
          : 'medium';
      return {
        product: {
          id: item.id,
          name: item.name,
          stock: item.stock,
          low_stock_threshold: threshold,
          price: item.price,
          image: item.images?.[0] || null,
        },
        severity,
        days_until_stockout: item.stock > 0 ? Math.ceil(item.stock / Math.max(1, item.price / 100)) : 0,
      };
    });

    // Repeat purchase rate calculation
    let repeatPurchaseRate = 0;
    if (allOrdersList.length > 0) {
      const paidUserOrders = new Map<string, number>();
      for (const order of allOrdersList) {
        if (order.user_id && order.payment_status === 'paid') {
          const uid = String(order.user_id);
          paidUserOrders.set(uid, (paidUserOrders.get(uid) || 0) + 1);
        }
      }
      const repeatCount = Array.from(paidUserOrders.values()).filter((c) => c > 1).length;
      const uniqueBuyers = paidUserOrders.size;
      repeatPurchaseRate = uniqueBuyers > 0 ? Math.round((repeatCount / uniqueBuyers) * 100) : 0;
    }

    return NextResponse.json({
      success: true,
      data: {
        revenue_over_time: revenueOverTime,
        top_products: topProducts,
        top_categories: topCategories,
        top_occasions: topOccasions,
        customer_metrics: {
          total: totalCustomers,
          new_this_month: newThisMonth,
          returning_rate: returningRate,
          avg_lifetime_value: avgLifetimeValue,
          repeat_purchase_rate: repeatPurchaseRate,
        },
        vip_customers: topVipCustomers,
        customer_segments: customerSegmentCounts,
        order_status_distribution: orderStatusDistribution,
        payment_method_distribution: paymentMethodDistribution,
        low_stock_alerts: lowStockAlerts,
      },
    });
  } catch (error) {
    console.error('Admin analytics error:', error);
    return NextResponse.json({
      success: true,
      data: getEmptyAnalytics(),
    });
  }
}
