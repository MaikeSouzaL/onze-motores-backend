import { ToggleGroup } from 'radix-ui';
import { cn } from '@/lib/cn';

export type Opcao<T extends string> = { valor: T; texto: React.ReactNode; desabilitado?: boolean };

/** Escolha única em trilho (como abas pequenas). */
export function Segmentado<T extends string>({ opcoes, valor, aoMudar, rotulo, className }: { opcoes: Opcao<T>[]; valor: T; aoMudar: (v: T) => void; rotulo: string; className?: string }) {
  return (
    <ToggleGroup.Root
      type="single"
      value={valor}
      onValueChange={(v) => v && aoMudar(v as T)}
      aria-label={rotulo}
      className={cn('inline-flex max-w-full flex-wrap gap-0.5 rounded-lg border border-borda bg-superficie2 p-0.5', className)}
    >
      {opcoes.map((o) => (
        <ToggleGroup.Item
          key={o.valor}
          value={o.valor}
          disabled={o.desabilitado}
          className="h-8 cursor-pointer rounded-md px-3 text-[13px] font-medium whitespace-nowrap text-texto2 transition-colors hover:text-texto disabled:cursor-not-allowed disabled:opacity-50 data-[state=on]:bg-superficie data-[state=on]:text-texto data-[state=on]:shadow-sm data-[state=on]:ring-1 data-[state=on]:ring-borda-forte/60"
        >
          {o.texto}
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  );
}

/** Pílulas de filtro (com contagem opcional). Clicar na marcada pode desmarcar se `alternar`. */
export function Filtros<T extends string>({
  opcoes,
  valor,
  aoMudar,
  rotulo,
  className,
}: {
  opcoes: Array<Opcao<T> & { n?: number }>;
  valor: T;
  aoMudar: (v: T) => void;
  rotulo: string;
  className?: string;
}) {
  return (
    <div role="radiogroup" aria-label={rotulo} className={cn('flex flex-wrap gap-2', className)}>
      {opcoes.map((o) => {
        const ativo = o.valor === valor;
        return (
          <button
            key={o.valor}
            type="button"
            role="radio"
            aria-checked={ativo}
            disabled={o.desabilitado}
            onClick={() => aoMudar(o.valor)}
            className={cn(
              'inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-[13px] whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-50',
              ativo ? 'border-texto bg-texto font-medium text-fundo' : 'border-borda bg-superficie text-texto2 hover:border-borda-forte hover:text-texto',
            )}
          >
            {o.texto}
            {o.n !== undefined ? <span className={cn('num text-xs', ativo ? 'opacity-70' : 'text-mudo')}>{o.n.toLocaleString('pt-BR')}</span> : null}
          </button>
        );
      })}
    </div>
  );
}
