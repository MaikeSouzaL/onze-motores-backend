import * as React from 'react';
import { cn } from '@/lib/cn';

type Props = {
  rotulo: React.ReactNode;
  id: string;
  valor: string;
  /** Recebe o texto já filtrado por `filtro`. */
  aoDigitar: (v: string) => void;
  /** Limpa o que é digitado (ex.: só números). O campo mostra o texto limpo. */
  filtro?: (v: string) => string;
  unidade?: React.ReactNode;
  antes?: React.ReactNode;
  erro?: string | null;
  ajuda?: React.ReactNode;
  linhas?: number;
  max?: number;
  placeholder?: string;
  modo?: 'numeric' | 'decimal' | 'text' | 'email';
  tipo?: string;
  desabilitado?: boolean;
  ortografia?: boolean;
  className?: string;
  onKeyDown?: React.KeyboardEventHandler<HTMLInputElement | HTMLTextAreaElement>;
  autoComplete?: string;
};

const caixa = 'flex min-w-0 items-center rounded-lg border bg-campo transition-[border-color,box-shadow] focus-within:border-acento focus-within:ring-3 focus-within:ring-acento/20';

/** Campo de texto com rótulo, unidade, erro e ajuda (o erro diz o que fazer). */
export function Campo({
  rotulo,
  id,
  valor,
  aoDigitar,
  filtro,
  unidade,
  antes,
  erro,
  ajuda,
  linhas,
  max,
  placeholder,
  modo,
  tipo = 'text',
  desabilitado,
  ortografia,
  className,
  onKeyDown,
  autoComplete,
}: Props) {
  const idAjuda = `${id}-ajuda`;
  const comum = {
    id,
    value: valor ?? '',
    maxLength: max,
    placeholder,
    disabled: desabilitado,
    spellCheck: ortografia ? true : false,
    autoComplete: autoComplete ?? 'off',
    'aria-invalid': erro ? true : undefined,
    'aria-describedby': erro || ajuda ? idAjuda : undefined,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => aoDigitar(filtro ? filtro(e.currentTarget.value) : e.currentTarget.value),
    onKeyDown,
    className: 'w-full min-w-0 bg-transparent px-3 text-sm text-texto outline-none disabled:cursor-not-allowed',
  };
  return (
    <div className={cn('flex min-w-0 flex-col gap-1.5', erro && 'com-erro', className)}>
      <label htmlFor={id} className="text-[13px] font-medium text-texto2">
        {rotulo}
      </label>
      <div className={cn(caixa, erro ? 'border-erro' : 'border-borda hover:border-borda-forte', desabilitado && 'opacity-60')}>
        {antes ? <span className="pl-3 text-sm text-mudo">{antes}</span> : null}
        {linhas ? (
          <textarea {...comum} rows={linhas} className={cn(comum.className, 'resize-y py-2 leading-6')} />
        ) : (
          <input {...comum} type={tipo} inputMode={modo === 'email' ? 'email' : modo} className={cn(comum.className, 'h-9')} />
        )}
        {unidade ? <span className="pr-3 text-[13px] whitespace-nowrap text-mudo">{unidade}</span> : null}
      </div>
      {erro ? (
        <p id={idAjuda} className="m-0 text-[13px] leading-5 text-erro" role="alert">
          {erro}
        </p>
      ) : ajuda ? (
        <p id={idAjuda} className="m-0 text-[13px] leading-5 text-mudo">
          {ajuda}
        </p>
      ) : null}
    </div>
  );
}

/** Rótulo de um grupo de campos, com algo à direita (ex.: uma sugestão). */
export function RotuloGrupo({ children, extra, className }: { children: React.ReactNode; extra?: React.ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-wrap items-center justify-between gap-2', className)}>
      <span className="text-[13px] font-medium text-texto2">{children}</span>
      {extra}
    </div>
  );
}

export const soDigitos = (max?: number) => (v: string) => v.replace(/\D/g, '').slice(0, max ?? 99);
