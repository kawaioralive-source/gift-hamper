import { NextRequest, NextResponse } from 'next/server';
import { createClient, isSupabaseOffline } from '@/lib/supabase/server';
import { getSessionUser } from '@/lib/auth';
import { cookies } from 'next/headers';
import { v4 as uuidv4 } from 'uuid';

export const dynamic = 'force-dynamic';

type CartRow = { id: number | string };

function parseImages(value: unknown, fallback?: unknown): string[] {
  const parse = (candidate: unknown): string[] => {
    if (Array.isArray(candidate)) return candidate.filter((image): image is string => typeof image === 'string' && image.length > 0);
    if (typeof candidate !== 'string' || !candidate) return [];
    try {
      const result = JSON.parse(candidate);
      if (Array.isArray(result)) return result.filter((image): image is string => typeof image === 'string' && image.length > 0);
    } catch {}
    return candidate.startsWith('http') || candidate.startsWith('/') ? [candidate] : [];
  };
  const images = parse(value);
  return images.length ? images : parse(fallback);
}

function formatProduct(row: any) {
  if (!row) return undefined;
  return {
    id: String(row.id),
    name: row.name || 'Gift item',
    slug: row.slug || '',
    price: Number(row.price) || 0,
    compare_at_price: row.compare_at_price != null ? Number(row.compare_at_price) : (row.original_price != null ? Number(row.original_price) : null),
    images: parseImages(row.images, row.image),
    stock: row.stock == null ? null : Number(row.stock),
  };
}

function readCookieCart() {
  try {
    const value = cookies().get('cart_session_items')?.value;
    const items = value ? JSON.parse(value) : [];
    if (!Array.isArray(items)) return [];
    return items.map((item: any) => ({
      ...item,
      id: String(item.id),
      product_id: item.product_id == null ? null : String(item.product_id),
      custom_hamper_id: item.custom_hamper_id == null ? null : String(item.custom_hamper_id),
      quantity: Math.max(1, Number(item.quantity) || 1),
    }));
  } catch {
    return [];
  }
}

function cartTotals(items: any[]) {
  const total = items.reduce((sum, item) => sum + Number(item.custom_hamper?.total_price ?? item.product?.price ?? item.price_at_add ?? 0) * Number(item.quantity || 1), 0);
  const count = items.reduce((sum, item) => sum + Number(item.quantity || 1), 0);
  return { total, count };
}

function withCookieCart(response: NextResponse, items: any[]) {
  response.cookies.set('cart_session_items', JSON.stringify(items), {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 60 * 60 * 24 * 30,
    path: '/',
  });
  return response;
}

async function getOwnedCart(supabase: any, user: any, sessionId?: string | null): Promise<CartRow | null> {
  if (user) {
    const { data, error } = await supabase.from('carts').select('id').eq('user_id', user.id).maybeSingle();
    if (error) throw error;
    return data;
  }
  if (!sessionId) return null;
  const { data, error } = await supabase.from('carts').select('id').eq('session_id', sessionId).maybeSingle();
  if (error) throw error;
  return data;
}

async function getOrCreateCart(supabase: any, user: any, sessionId: string | null) {
  const existing = await getOwnedCart(supabase, user, sessionId);
  if (existing) return { cart: existing, sessionId };

  if (user) {
    const { data, error } = await supabase.from('carts').insert({ user_id: user.id }).select('id').single();
    if (error) throw error;
    return { cart: data, sessionId };
  }

  const activeSessionId = sessionId || uuidv4();
  const { data, error } = await supabase.from('carts').insert({ session_id: activeSessionId }).select('id').single();
  if (error) throw error;
  return { cart: data, sessionId: activeSessionId };
}

async function loadCartItems(supabase: any, cartId: number | string) {
  const { data: rows, error } = await supabase.from('cart_items').select('*').eq('cart_id', cartId).order('id', { ascending: true });
  if (error) throw error;
  const items = rows || [];
  const productIds = Array.from(new Set(items.map((item: any) => Number(item.product_id)).filter((id: number) => Number.isInteger(id) && id > 0)));
  const customIds = Array.from(new Set(items.map((item: any) => Number(item.custom_hamper_id)).filter((id: number) => Number.isInteger(id) && id > 0)));
  const products = new Map<string, any>();
  const hampers = new Map<string, any>();

  if (productIds.length) {
    const { data, error: productError } = await supabase.from('products').select('*').in('id', productIds);
    if (productError) throw productError;
    for (const row of data || []) products.set(String(row.id), formatProduct(row));
  }
  if (customIds.length) {
    const { data, error: hamperError } = await supabase.from('custom_hampers').select('id,name,total_price,items').in('id', customIds);
    if (hamperError) throw hamperError;
    for (const row of data || []) hampers.set(String(row.id), {
      id: String(row.id),
      name: row.name || 'Custom hamper',
      total_price: Number(row.total_price) || 0,
      items: row.items,
    });
  }

  return items.map((row: any) => {
    const productId = row.product_id == null ? null : String(row.product_id);
    const customHamperId = row.custom_hamper_id == null ? null : String(row.custom_hamper_id);
    return {
      id: String(row.id),
      product_id: productId,
      custom_hamper_id: customHamperId,
      quantity: Math.max(1, Number(row.quantity) || 1),
      price_at_add: Number(row.price_at_add) || 0,
      product: productId ? products.get(productId) : undefined,
      custom_hamper: customHamperId ? hampers.get(customHamperId) : undefined,
    };
  });
}

