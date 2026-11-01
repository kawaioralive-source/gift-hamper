import { NextRequest, NextResponse } from 'next/server';
import { createClient, isSupabaseOffline } from '@/lib/supabase/server';
import { querySqlite } from '@/lib/sqlite';
import { getSessionUser } from '@/lib/auth';
import { cookies } from 'next/headers';
import Razorpay from 'razorpay';

export const dynamic = 'force-dynamic';

function parsePaymentDetails(value: unknown) {
  if (typeof value === 'string') {
    try { return JSON.parse(value); } catch { return null; }
  }
  return value && typeof value === 'object' ? value : null;
}

async function findOrder(orderId: string | null, paymentId: string | null) {
  if (isSupabaseOffline()) {
    const rows = orderId
      ? await querySqlite('SELECT * FROM orders WHERE id = ? OR order_number = ? LIMIT 1', [orderId, orderId])
      : paymentId ? await querySqlite('SELECT * FROM orders WHERE payment_id = ? LIMIT 1', [paymentId]) : [];
    return rows[0] || null;
  }
  const supabase = createClient();
  if (orderId) {
    let query = supabase.from('orders').select('*');
    if (/^\d+$/.test(orderId)) query = query.eq('id', Number(orderId));
    else query = query.eq('order_number', orderId);
    const { data, error } = await query.maybeSingle();
    if (error) throw error;
    if (data) return data;
  }
  if (!paymentId) return null;
  const { data, error } = await supabase.from('orders').select('*').eq('payment_id', paymentId).maybeSingle();
  if (error) throw error;
  return data;
}

function ownsOrder(order: any, user: any, sessionId?: string) {
  if (user?.role === 'admin') return true;
  return user
    ? order.user_id != null && String(order.user_id) === String(user.id)
    : Boolean(sessionId && order.session_id && String(order.session_id) === sessionId);
}

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const requestedPaymentId = searchParams.get('payment_id');
    const orderId = searchParams.get('order_id');
    const user = await getSessionUser();
    const sessionId = cookies().get('session_id')?.value;
    const order = await findOrder(orderId, requestedPaymentId);
    if (!order || !ownsOrder(order, user, sessionId)) {
      return NextResponse.json({ success: false, error: 'Payment receipt not found.' }, { status: 404 });
    }
    if (String(order.payment_status || '').toLowerCase() !== 'paid') {
      return NextResponse.json({ success: false, error: 'A receipt is available after payment is recorded.' }, { status: 404 });
    }

    const paymentDetails = parsePaymentDetails(order.payment_details);
    const paymentId = String(order.payment_id || paymentDetails?.id || '');
    if (!paymentId.startsWith('pay_') || (requestedPaymentId && requestedPaymentId !== paymentId)) {
      return NextResponse.json({ success: false, error: 'Payment receipt not found.' }, { status: 404 });
    }

    let gatewayPayment: any = null;
    if (process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET) {
      try {
        const razorpay = new Razorpay({ key_id: process.env.RAZORPAY_KEY_ID, key_secret: process.env.RAZORPAY_KEY_SECRET });
        gatewayPayment = await razorpay.payments.fetch(paymentId);
      } catch {
        console.error('Could not refresh recorded payment details from Razorpay.');
      }
    }
    const payment = gatewayPayment || paymentDetails;
    if (!payment || String(payment.id || '') !== paymentId) {
      return NextResponse.json({ success: false, error: 'Recorded payment details are unavailable.' }, { status: 404 });
    }

    const methodType = String(payment.method || order.payment_method || 'Razorpay').toLowerCase();
    const method = methodType === 'upi' ? 'UPI'
      : methodType === 'card' ? 'Card'
      : methodType === 'netbanking' ? 'Net banking'
      : methodType === 'wallet' ? 'Digital wallet'
      : String(payment.method || 'Razorpay');
    const receiptData = {
      receipt_id: `REC-${paymentId.slice(-8).toUpperCase()}`,
      order_id: String(order.id),
      order_number: order.order_number,
      payment_id: paymentId,
      razorpay_order_id: payment.order_id || null,
      gateway: 'Razorpay',
      amount: payment.amount != null ? Number(payment.amount) / 100 : Number(order.total_amount),
      currency: payment.currency || 'INR',
      status: payment.status || 'captured',
      payment_method: method,
      upi: {
        vpa: payment.vpa || null,
        rrn: payment.acquirer_data?.rrn || null,
        upi_transaction_id: payment.acquirer_data?.upi_transaction_id || null,
      },
      card: payment.card ? {
        last4: payment.card.last4,
        network: payment.card.network,
        type: payment.card.type,
      } : null,
      bank: payment.bank || null,
      wallet: payment.wallet || null,
      customer: {
        name: order.customer_name || order.recipient_name || undefined,
        email: payment.email || order.customer_email || undefined,
        contact: payment.contact || order.customer_phone || order.recipient_phone || undefined,
      },
      paid_at: payment.created_at ? new Date(Number(payment.created_at) * 1000).toISOString() : null,
    };
    return NextResponse.json({ success: true, data: receiptData });
  } catch (error) {
    console.error('Receipt API error:', error);
    return NextResponse.json({ success: false, error: 'Could not load the payment receipt.' }, { status: 500 });
  }
}
