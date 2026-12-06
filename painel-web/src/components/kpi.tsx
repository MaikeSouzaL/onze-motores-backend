import * as React from 'react';
import { ArrowUpRight } from 'lucide-react';
import { cn } from '@/lib/cn';

/** Número grande com rótulo; com `href`, o cartão inteiro abre a tela do assunto. */
export function Kpi({
  rotulo,
  valor,
  pe,
  icone,
  href,
  extra,
  className,
}: {
  rotulo: React.ReactNode;
  valor: React.ReactNode;
  pe?: React.ReactNode;
  icone?: React.ReactNode;
  href?: string;
  extra?: React.ReactNode;
  className?: string;
}) {
  const corpo = (
    <>
      <div className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-2 text-[13px] text-texto2">
          {icone ? <span className="text-mudo [&_svg]:size-4">{icone}</span> : null}
          <span className="truncate">{rotulo}</span>
        </span>
        {href ? <ArrowUpRight className="size-4 shrink-0 text-mudo opacity-0 transition-opacity group-hover:opacity-100" aria-hidden /> : null}
      </div>
      <div className="num mt-2 truncate text-[26px] leading-tight font-semibold tracking-[-0.02em] text-texto">{valor}</div>
      {pe ? <div className="mt-1 text-[13px] leading-5 text-mudo">{pe}</div> : null}
      {extra ? <div className="mt-2">{extra}</div> : null}
    </>
  );
  const classe = cn('group block min-w-0 rounded-xl border border-borda bg-superficie p-4 text-left no-underline transition-colors', className);
  return href ? (
    <a href={href} className={cn(classe, 'text-texto hover:border-borda-forte hover:bg-superficie2/40 hover:no-underline')}>
      {corpo}
    </a>
  ) : (
    <div className={classe}>{corpo}</div>
  );
}
