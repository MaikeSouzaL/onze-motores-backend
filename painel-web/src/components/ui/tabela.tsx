import * as React from 'react';
import { ChevronRight } from 'lucide-react';
import { cn } from '@/lib/cn';

export function Tabela({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className="w-full overflow-x-auto rolagem-fina">
      <table className={cn('w-full border-collapse text-sm', className)}>{children}</table>
    </div>
  );
}

export function Th({ children, className, larga, direita }: { children?: React.ReactNode; className?: string; larga?: boolean; direita?: boolean }) {
  return (
    <th
      className={cn(
        'h-10 border-b border-borda px-4 text-left text-xs font-medium tracking-wide whitespace-nowrap text-mudo first:pl-5 last:pr-5',
        direita && 'text-right',
        larga && 'max-[720px]:hidden',
        className,
      )}
    >
      {children}
    </th>
  );
}

export function Td({ children, className, larga, direita, title }: { children?: React.ReactNode; className?: string; larga?: boolean; direita?: boolean; title?: string }) {
  return (
    <td title={title} className={cn('border-b border-borda px-4 py-3 align-middle first:pl-5 last:pr-5', direita && 'text-right', larga && 'max-[720px]:hidden', className)}>
      {children}
    </td>
  );
}

/** Linha que abre um detalhe (mouse e teclado). */
export function LinhaClicavel({ aoAbrir, children, rotulo }: { aoAbrir: () => void; children: React.ReactNode; rotulo?: string }) {
  return (
    <tr
      tabIndex={0}
      aria-label={rotulo}
      onClick={aoAbrir}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          aoAbrir();
        }
      }}
      className="group cursor-pointer transition-colors outline-none last:[&>td]:border-b-0 hover:bg-superficie2/60 focus-visible:bg-superficie2"
    >
      {children}
    </tr>
  );
}

export function SetaLinha() {
  return (
    <Td direita larga className="w-10 text-mudo">
      <ChevronRight className="ml-auto size-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
    </Td>
  );
}

/** Nome em cima e um detalhe embaixo (pessoa, motor...). */
export function Celula({ titulo, sub, antes }: { titulo: React.ReactNode; sub?: React.ReactNode; antes?: React.ReactNode }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      {antes}
      <div className="min-w-0">
        <div className="truncate font-medium text-texto">{titulo}</div>
        {sub ? <div className="truncate text-[13px] text-mudo">{sub}</div> : null}
      </div>
    </div>
  );
}

/** Lista simples de itens que abrem algo (pedidos de um usuário etc.). */
export function ListaSimples({ children }: { children: React.ReactNode }) {
  return <ul className="m-0 list-none divide-y divide-borda p-0">{children}</ul>;
}

export function ItemLista({ aoAbrir, children, direita }: { aoAbrir?: () => void; children: React.ReactNode; direita?: React.ReactNode }) {
  return (
    <li
      tabIndex={aoAbrir ? 0 : undefined}
      onClick={aoAbrir}
      onKeyDown={(e) => {
        if (aoAbrir && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          aoAbrir();
        }
      }}
      className={cn('group flex items-center justify-between gap-3 px-5 py-3 text-sm outline-none', aoAbrir && 'cursor-pointer transition-colors hover:bg-superficie2/60 focus-visible:bg-superficie2')}
    >
      <div className="min-w-0 flex-1">{children}</div>
      {direita || aoAbrir ? (
        <span className="flex shrink-0 items-center gap-2">
          {direita}
          {aoAbrir ? <ChevronRight className="size-4 text-mudo transition-transform group-hover:translate-x-0.5" aria-hidden /> : null}
        </span>
      ) : null}
    </li>
  );
}
