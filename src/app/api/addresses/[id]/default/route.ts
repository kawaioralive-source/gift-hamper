import { NextResponse } from 'next/server';
import { createClient, isSupabaseOffline } from '@/lib/supabase/server';
import { getSessionUser } from '@/lib/auth';
import { cookies } from 'next/headers';

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await getSessionUser();
    const { id } = await params;
    if (user && !isSupabaseOffline()) {
      const supabase = createClient();
      const { error: unsetError } = await supabase.from('addresses').update({ is_default: false }).eq('user_id', user.id);
      if (unsetError) throw unsetError;
      const { data, error } = await supabase.from('addresses').update({ is_default: true }).eq('id', id).eq('user_id', user.id).select().maybeSingle();
      if (error) throw error;
      if (!data) return NextResponse.json({ success: false, error: 'Address not found.' }, { status: 404 });
      return NextResponse.json({ success: true, message: 'Default address updated.', data });
    }
    let addresses: any[] = [];
    try { const parsed = JSON.parse(cookies().get('session_addresses')?.value || '[]'); addresses = Array.isArray(parsed) ? parsed : []; } catch {}
    const target = addresses.find((address) => String(address.id) === id);
    if (!target) return NextResponse.json({ success: false, error: 'Address not found.' }, { status: 404 });
    addresses.forEach((address) => { address.is_default = address === target; });
    const response = NextResponse.json({ success: true, message: 'Default address updated.', data: target });
    response.cookies.set('session_addresses', JSON.stringify(addresses), { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 60 * 60 * 24 * 30, path: '/' });
    return response;
  } catch (error) {
    console.error('Default address API error:', error);
    return NextResponse.json({ success: false, error: 'Could not update the default address.' }, { status: 500 });
  }
}
