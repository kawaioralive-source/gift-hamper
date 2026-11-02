'use client';

import { Gift, Truck, Ribbon, Shield, Heart, Sparkles, Palette, Star, CheckCircle2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useBrand } from '@/hooks/useBrand';

const FEATURES = [
  {
    icon: Gift,
    title: 'Beautifully Curated',
    description: 'Every hamper is thoughtfully designed by our gifting experts with premium, artisanal products sourced globally.',
  },
  {
    icon: Ribbon,
    title: 'Premium Packaging',
    description: 'Satin ribbons, luxury boxes, hand-tied bows, and custom wrapping - every detail exudes elegance and care.',
  },
  {
    icon: Heart,
    title: 'Personalized Messages',
    description: 'Add handwritten notes, photos, names, and custom themes to make your gift truly one-of-a-kind.',
  },
  {
    icon: Truck,
    title: 'Reliable Delivery',
    description: 'Check delivery availability by PIN code and choose from the dates offered at checkout.',
  },
  {
    icon: Shield,
    title: 'Secure Payments',
    description: 'Choose from the payment methods available at checkout.',
  },
  {
    icon: Sparkles,
    title: 'Custom Hamper Builder',
    description: 'Design your own gift from scratch - choose the box, items, card, packaging, and add personal touches.',
  },
  {
    icon: Palette,
    title: 'Occasion-Specific Collections',
    description: 'Curated collections for birthdays, anniversaries, weddings, corporate, festivals, and every celebration.',
  },
  {
    icon: Star,
    title: 'Gifting Support',
    description: 'Contact our team for help choosing a hamper or planning a corporate gift.',
  },
];

export function WhyChooseUs() {
  const { brand } = useBrand();

  return (
    <section className="py-16 lg:py-24 px-4 sm:px-6 lg:px-8 bg-slate-50 dark:bg-slate-900">
      <div className="container-custom">
        <div className="text-center max-w-2xl mx-auto mb-10">
          <h2 className="text-3xl sm:text-4xl font-extrabold text-slate-900 dark:text-white font-serif">
            Why Choose {brand.brand_short_name || 'Kawaiora Hampers'}?
          </h2>
          <p className="text-slate-600 dark:text-slate-400 text-base mt-3">
            We don't just deliver gifts - we deliver unforgettable experiences crafted with love and attention to detail.
          </p>
        </div>

        {/* Features Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          {FEATURES.map((feature, index) => (
            <div
              key={feature.title}
              className={cn(
                'glass-card p-6 rounded-2xl border border-slate-200 dark:border-slate-800 hover:border-amber-300/50 dark:hover:border-amber-500/30 transition-all group',
                'animate-in'
              )}
              style={{ animationDelay: `${index * 100}ms` }}
            >
              <div className="w-14 h-14 rounded-xl bg-amber-500/10 flex items-center justify-center mb-4 group-hover:bg-amber-500/20 transition-colors">
                <feature.icon className="w-7 h-7 text-amber-600 dark:text-amber-400" />
              </div>
              <h3 className="font-bold text-lg text-slate-900 dark:text-white mb-2">{feature.title}</h3>
              <p className="text-sm text-slate-600 dark:text-slate-400">{feature.description}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
