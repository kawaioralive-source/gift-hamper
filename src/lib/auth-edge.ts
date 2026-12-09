import { jwtVerify } from 'jose';
import type { AuthUser } from '@/types';

export function getJwtSecretBytes(): Uint8Array {
  const secret = (
    process.env.JWT_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SECRET_KEY ||
    'kawaiora_botanical_secret_key_2026_secure'
  )
    .replace(/^\uFEFF/, '')
    .trim();
  return new TextEncoder().encode(secret);
}

export async function verifyAccessTokenEdge(token: string): Promise<AuthUser | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecretBytes());
    if (!payload || typeof payload !== 'object') return null;
    if (!payload.email && !payload.id) return null;
    return payload as unknown as AuthUser;
  } catch {
    return null;
  }
}
