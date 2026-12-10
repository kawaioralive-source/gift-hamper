import { NextRequest, NextResponse } from 'next/server';
import { createClient, isSupabaseOffline } from '@/lib/supabase/server';
import { querySqlite, executeSqlite } from '@/lib/sqlite';
import { getSessionUser } from '@/lib/auth';
import { cookies } from 'next/headers';
import Razorpay from 'razorpay';

export const dynamic = 'force-dynamic';

function getRazorpayInstance(): Razorpay {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) throw new Error('Payment processing is not configured.');
  return new Razorpay({ key_id: keyId, key_secret: keySecret });
}

async function findOrder(orderId: string) {
  if (isSupabaseOffline()) {
    const rows = await querySqlite('SELECT * FROM orders WHERE id = ? OR order_number = ? LIMIT 1', [orderId, orderId]);
    return rows[0] || null;
  }
  const supabase = createClient();
  let query = supabase.from('orders').select('*');
  if (/^\d+$/.test(orderId)) query = query.eq('id', Number(orderId));
  else query = query.eq('order_number', orderId);
  const { data, error } = await query.maybeSingle();
  if (error) throw error;
  return data;
}

function ownsOrder(order: any, user: any, sessionId?: string) {
  const matchesSession = Boolean(sessionId && order.session_id && String(order.session_id) === sessionId);
  if (user) {
    return (order.user_id != null && String(order.user_id) === String(user.id)) || matchesSession;
  }
  return matchesSession;
}

async function setPaymentOrderId(order: any, razorpayOrderId: string) {
  if (isSupabaseOffline()) {
    const result = await executeSqlite(
      "UPDATE orders SET payment_id = ?, payment_status = 'pending' WHERE id = ?",
      [razorpayOrderId, order.id]
    );
    if (!result.success) throw new Error('Could not save the payment session to the order.');
    return;
  }
  const supabase = createClient();
  const { data, error } = await supabase
    .from('orders')
    .update({ payment_id: razorpayOrderId, payment_status: 'pending' })
    .eq('id', order.id)
    .select('id')
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error('Could not save the payment session to the order.');
}

export async function POST(request: NextRequest) {
  try {
    const user = await getSessionUser();
    const sessionId = cookies().get('session_id')?.value;
    const body = await request.json();
    const orderId = String(body.orderId || '').trim();
    const requestedAmount = Number(body.amount);
    const currency = String(body.currency || 'INR').toUpperCase();

    if (!orderId) return NextResponse.json({ success: false, error: 'Order ID is required.' }, { status: 400 });
    if (!Number.isSafeInteger(requestedAmount) || requestedAmount < 100 || currency !== 'INR') {
      return NextResponse.json({ success: false, error: 'Enter a valid payment amount.' }, { status: 400 });
    }

    const order = await findOrder(orderId);
    if (!order) return NextResponse.json({ success: false, error: 'Order not found.' }, { status: 404 });
    if (!ownsOrder(order, user, sessionId)) return NextResponse.json({ success: false, error: 'You cannot pay for this order.' }, { status: 403 });
    if (String(order.payment_method || '').toLowerCase().includes('cash on delivery')) {
      return NextResponse.json({ success: false, error: 'This order is set for cash on delivery.' }, { status: 400 });
    }
    if (String(order.payment_status || '').toLowerCase() === 'paid') {
      return NextResponse.json({ success: false, error: 'This order has already been paid.' }, { status: 409 });
    }

    const expectedAmount = Math.round(Number(order.total_amount) * 100);
    if (!Number.isSafeInteger(expectedAmount) || requestedAmount !== expectedAmount) {
      return NextResponse.json({ success: false, error: 'The payment amount does not match the saved order.' }, { status: 409 });
    }

    const razorpay = getRazorpayInstance();
    const orderNumber = String(order.order_number || order.id);
    const razorpayOrder = await razorpay.orders.create({
      amount: expectedAmount,
      currency,
      receipt: `rec_${orderNumber.slice(-20)}`,
      notes: { order_id: String(order.id), order_number: orderNumber },
    });
    await setPaymentOrderId(order, razorpayOrder.id);

    return NextResponse.json({
      success: true,
      data: {
        order_id: razorpayOrder.id,
        amount: razorpayOrder.amount,
        currency: razorpayOrder.currency,
        key_id: process.env.RAZORPAY_KEY_ID,
        order_number: orderNumber,
      },
    });
  } catch (error) {
    console.error('Razorpay create order error:', error);
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Failed to create payment order.' },
      { status: 500 }
    );
  }
}
