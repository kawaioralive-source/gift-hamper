import { revalidatePath } from 'next/cache';
import { createClient, isSupabaseOffline } from '@/lib/supabase/server';
import { executeSqlite, querySqlite } from '@/lib/sqlite';

export interface SettledOrderItemSummary {
  id: string;
  product_id: number | null;
  name: string;
  quantity: number;
  price: number;
  total_price: number;
  image: string;
  custom_hamper?: {
    name?: string;
    message?: string;
    parts?: Array<{ product_id?: number; name: string; quantity?: number; price?: number }>;
  } | null;
}

export interface PaymentReceiptSummary {
  receipt_id: string;
  razorpay_payment_id: string;
  razorpay_order_id: string | null;
  order_number: string;
  amount: number;
  currency: string;
  status: string;
  method: string;
  vpa: string | null;
  bank: string | null;
  card: { last4?: string; network?: string; type?: string } | null;
  rrn: string | null;
  customer_name: string | null;
  customer_email: string | null;
  customer_phone: string | null;
  created_at: string | null;
}

export function formatRazorpayMethod(rawMethod?: string | null): string {
  const m = String(rawMethod || '').toLowerCase();
  if (m === 'upi') return 'UPI';
  if (m === 'card') return 'Card';
  if (m === 'netbanking') return 'Net banking';
  if (m === 'wallet') return 'Wallet';
  if (!m) return 'Razorpay';
  return m.charAt(0).toUpperCase() + m.slice(1);
}

export function parseOrderItemsSummary(rawItems: unknown): SettledOrderItemSummary[] {
  let list: any[] = [];
  if (Array.isArray(rawItems)) list = rawItems;
  else if (typeof rawItems === 'string' && rawItems.trim()) {
    try {
      const parsed = JSON.parse(rawItems);
      if (Array.isArray(parsed)) list = parsed;
    } catch {
      list = [];
    }
  }

  return list.map((it: any, idx: number) => {
    const qty = Math.max(1, Number(it?.quantity ?? it?.qty ?? 1));
    const unitPrice = Number(it?.price_at_purchase ?? it?.price ?? it?.product?.price ?? 0);
    const totalPrice = Number(it?.total_price ?? unitPrice * qty);
    const rawPid = it?.product_id ?? it?.product?.id;
    const productId = rawPid != null && /^\d+$/.test(String(rawPid)) ? Number(rawPid) : null;
    const image = String(
      it?.image || (Array.isArray(it?.product?.images) ? it.product.images[0] : '') || ''
    );
    const name = String(it?.name || it?.product?.name || it?.custom_hamper?.name || 'Gift item');

    return {
      id: String(it?.id || `item-${idx + 1}`),
      product_id: productId,
      name,
      quantity: qty,
      price: unitPrice,
      total_price: totalPrice,
      image,
      custom_hamper: it?.custom_hamper || null,
    };
  });
}

function parseJsonObject(raw: unknown): Record<string, any> {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return { ...(raw as Record<string, any>) };
  }
  if (typeof raw === 'string' && raw.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed;
      }
    } catch {
      return {};
    }
  }
  return {};
}

function collectStockDecrements(items: SettledOrderItemSummary[]): Map<number, number> {
  const counts = new Map<number, number>();
  for (const item of items) {
    if (item.custom_hamper?.parts && Array.isArray(item.custom_hamper.parts)) {
      for (const part of item.custom_hamper.parts) {
        const pid = part?.product_id != null && /^\d+$/.test(String(part.product_id))
          ? Number(part.product_id)
          : null;
        if (!pid) continue;
        const partQty = Math.max(1, Number(part.quantity || 1)) * item.quantity;
        counts.set(pid, (counts.get(pid) || 0) + partQty);
      }
    } else if (item.product_id) {
      counts.set(item.product_id, (counts.get(item.product_id) || 0) + item.quantity);
    }
  }
  return counts;
}

export function buildPaymentReceipt({
  order,
  paymentId,
  razorpayOrderId,
  paymentMethod,
  paymentPayload,
}: {
  order: any;
  paymentId: string;
  razorpayOrderId?: string | null;
  paymentMethod: string;
  paymentPayload?: any;
}): PaymentReceiptSummary {
  return {
    receipt_id: `REC-${paymentId.slice(-8).toUpperCase()}`,
    razorpay_payment_id: paymentId,
    razorpay_order_id: razorpayOrderId ?? paymentPayload?.order_id ?? null,
    order_number: String(order.order_number || order.id),
    amount:
      paymentPayload?.amount != null
        ? Number(paymentPayload.amount) / 100
        : Number(order.total_amount || 0),
    currency: String(paymentPayload?.currency || 'INR'),
    status: String(paymentPayload?.status || 'captured'),
    method: paymentMethod,
    vpa: paymentPayload?.vpa || null,
    bank: paymentPayload?.bank || null,
    card: paymentPayload?.card
      ? {
          last4: paymentPayload.card.last4,
          network: paymentPayload.card.network,
          type: paymentPayload.card.type,
        }
      : null,
    rrn:
      paymentPayload?.acquirer_data?.rrn ||
      paymentPayload?.acquirer_data?.upi_transaction_id ||
      null,
    customer_name: order.customer_name || null,
    customer_email: paymentPayload?.email || order.customer_email || null,
    customer_phone: paymentPayload?.contact || order.customer_phone || null,
    created_at: paymentPayload?.created_at
      ? new Date(paymentPayload.created_at * 1000).toISOString()
      : new Date().toISOString(),
  };
}

