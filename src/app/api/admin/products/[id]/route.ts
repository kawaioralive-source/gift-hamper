import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { createClient, isSupabaseOffline } from '@/lib/supabase/server';
import { createAdminClient, isSupabaseAdminOffline } from '@/lib/supabase/admin';
import { querySqlite, executeSqlite } from '@/lib/sqlite';
import { getSessionUser } from '@/lib/auth';
import { isSafeMediaUrl, sanitizeText } from '@/lib/sanitize';

export const dynamic = 'force-dynamic';

const FALLBACK_PRODUCT_IMAGE = '/images/storefront/bloom.jpg';

async function removeProductFromHomepageCircles(supabase: any, productId: string, productSlug: string) {
  try {
    const { data: homeConfig, error } = await supabase
      .from('homepage_config')
      .select('id, site_images_data, updated_at')
      .order('id', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error || !homeConfig?.id || !homeConfig.updated_at) return 0;

    const stored =
      typeof homeConfig.site_images_data === 'string'
        ? JSON.parse(homeConfig.site_images_data)
        : homeConfig.site_images_data;
    const circles = stored?.circular_products;
    if (!Array.isArray(circles?.items)) return 0;

    const remainingItems = circles.items.filter((item: any) => {
      const path = String(item.href || '').split(/[?#]/, 1)[0].replace(/\/+$/, '');
      const linkedSlug = path.startsWith('/products/') ? path.slice('/products/'.length) : '';
      return String(item.id) !== productId && (!productSlug || linkedSlug !== productSlug);
    });
    const removedCount = circles.items.length - remainingItems.length;
    if (!removedCount) return 0;

    const { data: updatedConfig, error: updateError } = await supabase
      .from('homepage_config')
      .update({
        site_images_data: {
          ...stored,
          circular_products: { ...circles, items: remainingItems },
        },
        updated_at: new Date().toISOString(),
      })
      .eq('id', homeConfig.id)
      .eq('updated_at', homeConfig.updated_at)
      .select('id')
      .maybeSingle();

    return updateError || !updatedConfig ? 0 : removedCount;
  } catch {
    return 0;
  }
}

function formatProductDetailAdmin(p: any) {
  const rawPrice = p.price != null && !isNaN(Number(p.price)) ? Number(p.price) : 0;
  const rawOrig =
    p.original_price != null && !isNaN(Number(p.original_price))
      ? Number(p.original_price)
      : p.compare_at_price != null && !isNaN(Number(p.compare_at_price))
        ? Number(p.compare_at_price)
        : null;

  let images: string[] = [];
  if (p.images) {
    try {
      const parsed = typeof p.images === 'string' ? JSON.parse(p.images) : p.images;
      if (Array.isArray(parsed)) images = parsed.filter(isSafeMediaUrl);
    } catch {}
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
    slug: p.slug || String(p.name || 'product').toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    price: rawPrice,
    base_price: rawPrice,
    compare_at_price: rawOrig,
    original_price: rawOrig,
    description: p.description || p.name,
    short_description: p.short_description || p.description || p.name,
    stock: stockQty,
    stock_quantity: stockQty,
    sku: p.sku || `HAMPER-${p.id}`,
    is_active: isActive,
    status: derivedStatus,
    tag: p.tag || 'Popular',
    tags: typeof p.tag === 'string' ? p.tag.split(',').map((t: string) => t.trim()).filter(Boolean) : [],
    is_featured: Boolean(p.is_featured),
    is_bestseller: Boolean(p.is_bestseller) || p.tag === 'Bestseller',
    category: { name: categoryName, slug: String(categoryName).toLowerCase() },
    category_id: categoryName,
    image: isSafeMediaUrl(p.image) ? p.image : images[0],
    images,
  };
}

export async function GET(
  request: NextRequest,
  { params }: { params: { id: string } | Promise<{ id: string }> }
) {
  try {
    const user = await getSessionUser();
    if (!user || user.role !== 'admin') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 403 });
    }

    const resolved = await Promise.resolve(params);
    const id = resolved.id.trim();
    const isNumeric = /^\d+$/.test(id);

    if (!isSupabaseOffline()) {
      const supabase = createClient();
      const { data: product, error } = await supabase
        .from('products')
        .select('*')
        .eq(isNumeric ? 'id' : 'slug', isNumeric ? Number(id) : id)
        .maybeSingle();

      if (error) throw error;
      if (!product) return NextResponse.json({ success: false, error: 'Product not found' }, { status: 404 });

      return NextResponse.json({ success: true, data: formatProductDetailAdmin(product) });
    }

    const queryId = isNumeric ? Number(id) : id;
    const sqliteProducts = await querySqlite(`SELECT * FROM products WHERE id = ? OR slug = ?`, [queryId, id]);
    if (sqliteProducts && sqliteProducts.length > 0) {
      return NextResponse.json({ success: true, data: formatProductDetailAdmin(sqliteProducts[0]) });
    }

    return NextResponse.json({ success: false, error: 'Product not found' }, { status: 404 });
  } catch (error) {
    console.error('Admin product fetch error:', error);
    return NextResponse.json({ success: false, error: 'Failed to fetch product' }, { status: 500 });
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: { id: string } | Promise<{ id: string }> }
) {
  try {
    const user = await getSessionUser();
    if (!user || user.role !== 'admin') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 403 });
    }

    const resolved = await Promise.resolve(params);
    const id = resolved.id.trim();
    const isNumeric = /^\d+$/.test(id);
    const body = await request.json();

    const updateData: Record<string, unknown> = {};
    if (body.name !== undefined) {
      const cleanName = sanitizeText(body.name);
      if (!cleanName) return NextResponse.json({ success: false, error: 'Product name cannot be empty.' }, { status: 400 });
      updateData.name = cleanName;
    }
    if (body.slug !== undefined && String(body.slug).trim()) {
      updateData.slug = String(body.slug).trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
    }
    if (body.category !== undefined) updateData.category = sanitizeText(body.category) || 'Gift Hampers';
    if (body.category_id !== undefined && !body.category) updateData.category = sanitizeText(body.category_id) || 'Gift Hampers';

    if (body.price !== undefined || body.base_price !== undefined) {
      const parsedPrice = Number(body.price ?? body.base_price);
      if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
        return NextResponse.json({ success: false, error: 'Valid non-negative price is required.' }, { status: 400 });
      }
      updateData.price = parsedPrice;
    }

    if (body.compare_at_price !== undefined || body.original_price !== undefined) {
      const rawOrig = body.compare_at_price ?? body.original_price;
      const parsedOrig = rawOrig !== null && rawOrig !== '' ? Number(rawOrig) : null;
      if (parsedOrig !== null && (!Number.isFinite(parsedOrig) || parsedOrig < 0)) {
        return NextResponse.json({ success: false, error: 'Invalid compare-at price.' }, { status: 400 });
      }
      updateData.original_price = parsedOrig;
      updateData.compare_at_price = parsedOrig;
    }

    if (body.description !== undefined) {
      updateData.description = sanitizeText(body.description) || '';
    }
    if (body.short_description !== undefined) {
      updateData.short_description = sanitizeText(body.short_description) || null;
    }

    if (body.stock !== undefined || body.stock_quantity !== undefined) {
      const parsedStock = Number(body.stock ?? body.stock_quantity);
      if (!Number.isFinite(parsedStock) || parsedStock < 0) {
        return NextResponse.json({ success: false, error: 'Stock must be zero or greater.' }, { status: 400 });
      }
      updateData.stock = Math.floor(parsedStock);
    }

    if (body.is_active !== undefined) {
      updateData.is_active = Boolean(body.is_active);
    } else if (body.status !== undefined) {
      const statusStr = String(body.status).toLowerCase();
      updateData.is_active = statusStr !== 'archived' && statusStr !== 'draft';
      if (statusStr === 'out_of_stock' && updateData.stock === undefined) {
        updateData.stock = 0;
      }
    }

    if (body.is_featured !== undefined) updateData.is_featured = Boolean(body.is_featured);
    if (body.is_bestseller !== undefined) updateData.is_bestseller = Boolean(body.is_bestseller);

    if (Array.isArray(body.images)) {
      const sanitizedImages = body.images.filter(isSafeMediaUrl).slice(0, 6);
      updateData.images = JSON.stringify(sanitizedImages);
      if (sanitizedImages.length > 0) {
        updateData.image = isSafeMediaUrl(body.image) ? body.image : sanitizedImages[0];
      }
    } else if (isSafeMediaUrl(body.image)) {
      updateData.image = body.image.trim();
    }

    if (Array.isArray(body.tags) && body.tags.length > 0) {
      updateData.tag = body.tags.map((t: unknown) => sanitizeText(t)).filter(Boolean).join(', ');
    } else if (body.tag !== undefined) {
      updateData.tag = sanitizeText(body.tag) || 'Popular';
    }

    if (Object.keys(updateData).length === 0) {
      return NextResponse.json({ success: false, error: 'No valid update fields supplied.' }, { status: 400 });
    }

    if (!isSupabaseOffline()) {
      const supabase = createClient();
      const { data: updatedSupabase, error } = await supabase
        .from('products')
        .update(updateData)
        .eq(isNumeric ? 'id' : 'slug', isNumeric ? Number(id) : id)
        .select()
        .maybeSingle();

      if (error) {
        console.error('Supabase product update error:', error);
        return NextResponse.json({ success: false, error: 'Failed to update product in database.' }, { status: 500 });
      }
      if (!updatedSupabase) {
        return NextResponse.json({ success: false, error: 'Product not found' }, { status: 404 });
      }

      try {
        revalidatePath('/');
      } catch {}

      return NextResponse.json({
        success: true,
        message: 'Product updated successfully',
        data: formatProductDetailAdmin(updatedSupabase),
      });
    }

    const sqliteCols = ['name', 'slug', 'category', 'price', 'original_price', 'stock', 'description', 'short_description', 'image', 'images', 'tag', 'is_active', 'is_featured', 'is_bestseller'];
    const fields: string[] = [];
    const values: any[] = [];
    for (const col of sqliteCols) {
      if (updateData[col] !== undefined) {
        fields.push(`${col} = ?`);
        values.push(typeof updateData[col] === 'boolean' ? (updateData[col] ? 1 : 0) : updateData[col]);
      }
    }

    if (fields.length > 0) {
      values.push(isNumeric ? Number(id) : id);
      await executeSqlite(`UPDATE products SET ${fields.join(', ')} WHERE id = ?`, values);
    }

    const rows = await querySqlite(`SELECT * FROM products WHERE id = ? OR slug = ?`, [isNumeric ? Number(id) : id, id]);
    const updated = rows[0] || { id, ...updateData };

    try {
      revalidatePath('/');
    } catch {}

    return NextResponse.json({
      success: true,
      message: 'Product updated successfully',
      data: formatProductDetailAdmin(updated),
    });
  } catch (error) {
    console.error('Admin product update error:', error);
    return NextResponse.json({ success: false, error: 'Failed to update product' }, { status: 500 });
  }
}

