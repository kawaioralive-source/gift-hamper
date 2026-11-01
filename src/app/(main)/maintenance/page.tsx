import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft, Wrench } from 'lucide-react';

export const metadata: Metadata = {
  title: 'Page under maintenance',
  description: 'This page is being prepared. Please check back soon.',
};

const labels: Record<string, string> = {
  accessibility: 'Accessibility',
  'cancellation-policy': 'Cancellation Policy',
  'cookie-policy': 'Cookie Policy',
  blog: 'Blog',
  careers: 'Careers',
  press: 'Press',
};

export default function MaintenancePage({ searchParams }: { searchParams?: { section?: string } }) {
  const page = labels[searchParams?.section || ''] || 'This page';

  return (
    <section className="container-custom flex min-h-[55vh] items-center justify-center px-4 py-12">
      <div className="w-full max-w-xl rounded-3xl border border-emerald-900/15 bg-[#F7F4E9] p-7 text-center shadow-xl sm:p-10">
        <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#123A32] text-[#F7F4E9]"><Wrench className="h-7 w-7" /></div>
        <p className="mb-2 text-xs font-bold uppercase tracking-[0.18em] text-emerald-800">We’re working on it</p>
        <h1 className="text-3xl font-bold text-[#123A32]">{page} is under maintenance</h1>
        <p className="mx-auto mt-3 max-w-md text-sm leading-6 text-slate-700">This page is being updated. Please check back soon, or browse the current collection in the meantime.</p>
        <Link href="/shop" className="mt-6 inline-flex items-center gap-2 rounded-xl bg-[#123A32] px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-900"><ArrowLeft className="h-4 w-4" /> Browse hampers</Link>
      </div>
    </section>
  );
}
