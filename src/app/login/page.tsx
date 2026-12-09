import { Metadata } from 'next';
import { Suspense } from 'react';
import { AuthPageShell } from '@/components/auth/AuthFormCard';

export const metadata: Metadata = {
  title: 'Sign In | Kawaiora',
  description: 'Sign in to your Kawaiora account.',
};

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center bg-[#fff9f1]"><div className="w-8 h-8 border-2 border-[#72051b] border-t-transparent rounded-full animate-spin" /></div>}>
      <AuthPageShell initialMode="login" />
    </Suspense>
  );
}
