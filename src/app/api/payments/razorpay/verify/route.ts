import { NextRequest, NextResponse } from 'next/server';
import { createClient, isSupabaseOffline } from '@/lib/supabase/server';
import { querySqlite } from '@/lib/sqlite';
import { getSessionUser } from '@/lib/auth';
import {
  finalizePaidOrder,
  formatRazorpayMethod,
} from '@/lib/razorpay-order-settlement';
import { cookies } from 'next/headers';
import { createHmac, timingSafeEqual } from 'crypto';
import Razorpay from 'razorpay';

export const dynamic = 'force-dynamic';

function verifySignature(razorpayOrderId: string, razorpayPaymentId: string, razorpaySignature: string) {
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keySecret) throw new Error('Payment processing is not configured.');
  const expected = createHmac('sha256', keySecret).update(`${razorpayOrderId}|${razorpayPaymentId}`).digest();
  const actual = Buffer.from(razorpaySignature, 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

async function findOrder(orderId: string | undefined, razorpayOrderId: string) {
  if (isSupabaseOffline()) {
    const rows = orderId
      ? await querySqlite('SELECT * FROM orders WHERE payment_id = ? OR id = ? OR order_number = ? LIMIT 1', [razorpayOrderId, orderId, orderId])
      : await querySqlite('SELECT * FROM orders WHERE payment_id = ? LIMIT 1', [razorpayOrderId]);
    return rows[0] || null;
  }
  const supabase = createClient();
  const { data, error } = await supabase.from('orders').select('*').eq('payment_id', razorpayOrderId).maybeSingle();
  if (error) throw error;
  if (data) return data;
  if (!orderId) return null;
  let query = supabase.from('orders').select('*');
  if (/^\d+$/.test(orderId)) query = query.eq('id', Number(orderId));
  else query = query.eq('order_number', orderId);
  const fallback = await query.maybeSingle();
  if (fallback.error) throw fallback.error;
  return fallback.data;
}

function ownsOrder(order: any, user: any, sessionId?: string) {
  const matchesSession = Boolean(sessionId && order.session_id && String(order.session_id) === sessionId);
  if (user) {
    return (order.user_id != null && String(order.user_id) === String(user.id)) || matchesSession;
  }
  return matchesSession;
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const paymentId = String(body.razorpay_payment_id || '');
    const razorpayOrderId = String(body.razorpay_order_id || '');
    const signature = String(body.razorpay_signature || '');
    const requestedOrderId = body.order_id == null ? undefined : String(body.order_id);
    if (!paymentId || !razorpayOrderId || !signature) {
      return NextResponse.json({ success: false, error: 'Payment verification details are incomplete.' }, { status: 400 });
    }
    if (!verifySignature(razorpayOrderId, paymentId, signature)) {
      return NextResponse.json({ success: false, error: 'Payment signature is invalid.' }, { status: 400 });
    }

    const user = await getSessionUser();
    const sessionId = cookies().get('session_id')?.value;
    const order = await findOrder(requestedOrderId, razorpayOrderId);
    if (!order) return NextResponse.json({ success: false, error: 'Order not found.' }, { status: 404 });

    const alreadyPaidThisPayment =
      String(order.payment_status || '').toLowerCase() === 'paid' &&
      String(order.payment_id || '') === paymentId;
    if (!alreadyPaidThisPayment && String(order.payment_id || '') !== razorpayOrderId) {
      return NextResponse.json({ success: false, error: 'The payment session does not match this order.' }, { status: 409 });
    }

    const wrongLoggedInUser =
      user && order.user_id != null && String(order.user_id) !== String(user.id);
    const guestCryptographicProof =
      order.user_id == null &&
      (alreadyPaidThisPayment || String(order.payment_id || '') === razorpayOrderId);
    if (wrongLoggedInUser || (!ownsOrder(order, user, sessionId) && !guestCryptographicProof)) {
      return NextResponse.json({ success: false, error: 'You cannot verify payment for this order.' }, { status: 403 });
    }

    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    if (!keyId || !keySecret) throw new Error('Payment processing is not configured.');
    const razorpay = new Razorpay({ key_id: keyId, key_secret: keySecret });
    let payment: any = await razorpay.payments.fetch(paymentId);
    if (!payment || payment.id !== paymentId || payment.order_id !== razorpayOrderId) {
      return NextResponse.json({ success: false, error: 'Payment details could not be verified.' }, { status: 502 });
    }

    const expectedAmount = Math.round(Number(order.total_amount) * 100);
    if (Number(payment.amount) !== expectedAmount || payment.currency !== 'INR') {
      return NextResponse.json({ success: false, error: 'The captured amount does not match this order.' }, { status: 409 });
    }

    if (payment.status === 'authorized') {
      payment = await razorpay.payments.capture(paymentId, expectedAmount, 'INR');
    }
    if (payment.status !== 'captured') {
      return NextResponse.json({ success: false, error: 'Payment has not been captured.' }, { status: 409 });
    }

    const method = formatRazorpayMethod(payment.method);
    const { receipt, items } = await finalizePaidOrder({
      order,
      paymentId,
      razorpayOrderId,
      paymentMethod: method,
      paymentPayload: payment,
    });

    return NextResponse.json({
      success: true,
      message: 'Payment verified successfully.',
      data: {
        order_id: order.id,
        order_number: order.order_number,
        payment_id: paymentId,
        payment_status: 'paid',
        order_status: 'confirmed',
        receipt,
        items,
      },
    });
  } catch (error) {
    console.error('Razorpay verify payment error:', error);
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Payment verification failed.' },
      { status: 500 }
    );
  }
}
