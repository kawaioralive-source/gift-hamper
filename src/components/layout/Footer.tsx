'use client';

import Link from 'next/link';
import { useBrand } from '@/hooks/useBrand';

export function Footer() {
  const { brand } = useBrand();
  const email = brand.support_email || 'kawaioralive@gmail.com';
  const phone = brand.support_phone || '+91 98935 50915';
  const address = brand.support_address || 'Prayagraj, Uttar Pradesh, India';

  return (
    <footer className="bg-[#fff9ee] border-t border-[#d7b7ad] text-[#301d1d] font-sans">
      <div className="container-custom px-4 py-8 sm:py-10">
        <div className="grid gap-8 md:grid-cols-[1.4fr_repeat(3,1fr)]">
          <div className="space-y-3">
            <Link href="/" aria-label="Kawaiora home" className="inline-flex items-center">
              <img
                src="/images/storefront/wordmark.png"
                alt={brand.brand_name || 'Kawaiora'}
                className="h-9 w-auto object-contain"
              />
            </Link>
            <p className="max-w-xs text-sm text-[#604c46]">
              Gift hampers and keepsakes, packed with love.
            </p>
            <div className="space-y-1 text-sm text-[#72051b]">
              <a href={`tel:${phone.replace(/\s/g, '')}`} className="block hover:underline">
                {phone}
              </a>
              <a href={`mailto:${email}`} className="block hover:underline">
                {email}
              </a>
              <a
                href="https://wa.me/919893550915"
                target="_blank"
                rel="noopener noreferrer"
                className="block hover:underline"
              >
                Chat on WhatsApp
              </a>
              <p className="text-[#604c46]">{address}</p>
            </div>
          </div>

          <section>
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#301d1d] mb-3">Shop</h3>
            <ul className="space-y-1.5 text-sm text-[#72051b]">
              <li><Link href="/#shop" className="hover:underline">All gifts</Link></li>
              <li><Link href="/products/bloom-hamper" className="hover:underline">Bloom Hamper</Link></li>
              <li><Link href="/products/pink-crystal-tulip-bracelet" className="hover:underline">Tulip Bracelet</Link></li>
              <li><Link href="/#builder" className="hover:underline">Build a box</Link></li>
              <li><Link href="/wishlist" className="hover:underline">Wishlist</Link></li>
            </ul>
          </section>

          <section>
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#301d1d] mb-3">Quick links</h3>
            <ul className="space-y-1.5 text-sm text-[#72051b]">
              <li><Link href="/about" className="hover:underline">About us</Link></li>
              <li><Link href="/shipping" className="hover:underline">Shipping</Link></li>
              <li><Link href="/returns" className="hover:underline">Returns &amp; refunds</Link></li>
              <li><Link href="/privacy" className="hover:underline">Privacy policy</Link></li>
              <li><Link href="/terms" className="hover:underline">Terms of service</Link></li>
              <li><Link href="/corporate" className="hover:underline">Corporate gifting</Link></li>
              <li><Link href="/track" className="hover:underline">Track an order</Link></li>
            </ul>
          </section>

          <section>
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#301d1d] mb-3">Community</h3>
            <ul className="space-y-1.5 text-sm text-[#72051b]">
              <li><a href="https://www.instagram.com/kawaiora/" target="_blank" rel="noopener noreferrer" className="hover:underline">Instagram</a></li>
              <li><a href="https://www.facebook.com/kawaiora" target="_blank" rel="noopener noreferrer" className="hover:underline">Facebook</a></li>
              <li><a href="https://www.youtube.com/kawaiora" target="_blank" rel="noopener noreferrer" className="hover:underline">YouTube</a></li>
            </ul>
          </section>
        </div>

        <div className="mt-8 border-t border-[#d7b7ad] pt-4 text-xs text-[#604c46] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <p>© {new Date().getFullYear()} Kawaiora. All rights reserved.</p>
          <p>Welcome offer: <strong>WELCOME10</strong> (10% off)</p>
        </div>
      </div>
    </footer>
  );
}
