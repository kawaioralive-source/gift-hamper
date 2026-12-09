import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { checkRateLimit, createRateLimitResponse } from '@/lib/rate-limit';
import { verifyAccessTokenEdge } from '@/lib/auth-edge';

export async function middleware(request: NextRequest) {
  const pathname = request.nextUrl.pathname;

  // 1. API Rate Limiting
  if (pathname.startsWith('/api/')) {
    let limitConfig = { windowMs: 60 * 1000, maxRequests: 120 }; // Default: 120 req/min
    if (pathname.startsWith('/api/auth/')) {
      limitConfig = { windowMs: 60 * 1000, maxRequests: 25 }; // Auth: 25 req/min
    } else if (pathname.startsWith('/api/orders') || pathname.startsWith('/api/payments/')) {
      limitConfig = { windowMs: 60 * 1000, maxRequests: 45 }; // Payments & Orders: 45 req/min
    }

    const rateResult = checkRateLimit(request, limitConfig);
    if (!rateResult.allowed) {
      return createRateLimitResponse(rateResult.retryAfterSec);
    }
  }

  const response = NextResponse.next({
    request: {
      headers: request.headers,
    },
  });

  // 2. Add Security Headers
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('X-Frame-Options', 'SAMEORIGIN');
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  response.headers.set('X-XSS-Protection', '1; mode=block');

  // 3. Protected routes — strictly verify signed JWT access_token
  const protectedPaths = ['/dashboard', '/profile', '/addresses'];
  const adminPaths = ['/admin'];

  const isProtected = protectedPaths.some((path) => pathname.startsWith(path));
  const isAdmin = adminPaths.some((path) => pathname.startsWith(path));

  if (isProtected || isAdmin) {
    const accessToken = request.cookies.get('access_token')?.value;
    const verifiedUser = accessToken ? await verifyAccessTokenEdge(accessToken) : null;

    if (!verifiedUser) {
      const loginUrl = new URL('/login', request.url);
      loginUrl.searchParams.set('redirect', pathname);
      return NextResponse.redirect(loginUrl);
    }

    if (isAdmin && verifiedUser.role !== 'admin') {
      return NextResponse.redirect(new URL('/', request.url));
    }
  }

  return response;
}

export const config = {
  matcher: [
    '/dashboard/:path*',
    '/profile/:path*',
    '/addresses/:path*',
    '/admin/:path*',
    '/api/:path*',
  ],
};
