import { createClient } from '@supabase/supabase-js';
import { getSupabaseServerConfig } from './config';

export function isSupabaseAdminOffline(): boolean {
  if (process.env.USE_SQLITE === 'true') return true;
  return false;
}

export function createAdminClient() {
  const { url, key, headers } = getSupabaseServerConfig();

  return createClient(
    url,
    key,
    {
      global: {
        headers,
      },
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    }
  );
}
