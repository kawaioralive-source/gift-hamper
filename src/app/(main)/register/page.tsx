import { Metadata } from 'next';
import { Suspense } from 'react';
import { AuthFormCard } from '@/components/auth/AuthFormCard';

export const metadata: Metadata = {
  title: 'Create Account | Kawaiora Hampers',
  description: 'Join Kawaiora Hampers for exclusive luxury gifting privileges, personalized hampers, and priority delivery.',
};

export default function RegisterPage() {
  return (
    <div className="min-h-[80vh] flex items-center justify-center py-10 sm:py-16 px-4 bg-[#fff9f1]">
      <Suspense fallback={<div className="w-8 h-8 border-3 border-[#72051b] border-t-transparent rounded-full animate-spin" />}>
        <AuthFormCard initialMode="register" />
      </Suspense>
    </div>
  );
}
