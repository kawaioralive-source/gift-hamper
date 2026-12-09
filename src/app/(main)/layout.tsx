import { Header } from '@/components/layout/Header';
import { Footer } from '@/components/layout/Footer';

export default function MainLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen flex flex-col bg-[#fff9f1] text-[#301d1d]">
      <Header />
      <main className="flex-grow">{children}</main>
      <Footer />
    </div>
  );
}
