/**
 * O painel mora dentro do site da Onze Motores (pedido do dono em 08/12/2026: "não tenho como voltar"). As telas de
 * fora (entrar, sem acesso, falha) levam a barra do site no topo, com os mesmos links do cabeçalho dele; lá dentro, o
 * menu tem "Voltar ao site".
 */
import * as React from 'react';
import { DropdownMenu } from 'radix-ui';
import { ArrowLeft, Menu } from 'lucide-react';
import { cn } from '@/lib/cn';

/** Sempre o www, também quando o painel abre pelo api.onzemotores.com.br. */
export const SITE = 'https://www.onzemotores.com.br/';

/** Os mesmos links do cabeçalho do site (repositório onze-motores-site, src/partes/cabecalho.html). */
export const LINKS_DO_SITE = [
  { texto: 'Serviços', href: `${SITE}#servicos` },
  { texto: 'A oficina', href: `${SITE}#oficina` },
  { texto: 'Aplicativo', href: `${SITE}aplicativo/` },
  { texto: 'Baixar o app', href: `${SITE}baixar/` },
  { texto: 'Contato', href: `${SITE}#contato` },
];

/** O símbolo da logo do site, na cor do texto (serve no tema escuro e no claro). */
export function SimboloDaMarca({ className }: { className?: string }) {
  const mascara = 'url(./logo-simbolo.svg) center / contain no-repeat';
  return <span aria-hidden className={cn('inline-block h-[26px] w-[41px] shrink-0 bg-texto', className)} style={{ mask: mascara, WebkitMask: mascara }} />;
}

const LINK_VOLTAR =
  'inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-borda px-3 text-[13px] font-medium text-texto no-underline transition-colors hover:border-borda-forte hover:bg-superficie2 hover:no-underline [&_svg]:size-4';

/** Link "Voltar ao site", no mesmo desenho da barra. */
export function VoltarAoSite({ className }: { className?: string }) {
  return (
    <a href={SITE} className={cn(LINK_VOLTAR, className)}>
      <ArrowLeft aria-hidden />
      Voltar ao site
    </a>
  );
}

function MenuDoSite() {
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger
        aria-label="Menu do site"
        className="inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-borda text-texto2 hover:bg-superficie2 hover:text-texto data-[state=open]:bg-superficie2 md:hidden"
      >
        <Menu className="size-[18px]" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={8} className="z-50 min-w-[220px] rounded-xl border border-borda bg-superficie p-1.5 shadow-flutuante">
          {LINKS_DO_SITE.map((l) => (
            <DropdownMenu.Item key={l.href} asChild>
              <a href={l.href} className="flex h-11 items-center rounded-lg px-3 text-[15px] text-texto no-underline outline-none hover:no-underline data-[highlighted]:bg-superficie2">
                {l.texto}
              </a>
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

/** Barra do topo das telas de fora do painel: marca, links do site e o caminho de volta (no celular, links no menu). */
export function BarraDoSite() {
  return (
    <header className="sticky top-0 z-30 border-b border-borda bg-fundo/90 backdrop-blur">
      <div className="mx-auto flex h-16 w-full max-w-[1200px] items-center gap-2 px-4 sm:px-6">
        <a
          href={SITE}
          aria-label="Onze Motores, página inicial do site"
          className="mr-auto inline-flex min-h-11 min-w-0 items-center gap-2.5 text-base font-semibold tracking-[-0.01em] text-texto no-underline hover:no-underline"
        >
          <SimboloDaMarca className="max-[399px]:h-[22px] max-[399px]:w-[35px]" />
          <span className="truncate max-[339px]:sr-only">Onze Motores</span>
        </a>
        <nav aria-label="Site da Onze Motores" className="mr-2 hidden items-center gap-0.5 md:flex">
          {LINKS_DO_SITE.map((l) => (
            <a key={l.href} href={l.href} className="rounded-lg px-3 py-2 text-sm text-texto2 no-underline transition-colors hover:bg-superficie2 hover:text-texto hover:no-underline">
              {l.texto}
            </a>
          ))}
        </nav>
        <VoltarAoSite />
        <MenuDoSite />
      </div>
    </header>
  );
}
