import { Metadata } from 'next';
import { Suspense } from 'react';
import { AuthFormCard } from '@/components/auth/AuthFormCard';

export const metadata: Metadata = {
  title: 'Sign In | Kawaiora Hampers',
  description: 'Sign in to your Kawaiora Hampers account to track orders, save bespoke gift hampers, and manage deliveries.',
};

export default function LoginPage() {
  return (
    <div className="min-h-[80vh] flex items-center justify-center py-10 sm:py-16 px-4 bg-[#fff9f1]">
      <Suspense fallback={<div className="w-8 h-8 border-3 border-[#72051b] border-t-transparent rounded-full animate-spin" />}>
        <AuthFormCard initialMode="login" />
      </Suspense>
    </div>
  );
}
