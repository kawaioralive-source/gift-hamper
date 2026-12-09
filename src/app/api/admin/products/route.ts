import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { createClient, isSupabaseOffline } from '@/lib/supabase/server';
import { querySqlite, executeSqlite } from '@/lib/sqlite';
import { getSessionUser } from '@/lib/auth';
import { isSafeMediaUrl, sanitizePostgrestTerm, sanitizeText } from '@/lib/sanitize';

export const dynamic = 'force-dynamic';

const FALLBACK_PRODUCT_IMAGE = '/images/storefront/bloom.jpg';

function formatProductRowAdmin(p: any) {
  const rawPrice = p.price != null && !isNaN(Number(p.price)) ? Number(p.price) : 0;
  const rawOriginalPrice =
    p.original_price != null && !isNaN(Number(p.original_price))
      ? Number(p.original_price)
      : p.compare_at_price != null && !isNaN(Number(p.compare_at_price))
        ? Number(p.compare_at_price)
        : null;
  const slug =
    p.slug ||
    String(p.name || 'product')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');

  let images: string[] = [];
  if (p.images) {
    try {
      const parsed = typeof p.images === 'string' ? JSON.parse(p.images) : p.images;
      if (Array.isArray(parsed)) images = parsed.filter(isSafeMediaUrl);
    } catch {
      if (isSafeMediaUrl(p.image)) images = [p.image];
    }
  }
  if (images.length === 0) {
    images = [isSafeMediaUrl(p.image) ? p.image : FALLBACK_PRODUCT_IMAGE];
  }

  const categoryName = typeof p.category === 'object' && p.category?.name ? p.category.name : p.category || 'Luxury';
  const stockQty = Number(p.stock ?? p.stock_quantity ?? 0);
  const isActive = p.is_active !== false && p.is_active !== 0;
  const derivedStatus = !isActive ? 'archived' : stockQty <= 0 ? 'out_of_stock' : 'active';

  return {
    id: String(p.id),
    name: p.name,
    slug,
    short_description: p.short_description || p.description || p.name,
    description: p.description || p.name,
    price: rawPrice,
    base_price: rawPrice,
    compare_at_price: rawOriginalPrice,
    original_price: rawOriginalPrice,
    rating: Number(p.rating) || 5.0,
    review_count: Number(p.reviews_count || p.review_count) || 1,
    images,
    image: isSafeMediaUrl(p.image) ? p.image : images[0],
    stock: stockQty,
    stock_quantity: stockQty,
    low_stock_threshold: p.low_stock_threshold || 10,
    sku: p.sku || `HAMPER-${p.id}`,
    is_active: isActive,
    status: derivedStatus,
    is_featured: Boolean(p.is_featured),
    is_bestseller: Boolean(p.is_bestseller) || p.tag === 'Bestseller',
    is_customizable: true,
    category: { id: 'cat-1', name: categoryName, slug: String(categoryName).toLowerCase() },
    category_id: categoryName,
    occasion: { id: 'occ-1', name: 'Birthday', slug: 'birthday' },
  };
}

async function getSqliteProducts(search?: string | null, lowStock?: boolean) {
  let sqliteQuery = `SELECT * FROM products WHERE 1=1`;
  const params: any[] = [];

  if (search) {
    sqliteQuery += ` AND (name LIKE ? OR description LIKE ?)`;
    params.push(`%${search}%`, `%${search}%`);
  }
  if (lowStock) {
    sqliteQuery += ` AND stock <= 10`;
  }
  sqliteQuery += ` ORDER BY id DESC`;

  const sqliteProducts = await querySqlite(sqliteQuery, params);
  return sqliteProducts.map(formatProductRowAdmin);
}

