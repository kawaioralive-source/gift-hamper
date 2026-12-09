import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { customHamperSchema } from '@/validators/schemas';
import { getSessionUser } from '@/lib/auth';
import { sanitizeText } from '@/lib/sanitize';
import { ZodError } from 'zod';
import { v4 as uuidv4 } from 'uuid';
import { cookies } from 'next/headers';
import { isSupabaseOffline } from '@/lib/supabase/server';

export async function POST(request: NextRequest) {
  try {
    const user = await getSessionUser();
    const body = await request.json();
    const validated = customHamperSchema.parse(body);

    const sanitizedName = sanitizeText(validated.name);
    const sanitizedCardMessage = validated.card_message ? sanitizeText(validated.card_message) : undefined;
    const cookieStore = cookies();
    const sessionId = user ? null : (cookieStore.get('session_id')?.value || uuidv4());
    const persistedItems = JSON.stringify({
      box_id: validated.box_id,
      card_id: validated.card_id,
      card_message: sanitizedCardMessage || null,
      packaging_id: validated.packaging_id,
      items: validated.items,
      subtotal: validated.subtotal,
      customization_fee: validated.customization_fee,
      packaging_fee: validated.packaging_fee,
    });

    if (!isSupabaseOffline()) {
      const supabase = createClient();
      const { data: customHamper, error } = await supabase
        .from('custom_hampers')
        .insert({
          user_id: user && /^\d+$/.test(String(user.id)) ? Number(user.id) : null,
          session_id: sessionId,
          name: sanitizedName,
          items: persistedItems,
          total_price: validated.total_price,
        })
        .select()
        .single();

      if (error) throw error;
      if (!customHamper) throw new Error('Custom hamper insert returned no row');
      const response = NextResponse.json({
        success: true,
        message: 'Custom hamper created successfully!',
        data: customHamper,
      });
      if (sessionId && !cookieStore.get('session_id')?.value) {
        response.cookies.set('session_id', sessionId, {
          httpOnly: true,
          sameSite: 'lax',
          secure: process.env.NODE_ENV === 'production',
          maxAge: 60 * 60 * 24 * 30,
          path: '/',
        });
      }
      return response;
    }

    // Local fallback hamper
    const localHamper = {
      id: `ch-${uuidv4().slice(0, 8)}`,
      user_id: user?.id || null,
      session_id: sessionId,
      name: validated.name,
      box_id: validated.box_id,
      card_id: validated.card_id,
      card_message: validated.card_message,
      packaging_id: validated.packaging_id,
      items: persistedItems,
      subtotal: validated.subtotal,
      customization_fee: validated.customization_fee,
      packaging_fee: validated.packaging_fee,
      total_price: validated.total_price,
      status: 'completed',
      created_at: new Date().toISOString(),
    };

    const response = NextResponse.json({
      success: true,
      message: 'Custom hamper created successfully!',
      data: localHamper,
    });
    if (sessionId && !cookieStore.get('session_id')?.value) {
      response.cookies.set('session_id', sessionId, {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        maxAge: 60 * 60 * 24 * 30,
        path: '/',
      });
    }
    return response;
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json(
        { success: false, error: error.issues[0]?.message || 'Invalid custom hamper payload.' },
        { status: 400 }
      );
    }
    console.error('Custom hamper API error:', error);
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'An unexpected error occurred' },
      { status: 500 }
    );
  }
}
