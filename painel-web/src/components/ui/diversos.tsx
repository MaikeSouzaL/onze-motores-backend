import * as React from 'react';
import { AlertTriangle, Info, CircleX, RefreshCw } from 'lucide-react';
import { Avatar as RAvatar } from 'radix-ui';
import { cn } from '@/lib/cn';
import { iniciais } from '@/lib/util';
import { Botao } from './botao';

/** Aviso em linha. Neutro por padrão; `erro` é a única cor de fundo. `alerta` usa só o ícone na cor de alerta. */
export function Aviso({ children, tipo = 'info', icone, className }: { children: React.ReactNode; tipo?: 'info' | 'alerta' | 'erro'; icone?: React.ReactNode; className?: string }) {
  const Ic = tipo === 'erro' ? CircleX : tipo === 'alerta' ? AlertTriangle : Info;
  return (
    <div
      role={tipo === 'erro' ? 'alert' : 'status'}
      className={cn('flex gap-3 rounded-xl border px-4 py-3 text-sm leading-6', tipo === 'erro' ? 'border-erro/40 bg-erro-suave text-texto' : 'border-borda bg-superficie2/60 text-texto2', className)}
    >
      <span className={cn('mt-0.5 shrink-0', tipo === 'erro' ? 'text-erro' : tipo === 'alerta' ? 'text-alerta' : 'text-mudo')}>{icone ?? <Ic className="size-[18px]" aria-hidden />}</span>
      <div className="min-w-0 [&_p]:m-0 [&_p+p]:mt-1.5">{children}</div>
    </div>
  );
}

export function Esqueleto({ linhas = 5 }: { linhas?: number }) {
  return (
    <div className="grid gap-3" aria-busy="true" aria-label="Carregando">
      <div className="esqueleto h-24 rounded-xl" />
      {Array.from({ length: linhas }, (_, i) => (
        <div key={i} className="esqueleto h-11 rounded-lg" style={{ opacity: 1 - i * (0.6 / Math.max(1, linhas)) }} />
      ))}
    </div>
  );
}

export function Vazio({ icone, titulo, texto, acao }: { icone?: React.ReactNode; titulo: React.ReactNode; texto?: React.ReactNode; acao?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
      {icone ? <div className="mb-1 flex size-11 items-center justify-center rounded-full bg-superficie2 text-mudo [&_svg]:size-5">{icone}</div> : null}
      <p className="m-0 text-[15px] font-medium text-texto">{titulo}</p>
      {texto ? <p className="m-0 max-w-sm text-sm text-mudo">{texto}</p> : null}
      {acao ? <div className="mt-3">{acao}</div> : null}
    </div>
  );
}

export function FalhaAoCarregar({ mensagem, tentar }: { mensagem: string; tentar: () => void }) {
  return (
    <div className="rounded-xl border border-borda bg-superficie">
      <Vazio
        icone={<CircleX className="text-erro" />}
        titulo="Não deu para carregar"
        texto={mensagem}
        acao={
          <Botao icone={<RefreshCw />} onClick={tentar}>
            Tentar de novo
          </Botao>
        }
      />
    </div>
  );
}

export function Avatar({ nome, foto, grande, className }: { nome: string; foto?: string | null; grande?: boolean; className?: string }) {
  return (
    <RAvatar.Root
      aria-hidden
      className={cn(
        'inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-superficie3 font-medium text-texto2 select-none',
        grande ? 'size-12 text-base' : 'size-8 text-xs',
        className,
      )}
    >
      {foto ? <RAvatar.Image src={foto} alt="" referrerPolicy="no-referrer" className="size-full object-cover" /> : null}
      <RAvatar.Fallback delayMs={foto ? 400 : 0}>{iniciais(nome)}</RAvatar.Fallback>
    </RAvatar.Root>
  );
}

/** Lista "rótulo: valor" (linhas vazias somem). */
export function Dados({ linhas, className }: { linhas: Array<[React.ReactNode, React.ReactNode] | null | false | undefined>; className?: string }) {
  const validas = linhas.filter((l): l is [React.ReactNode, React.ReactNode] => !!l && l[1] !== null && l[1] !== undefined && l[1] !== '');
  return (
    <dl className={cn('m-0 divide-y divide-borda', className)}>
      {validas.map(([r, v], i) => (
        <div key={i} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-4 px-5 py-2.5 text-sm max-[420px]:grid-cols-1 max-[420px]:gap-0.5">
          <dt className="text-mudo">{r}</dt>
          <dd className="m-0 min-w-0 break-words text-texto">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Secao({ titulo, extra }: { titulo: React.ReactNode; extra?: React.ReactNode }) {
  return (
    <div className="mt-8 mb-3 flex flex-wrap items-baseline justify-between gap-2">
      <h2 className="m-0 text-xs font-semibold tracking-[0.08em] text-mudo uppercase">{titulo}</h2>
      {extra ? <span className="text-[13px] text-mudo">{extra}</span> : null}
    </div>
  );
}

export function Giro({ className }: { className?: string }) {
  return <span className={cn('inline-block size-4 animate-spin rounded-full border-2 border-borda-forte border-t-acento', className)} role="progressbar" aria-label="Carregando" />;
}
