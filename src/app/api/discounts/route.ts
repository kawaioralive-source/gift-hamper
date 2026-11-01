import { NextRequest, NextResponse } from 'next/server';
import { createClient, isSupabaseOffline } from '@/lib/supabase/server';
import { querySqlite } from '@/lib/sqlite';

export const dynamic = 'force-dynamic';

async function loadCoupons(code?: string) {
  if (isSupabaseOffline()) {
    if (code) return querySqlite('SELECT * FROM discounts WHERE UPPER(code) = ? AND is_active = 1 LIMIT 1', [code]);
    return querySqlite('SELECT * FROM discounts WHERE is_active = 1 ORDER BY id DESC');
  }

  const supabase = createClient();
  let query = supabase.from('coupons').select('*').eq('is_active', 1);
  query = code ? query.ilike('code', code).limit(1) : query.order('id', { ascending: false });
  const { data, error } = await query;
  if (error) throw error;
  return data || [];
}

function isExpired(coupon: any) {
  if (!coupon.expiry_date) return false;
  const expiry = new Date(coupon.expiry_date);
  return !Number.isNaN(expiry.getTime()) && expiry.getTime() < Date.now();
}

function describeCoupon(coupon: any) {
  const type = String(coupon.discount_type || 'percentage').toLowerCase();
  const value = Number(coupon.discount_value ?? coupon.percentage ?? 0);
  return {
    code: coupon.code,
    discount_type: type,
    discount_value: value,
    percentage: type === 'percentage' ? value : null,
    min_spend: Number(coupon.min_spend) || 0,
  };
}

async function handle(code?: string) {
  const coupons = await loadCoupons(code);
  if (!code) {
    const activePromo = coupons[0] || null;
    const details = activePromo ? describeCoupon(activePromo) : null;
    return NextResponse.json({
      success: true,
      data: coupons,
      activePromo: details ? {
        ...details,
        description: details.discount_type === 'percentage' ? `${details.percentage}% Off` : `${details.discount_value} Off`,
      } : null,
    });
  }

  const coupon = coupons[0];
  if (!coupon || isExpired(coupon) || (Number(coupon.max_uses) > 0 && Number(coupon.times_used) >= Number(coupon.max_uses))) {
    return NextResponse.json({ success: false, valid: false, error: 'Promo code is invalid, inactive, or expired.' }, { status: 400 });
  }
  return NextResponse.json({ success: true, valid: true, data: describeCoupon(coupon) });
}

export async function GET(request: NextRequest) {
  try {
    const code = new URL(request.url).searchParams.get('code')?.toUpperCase().trim();
    return await handle(code || undefined);
  } catch (error) {
    console.error('Discount validation error:', error);
    return NextResponse.json({ success: false, valid: false, error: 'Could not load promo codes right now.' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const code = String(body.code || '').toUpperCase().trim();
    if (!code) return NextResponse.json({ success: false, valid: false, error: 'Promo code is required.' }, { status: 400 });
    return await handle(code);
  } catch (error) {
    console.error('Discount validation error:', error);
    return NextResponse.json({ success: false, valid: false, error: 'Could not load promo codes right now.' }, { status: 500 });
  }
}
