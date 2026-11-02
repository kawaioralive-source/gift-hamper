'use client';

import Link from 'next/link';
import { Facebook, Instagram, Mail, MapPin, Phone, Youtube } from 'lucide-react';
import { useBrand } from '@/hooks/useBrand';

const groups = [
  {
    title: 'Shop',
    links: [
      ['All Gift Hampers', '/shop'],
      ['Birthday Hampers', '/occasions/birthday'],
      ['Anniversary Hampers', '/occasions/anniversary'],
      ['Wedding Hampers', '/occasions/wedding'],
      ['Corporate Gifts', '/categories/corporate'],
      ['Custom Builder', '/customize/new'],
      ['Gift Cards', '/gift-cards'],
    ],
  },
  {
    title: 'Company',
    links: [
      ['About Us', '/about'],
      ['Contact Us', '/contact'],
      ['FAQs', '/faq'],
      ['Blog', '/maintenance?section=blog'],
      ['Careers', '/maintenance?section=careers'],
      ['Press', '/maintenance?section=press'],
    ],
  },
  {
    title: 'Support',
    links: [
      ['Track Order', '/track'],
      ['Shipping Info', '/shipping'],
      ['Returns & Refunds', '/returns'],
      ['Cancellation Policy', '/maintenance?section=cancellation-policy'],
      ['Privacy Policy', '/privacy'],
      ['Terms of Service', '/terms'],
    ],
  },
];

const socialLinks = [
  { label: 'Facebook', href: 'https://facebook.com/kawaiora', icon: Facebook },
  { label: 'Instagram', href: 'https://instagram.com/kawaiora', icon: Instagram },
  { label: 'YouTube', href: 'https://youtube.com/kawaiora', icon: Youtube },
];

function FooterLinks({ title, links }: { title: string; links: string[][] }) {
  return (
    <details className="group border-b border-white/15 pb-2 last:border-0 md:border-0 md:pb-0">
      <summary className="cursor-pointer list-none py-2 font-semibold text-white marker:hidden md:cursor-default md:py-0 md:pb-3">
        {title}
        <span className="float-right text-white/80 transition group-open:rotate-180 md:hidden">⌄</span>
      </summary>
      <ul className="space-y-2 pb-2 text-sm md:pb-0">
        {links.map(([label, href]) => (
          <li key={href}>
            <Link href={href} className="text-emerald-50/90 underline-offset-4 hover:text-white hover:underline">
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </details>
  );
}

export function Footer() {
  const { brand } = useBrand();
  const email = brand.support_email || 'hello@kawaiora.com';
  const phone = brand.support_phone || '+91 98765 43210';
  const address = brand.support_address || 'Mumbai, Maharashtra, India';

  return (
    <footer className="border-t border-emerald-900 bg-[#123A32] text-[#F7F4E9]">
      <div className="container-custom px-4 py-7 sm:py-8">
        <div className="grid gap-5 md:grid-cols-[1.5fr_repeat(3,1fr)] md:gap-8">
          <div className="space-y-3">
            <Link href="/" aria-label={`${brand.brand_short_name || 'Kawaiora'} home`} className="inline-flex items-center">
              <span className="inline-flex rounded-xl bg-white px-3 py-1.5">
                <img src={brand.logo_url || '/images/kawaiora-logo.png'} alt={brand.brand_name || 'Kawaiora'} className="h-9 w-auto max-w-[180px] object-contain" />
              </span>
            </Link>
            <p className="max-w-xs text-sm leading-5 text-emerald-50/90">
              {brand.brand_tagline || "Thoughtful hampers for life's memorable moments."}
            </p>
            <div className="flex gap-2">
              {socialLinks.map(({ label, href, icon: Icon }) => (
                <a key={label} href={href} target="_blank" rel="noopener noreferrer" aria-label={label} className="rounded-lg border border-white/25 p-2 text-white hover:bg-white/10">
                  <Icon className="h-4 w-4" />
                </a>
              ))}
            </div>
          </div>

          {groups.map(({ title, links }) => <FooterLinks key={title} title={title} links={links} />)}
        </div>

        <div className="mt-5 grid gap-2 border-t border-white/20 pt-4 text-sm text-emerald-50/90 sm:grid-cols-3">
          <a href={`mailto:${email}`} className="flex items-center gap-2 hover:text-white"><Mail className="h-4 w-4 shrink-0" />{email}</a>
          <a href={`tel:${phone.replace(/\s/g, '')}`} className="flex items-center gap-2 hover:text-white"><Phone className="h-4 w-4 shrink-0" />{phone}</a>
          <span className="flex items-center gap-2"><MapPin className="h-4 w-4 shrink-0" />{address}</span>
        </div>

        <div className="mt-4 flex flex-col gap-2 border-t border-white/20 pt-3 text-xs text-emerald-50/85 sm:flex-row sm:items-center sm:justify-between">
          <p>© {new Date().getFullYear()} {brand.brand_name || 'Kawaiora'}. All rights reserved.</p>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            <Link href="/privacy" className="hover:text-white">Privacy</Link>
            <Link href="/terms" className="hover:text-white">Terms</Link>
            <Link href="/maintenance?section=cookie-policy" className="hover:text-white">Cookie policy</Link>
            <Link href="/maintenance?section=accessibility" className="hover:text-white">Accessibility</Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
