import { NextRequest, NextResponse } from 'next/server';
import { createClient, isSupabaseOffline } from '@/lib/supabase/server';
import { querySqlite, executeSqlite } from '@/lib/sqlite';
import { getSessionUser } from '@/lib/auth';

export const dynamic = 'force-dynamic';

function formatAddress(raw: any) {
  let addr = {
    address_line_1: '',
    address_line_2: '',
    city: '',
    state: '',
    postal_code: '',
    country: 'India',
  };
  try {
    if (typeof raw === 'string') {
      if (raw.startsWith('{')) {
        addr = { ...addr, ...JSON.parse(raw) };
      } else {
        addr.address_line_1 = raw;
      }
    } else if (typeof raw === 'object' && raw !== null) {
      addr = { ...addr, ...raw };
    }
  } catch {}
  return addr;
}

function formatItems(rawItems: any, totalAmount: number) {
  let items: any[] = [];
  try {
    if (typeof rawItems === 'string') {
      items = JSON.parse(rawItems);
    } else if (Array.isArray(rawItems)) {
      items = rawItems;
    }
  } catch {}

  return items.map((it: any, idx: number) => {
    const qty = Number(it.quantity || it.qty || 1);
    const unitPrice = Number(it.price_at_purchase ?? it.price ?? 0);
    const lineTotal = Number(it.total_price || (unitPrice * qty));
    const img = it.image || it.images?.[0] || it.product?.images?.[0] || '';

    return {
      id: it.id || `item-${idx + 1}`,
      name: it.name || it.product?.name || it.custom_hamper?.name || 'Gift item',
      slug: it.slug || it.product?.slug || '',
      quantity: qty,
      price: unitPrice,
      total_price: lineTotal,
      image: img,
      custom_items: it.custom_items || it.custom_hamper?.items || null,
    };
  });
}

function formatPaymentReceipt(order: any) {
  let details: any = {};
  try {
    details = typeof order.payment_details === 'string'
      ? JSON.parse(order.payment_details)
      : (order.payment_details || {});
  } catch {}
  const status = String(order.payment_status || details.status || '').toLowerCase();
  const isPaid = status === 'paid' || status === 'captured';
  const paymentId = isPaid
    ? [details.id, order.payment_id].find((candidate) => typeof candidate === 'string' && candidate.startsWith('pay_')) || null
    : null;
  return {
    is_paid: isPaid,
    payment_method: order.payment_method || details.method || null,
    payment_id: paymentId,
    receipt_number: paymentId ? `REC-${paymentId.slice(-8).toUpperCase()}` : null,
    upi_vpa: details.vpa || null,
    upi_rrn: details.acquirer_data?.rrn || null,
    gateway: paymentId ? 'Razorpay' : null,
    paid_at: details.created_at ? new Date(Number(details.created_at) * 1000).toISOString() : null,
  };
}

