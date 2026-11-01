import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createHmac, timingSafeEqual } from 'crypto';

export const dynamic = 'force-dynamic';

function verifyWebhookSignature(rawBody: string, signature: string, secret: string) {
  const expected = createHmac('sha256', secret).update(rawBody).digest();
  const actual = Buffer.from(signature, 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

async function findOrder(supabase: any, razorpayOrderId?: string, paymentId?: string) {
  if (razorpayOrderId) {
    const { data, error } = await supabase.from('orders').select('*').eq('payment_id', razorpayOrderId).maybeSingle();
    if (error) throw error;
    if (data) return data;
  }
  if (paymentId) {
    const { data, error } = await supabase.from('orders').select('*').eq('payment_id', paymentId).maybeSingle();
    if (error) throw error;
    return data;
  }
  return null;
}

async function clearOrderCart(supabase: any, order: any) {
  let query = supabase.from('carts').select('id');
  if (order.user_id) query = query.eq('user_id', order.user_id);
  else if (order.session_id) query = query.eq('session_id', order.session_id);
  else return;
  const { data: cart, error } = await query.maybeSingle();
  if (error) throw error;
  if (!cart) return;
  const { error: deleteError } = await supabase.from('cart_items').delete().eq('cart_id', cart.id);
  if (deleteError) throw deleteError;
}

export async function POST(request: NextRequest) {
  try {
    const rawBody = await request.text();
    const signature = request.headers.get('x-razorpay-signature');
    const secret = process.env.RAZORPAY_WEBHOOK_SECRET || process.env.RAZORPAY_KEY_SECRET;
    if (!signature || !secret) return NextResponse.json({ success: false, error: 'Webhook signature is missing.' }, { status: 400 });
    if (!verifyWebhookSignature(rawBody, signature, secret)) return NextResponse.json({ success: false, error: 'Webhook signature is invalid.' }, { status: 400 });

    const body = JSON.parse(rawBody);
    const event = body.event;
    const payload = body.payload;
    const payment = payload?.payment?.entity;
    const razorpayOrderId = payment?.order_id || payload?.order?.entity?.id;
    const paymentId = payment?.id;
    if (!razorpayOrderId && !paymentId) return NextResponse.json({ success: true, received: true });

    const supabase = createClient();
    const order = await findOrder(supabase, razorpayOrderId, paymentId);
    if (!order) return NextResponse.json({ success: true, received: true });

    if (event === 'payment.captured' || event === 'order.paid') {
      if (String(order.payment_status || '').toLowerCase() !== 'paid') {
        const method = payment?.method === 'upi' ? 'UPI'
          : payment?.method === 'card' ? 'Card'
          : payment?.method === 'netbanking' ? 'Net banking'
          : String(payment?.method || order.payment_method || 'Razorpay');
        const { error } = await supabase.from('orders').update({
          payment_status: 'paid',
          order_status: 'confirmed',
          payment_id: paymentId || order.payment_id,
          payment_method: method,
          payment_details: payment ? JSON.stringify(payment) : order.payment_details,
        }).eq('id', order.id);
        if (error) throw error;
      }
      await clearOrderCart(supabase, order);
    } else if (event === 'payment.failed' && String(order.payment_status || '').toLowerCase() !== 'paid') {
      const { error } = await supabase.from('orders').update({
        payment_status: 'failed',
        payment_details: payment ? JSON.stringify(payment) : order.payment_details,
      }).eq('id', order.id);
      if (error) throw error;
    }

    return NextResponse.json({ success: true, received: true });
  } catch (error) {
    console.error('Razorpay webhook handler error:', error);
    return NextResponse.json({ success: false, error: 'Webhook processing failed.' }, { status: 500 });
  }
}
