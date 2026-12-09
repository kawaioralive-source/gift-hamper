import { NextRequest, NextResponse } from 'next/server';
import { createClient, isSupabaseOffline } from '@/lib/supabase/server';
import { getSessionUser } from '@/lib/auth';
import { addressSchema } from '@/validators/schemas';
import { ZodError } from 'zod';
import { cookies } from 'next/headers';

export const dynamic = 'force-dynamic';

function localAddresses() {
  try {
    const value = cookies().get('session_addresses')?.value;
    const parsed = value ? JSON.parse(value) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch { return []; }
}

function persist(response: NextResponse, addresses: any[]) {
  response.cookies.set('session_addresses', JSON.stringify(addresses), {
    httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 60 * 60 * 24 * 30, path: '/',
  });
  return response;
}

function normalize(body: any) {
  const phoneDigits = String(body.phone || '').replace(/\D/g, '');
  return addressSchema.parse({
    type: body.type || body.address_type || 'both',
    name: String(body.name || body.full_name || '').trim(),
    phone: phoneDigits.length === 12 && phoneDigits.startsWith('91') ? phoneDigits.slice(-10) : phoneDigits,
    address_line_1: String(body.address_line_1 || '').trim(),
    address_line_2: String(body.address_line_2 || '').trim(),
    landmark: String(body.landmark || '').trim(),
    city: String(body.city || '').trim(),
    state: String(body.state || '').trim(),
    postal_code: String(body.postal_code || body.pincode || '').trim(),
    country: String(body.country || 'India').trim(),
    is_default: body.is_default ?? false,
  });
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await getSessionUser();
    const { id } = await params;
    const update = normalize(await request.json());
    if (user && !isSupabaseOffline()) {
      const supabase = createClient();
      if (update.is_default) {
        const { error } = await supabase.from('addresses').update({ is_default: false }).eq('user_id', user.id);
        if (error) throw error;
      }
      const { data, error } = await supabase.from('addresses').update(update).eq('id', id).eq('user_id', user.id).select().maybeSingle();
      if (error) throw error;
      if (!data) return NextResponse.json({ success: false, error: 'Address not found.' }, { status: 404 });
      return NextResponse.json({ success: true, message: 'Address updated.', data });
    }
    const addresses = localAddresses();
    const target = addresses.find((address) => String(address.id) === id);
    if (!target) return NextResponse.json({ success: false, error: 'Address not found.' }, { status: 404 });
    Object.assign(target, update, { is_default: Boolean(update.is_default) });
    if (target.is_default) addresses.forEach((address) => { if (address !== target) address.is_default = false; });
    return persist(NextResponse.json({ success: true, message: 'Address updated.', data: target }), addresses);
  } catch (error) {
    if (error instanceof ZodError) return NextResponse.json({ success: false, error: error.issues[0]?.message || 'Invalid address.' }, { status: 400 });
    console.error('Addresses PATCH error:', error);
    return NextResponse.json({ success: false, error: 'Could not update this address.' }, { status: 500 });
  }
}

export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await getSessionUser();
    const { id } = await params;
    if (user && !isSupabaseOffline()) {
      const supabase = createClient();
      const { data: address, error: findError } = await supabase.from('addresses').select('is_default').eq('id', id).eq('user_id', user.id).maybeSingle();
      if (findError) throw findError;
      if (!address) return NextResponse.json({ success: false, error: 'Address not found.' }, { status: 404 });
      const { error } = await supabase.from('addresses').delete().eq('id', id).eq('user_id', user.id);
      if (error) throw error;
      if (address.is_default) {
        const { data: remaining, error: listError } = await supabase.from('addresses').select('id').eq('user_id', user.id).order('created_at', { ascending: true }).limit(1);
        if (listError) throw listError;
        if (remaining?.[0]) {
          const { error: defaultError } = await supabase.from('addresses').update({ is_default: true }).eq('id', remaining[0].id);
          if (defaultError) throw defaultError;
        }
      }
      return NextResponse.json({ success: true });
    }
    const addresses = localAddresses();
    const remaining = addresses.filter((address) => String(address.id) !== id);
    if (remaining.length === addresses.length) return NextResponse.json({ success: false, error: 'Address not found.' }, { status: 404 });
    if (!remaining.some((address) => address.is_default) && remaining[0]) remaining[0].is_default = true;
    return persist(NextResponse.json({ success: true }), remaining);
  } catch (error) {
    console.error('Addresses DELETE error:', error);
    return NextResponse.json({ success: false, error: 'Could not delete this address.' }, { status: 500 });
  }
}
