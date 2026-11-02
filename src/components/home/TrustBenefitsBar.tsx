'use client';

import { Truck, Ribbon, PenLine, CreditCard } from 'lucide-react';

const BENEFITS = [
  {
    icon: Truck,
    title: 'Delivery availability by PIN',
    description: 'Check delivery coverage and estimated timing for your area at checkout.',
  },
  {
    icon: Ribbon,
    title: 'Gift-ready packaging',
    description: 'Choose from the packaging options shown for your selected hamper.',
  },
  {
    icon: PenLine,
    title: 'Personal gift message',
    description: 'Add a message to your gift during checkout.',
  },
  {
    icon: CreditCard,
    title: 'Payment Choices at Checkout',
    description: 'Review the available payment methods when you place your order.',
  },
];

export function TrustBenefitsBar() {
  return (
    <section className="border-y border-amber-200 bg-[#FFF9EF] dark:border-amber-900/60 dark:bg-slate-950 py-8 px-4 sm:px-6 lg:px-8">
      <div className="max-w-7xl mx-auto">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-6 sm:gap-8">
          {BENEFITS.map((b) => {
            const Icon = b.icon;
            return (
              <div key={b.title} className="flex items-start gap-3.5 group">
                <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-amber-100 border border-amber-300 text-rose-800 flex items-center justify-center shrink-0 group-hover:scale-110 group-hover:bg-rose-700 group-hover:text-white transition-all shadow-sm dark:bg-amber-950/50 dark:border-amber-800 dark:text-amber-200">
                  <Icon className="w-5 h-5 sm:w-6 sm:h-6" />
                </div>
                <div>
                  <h4 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white leading-tight">
                    {b.title}
                  </h4>
                  <p className="text-[11px] sm:text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                    {b.description}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