async function currentCartResponse(supabase: any, cart: CartRow | null, source: string) {
  const items = cart ? await loadCartItems(supabase, cart.id) : [];
  return { success: true, data: { items, ...cartTotals(items), source } };
}

function addLocalItem(body: any, items: any[]) {
  const productId = body.product_id == null ? null : String(body.product_id);
  const customId = body.custom_hamper_id == null ? null : String(body.custom_hamper_id);
  const product = body.productDetails || body.product || undefined;
  const price = Math.max(0, Number(body.price ?? product?.price) || 0);
  const quantity = Math.max(1, Math.floor(Number(body.quantity) || 1));
  const existing = items.find((item) => productId ? String(item.product_id) === productId : customId ? String(item.custom_hamper_id) === customId : false);
  if (existing) {
    existing.quantity += quantity;
    if (product) existing.product = product;
  } else {
    items.push({
      id: `item-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      product_id: productId,
      custom_hamper_id: customId,
      quantity,
      price_at_add: price,
      product,
      custom_hamper: customId ? { id: customId, name: product?.name || 'Custom hamper', total_price: price } : undefined,
    });
  }
  return items;
}

export async function GET() {
  try {
    if (isSupabaseOffline()) {
      const items = readCookieCart();
      return NextResponse.json({ success: true, data: { items, ...cartTotals(items), source: 'cookie' } });
    }
    const user = await getSessionUser();
    const sessionId = cookies().get('session_id')?.value || null;
    const supabase = createClient();
    const cart = await getOwnedCart(supabase, user, sessionId);
    return NextResponse.json(await currentCartResponse(supabase, cart, user ? 'account' : 'session'));
  } catch (error) {
    console.error('Cart GET error:', error);
    return NextResponse.json({ success: false, error: 'Could not load your cart right now.' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const productId = body.product_id == null ? null : String(body.product_id).trim();
    const customId = body.custom_hamper_id == null ? null : String(body.custom_hamper_id).trim();
    const quantity = Number(body.quantity);
    if ((!productId && !customId) || !Number.isInteger(quantity) || quantity < 1 || quantity > 99) {
      return NextResponse.json({ success: false, error: 'Choose a valid item and quantity.' }, { status: 400 });
    }

    if (isSupabaseOffline()) {
      const items = addLocalItem(body, readCookieCart());
      const response = NextResponse.json({ success: true, message: 'Added to cart.', data: { items, ...cartTotals(items), source: 'cookie' } });
      if (!cookies().get('session_id')?.value) response.cookies.set('session_id', uuidv4(), {
        httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 60 * 60 * 24 * 30, path: '/',
      });
      return withCookieCart(response, items);
    }

    const user = await getSessionUser();
    const cookieStore = cookies();
    let sessionId = cookieStore.get('session_id')?.value || null;
    const supabase = createClient();
    let product: any = null;
    let hamper: any = null;

    if (productId) {
      let query = supabase.from('products').select('*');
      const candidateId = /^\d+$/.test(productId) ? productId : body.productDetails?.id;
      if (candidateId != null && /^\d+$/.test(String(candidateId))) {
        query = query.eq('id', Number(candidateId));
      } else {
        const slug = String(body.productDetails?.slug || productId);
        query = query.eq('slug', slug);
      }
      const { data, error } = await query.maybeSingle();
      if (error) throw error;
      if (!data || data.is_active === false) {
        return NextResponse.json({ success: false, error: 'This product is no longer available.' }, { status: 404 });
      }
      product = data;
      if (Number.isFinite(Number(product.stock)) && Number(product.stock) > 0 && quantity > Number(product.stock)) {
        return NextResponse.json({ success: false, error: `Only ${product.stock} of this item are available.` }, { status: 409 });
      }
    } else {
      const id = Number(customId);
      if (!Number.isInteger(id) || id < 1) {
        return NextResponse.json({ success: false, error: 'This custom hamper is no longer available.' }, { status: 404 });
      }
      if (!sessionId) sessionId = uuidv4();
      let query = supabase.from('custom_hampers').select('id,user_id,session_id,name,total_price,items').eq('id', id).eq('session_id', sessionId);
      const { data, error } = await query.maybeSingle();
      if (error) throw error;
      hamper = data;
      if (!hamper) return NextResponse.json({ success: false, error: 'This custom hamper is no longer available. Please build it again.' }, { status: 404 });
    }

    const { cart, sessionId: activeSessionId } = await getOrCreateCart(supabase, user, sessionId);
    const itemQuery = supabase.from('cart_items').select('id,quantity').eq('cart_id', cart.id).limit(1);
    const existingQuery = product
      ? itemQuery.eq('product_id', product.id)
      : itemQuery.eq('custom_hamper_id', hamper.id);
    const { data: existing, error: existingError } = await existingQuery.maybeSingle();
    if (existingError) throw existingError;

    if (existing) {
      const { error } = await supabase.from('cart_items').update({ quantity: Number(existing.quantity) + quantity }).eq('id', existing.id).eq('cart_id', cart.id);
      if (error) throw error;
    } else {
      const payload: Record<string, unknown> = {
        cart_id: cart.id,
        product_id: product?.id ?? null,
        custom_hamper_id: hamper?.id ?? null,
        quantity,
        price_at_add: Number(product?.price ?? hamper?.total_price) || 0,
      };
      const { error } = await supabase.from('cart_items').insert(payload);
      if (error) throw error;
    }

    const response = NextResponse.json(await currentCartResponse(supabase, cart, user ? 'account' : 'session'));
    if (activeSessionId && !cookieStore.get('session_id')?.value) {
      response.cookies.set('session_id', activeSessionId, {
        httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 60 * 60 * 24 * 30, path: '/',
      });
    }
    return response;
  } catch (error) {
    console.error('Cart POST error:', error);
    return NextResponse.json({ success: false, error: 'Could not add this item to your cart. Please try again.' }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const body = await request.json();
    const itemId = String(body.item_id || '');
    const quantity = Number(body.quantity);
    if (!itemId || !Number.isInteger(quantity) || quantity < 0 || quantity > 99) {
      return NextResponse.json({ success: false, error: 'Choose a valid quantity.' }, { status: 400 });
    }

    if (isSupabaseOffline()) {
      const items = readCookieCart().filter((item: any) => String(item.id) !== itemId || quantity > 0).map((item: any) => String(item.id) === itemId ? { ...item, quantity } : item);
      return withCookieCart(NextResponse.json({ success: true, data: { items, ...cartTotals(items), source: 'cookie' } }), items);
    }

    const user = await getSessionUser();
    const sessionId = cookies().get('session_id')?.value || null;
    const supabase = createClient();
    const cart = await getOwnedCart(supabase, user, sessionId);
    if (!cart) return NextResponse.json({ success: false, error: 'Cart not found.' }, { status: 404 });
    const numericId = Number(itemId);
    if (!Number.isInteger(numericId)) return NextResponse.json({ success: false, error: 'Invalid cart item.' }, { status: 400 });
    const { error } = quantity === 0
      ? await supabase.from('cart_items').delete().eq('id', numericId).eq('cart_id', cart.id)
      : await supabase.from('cart_items').update({ quantity }).eq('id', numericId).eq('cart_id', cart.id);
    if (error) throw error;
    return NextResponse.json(await currentCartResponse(supabase, cart, user ? 'account' : 'session'));
  } catch (error) {
    console.error('Cart PATCH error:', error);
    return NextResponse.json({ success: false, error: 'Could not update your cart right now.' }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const itemId = new URL(request.url).searchParams.get('item_id');
    if (isSupabaseOffline()) {
      const items = readCookieCart().filter((item: any) => !itemId || String(item.id) !== itemId);
      return withCookieCart(NextResponse.json({ success: true, data: { items, ...cartTotals(items), source: 'cookie' } }), items);
    }

    const user = await getSessionUser();
    const sessionId = cookies().get('session_id')?.value || null;
    const supabase = createClient();
    const cart = await getOwnedCart(supabase, user, sessionId);
    if (!cart) return NextResponse.json({ success: true, data: { items: [], total: 0, count: 0, source: user ? 'account' : 'session' } });

    let query = supabase.from('cart_items').delete().eq('cart_id', cart.id);
    if (itemId) {
      const numericId = Number(itemId);
      if (!Number.isInteger(numericId)) return NextResponse.json({ success: false, error: 'Invalid cart item.' }, { status: 400 });
      query = query.eq('id', numericId);
    }
    const { error } = await query;
    if (error) throw error;
    return NextResponse.json(await currentCartResponse(supabase, cart, user ? 'account' : 'session'));
  } catch (error) {
    console.error('Cart DELETE error:', error);
    return NextResponse.json({ success: false, error: 'Could not update your cart right now.' }, { status: 500 });
  }
}
