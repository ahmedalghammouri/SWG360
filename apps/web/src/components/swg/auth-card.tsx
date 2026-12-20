'use client';

/** The frame of the small signed-out pages (forgot password, new password): logo, language switch, one card. */
import React from 'react';
import { Languages } from 'lucide-react';

import { useTx } from '@/lib/swg';
import { setLocale } from '@/lib/use-locale';

export function AuthCard({ title, subtitle, children }: { title: string; subtitle?: React.ReactNode; children: React.ReactNode }) {
  const { lang } = useTx();
  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl border bg-card shadow-sm p-6 sm:p-8">
        <div className="flex items-center justify-between gap-3 mb-6">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-accent-300 to-accent-500 flex items-center justify-center font-black text-[12px] tracking-tight text-brand-800">I360</div>
            <div>
              <div className="font-bold text-foreground" dir="ltr"><span>Industry</span><span className="text-accent-600">360°</span></div>
              <div className="text-xs text-muted-foreground">Industry360</div>
            </div>
          </div>
          <button type="button" onClick={() => setLocale(lang === 'ar' ? 'en' : 'ar')} className="flex items-center gap-1.5 h-9 px-3 rounded-lg border text-sm font-medium hover:bg-muted transition">
            <Languages className="w-4 h-4" />{lang === 'ar' ? 'English' : 'العربية'}
          </button>
        </div>
        <h1 className="text-2xl font-bold">{title}</h1>
        {subtitle && <p className="text-muted-foreground text-sm mt-1 leading-relaxed">{subtitle}</p>}
        <div className="mt-6">{children}</div>
      </div>
    </div>
  );
}
