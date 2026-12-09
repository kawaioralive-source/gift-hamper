import { NextRequest, NextResponse } from 'next/server';
import { createClient, isSupabaseOffline } from '@/lib/supabase/server';
import { getSessionUser } from '@/lib/auth';
import { addressSchema } from '@/validators/schemas';
import { ZodError } from 'zod';
import { cookies } from 'next/headers';
import { v4 as uuidv4 } from 'uuid';

export const dynamic = 'force-dynamic';

function getLocalAddresses(): any[] {
  try {
    const value = cookies().get('session_addresses')?.value;
    const parsed = value ? JSON.parse(value) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch { return []; }
}

function saveLocalAddresses(res: NextResponse, addresses: any[]) {
  res.cookies.set('session_addresses', JSON.stringify(addresses), {
    httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 60 * 60 * 24 * 30, path: '/',
  });
}

function normalizeBody(body: any) {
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

export async function GET() {
  try {
    const user = await getSessionUser();
    if (user && !isSupabaseOffline()) {
      const supabase = createClient();
      const { data, error } = await supabase.from('addresses').select('*').eq('user_id', user.id).order('is_default', { ascending: false }).order('created_at', { ascending: false });
      if (error) throw error;
      return NextResponse.json({
        success: true,
        data: (data || []).map((address) => ({
          ...address,
          name: address.name || user.name || '',
          phone: address.phone || user.phone || '',
        })),
      });
    }
    return NextResponse.json({ success: true, data: getLocalAddresses() });
  } catch (error) {
    console.error('Addresses GET error:', error);
    return NextResponse.json({ success: false, error: 'Could not load saved addresses.' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await getSessionUser();
    const body = normalizeBody(await request.json());
    if (user && !isSupabaseOffline()) {
      const supabase = createClient();
      const { data, error } = await supabase.from('addresses').insert({ user_id: user.id, ...body }).select().single();
      if (error) throw error;
      if (!data) throw new Error('Saved address was not returned');
      return NextResponse.json({ success: true, message: 'Address saved.', data });
    }

    const current = getLocalAddresses();
    const newAddress = { id: `addr-${uuidv4().slice(0, 8)}`, user_id: user?.id || null, ...body, is_default: body.is_default || current.length === 0, created_at: new Date().toISOString() };
    const updated = [newAddress, ...current.map((address) => ({ ...address, is_default: newAddress.is_default ? false : address.is_default }))];
    return saveLocalAddresses(NextResponse.json({ success: true, message: 'Address saved for this session.', data: newAddress }), updated);
  } catch (error) {
    if (error instanceof ZodError) return NextResponse.json({ success: false, error: error.issues[0]?.message || 'Address details are incomplete.' }, { status: 400 });
    console.error('Addresses POST error:', error);
    return NextResponse.json({ success: false, error: 'Could not save this address.' }, { status: 500 });
  }
}
