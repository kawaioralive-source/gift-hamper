import { NextRequest, NextResponse } from 'next/server';
import { createClient, isSupabaseOffline } from '@/lib/supabase/server';
import { executeSqlite, querySqlite } from '@/lib/sqlite';
import { getSessionUser } from '@/lib/auth';
import { sanitizeText } from '@/lib/sanitize';
import { cookies } from 'next/headers';

export const dynamic = 'force-dynamic';

function ownsOrder(order: any, user: any, sessionId?: string) {
  const matchesSession = Boolean(
    sessionId && order.session_id && String(order.session_id) === sessionId
  );
  if (user) {
    return (order.user_id != null && String(order.user_id) === String(user.id)) || matchesSession;
  }
  return matchesSession;
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const orderId = body.order_id == null ? '' : String(body.order_id).trim();
    const razorpayOrderId = sanitizeText(String(body.razorpay_order_id || ''));
    const razorpayPaymentId = sanitizeText(String(body.razorpay_payment_id || ''));
    const errorCode = sanitizeText(String(body.error_code || ''));
    const errorDescription = sanitizeText(String(body.error_description || 'Payment failed'));
    const errorReason = sanitizeText(String(body.error_reason || ''));

    if (!orderId) {
      return NextResponse.json({ success: false, error: 'Order ID is required.' }, { status: 400 });
    }

    const user = await getSessionUser();
    const sessionId = cookies().get('session_id')?.value;

    let order: any = null;
    if (isSupabaseOffline()) {
      const rows = await querySqlite('SELECT * FROM orders WHERE id = ? OR order_number = ? LIMIT 1', [
        orderId,
        orderId,
      ]);
      order = rows[0] || null;
    } else {
      const supabase = createClient();
      let query = supabase.from('orders').select('*');
      if (/^\d+$/.test(orderId)) query = query.eq('id', Number(orderId));
      else query = query.eq('order_number', orderId);
      const { data, error } = await query.maybeSingle();
      if (error) throw error;
      order = data;
    }

    if (!order) {
      return NextResponse.json({ success: false, error: 'Order not found.' }, { status: 404 });
    }
    if (!ownsOrder(order, user, sessionId)) {
      return NextResponse.json({ success: false, error: 'Unauthorized.' }, { status: 403 });
    }
    if (String(order.payment_status || '').toLowerCase() === 'paid') {
      return NextResponse.json({ success: true, already_paid: true });
    }
    if (razorpayOrderId && String(order.payment_id || '') !== razorpayOrderId) {
      return NextResponse.json({ success: false, error: 'Mismatched Razorpay order.' }, { status: 409 });
    }

    let existingDetails: Record<string, any> = {};
    if (typeof order.payment_details === 'string' && order.payment_details.trim().startsWith('{')) {
      try {
        existingDetails = JSON.parse(order.payment_details);
      } catch {
        existingDetails = {};
      }
    }

    const mergedDetails = JSON.stringify({
      ...existingDetails,
      last_failure: {
        payment_id: razorpayPaymentId || null,
        order_id: razorpayOrderId || order.payment_id || null,
        code: errorCode || null,
        description: errorDescription,
        reason: errorReason || null,
        recorded_at: new Date().toISOString(),
      },
    });

    const failureNote = `Razorpay failed: ${errorDescription}${errorReason ? ` (${errorReason})` : ''}`;
    const existingNotes = String(order.notes || '')
      .split(' | ')
      .filter((part) => part && !part.startsWith('Razorpay failed:'))
      .join(' | ');
    const updatedNotes = [existingNotes, failureNote].filter(Boolean).join(' | ');

    if (isSupabaseOffline()) {
      await executeSqlite(
        `UPDATE orders SET payment_status = 'failed', payment_details = ?, notes = ? WHERE id = ?`,
        [mergedDetails, updatedNotes, order.id]
      );
    } else {
      const supabase = createClient();
      const { error: updateErr } = await supabase
        .from('orders')
        .update({
          payment_status: 'failed',
          payment_details: mergedDetails,
          notes: updatedNotes,
        })
        .eq('id', order.id)
        .neq('payment_status', 'paid');
      if (updateErr) throw updateErr;
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Razorpay failed log error:', error);
    return NextResponse.json({ success: false, error: 'Failed to log payment failure.' }, { status: 500 });
  }
}
