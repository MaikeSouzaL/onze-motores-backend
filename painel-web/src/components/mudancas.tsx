import * as React from 'react';
import { ArrowRight } from 'lucide-react';

/** O que muda (antes → depois) e quem é afetado, no diálogo de revisão antes de salvar. */
export function Mudancas({
  itens,
  afetados,
  tituloAfetados = 'Quem é afetado',
}: {
  itens: Array<{ titulo: React.ReactNode; antes: React.ReactNode; depois: React.ReactNode }>;
  afetados?: React.ReactNode[];
  tituloAfetados?: string;
}) {
  return (
    <div className="grid gap-5">
      <ul className="m-0 grid list-none gap-0 divide-y divide-borda overflow-hidden rounded-xl border border-borda p-0">
        {itens.map((m, i) => (
          <li key={i} className="grid gap-1 px-4 py-3 text-sm">
            <b className="font-medium text-texto">{m.titulo}</b>
            <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-texto2">
              <span className="text-mudo line-through decoration-borda-forte">{m.antes}</span>
              <ArrowRight className="size-3.5 shrink-0 text-mudo" aria-label="passa a ser" />
              <span className="text-texto">{m.depois}</span>
            </span>
          </li>
        ))}
      </ul>
      {afetados?.length ? (
        <div>
          <h3 className="m-0 mb-2 text-[13px] font-semibold text-texto">{tituloAfetados}</h3>
          <ul className="m-0 grid gap-1.5 pl-5 text-sm leading-6 text-texto2">
            {afetados.map((a, i) => (
              <li key={i}>{a}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
