/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  eslint: {
    ignoreDuringBuilds: true,
  },
  typescript: {
    ignoreBuildErrors: true,
  },
  images: {
    unoptimized: true,
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
      },
      {
        protocol: 'https',
        hostname: '*.supabase.co',
      },
      {
        protocol: 'https',
        hostname: 'res.cloudinary.com',
      },
    ],
  },
  experimental: {
    serverActions: {
      bodySizeLimit: '2mb',
    },
  },
  async redirects() {
    return [
      { source: '/shipping', destination: '/delivery', permanent: false },
      { source: '/customize', destination: '/builder', permanent: false },
      { source: '/customize/:path*', destination: '/builder', permanent: false },
      { source: '/cart', destination: '/bag', permanent: false },
      { source: '/checkout', destination: '/bag', permanent: false },
      { source: '/faq', destination: '/faqs', permanent: false },
      { source: '/products/bloom-hamper', destination: '/product/bloom', permanent: false },
      { source: '/products/:path*', destination: '/product/:path*', permanent: false },
      { source: '/products', destination: '/shop', permanent: false },
      { source: '/categories', destination: '/shop', permanent: false },
      { source: '/categories/:path*', destination: '/shop', permanent: false },
      { source: '/occasions', destination: '/shop', permanent: false },
      { source: '/occasions/:slug', destination: '/occasion/:slug', permanent: false },
      { source: '/orders', destination: '/track', permanent: false },
      { source: '/orders/:path*', destination: '/track', permanent: false },
      { source: '/reviews', destination: '/product/bloom', permanent: false },
      { source: '/gift-cards', destination: '/shop', permanent: false },
      { source: '/settings', destination: '/', permanent: false },
      { source: '/maintenance', destination: '/', permanent: false },
      { source: '/main/:path*', destination: '/', permanent: false },
    ];
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          {
            key: 'X-DNS-Prefetch-Control',
            value: 'on',
          },
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff',
          },
          {
            key: 'X-Frame-Options',
            value: 'SAMEORIGIN',
          },
          {
            key: 'X-XSS-Protection',
            value: '1; mode=block',
          },
          {
            key: 'Referrer-Policy',
            value: 'strict-origin-when-cross-origin',
          },
          {
            key: 'Strict-Transport-Security',
            value: 'max-age=31536000; includeSubDomains',
          },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=()',
          },
        ],
      },
    ];
  },
};

module.exports = nextConfig;