export async function PUT(
  request: NextRequest,
  context: { params: { id: string } | Promise<{ id: string }> }
) {
  return PATCH(request, context);
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: { id: string } | Promise<{ id: string }> }
) {
  try {
    const user = await getSessionUser();
    if (!user || user.role !== 'admin') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 403 });
    }

    const resolved = await Promise.resolve(params);
    const id = resolved.id;
    const numericId = /^\d+$/.test(id) ? Number(id) : null;

    if (isSupabaseAdminOffline()) {
      const rows =
        numericId === null
          ? await querySqlite(`SELECT id FROM products WHERE slug = ? LIMIT 1`, [id])
          : await querySqlite(`SELECT id FROM products WHERE id = ? LIMIT 1`, [numericId]);
      if (!rows.length) return NextResponse.json({ success: false, error: 'Product not found' }, { status: 404 });
      const result =
        numericId === null
          ? await executeSqlite(`DELETE FROM products WHERE slug = ?`, [id])
          : await executeSqlite(`DELETE FROM products WHERE id = ?`, [numericId]);
      if (!result.success) throw new Error('SQLite product deletion failed');
    } else {
      const supabase = createAdminClient();
      let query = supabase.from('products').delete();
      query = numericId === null ? query.eq('slug', id) : query.eq('id', numericId);
      const { data, error } = await query.select('id, slug').maybeSingle();
      if (error) throw error;
      if (!data) return NextResponse.json({ success: false, error: 'Product not found' }, { status: 404 });
      await removeProductFromHomepageCircles(supabase, String(data.id), String(data.slug || ''));
    }

    try {
      revalidatePath('/');
    } catch {}

    const response = NextResponse.json({
      success: true,
      message: 'Product deleted permanently from database',
    });
    response.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    return response;
  } catch (error) {
    console.error('Admin product delete error:', error);
    return NextResponse.json({ success: false, error: 'Failed to delete product' }, { status: 500 });
  }
}
