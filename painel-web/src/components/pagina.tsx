import * as React from 'react';
import { ChevronRight, Search, X } from 'lucide-react';
import { cn } from '@/lib/cn';

/** Cabeçalho da tela: migalha, título, texto e ações à direita. */
export function Cabecalho({ migalha, titulo, texto, acoes }: { migalha?: Array<{ texto: string; href?: string }>; titulo: React.ReactNode; texto?: React.ReactNode; acoes?: React.ReactNode }) {
  return (
    <header className="mb-6 animate-subir">
      {migalha?.length ? (
        <nav aria-label="Caminho" className="mb-2 flex min-w-0 items-center gap-1 text-[13px] text-mudo">
          {migalha.map((m, i) => (
            <React.Fragment key={i}>
              {i > 0 ? <ChevronRight className="size-3.5 shrink-0" aria-hidden /> : null}
              {m.href ? (
                <a href={m.href} className="truncate text-mudo no-underline hover:text-texto">
                  {m.texto}
                </a>
              ) : (
                <span className="truncate text-texto2" aria-current="page">
                  {m.texto}
                </span>
              )}
            </React.Fragment>
          ))}
        </nav>
      ) : null}
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 flex-1 basis-[320px]">
          <h1 className="m-0 text-[26px] leading-tight font-semibold tracking-[-0.015em] text-texto max-[480px]:text-[22px]">{titulo}</h1>
          {texto ? <p className="m-0 mt-1.5 max-w-3xl text-sm leading-6 text-texto2">{texto}</p> : null}
        </div>
        {acoes ? <div className="flex flex-wrap items-center gap-2">{acoes}</div> : null}
      </div>
    </header>
  );
}

export function Busca({ valor, aoDigitar, placeholder = 'Buscar', id = 'busca', className }: { valor: string; aoDigitar: (v: string) => void; placeholder?: string; id?: string; className?: string }) {
  return (
    <div className={cn('relative w-full max-w-[420px] min-w-0 flex-1', className)}>
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-mudo" aria-hidden />
      <input
        id={id}
        type="search"
        value={valor}
        placeholder={placeholder}
        aria-label={placeholder}
        autoComplete="off"
        onChange={(e) => aoDigitar(e.currentTarget.value)}
        className="h-9 w-full rounded-lg border border-borda bg-campo pr-9 pl-9 text-sm text-texto outline-none transition-[border-color,box-shadow] hover:border-borda-forte focus:border-acento focus:ring-3 focus:ring-acento/20 [&::-webkit-search-cancel-button]:hidden"
      />
      {valor ? (
        <button
          type="button"
          aria-label="Limpar a busca"
          onClick={() => aoDigitar('')}
          className="absolute top-1/2 right-1.5 inline-flex size-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-mudo hover:bg-superficie2 hover:text-texto"
        >
          <X className="size-3.5" />
        </button>
      ) : null}
    </div>
  );
}

export function BarraFerramentas({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn('mb-4 flex flex-wrap items-center gap-3', className)}>{children}</div>;
}

/**
 * Barra fixa embaixo com o que falta para salvar. Fica acima do conteúdo, inclusive no celular.
 * Enquanto aparece, põe a própria altura em --avisos-baixo: os avisos (canto de baixo) sobem e não cobrem o Salvar.
 */
export function BarraSalvar({ texto, erro, children }: { texto: React.ReactNode; erro?: boolean; children: React.ReactNode }) {
  const barra = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    const el = barra.current;
    if (!el) return;
    const raiz = document.documentElement.style;
    const medir = () => raiz.setProperty('--avisos-baixo', `${Math.ceil(el.getBoundingClientRect().height) + 8}px`);
    medir();
    const obs = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(medir);
    obs?.observe(el);
    return () => {
      obs?.disconnect();
      raiz.removeProperty('--avisos-baixo');
    };
  }, []);
  return (
    <>
      <div className="h-20" aria-hidden />
      <div ref={barra} className="fixed right-0 bottom-0 left-0 z-30 px-4 pb-4 lg:left-[264px]">
        <div
          role="region"
          aria-label="Salvar"
          className={cn(
            'mx-auto flex max-w-[1180px] animate-subir flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl border bg-superficie/95 px-4 py-3 shadow-flutuante backdrop-blur',
            erro ? 'border-erro/60' : 'border-borda-forte/60',
          )}
        >
          <span className={cn('text-sm', erro ? 'text-erro' : 'text-texto2')} aria-live="polite">
            {texto}
          </span>
          <div className="flex flex-wrap gap-2 max-[480px]:w-full max-[480px]:[&>*]:flex-1">{children}</div>
        </div>
      </div>
    </>
  );
}

export function Grade({ children, className, colunas = 2 }: { children: React.ReactNode; className?: string; colunas?: 2 | 3 | 'kpi' }) {
  return (
    <div
      className={cn(
        'grid min-w-0 gap-4',
        colunas === 'kpi' ? 'grid-cols-[repeat(auto-fill,minmax(220px,1fr))]' : colunas === 3 ? 'grid-cols-1 md:grid-cols-2 xl:grid-cols-3' : 'grid-cols-1 xl:grid-cols-2',
        className,
      )}
    >
      {children}
    </div>
  );
}

export function Coluna({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn('flex min-w-0 flex-col gap-4', className)}>{children}</div>;
}

export function Rodape({ children }: { children: React.ReactNode }) {
  return <p className="mt-6 mb-0 max-w-3xl text-[13px] leading-5 text-mudo">{children}</p>;
}