export async function GET(request: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user || user.role !== 'admin') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const search = sanitizePostgrestTerm(searchParams.get('search') || '');
    const lowStock = searchParams.get('low_stock') === 'true';
    const status = searchParams.get('status')?.trim().toLowerCase() || '';
    const sort = searchParams.get('sort')?.trim() || 'created_at.desc';
    const page = Math.max(1, parseInt(searchParams.get('page') || '1') || 1);
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get('limit') || '20') || 20));

    const sortConfig: Record<string, { col: string; asc: boolean }> = {
      'created_at.desc': { col: 'id', asc: false },
      'created_at.asc': { col: 'id', asc: true },
      'name.asc': { col: 'name', asc: true },
      'name.desc': { col: 'name', asc: false },
      'base_price.desc': { col: 'price', asc: false },
      'base_price.asc': { col: 'price', asc: true },
      'stock_quantity.asc': { col: 'stock', asc: true },
    };
    const { col, asc } = sortConfig[sort] || sortConfig['created_at.desc'];

    if (!isSupabaseOffline()) {
      const supabase = createClient();
      let query = supabase
        .from('products')
        .select('*', { count: 'exact' })
        .order(col, { ascending: asc })
        .range((page - 1) * limit, page * limit - 1);

      if (lowStock) {
        query = query.lte('stock', 10).eq('is_active', true);
      }

      if (status === 'archived' || status === 'draft') {
        query = query.eq('is_active', false);
      } else if (status === 'out_of_stock') {
        query = query.lte('stock', 0);
      } else if (status === 'active') {
        query = query.eq('is_active', true).gt('stock', 0);
      }

      if (search) {
        query = query.or(`name.ilike.%${search}%,description.ilike.%${search}%`);
      }

      const { data: products, error, count } = await query;
      if (error) throw error;

      const response = NextResponse.json({
        success: true,
        data: (products || []).map(formatProductRowAdmin),
        pagination: {
          page,
          limit,
          total: count != null ? count : (products || []).length,
          total_pages: Math.ceil((count != null ? count : (products || []).length) / limit) || 1,
        },
      });
      response.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      return response;
    }

    const formattedProducts = await getSqliteProducts(search, lowStock);
    return NextResponse.json({
      success: true,
      data: formattedProducts,
      pagination: { page: 1, limit, total: formattedProducts.length, total_pages: 1 },
    });
  } catch (error) {
    console.error('Admin products API error:', error);
    return NextResponse.json({ success: false, error: 'Failed to fetch products' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user || user.role !== 'admin') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 403 });
    }

    const body = await request.json();
    const name = sanitizeText(body.name || '');
    if (!name) {
      return NextResponse.json({ success: false, error: 'Product name is required.' }, { status: 400 });
    }

    const rawPrice = Number(body.price ?? body.base_price ?? 0);
    if (!Number.isFinite(rawPrice) || rawPrice < 0) {
      return NextResponse.json({ success: false, error: 'Valid non-negative price is required.' }, { status: 400 });
    }

    const rawOrig = body.compare_at_price ?? body.original_price;
    const originalPrice = rawOrig !== undefined && rawOrig !== null && rawOrig !== '' ? Number(rawOrig) : null;
    if (originalPrice !== null && (!Number.isFinite(originalPrice) || originalPrice < 0)) {
      return NextResponse.json({ success: false, error: 'Invalid compare-at price.' }, { status: 400 });
    }

    const stock = Number(body.stock ?? body.stock_quantity ?? 10);
    if (!Number.isFinite(stock) || stock < 0) {
      return NextResponse.json({ success: false, error: 'Stock must be zero or greater.' }, { status: 400 });
    }

    const statusStr = String(body.status || 'active').toLowerCase();
    const isActive =
      body.is_active !== undefined
        ? Boolean(body.is_active)
        : statusStr !== 'archived' && statusStr !== 'draft';
    const effectiveStock = statusStr === 'out_of_stock' ? 0 : Math.floor(stock);

    const category = sanitizeText(body.category || body.category_id || 'Gift Hampers') || 'Gift Hampers';
    const description = sanitizeText(body.description || body.short_description || name) || name;
    const shortDescription = sanitizeText(body.short_description || '') || description;

    const candidateImages = Array.isArray(body.images) ? body.images.filter(isSafeMediaUrl).slice(0, 6) : [];
    if (candidateImages.length === 0 && isSafeMediaUrl(body.image)) {
      candidateImages.push(body.image.trim());
    }
    if (candidateImages.length === 0) {
      candidateImages.push(FALLBACK_PRODUCT_IMAGE);
    }

    const image = candidateImages[0];
    const imagesJson = JSON.stringify(candidateImages);
    const rawTags = Array.isArray(body.tags) ? body.tags.map((t: unknown) => sanitizeText(t)).filter(Boolean) : [];
    const tag =
      sanitizeText(body.tag) ||
      (rawTags.length > 0
        ? rawTags.join(', ')
        : body.is_bestseller
          ? 'Bestseller'
          : body.is_new_arrival
            ? 'New Arrival'
            : 'Popular');

    const baseSlug = sanitizeText(body.slug || name)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || `product-${Date.now()}`;

    if (!isSupabaseOffline()) {
      const supabase = createClient();
      const { data: existingSlug } = await supabase.from('products').select('id').eq('slug', baseSlug).maybeSingle();
      const uniqueSlug = existingSlug ? `${baseSlug}-${Date.now().toString().slice(-4)}` : baseSlug;

      const { data: product, error } = await supabase
        .from('products')
        .insert({
          name,
          slug: uniqueSlug,
          category,
          price: rawPrice,
          original_price: originalPrice,
          compare_at_price: originalPrice,
          short_description: shortDescription,
          description,
          stock: effectiveStock,
          is_active: isActive,
          is_featured: Boolean(body.is_featured),
          is_bestseller: Boolean(body.is_bestseller),
          image,
          images: imagesJson,
          items: '[]',
          tag,
          rating: 5.0,
          reviews_count: 1,
        })
        .select()
        .single();

      if (error) {
        console.error('Supabase product insert error:', error);
        return NextResponse.json({ success: false, error: 'Failed to save product to database.' }, { status: 500 });
      }

      try {
        revalidatePath('/');
      } catch {}

      return NextResponse.json({
        success: true,
        message: 'Product created successfully',
        data: formatProductRowAdmin(product),
      });
    }

    const execRes = await executeSqlite(
      `INSERT INTO products (name, category, price, original_price, stock, description, image, items, tag, rating, reviews_count, images) VALUES (?, ?, ?, ?, ?, ?, ?, '[]', ?, 5.0, 1, ?)`,
      [name, category, rawPrice, originalPrice, effectiveStock, description, image, tag, imagesJson]
    );

    const newId = execRes.lastrowid ? String(execRes.lastrowid) : `prod-${Date.now()}`;
    try {
      revalidatePath('/');
    } catch {}

    return NextResponse.json({
      success: true,
      message: 'Product created successfully',
      data: formatProductRowAdmin({
        id: newId,
        name,
        slug: baseSlug,
        category,
        price: rawPrice,
        original_price: originalPrice,
        stock: effectiveStock,
        is_active: isActive,
        description,
        short_description: shortDescription,
        image,
        images: candidateImages,
        tag,
      }),
    });
  } catch (error) {
    console.error('Product creation error:', error);
    return NextResponse.json({ success: false, error: 'Failed to create product' }, { status: 500 });
  }
}
