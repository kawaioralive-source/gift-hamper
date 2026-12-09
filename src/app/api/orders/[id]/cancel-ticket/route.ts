import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getSessionUser } from '@/lib/auth';
import { cookies } from 'next/headers';

export const dynamic = 'force-dynamic';

function generateTicketNumber(): string {
  const date = new Date();
  const yearMonth = `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}`;
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `CAN-${yearMonth}-${rand}`;
}

function isValidOrderLookup(value: string): boolean {
  return /^[a-zA-Z0-9_-]{1,64}$/.test(value);
}

async function findOrderSafe(supabase: ReturnType<typeof createAdminClient>, orderId: string) {
  if (/^\d+$/.test(orderId)) {
    const { data, error } = await supabase
      .from('orders')
      .select('*')
      .eq('id', Number(orderId))
      .limit(1)
      .maybeSingle();
    if (!error && data) return data;
  }
  const { data, error } = await supabase
    .from('orders')
    .select('*')
    .eq('order_number', orderId)
    .limit(1)
    .maybeSingle();
  if (error) return null;
  return data;
}

function canAccessOrder(
  order: any,
  user: Awaited<ReturnType<typeof getSessionUser>>,
  sessionId?: string
): boolean {
  if (user?.role === 'admin') return true;
  if (user) {
    if (order.user_id != null && String(order.user_id) === String(user.id)) return true;
    if (
      user.email &&
      order.customer_email &&
      String(order.customer_email).toLowerCase() === user.email.toLowerCase()
    ) {
      return true;
    }
    return false;
  }
  return Boolean(sessionId && order.session_id && String(order.session_id) === sessionId);
}

// GET: Check existing cancellation ticket status for an order (requires order ownership or admin)
export async function GET(
  _request: NextRequest,
  { params }: { params: { id: string } | Promise<{ id: string }> }
) {
  try {
    const resolved = await Promise.resolve(params);
    const orderId = String(resolved.id || '').trim();
    if (!isValidOrderLookup(orderId)) {
      return NextResponse.json({ success: false, error: 'Invalid order identifier' }, { status: 400 });
    }

    const user = await getSessionUser();
    const sessionId = cookies().get('session_id')?.value;
    const supabase = createAdminClient();

    const order = await findOrderSafe(supabase, orderId);
    if (!order || !canAccessOrder(order, user, sessionId)) {
      return NextResponse.json({ success: false, error: 'Order not found' }, { status: 404 });
    }

    const { data: tickets, error } = await supabase
      .from('cancellation_tickets')
      .select('*')
      .eq('order_id', order.id)
      .order('id', { ascending: false });

    if (error) {
      return NextResponse.json({ success: true, ticket: null, history: [] });
    }

    const activeTicket = tickets && tickets.length > 0 ? tickets[0] : null;

    let history: any[] = [];
    if (activeTicket) {
      const { data: histData } = await supabase
        .from('cancellation_ticket_history')
        .select('*')
        .eq('ticket_id', activeTicket.id)
        .order('id', { ascending: false });
      history = histData || [];
    }

    const res = NextResponse.json({
      success: true,
      ticket: activeTicket,
      history,
    });
    res.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    return res;
  } catch (err) {
    console.error('Fetch cancellation ticket error:', err);
    return NextResponse.json({ success: false, error: 'Failed to fetch ticket' }, { status: 500 });
  }
}

// POST: Customer raises cancellation ticket
export async function POST(
  request: NextRequest,
  { params }: { params: { id: string } | Promise<{ id: string }> }
) {
  try {
    const user = await getSessionUser();
    const cookieStore = cookies();
    const sessionId = cookieStore.get('session_id')?.value;
    const resolved = await Promise.resolve(params);
    const orderId = String(resolved.id || '').trim();
    if (!isValidOrderLookup(orderId)) {
      return NextResponse.json({ success: false, error: 'Invalid order identifier' }, { status: 400 });
    }

    const body = await request.json();
    const { reason, description } = body;

    if (!reason || !String(reason).trim()) {
      return NextResponse.json({ success: false, error: 'Please select a valid cancellation reason.' }, { status: 400 });
    }

    const supabase = createAdminClient();
    const order = await findOrderSafe(supabase, orderId);

    if (!order) {
      return NextResponse.json({ success: false, error: 'Order not found' }, { status: 404 });
    }

    if (!canAccessOrder(order, user, sessionId)) {
      return NextResponse.json({ success: false, error: 'Unauthorized to cancel this order.' }, { status: 403 });
    }

    const nonCancellable = ['shipped', 'out_for_delivery', 'delivered', 'cancelled', 'refunded'];
    const currentStatus = (order.order_status || 'pending').toLowerCase();
    if (nonCancellable.includes(currentStatus)) {
      return NextResponse.json({
        success: false,
        error: `Order cannot be cancelled in "${currentStatus}" status. Please contact support.`,
      }, { status: 400 });
    }

    const { data: existingTickets } = await supabase
      .from('cancellation_tickets')
      .select('*')
      .eq('order_id', order.id)
      .in('status', ['pending', 'under_review', 'approved']);

    if (existingTickets && existingTickets.length > 0) {
      return NextResponse.json({
        success: false,
        error: `A cancellation ticket (${existingTickets[0].ticket_number}) is already ${existingTickets[0].status} for this order.`,
        ticket: existingTickets[0],
      }, { status: 400 });
    }

    const ticketNumber = generateTicketNumber();

    const { data: newTicket, error: insertErr } = await supabase
      .from('cancellation_tickets')
      .insert([{
        ticket_number: ticketNumber,
        order_id: order.id,
        order_number: order.order_number,
        user_id: user?.id || order.user_id || null,
        customer_name: order.customer_name || user?.name || 'Customer',
        customer_email: order.customer_email || user?.email || '',
        customer_phone: order.customer_phone || user?.phone || '',
        reason: String(reason).trim().slice(0, 200),
        description: description ? String(description).trim().slice(0, 1000) : '',
        status: 'pending',
      }])
      .select()
      .single();

    if (insertErr || !newTicket) {
      console.error('Insert ticket error:', insertErr);
      return NextResponse.json({ success: false, error: 'Failed to create cancellation ticket' }, { status: 500 });
    }

    await supabase.from('cancellation_ticket_history').insert([{
      ticket_id: newTicket.id,
      previous_status: null,
      new_status: 'pending',
      changed_by: user?.name || order.customer_name || 'Customer',
      remarks: `Ticket raised: ${String(reason).trim().slice(0, 200)}`,
    }]);

    const res = NextResponse.json({
      success: true,
      message: 'Cancellation ticket submitted successfully! Our administration team will review your request shortly.',
      ticket: newTicket,
    });
    res.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    return res;
  } catch (err) {
    console.error('Cancellation ticket submission error:', err);
    return NextResponse.json({ success: false, error: 'Internal server error submitting ticket' }, { status: 500 });
  }
}
