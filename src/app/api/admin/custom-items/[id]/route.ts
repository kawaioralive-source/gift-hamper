import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { querySqlite, executeSqlite } from '@/lib/sqlite';
import { getSessionUser } from '@/lib/auth';
import { isSupabaseAdminOffline } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

function formatCustomItem(row: any) {
  const rawPrice = row.price != null && !isNaN(Number(row.price)) ? Number(row.price) : 299;
  return {
    id: String(row.id),
    name: row.name,
    category: row.category,
    price: rawPrice < 50 ? rawPrice * 100 : rawPrice,
    raw_price: rawPrice,
    image: row.image || row.image_url || 'https://images.unsplash.com/photo-1549465220-1a8b9238cd48?auto=format&fit=crop&w=400&q=80',
    description: row.description || '',
  };
}

export async function PUT(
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
    const numId = Number(id);

    const body = await request.json();
    const updateData: any = {};
    if (body.name !== undefined) updateData.name = body.name;
    if (body.category !== undefined) updateData.category = body.category;
    if (body.price !== undefined) updateData.price = Number(body.price);
    if (body.image !== undefined) updateData.image = body.image;
    if (body.description !== undefined) updateData.description = body.description;

    let updatedItem: ReturnType<typeof formatCustomItem> | null;

    if (!isSupabaseAdminOffline()) {
      const supabase = createAdminClient();
      const { data, error } = await supabase
        .from('custom_items')
        .update(updateData)
        .eq('id', numId)
        .select()
        .maybeSingle();
      if (error) throw error;
      if (!data) return NextResponse.json({ success: false, error: 'Custom item not found' }, { status: 404 });
      updatedItem = formatCustomItem(data);
    } else {
      const sets: string[] = [];
      const vals: any[] = [];
      for (const [key, value] of Object.entries(updateData)) {
        sets.push(`${key} = ?`);
        vals.push(value);
      }
      if (!sets.length) return NextResponse.json({ success: false, error: 'No fields to update' }, { status: 400 });
      vals.push(numId);
      const result = await executeSqlite(`UPDATE custom_items SET ${sets.join(', ')} WHERE id = ?`, vals);
      if (!result.success) throw new Error('SQLite custom item update failed');
      updatedItem = { id: String(numId), ...updateData } as ReturnType<typeof formatCustomItem>;
    }

    const response = NextResponse.json({
      success: true,
      message: 'Item updated successfully',
      data: updatedItem,
    });
    response.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    return response;
  } catch (error) {
    console.error('Admin custom item update error:', error);
    return NextResponse.json({ success: false, error: 'Failed to update item' }, { status: 500 });
  }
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
    const numId = /^\d+$/.test(id) ? Number(id) : NaN;
    if (!Number.isFinite(numId)) {
      return NextResponse.json({ success: false, error: 'Invalid custom item ID' }, { status: 400 });
    }

    if (isSupabaseAdminOffline()) {
      const rows = await querySqlite('SELECT id FROM custom_items WHERE id = ? LIMIT 1', [numId]);
      if (!rows.length) return NextResponse.json({ success: false, error: 'Custom item not found' }, { status: 404 });
      const result = await executeSqlite('DELETE FROM custom_items WHERE id = ?', [numId]);
      if (!result.success) throw new Error('SQLite custom item deletion failed');
    } else {
      const supabase = createAdminClient();
      const { data, error } = await supabase.from('custom_items').delete().eq('id', numId).select('id').maybeSingle();
      if (error) throw error;
      if (!data) return NextResponse.json({ success: false, error: 'Custom item not found' }, { status: 404 });
    }

    const response = NextResponse.json({
      success: true,
      message: 'Item deleted permanently from database',
    });
    response.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    return response;
  } catch (error) {
    console.error('Admin custom item delete error:', error);
    return NextResponse.json({ success: false, error: 'Failed to delete item' }, { status: 500 });
  }
}
