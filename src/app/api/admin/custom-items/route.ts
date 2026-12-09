import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient, isSupabaseAdminOffline } from '@/lib/supabase/admin';
import { querySqlite, executeSqlite } from '@/lib/sqlite';
import { getSessionUser } from '@/lib/auth';
import { sanitizePostgrestTerm } from '@/lib/sanitize';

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

export async function GET(request: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user || user.role !== 'admin') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const category = searchParams.get('category');
    const search = searchParams.get('search');

    if (!isSupabaseAdminOffline()) {
      const supabase = createAdminClient();
      let query = supabase.from('custom_items').select('*').order('id', { ascending: true });
      if (category && category !== 'all') query = query.eq('category', category);
      if (search) {
        const cleanSearch = sanitizePostgrestTerm(search);
        if (cleanSearch) query = query.or(`name.ilike.%${cleanSearch}%,description.ilike.%${cleanSearch}%`);
      }
      const { data, error } = await query;
      if (error) throw error;
      const rows = data || [];
      const res = NextResponse.json({ success: true, data: rows.map(formatCustomItem), total: rows.length });
      res.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      return res;
    }

    let sql = 'SELECT * FROM custom_items WHERE 1=1';
    const params: any[] = [];
    if (category && category !== 'all') {
      sql += ' AND category = ?';
      params.push(category);
    }
    if (search) {
      sql += ' AND (name LIKE ? OR description LIKE ?)';
      params.push(`%${search}%`, `%${search}%`);
    }
    sql += ' ORDER BY id ASC';

    const sqliteRows = await querySqlite(sql, params);
    const res = NextResponse.json({ success: true, data: sqliteRows.map(formatCustomItem), total: sqliteRows.length });
    res.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    return res;
  } catch (error) {
    console.error('Admin custom items GET error:', error);
    return NextResponse.json({ success: false, error: 'Failed to fetch custom builder items' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user || user.role !== 'admin') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 403 });
    }

    const body = await request.json();
    const { name, category, price, image, description } = body;

    if (!name || !category || price === undefined) {
      return NextResponse.json({ success: false, error: 'Name, category, and price are required' }, { status: 400 });
    }

    const numPrice = Number(price);
    const imgUrl = image || 'https://images.unsplash.com/photo-1549465220-1a8b9238cd48?auto=format&fit=crop&w=400&q=80';
    const desc = description || '';

    let createdItem: ReturnType<typeof formatCustomItem> | null;

    if (!isSupabaseAdminOffline()) {
      const supabase = createAdminClient();
      const { data, error } = await supabase
        .from('custom_items')
        .insert([{ name, category, price: numPrice, image: imgUrl, description: desc }])
        .select()
        .single();
      if (error) throw error;
      if (!data) throw new Error('Custom item insert returned no row');
      createdItem = formatCustomItem(data);
    } else {
      const sqlRes = await executeSqlite(
        'INSERT INTO custom_items (name, category, price, image, description) VALUES (?, ?, ?, ?, ?)',
        [name, category, numPrice, imgUrl, desc]
      );
      if (!sqlRes.success) throw new Error('SQLite custom item insert failed');
      createdItem = {
        id: String(sqlRes.lastrowid),
        name,
        category,
        price: numPrice < 50 ? numPrice * 100 : numPrice,
        raw_price: numPrice,
        image: imgUrl,
        description: desc,
      };
    }

    const response = NextResponse.json({
      success: true,
      message: 'Hamper Builder item created successfully',
      data: createdItem,
    });
    response.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    return response;
  } catch (error) {
    console.error('Admin custom items POST error:', error);
    return NextResponse.json({ success: false, error: 'Failed to create Hamper Builder item' }, { status: 500 });
  }
}
