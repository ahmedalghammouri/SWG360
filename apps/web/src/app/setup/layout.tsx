import { ClientOnly } from '@/components/client-only';

export default function SetupLayout({ children }: { children: React.ReactNode }) {
  return <ClientOnly className="min-h-screen bg-background">{children}</ClientOnly>;
}
