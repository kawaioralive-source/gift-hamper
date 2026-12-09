import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { getSupabaseServerConfig } from './config';

export function isSupabaseOffline(): boolean {
  if (process.env.USE_SQLITE === 'true') return true;
  return false;
}

export function createClient() {
  const cookieStore = cookies();
  const { url, key, headers } = getSupabaseServerConfig();

  return createServerClient(
    url,
    key,
    {
      global: {
        headers,
      },
      cookies: {
        get(name: string) {
          return cookieStore.get(name)?.value;
        },
        set(name: string, value: string, options: CookieOptions) {
          try {
            cookieStore.set({ name, value, ...options });
          } catch {
            // The `set` method was called from a Server Component.
          }
        },
        remove(name: string, options: CookieOptions) {
          try {
            cookieStore.set({ name, value: '', ...options });
          } catch {
            // The `delete` method was called from a Server Component.
          }
        },
      },
    }
  );
}
