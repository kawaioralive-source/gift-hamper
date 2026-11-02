'use client';

import Link from 'next/link';
import { PenTool, Image, Palette, Gift, Sparkles, ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { cn } from '@/lib/utils';

const PERSONALIZATION_OPTIONS = [
  {
    icon: PenTool,
    title: 'Custom Message',
    description: 'Add a heartfelt handwritten note on a premium greeting card with gold foil detailing.',
    features: ['Up to 200 characters', 'Multiple font styles', 'Gold/silver foil options'],
  },
  {
    icon: Image,
    title: 'Photo Upload',
    description: 'Include a cherished photo printed on premium cardstock inside the hamper.',
    features: ['High-quality photo print', 'Custom photo frame', 'Optional photo collage'],
  },
  {
    icon: Palette,
    title: 'Theme & Colors',
    description: 'Choose ribbon colors, wrapping paper, and box style to match the occasion perfectly.',
    features: ['10+ ribbon colors', 'Custom wrapping paper', 'Box style selection'],
  },
  {
    icon: Gift,
    title: 'Name Personalization',
    description: 'Engrave the recipient\'s name on keepsake items like tumblers, jewelry boxes, or wooden crates.',
    features: ['Laser engraving', 'Multiple item options', 'Preview before ordering'],
  },
];

export function PersonalizedGifting() {
  return (
    <section className="py-16 lg:py-24 px-4 sm:px-6 lg:px-8 bg-gradient-to-b from-[#fff9f6] via-white to-[#fff9f6] dark:from-slate-950 dark:via-slate-900 dark:to-slate-950">
      <div className="container-custom">
        <div className="grid grid-cols-1 lg:grid-cols-[0.92fr_1.08fr] gap-8 lg:gap-14 items-center mb-14 lg:mb-20">
          <div className="order-2 lg:order-1 max-w-xl">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-rose-100 text-rose-800 dark:bg-rose-500/15 dark:text-rose-200 text-xs font-bold mb-5">
              <Sparkles className="w-4 h-4" />
              BUILD YOUR OWN HAMPER
            </div>
            <h2 className="text-4xl sm:text-5xl font-extrabold leading-[1.08] text-slate-950 dark:text-white font-serif">
              Make it theirs.
              <span className="block text-rose-700 dark:text-rose-300">Make it memorable.</span>
            </h2>
            <p className="text-slate-700 dark:text-slate-300 text-base sm:text-lg mt-5 max-w-lg">
              Choose the treats, add a personal message, and finish with thoughtful details. Your hamper comes together one lovely choice at a time.
            </p>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 mt-7">
              <Link href="/customize/new">
                <Button size="xl" leftIcon={<Sparkles className="w-5 h-5" />}>
                  Start Building My Hamper
                </Button>
              </Link>
              <Link href="/shop">
                <Button variant="outline" size="xl">
                  Browse Hampers
                </Button>
              </Link>
            </div>
            <p className="mt-4 text-xs font-semibold tracking-wide text-slate-500 dark:text-slate-400">
              PICK YOUR FAVOURITES <span className="mx-1 text-rose-400">·</span> ADD A NOTE <span className="mx-1 text-rose-400">·</span> SEND SOME JOY
            </p>
          </div>

          <Link
            href="/customize/new"
            aria-label="Click to start building a personalized gift hamper"
            className="order-1 lg:order-2 group relative isolate block min-h-[280px] sm:min-h-[380px] lg:min-h-[440px] overflow-hidden rounded-[2rem] border border-rose-100 dark:border-slate-700 bg-rose-50 shadow-[0_24px_70px_rgba(136,19,55,0.18)]"
          >
            <img
              src="/images/luxury-cart.png"
              alt="A selection of luxury gifts and hampers ready to personalize"
              className="absolute inset-0 h-full w-full object-cover object-center transition-transform duration-700 group-hover:scale-[1.04]"
              loading="lazy"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-slate-900/10 to-transparent" />
            <span className="absolute left-5 top-5 rounded-full border border-white/60 bg-white/95 px-3 py-1.5 text-[10px] font-extrabold tracking-[0.16em] text-rose-800 shadow-lg sm:left-7 sm:top-7 sm:text-xs">
              CURATED BY YOU
            </span>
            <div className="absolute inset-x-5 bottom-5 flex items-end justify-between gap-4 text-white sm:inset-x-7 sm:bottom-7">
              <div>
                <p className="text-[10px] font-bold tracking-[0.22em] text-rose-100 sm:text-xs">A LITTLE BOX FULL OF LOVE</p>
                <h3 className="mt-1 text-2xl font-extrabold sm:text-3xl">Your gift, your way.</h3>
              </div>
              <span className="mb-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white text-rose-700 shadow-xl transition-transform group-hover:translate-x-1 sm:h-12 sm:w-12">
                <ArrowRight className="h-5 w-5" />
              </span>
            </div>
          </Link>
        </div>

        <div className="mb-7 text-center">
          <h3 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white font-serif">Add the finishing touches</h3>
          <p className="mt-2 text-sm sm:text-base text-slate-600 dark:text-slate-400">Make every part of the gift feel personal.</p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 lg:gap-8 mb-16">
          {PERSONALIZATION_OPTIONS.map((option, index) => (
            <div
              key={option.title}
              className={cn(
                'glass-card p-6 rounded-2xl border border-slate-200 dark:border-slate-800 hover:border-amber-300/50 dark:hover:border-amber-500/30 transition-all',
                'group'
              )}
            >
              <div className="w-14 h-14 rounded-xl bg-amber-500/10 flex items-center justify-center mb-4 group-hover:bg-amber-500/20 transition-colors">
                <option.icon className="w-7 h-7 text-amber-600 dark:text-amber-400" />
              </div>
              <h3 className="font-bold text-lg text-slate-900 dark:text-white mb-2">{option.title}</h3>
              <p className="text-sm text-slate-600 dark:text-slate-400 mb-4">{option.description}</p>
              <ul className="space-y-1.5 text-xs text-slate-500 dark:text-slate-400">
                {option.features.map((feature, i) => (
                  <li key={i} className="flex items-center gap-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500 flex-shrink-0" />
                    {feature}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

      </div>
    </section>
  );
}
