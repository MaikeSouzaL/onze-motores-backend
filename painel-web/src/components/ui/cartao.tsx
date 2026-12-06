import * as React from 'react';
import { cn } from '@/lib/cn';

/** Cartão neutro: superfície e borda, sem cor. */
export function Cartao({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('min-w-0 overflow-hidden rounded-xl border border-borda bg-superficie shadow-[0_1px_2px_rgba(0,0,0,0.06)]', className)} {...p} />;
}

export function CartaoTopo({ titulo, sub, acoes, className }: { titulo?: React.ReactNode; sub?: React.ReactNode; acoes?: React.ReactNode; className?: string }) {
  if (!titulo && !acoes) return null;
  return (
    <div className={cn('flex flex-wrap items-start justify-between gap-x-4 gap-y-2 border-b border-borda px-5 py-3.5', className)}>
      <div className="min-w-0">
        {titulo ? <h2 className="m-0 text-[15px] font-semibold leading-6 text-texto">{titulo}</h2> : null}
        {sub ? <p className="m-0 mt-0.5 text-[13px] leading-5 text-mudo">{sub}</p> : null}
      </div>
      {acoes ? <div className="flex flex-wrap items-center gap-2">{acoes}</div> : null}
    </div>
  );
}

export function CartaoCorpo({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('px-5 py-4', className)} {...p} />;
}

/** Cartão com título e corpo. */
export function Bloco({
  titulo,
  sub,
  acoes,
  children,
  className,
  corpo = true,
}: {
  titulo?: React.ReactNode;
  sub?: React.ReactNode;
  acoes?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
  /** false: os filhos já trazem o próprio espaçamento (tabela, lista, interruptores). */
  corpo?: boolean;
}) {
  return (
    <Cartao className={className}>
      <CartaoTopo titulo={titulo} sub={sub} acoes={acoes} />
      {corpo ? <CartaoCorpo>{children}</CartaoCorpo> : children}
    </Cartao>
  );
}
