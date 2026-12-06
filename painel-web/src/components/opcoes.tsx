import * as React from 'react';
import { ChevronRight } from 'lucide-react';

/** Botão grande de escolha dentro de um diálogo (título e explicação). */
export function OpcaoGrande({ titulo, texto, aoEscolher }: { titulo: React.ReactNode; texto?: React.ReactNode; aoEscolher: () => void }) {
  return (
    <button
      type="button"
      onClick={aoEscolher}
      className="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl border border-borda bg-superficie px-4 py-3 text-left transition-colors hover:border-borda-forte hover:bg-superficie2/60 focus-visible:border-acento focus-visible:outline-none"
    >
      <span className="min-w-0">
        <b className="block text-sm font-medium text-texto">{titulo}</b>
        {texto ? <span className="mt-0.5 block text-[13px] text-mudo">{texto}</span> : null}
      </span>
      <ChevronRight className="size-4 shrink-0 text-mudo transition-transform group-hover:translate-x-0.5" aria-hidden />
    </button>
  );
}
