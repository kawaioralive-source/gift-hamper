import { NextRequest, NextResponse } from 'next/server';
import { createClient, isSupabaseOffline } from '@/lib/supabase/server';
import { querySqlite } from '@/lib/sqlite';
import { DEFAULT_SITE_IMAGES, mergeSiteImagesConfig } from '@/types/site-images';

export const dynamic = 'force-dynamic';

type PostalOffice = {
  Name?: string;
  District?: string;
  State?: string;
  DeliveryStatus?: string;
};

async function loadSiteShippingSettings() {
  const defaults = DEFAULT_SITE_IMAGES.store_settings;
  if (isSupabaseOffline()) {
    const rows = await querySqlite<{ site_images_data?: unknown }>(
      'SELECT site_images_data FROM homepage_config ORDER BY id DESC LIMIT 1'
    );
    const config = rows[0]?.site_images_data;
    return config ? mergeSiteImagesConfig(DEFAULT_SITE_IMAGES, config).store_settings : defaults;
  }

  const supabase = createClient();
  const { data, error } = await supabase
    .from('homepage_config')
    .select('site_images_data')
    .order('id', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data?.site_images_data
    ? mergeSiteImagesConfig(DEFAULT_SITE_IMAGES, data.site_images_data).store_settings
    : defaults;
}

async function loadDeliveryZone(pincode: string) {
  if (isSupabaseOffline()) {
    const rows = await querySqlite<Record<string, unknown>>(
      'SELECT pincode, city, state, is_serviceable, shipping_fee, estimated_days FROM delivery_zones WHERE pincode = ? LIMIT 1',
      [pincode]
    );
    return rows[0] || null;
  }

  const supabase = createClient();
  const { data, error } = await supabase
    .from('delivery_zones')
    .select('pincode, city, state, is_serviceable, shipping_fee, estimated_days')
    .eq('pincode', pincode)
    .maybeSingle();
  if (error) throw error;
  return data;
}

async function lookupIndianPostCode(pincode: string): Promise<PostalOffice[]> {
  const response = await fetch(`https://api.postalpincode.in/pincode/${pincode}`, {
    next: { revalidate: 60 * 60 * 24 },
    signal: AbortSignal.timeout(7000),
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) throw new Error('PIN directory is temporarily unavailable');

  const result = await response.json();
  const firstResult = Array.isArray(result) ? result[0] : null;
  if (firstResult?.Status !== 'Success' || !Array.isArray(firstResult.PostOffice) || firstResult.PostOffice.length === 0) {
    return [];
  }
  return firstResult.PostOffice as PostalOffice[];
}

export async function GET(request: NextRequest) {
  const pincode = new URL(request.url).searchParams.get('pincode')?.trim() || '';
  if (!/^[1-9][0-9]{5}$/.test(pincode)) {
    return NextResponse.json({ success: false, valid: false, serviceable: false, message: 'Enter a valid 6-digit Indian PIN code.' }, { status: 400 });
  }

  try {
    const [offices, settings, zone] = await Promise.all([
      lookupIndianPostCode(pincode),
      loadSiteShippingSettings(),
      loadDeliveryZone(pincode),
    ]);
    if (offices.length === 0) {
      return NextResponse.json({ success: true, valid: false, serviceable: false, message: 'This PIN code was not found in the India Post directory.' });
    }

    const firstDeliveryOffice = offices.find((office) => office.DeliveryStatus?.toLowerCase() === 'delivery');
    const postalOffice = firstDeliveryOffice || offices[0];
    const valid = true;
    const serviceable = zone ? zone.is_serviceable === true : Boolean(firstDeliveryOffice);
    const estimatedDays = Math.max(1, Number(zone?.estimated_days) || 3);
    const configuredShippingFee = zone?.shipping_fee == null ? 99 : Number(zone.shipping_fee);
    const shippingFee = Number.isFinite(configuredShippingFee) ? Math.max(0, configuredShippingFee) : 99;
    const freeShippingThreshold = Math.max(1, Number(settings.free_shipping_threshold) || DEFAULT_SITE_IMAGES.store_settings.free_shipping_threshold);
    const deliveryDate = new Date();
    deliveryDate.setDate(deliveryDate.getDate() + estimatedDays);

    return NextResponse.json({
      success: true,
      valid,
      serviceable,
      message: serviceable
        ? `PIN verified for ${postalOffice.District || postalOffice.Name || 'this area'}. Estimated delivery: ${estimatedDays}–${estimatedDays + 1} business days.`
        : `PIN verified, but delivery is not currently available at this PIN.`,
      zone: {
        pincode,
        city: zone?.city || postalOffice.District || postalOffice.Name || '',
        state: zone?.state || postalOffice.State || '',
        estimated_days: estimatedDays,
        shipping_cost: shippingFee,
        free_shipping_threshold: freeShippingThreshold,
      },
      postal: {
        district: postalOffice.District || '',
        state: postalOffice.State || '',
        offices: offices.length,
        delivery_status: postalOffice.DeliveryStatus || 'Unknown',
      },
      estimated_delivery: deliveryDate.toISOString().split('T')[0],
    });
  } catch (error) {
    console.error('Delivery PIN verification failed:', error);
    return NextResponse.json(
      { success: false, valid: false, serviceable: false, message: 'We could not verify this PIN code right now. Please try again shortly.' },
      { status: 503 }
    );
  }
}
