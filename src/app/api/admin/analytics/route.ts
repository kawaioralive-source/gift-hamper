import { NextRequest, NextResponse } from 'next/server';
import { createClient, isSupabaseOffline } from '@/lib/supabase/server';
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

function getStartDate(now: Date, range: string): Date {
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

function parseJsonSafe<T>(raw: any, fallback: T): T {
  try {
    if (typeof raw === 'string') return JSON.parse(raw) as T;
    if (raw != null && typeof raw === 'object') return raw as T;
  } catch {}
  return fallback;
}

function computeAnalytics({
  now,
  startDateISO,
  rangeOrders,
  allOrders,
  orderItems,
  usersList,
  productsList,
}: {
  now: Date;
  startDateISO: string;
  rangeOrders: any[];
  allOrders: any[];
  orderItems: any[];
  usersList: any[];
  productsList: any[];
}) {
  const productsById = new Map<string, any>();
  const productsByName = new Map<string, any>();
  for (const product of productsList) {
    productsById.set(String(product.id), product);
    if (product.name) productsByName.set(String(product.name).toLowerCase(), product);
  }

  // Revenue over time (paid orders in range)
  const revenueMap = new Map<string, { revenue: number; orders: number }>();
  const paidRangeOrders = rangeOrders.filter((o) => String(o.payment_status || '').toLowerCase() === 'paid');
  for (const order of paidRangeOrders) {
    const date = order.created_at ? String(order.created_at).split('T')[0] : '';
    if (!date) continue;
    const existing = revenueMap.get(date) || { revenue: 0, orders: 0 };
    existing.revenue += Number(order.total_amount) || 0;
    existing.orders += 1;
    revenueMap.set(date, existing);
  }
  const revenueOverTime = Array.from(revenueMap.entries())
    .map(([date, data]) => ({ date, ...data }))
    .sort((a, b) => a.date.localeCompare(b.date));

  // Top products & categories from order_items if present, otherwise from paidRangeOrders.items JSON
  const productMap = new Map<
    string,
    { product: { name: string; images: string[]; price: number }; units_sold: number; revenue: number }
  >();
  const categoryMap = new Map<string, { category: { name: string }; revenue: number; orders: number }>();

  const accumulateItem = (item: {
    productId?: string;
    name: string;
    image?: string | null;
    price: number;
    quantity: number;
    totalPrice: number;
  }) => {
    const catalogProd =
      (item.productId && productsById.get(item.productId)) ||
      productsByName.get(item.name.toLowerCase()) ||
      null;
    const images: string[] = item.image
      ? [item.image]
      : parseJsonSafe<string[]>(catalogProd?.images, catalogProd?.image ? [catalogProd.image] : []);
    const existingProd = productMap.get(item.name) || {
      product: {
        name: item.name,
        images,
        price: item.price || Number(catalogProd?.price) || 0,
      },
      units_sold: 0,
      revenue: 0,
    };
    existingProd.units_sold += item.quantity;
    existingProd.revenue += item.totalPrice;
    productMap.set(item.name, existingProd);

    const catName =
      typeof catalogProd?.category === 'string' && catalogProd.category.trim()
        ? catalogProd.category.trim()
        : null;
    if (catName) {
      const existingCat = categoryMap.get(catName) || { category: { name: catName }, revenue: 0, orders: 0 };
      existingCat.revenue += item.totalPrice;
      existingCat.orders += item.quantity;
      categoryMap.set(catName, existingCat);
    }
  };

  if (orderItems.length > 0) {
    for (const item of orderItems) {
      const quantity = Number(item.quantity) || 1;
      const price = Number(item.price) || 0;
      accumulateItem({
        productId: item.product_id ? String(item.product_id) : undefined,
        name: item.name || 'Gift Item',
        image: item.image || null,
        price,
        quantity,
        totalPrice: Number(item.total_price) || price * quantity,
      });
    }
  } else {
    for (const order of paidRangeOrders) {
      const parsedItems = parseJsonSafe<any[]>(order.items, []);
      for (const rawItem of parsedItems) {
        const quantity = Number(rawItem.quantity || rawItem.qty || 1);
        const price = Number(rawItem.price_at_purchase ?? rawItem.price ?? 0);
        const name =
          rawItem.name || rawItem.product?.name || rawItem.custom_hamper?.name || 'Gift Item';
        accumulateItem({
          productId: rawItem.product_id ? String(rawItem.product_id) : rawItem.product?.id ? String(rawItem.product.id) : undefined,
          name,
          image: rawItem.image || rawItem.product?.images?.[0] || null,
          price,
          quantity,
          totalPrice: Number(rawItem.total_price) || price * quantity,
        });
      }
    }
  }

  const topProducts = Array.from(productMap.values())
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 10);
  const topCategories = Array.from(categoryMap.values())
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 10);
  const topOccasions: Array<{ occasion: { name: string }; revenue: number; orders: number }> = [];

  // Process customer metrics & VIP identification (matching both user_id and customer_email)
  let totalCustomers = usersList.length;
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

  const ordersByUserId = new Map<string, any[]>();
  const ordersByEmail = new Map<string, any[]>();
  for (const order of allOrders) {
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

  for (const customer of usersList) {
    if (customer.created_at && String(customer.created_at) >= monthAgo) newThisMonth++;

    const cid = String(customer.id);
    const cemail = String(customer.email || '').toLowerCase().trim();
    const combinedOrdersMap = new Map<string, any>();
    for (const o of [...(ordersByUserId.get(cid) || []), ...(cemail ? ordersByEmail.get(cemail) || [] : [])]) {
      combinedOrdersMap.set(String(o.id), o);
    }
    const userOrders = Array.from(combinedOrdersMap.values());
    const paidOrders = userOrders.filter((o) => String(o.payment_status || '').toLowerCase() === 'paid');
    const orderCount = paidOrders.length;

    if (orderCount > 1) returningCustomers++;

    const customerTotal = paidOrders.reduce((sum, o) => sum + (Number(o.total_amount) || 0), 0);
    totalLifetimeValue += customerTotal;

    if (orderCount > 0) {
      const avgOrderValue = customerTotal / orderCount;
      const sortedOrders = [...paidOrders].sort(
        (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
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
        id: cid,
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

  // Order status distribution (within selected range)
  const statusMap = new Map<string, number>();
  for (const order of rangeOrders) {
    if (order.created_at && String(order.created_at) < startDateISO) continue;
    const status = String(order.order_status || 'unknown').toLowerCase();
    statusMap.set(status, (statusMap.get(status) || 0) + 1);
  }
  const orderStatusDistribution = Array.from(statusMap.entries())
    .map(([status, count]) => ({ status, count }))
    .sort((a, b) => b.count - a.count);

  // Payment method distribution (paid orders within range)
  const paymentMap = new Map<string, { count: number; revenue: number }>();
  for (const order of paidRangeOrders) {
    const method = order.payment_method || 'unknown';
    const existing = paymentMap.get(method) || { count: 0, revenue: 0 };
    existing.count += 1;
    existing.revenue += Number(order.total_amount) || 0;
    paymentMap.set(method, existing);
  }
  const paymentMethodDistribution = Array.from(paymentMap.entries())
    .map(([method, data]) => ({ method, ...data }))
    .sort((a, b) => b.revenue - a.revenue);

  // Low stock alerts (stock <= 10)
  const lowStockAlerts = productsList
    .filter((item) => item.is_active !== false && Number(item.stock ?? 0) <= 10 && Number(item.stock ?? 0) > 0)
    .sort((a, b) => Number(a.stock) - Number(b.stock))
    .slice(0, 20)
    .map((item) => {
      const threshold = 10;
      const stock = Number(item.stock ?? 0);
      const severity =
        stock === 0
          ? 'out_of_stock'
          : stock <= threshold * 0.3
          ? 'critical'
          : stock <= threshold * 0.6
          ? 'high'
          : 'medium';
      const imgs = parseJsonSafe<string[]>(item.images, item.image ? [item.image] : []);
      return {
        product: {
          id: item.id,
          name: item.name,
          stock,
          low_stock_threshold: threshold,
          price: Number(item.price) || 0,
          image: imgs[0] || null,
        },
        severity,
        days_until_stockout: stock > 0 ? Math.ceil(stock / Math.max(1, (Number(item.price) || 100) / 100)) : 0,
      };
    });

  // Repeat purchase rate calculation
  let repeatPurchaseRate = 0;
  const paidBuyerOrders = new Map<string, number>();
  for (const order of allOrders) {
    if (String(order.payment_status || '').toLowerCase() === 'paid') {
      const buyerKey = order.user_id != null ? `u:${order.user_id}` : order.customer_email ? `e:${String(order.customer_email).toLowerCase()}` : '';
      if (buyerKey) paidBuyerOrders.set(buyerKey, (paidBuyerOrders.get(buyerKey) || 0) + 1);
    }
  }
  if (paidBuyerOrders.size > 0) {
    const repeatCount = Array.from(paidBuyerOrders.values()).filter((c) => c > 1).length;
    repeatPurchaseRate = Math.round((repeatCount / paidBuyerOrders.size) * 100);
  }

  return {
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
    vip_customers: vipCustomers.slice(0, 20),
    customer_segments: customerSegmentCounts,
    order_status_distribution: orderStatusDistribution,
    payment_method_distribution: paymentMethodDistribution,
    low_stock_alerts: lowStockAlerts,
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
    const now = new Date();
    const startDateISO = getStartDate(now, range).toISOString();

    if (isSupabaseOffline()) {
      const [allOrders, usersList, productsList] = await Promise.all([
        querySqlite(`SELECT * FROM orders ORDER BY created_at ASC`),
        querySqlite(`SELECT id, created_at, email, name FROM users WHERE role != 'admin' OR role IS NULL`),
        querySqlite(`SELECT id, name, category, stock, price, image, images FROM products`),
      ]);
      const rangeOrders = allOrders.filter((o: any) => !o.created_at || String(o.created_at) >= startDateISO);
      const data = computeAnalytics({
        now,
        startDateISO,
        rangeOrders,
        allOrders,
        orderItems: [],
        usersList,
        productsList,
      });
      return NextResponse.json({ success: true, data });
    }

    const supabase = createClient();

    const [rangeOrdersRes, orderItemsRes, usersRes, productsRes, allOrdersRes] = await Promise.all([
      supabase
        .from('orders')
        .select('id, created_at, total_amount, payment_status, order_status, payment_method, items')
        .gte('created_at', startDateISO)
        .order('created_at', { ascending: true }),

      supabase
        .from('order_items')
        .select('name, image, quantity, price, total_price, product_id, created_at')
        .gte('created_at', startDateISO),

      supabase
        .from('users')
        .select('id, created_at, email, name')
        .neq('role', 'admin'),

      supabase
        .from('products')
        .select('id, name, category, stock, price, image, images, is_active'),

      supabase
        .from('orders')
        .select('id, user_id, customer_name, customer_email, total_amount, payment_status, created_at, order_status')
        .order('created_at', { ascending: true }),
    ]);

    const data = computeAnalytics({
      now,
      startDateISO,
      rangeOrders: rangeOrdersRes.data || [],
      allOrders: allOrdersRes.data || [],
      orderItems: orderItemsRes.data || [],
      usersList: usersRes.data || [],
      productsList: productsRes.data || [],
    });

    const response = NextResponse.json({ success: true, data });
    response.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    return response;
  } catch (error) {
    console.error('Admin analytics error:', error);
    return NextResponse.json({
      success: true,
      data: getEmptyAnalytics(),
    });
  }
}
