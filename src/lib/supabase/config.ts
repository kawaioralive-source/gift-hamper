import crypto from 'crypto';

const DEFAULT_SUPABASE_URL = 'https://qeptxbbzsnzwgulxigle.supabase.co';
const DEFAULT_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_UvAnIPMAC2g7ayTrg0duUw_ekACengE';
const SERVER_PROOF_CONTEXT = 'kawaiora-supabase-server-v1';

/**
 * Resolve clean Supabase URL, server/publishable API key, and HMAC server-proof headers.
 */
export function getSupabaseServerConfig(): {
  url: string;
  key: string;
  headers: Record<string, string>;
} {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL || DEFAULT_SUPABASE_URL)
    .replace(/^\uFEFF/, '')
    .trim();

  const key = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    DEFAULT_SUPABASE_PUBLISHABLE_KEY
  )
    .replace(/^\uFEFF/, '')
    .trim();

  const headers: Record<string, string> = {};
  const jwtSecret = process.env.JWT_SECRET?.trim();
  if (jwtSecret) {
    headers['x-kawaiora-server-auth'] = crypto
      .createHmac('sha256', jwtSecret)
      .update(SERVER_PROOF_CONTEXT)
      .digest('hex');
  }

  return { url, key, headers };
}
