import * as React from 'react';
import { cn } from '@/lib/cn';

/** Selo neutro (sem cor). `forte` destaca pelo peso; `erro` é a única cor. `ponto` põe uma bolinha. */
export function Selo({ children, forte, erro, ponto, className }: { children: React.ReactNode; forte?: boolean; erro?: boolean; ponto?: boolean; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex max-w-full items-center gap-1.5 truncate rounded-full border px-2.5 py-0.5 text-xs leading-5',
        erro ? 'border-erro/40 bg-erro-suave text-erro' : forte ? 'border-borda-forte bg-superficie2 font-medium text-texto' : 'border-borda bg-transparent text-texto2',
        className,
      )}
    >
      {ponto ? <span className={cn('size-1.5 shrink-0 rounded-full', erro ? 'bg-erro' : 'bg-current')} aria-hidden /> : null}
      <span className="truncate">{children}</span>
    </span>
  );
}