export async function finalizePaidOrder({
  order,
  paymentId,
  razorpayOrderId,
  paymentMethod,
  paymentPayload,
}: {
  order: any;
  paymentId: string;
  razorpayOrderId?: string | null;
  paymentMethod: string;
  paymentPayload?: any;
}): Promise<{
  alreadyPaid: boolean;
  receipt: PaymentReceiptSummary;
  items: SettledOrderItemSummary[];
}> {
  const existingDetails = parseJsonObject(order.payment_details);
  const mergedDetailsObj = {
    ...(existingDetails.promo_code ? { promo_code: existingDetails.promo_code } : {}),
    ...(existingDetails.discount_amount !== undefined
      ? { discount_amount: existingDetails.discount_amount }
      : {}),
    ...(paymentPayload && typeof paymentPayload === 'object' ? paymentPayload : {}),
    id: paymentId,
    order_id: razorpayOrderId ?? paymentPayload?.order_id ?? existingDetails.order_id ?? null,
    status: paymentPayload?.status || 'captured',
    method: paymentPayload?.method || existingDetails.method || paymentMethod,
  };
  const mergedDetails = JSON.stringify(mergedDetailsObj);
  const receipt = buildPaymentReceipt({
    order,
    paymentId,
    razorpayOrderId,
    paymentMethod,
    paymentPayload,
  });
  const items = parseOrderItemsSummary(order.items);

  if (isSupabaseOffline()) {
    const alreadyPaid = String(order.payment_status || '').toLowerCase() === 'paid';
    if (!alreadyPaid) {
      const result = await executeSqlite(
        `UPDATE orders SET payment_status = 'paid', order_status = 'confirmed', payment_id = ?, payment_method = ?, payment_details = ? WHERE id = ?`,
        [paymentId, paymentMethod, mergedDetails, order.id]
      );
      if (!result.success) {
        throw new Error('The verified payment could not be saved to the order.');
      }
    }
    return { alreadyPaid, receipt, items };
  }

  const supabase = createClient();
  const { data: updatedOrder, error: updateError } = await supabase
    .from('orders')
    .update({
      payment_status: 'paid',
      order_status: 'confirmed',
      payment_id: paymentId,
      payment_method: paymentMethod,
      payment_details: mergedDetails,
    })
    .eq('id', order.id)
    .neq('payment_status', 'paid')
    .select('id')
    .maybeSingle();

  if (updateError) throw updateError;

  if (!updatedOrder) {
    const { data: currentOrder } = await supabase
      .from('orders')
      .select('payment_status')
      .eq('id', order.id)
      .maybeSingle();
    if (String(currentOrder?.payment_status || '').toLowerCase() === 'paid') {
      return { alreadyPaid: true, receipt, items };
    }
    throw new Error('The verified payment could not be saved to the order.');
  }

  // Record payment entry for audit trail
  try {
    await supabase.from('payments').insert({
      order_id: Number(order.id),
      amount: Number(order.total_amount || receipt.amount),
      currency: receipt.currency || 'INR',
      payment_method: paymentMethod,
      payment_status: 'paid',
      payment_id: paymentId,
      receipt_number: receipt.receipt_id,
      details: mergedDetails,
    });
  } catch (paymentLogErr) {
    console.warn('Could not insert payment log row:', paymentLogErr);
  }

  // Decrement stock once for the newly paid order
  const decrements = collectStockDecrements(items);
  if (decrements.size > 0) {
    try {
      const productIds = Array.from(decrements.keys());
      const { data: productRows } = await supabase
        .from('products')
        .select('id, stock')
        .in('id', productIds);

      for (const row of productRows || []) {
        if (row.stock === null || row.stock === undefined) continue;
        const delta = decrements.get(Number(row.id)) || 0;
        if (delta <= 0) continue;
        const nextStock = Math.max(0, Number(row.stock) - delta);
        await supabase.from('products').update({ stock: nextStock }).eq('id', row.id);
      }
    } catch (stockErr) {
      console.warn('Could not decrement stock after payment:', stockErr);
    }
  }

  // Increment coupon usage count if promo code was applied
  if (existingDetails.promo_code) {
    try {
      const { data: coupon } = await supabase
        .from('coupons')
        .select('id, times_used')
        .ilike('code', String(existingDetails.promo_code))
        .limit(1)
        .maybeSingle();
      if (coupon) {
        await supabase
          .from('coupons')
          .update({ times_used: Number(coupon.times_used || 0) + 1 })
          .eq('id', coupon.id);
      }
    } catch (couponErr) {
      console.warn('Could not increment coupon usage count:', couponErr);
    }
  }

  // Clear DB-backed cart items for user/guest session if present
  try {
    let cartQuery = supabase.from('carts').select('id');
    if (order.user_id) cartQuery = cartQuery.eq('user_id', order.user_id);
    else if (order.session_id) cartQuery = cartQuery.eq('session_id', order.session_id);
    else cartQuery = null as any;

    if (cartQuery) {
      const { data: cart } = await cartQuery.maybeSingle();
      if (cart?.id) {
        await supabase.from('cart_items').delete().eq('cart_id', cart.id);
      }
    }
  } catch (cartErr) {
    console.warn('Could not clear DB cart after payment:', cartErr);
  }

  try {
    revalidatePath('/');
  } catch {
    // Revalidation outside request context is safe to ignore
  }

  return { alreadyPaid: false, receipt, items };
}