export async function GET(
  request: NextRequest,
  { params }: { params: { id: string } | Promise<{ id: string }> }
) {
  try {
    const user = await getSessionUser();
    if (!user || user.role !== 'admin') return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 403 });
    const resolved = await Promise.resolve(params);
    const customerId = resolved.id;

    let customer: any = null;
    let rawOrders: any[] = [];
    if (!isSupabaseOffline()) {
      const supabase = createClient();
      let customerQuery = supabase.from('users').select('*');
      customerQuery = /^\d+$/.test(customerId) ? customerQuery.eq('id', Number(customerId)) : customerQuery.eq('email', customerId);
      const { data: row, error } = await customerQuery.maybeSingle();
      if (error) throw error;
      customer = row;
      if (customer) {
        let ordersQuery = supabase.from('orders').select('*').order('created_at', { ascending: false });
        ordersQuery = ordersQuery.eq('user_id', customer.id);
        const { data: byUserId, error: userOrdersError } = await ordersQuery;
        if (userOrdersError) throw userOrdersError;
        const { data: byEmail, error: emailOrdersError } = await supabase.from('orders').select('*').eq('customer_email', customer.email).order('created_at', { ascending: false });
        if (emailOrdersError) throw emailOrdersError;
        const unique = new Map<string, any>();
        for (const order of [...(byUserId || []), ...(byEmail || [])]) unique.set(String(order.id), order);
        rawOrders = Array.from(unique.values()).sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
      }
    } else {
      const users = await querySqlite('SELECT * FROM users WHERE id = ? OR email = ? LIMIT 1', [customerId, customerId]);
      customer = users[0] || null;
      if (customer) {
        rawOrders = await querySqlite('SELECT * FROM orders WHERE user_id = ? OR customer_email = ? ORDER BY created_at DESC', [customer.id, customer.email]);
      }
    }

    if (!customer) return NextResponse.json({ success: false, error: 'Customer not found' }, { status: 404 });

    const orders = rawOrders.map((order) => {
      const totalAmount = Number(order.total_amount) || 0;
      return {
        id: String(order.id),
        order_number: order.order_number,
        created_at: order.created_at || null,
        order_status: order.order_status || 'pending',
        payment_status: order.payment_status || 'pending',
        payment_method: order.payment_method || null,
        total_amount: totalAmount,
        subtotal: Number(order.subtotal) || totalAmount,
        shipping_amount: Number(order.shipping_amount) || 0,
        packaging_amount: Number(order.packaging_amount) || 0,
        currency: 'INR',
        recipient_name: order.recipient_name || customer.name || '',
        recipient_address: formatAddress(order.recipient_address),
        delivery_date: order.delivery_date || null,
        delivery_time_slot: order.delivery_time_slot || order.delivery_slot || null,
        gift_message: order.gift_message || '',
        tracking_number: order.tracking_number || null,
        tracking_url: null,
        items: formatItems(order.items, totalAmount),
        receipt: formatPaymentReceipt(order),
      };
    });

    const totalSpent = orders.reduce((sum, order) => sum + (String(order.payment_status).toLowerCase() === 'paid' ? order.total_amount : 0), 0);
    const totalOrders = orders.length;
    const customerData = {
      id: String(customer.id),
      name: customer.name || '',
      email: customer.email || '',
      phone: customer.phone || '',
      role: customer.role || 'user',
      is_active: customer.is_active !== false,
      created_at: customer.created_at || null,
      avatar_url: customer.avatar_url || null,
      stats: {
        total_orders: totalOrders,
        total_spent: totalSpent,
        average_order_value: totalOrders > 0 ? Math.round(totalSpent / totalOrders) : 0,
        first_order_date: orders.length ? orders[orders.length - 1].created_at : null,
        last_order_date: orders.length ? orders[0].created_at : null,
      },
    };

    return NextResponse.json({ success: true, data: { customer: customerData, orders } });
  } catch (error) {
    console.error('Admin customer detail API error:', error);
    return NextResponse.json({ success: false, error: 'Failed to retrieve customer details from the active database.' }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: { id: string } | Promise<{ id: string }> }
) {
  try {
    const admin = await getSessionUser();
    if (!admin || admin.role !== 'admin') return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 403 });

    const resolved = await Promise.resolve(params);
    const customerId = resolved.id;
    if (customerId === admin.id || customerId === '1' || customerId === 'admin') {
      return NextResponse.json({ success: false, error: 'Cannot delete the active administrator account.' }, { status: 400 });
    }

    let target: any = null;
    if (!isSupabaseOffline()) {
      const supabase = createClient();
      let query = supabase.from('users').select('id,email,role');
      query = /^\d+$/.test(customerId) ? query.eq('id', Number(customerId)) : query.eq('email', customerId);
      const { data, error } = await query.maybeSingle();
      if (error) throw error;
      target = data;
      if (!target) return NextResponse.json({ success: false, error: 'Customer not found.' }, { status: 404 });
      if (target.role === 'admin' || target.email === 'admin@kawaiora.com') {
        return NextResponse.json({ success: false, error: 'Protected administrator accounts cannot be deleted.' }, { status: 400 });
      }

      const requireSuccess = async (result: { error: any }) => { if (result.error) throw result.error; };
      await requireSuccess(await supabase.from('reviews').delete().eq('user_id', target.id));
      await requireSuccess(await supabase.from('addresses').delete().eq('user_id', target.id));
      await requireSuccess(await supabase.from('wishlists').delete().eq('user_id', target.id));
      await requireSuccess(await supabase.from('custom_hampers').delete().eq('user_id', target.id));

      const { data: carts, error: cartsError } = await supabase.from('carts').select('id').eq('user_id', target.id);
      if (cartsError) throw cartsError;
      const cartIds = (carts || []).map((cart: any) => cart.id);
      if (cartIds.length) {
        await requireSuccess(await supabase.from('cart_items').delete().in('cart_id', cartIds));
        await requireSuccess(await supabase.from('carts').delete().in('id', cartIds));
      }

      const { data: accountOrders, error: accountOrdersError } = await supabase.from('orders').select('id').eq('user_id', target.id);
      if (accountOrdersError) throw accountOrdersError;
      const { data: emailOrders, error: emailOrdersError } = await supabase.from('orders').select('id').eq('customer_email', target.email);
      if (emailOrdersError) throw emailOrdersError;
      const orderIds = Array.from(new Set([...(accountOrders || []), ...(emailOrders || [])].map((order: any) => String(order.id))));
      if (orderIds.length) await requireSuccess(await supabase.from('orders').delete().in('id', orderIds));
      const { data: deleted, error: userDeleteError } = await supabase.from('users').delete().eq('id', target.id).select('id').maybeSingle();
      if (userDeleteError) throw userDeleteError;
      if (!deleted) throw new Error('Customer record was not deleted from the active database.');
    } else {
      const rows = await querySqlite('SELECT id,email,role FROM users WHERE id = ? LIMIT 1', [customerId]);
      target = rows[0];
      if (!target) return NextResponse.json({ success: false, error: 'Customer not found.' }, { status: 404 });
      if (target.role === 'admin' || target.email === 'admin@kawaiora.com') {
        return NextResponse.json({ success: false, error: 'Protected administrator accounts cannot be deleted.' }, { status: 400 });
      }
      const checkSqlite = async (result: { success?: boolean }) => { if (!result.success) throw new Error('SQLite customer cleanup failed.'); };
      await checkSqlite(await executeSqlite('DELETE FROM reviews WHERE user_id = ?', [target.id]));
      await checkSqlite(await executeSqlite('DELETE FROM addresses WHERE user_id = ?', [target.id]));
      await checkSqlite(await executeSqlite('DELETE FROM wishlists WHERE user_id = ?', [target.id]));
      await checkSqlite(await executeSqlite('DELETE FROM custom_hampers WHERE user_id = ?', [target.id]));
      const carts = await querySqlite('SELECT id FROM carts WHERE user_id = ?', [target.id]);
      const cartIds = (carts || []).map((cart: any) => cart.id);
      for (const cartId of cartIds) await checkSqlite(await executeSqlite('DELETE FROM cart_items WHERE cart_id = ?', [cartId]));
      await checkSqlite(await executeSqlite('DELETE FROM carts WHERE user_id = ?', [target.id]));
      const orders = await querySqlite('SELECT id FROM orders WHERE user_id = ? OR customer_email = ?', [target.id, target.email]);
      const orderIds = (orders || []).map((order: any) => order.id);
      for (const orderId of orderIds) await checkSqlite(await executeSqlite('DELETE FROM order_items WHERE order_id = ?', [orderId]));
      await checkSqlite(await executeSqlite('DELETE FROM orders WHERE user_id = ? OR customer_email = ?', [target.id, target.email]));
      await checkSqlite(await executeSqlite("DELETE FROM users WHERE id = ? AND role != 'admin'", [target.id]));
    }

    return NextResponse.json({ success: true, message: 'Customer and linked account records deleted from the active database.' });
  } catch (error) {
    console.error('Customer delete error:', error);
    return NextResponse.json({ success: false, error: 'Customer deletion did not complete. Check linked records and try again.' }, { status: 500 });
  }
}
