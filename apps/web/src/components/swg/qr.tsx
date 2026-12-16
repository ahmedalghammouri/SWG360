'use client';

import { useQuery } from '@tanstack/react-query';

import { api } from '@/services/api.client';
import { cn } from '@/lib/utils';

/** A QR code drawn by the API (SVG), e.g. the passport link printed on the nameplate. */
export function Qr({ text, size = 120, className }: { text: string; size?: number; className?: string }) {
  const q = useQuery({ queryKey: ['qr', text], queryFn: () => api.get<{ svg: string }>('/trace/qr', { params: { text } }), staleTime: Infinity, enabled: !!text });
  return (
    <div className={cn('bg-white p-1.5 rounded-md [&_svg]:w-full [&_svg]:h-full', className)} style={{ width: size, height: size }}
      dangerouslySetInnerHTML={q.data ? { __html: q.data.svg } : undefined} />
  );
}
