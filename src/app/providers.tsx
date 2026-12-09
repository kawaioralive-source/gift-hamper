'use client';

import { ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { BrandProvider } from '@/context/BrandContext';
import { CurrencyProvider } from '@/context/CurrencyContext';

export function Providers({ children }: { children: ReactNode }) {
  const pathname = usePathname();

  if (pathname === '/') {
    return <>{children}</>;
  }

  return (
    <BrandProvider>
      <CurrencyProvider>{children}</CurrencyProvider>
    </BrandProvider>
  );
}
