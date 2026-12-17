/** Casca do painel: menu lateral (gaveta no celular), quem entrou, tema, sair e o caminho de volta ao site. */
import * as React from 'react';
import { Dialog } from 'radix-ui';
import {
  ArrowLeft,
  BadgeDollarSign,
  BrainCircuit,
  ClipboardList,
  Cog,
  LayoutDashboard,
  ListPlus,
  LogOut,
  Menu,
  Moon,
  Pickaxe,
  Settings2,
  ShieldCheck,
  Sparkles,
  Sun,
  UserX,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { cn } from '@/lib/cn';
import { Avatar } from '@/components/ui/diversos';
import { SITE } from '@/components/site';
import { usePainel } from './contexto';
import { useRoteador } from './roteador';
import { aplicarTema, temaAtual, type Tema } from './tema';

type Item = { rota: string; texto: string; icone: React.ReactNode; contador?: 'pedidos' | 'exclusoes' | 'acessos'; soDono?: boolean };

export const NAV: Array<{ grupo: string | null; itens: Item[] }> = [
  {
    grupo: null,
    itens: [
      { rota: '', texto: 'Visão geral', icone: <LayoutDashboard /> },
      { rota: 'receita', texto: 'Receita', icone: <Wallet /> },
    ],
  },
  {
    grupo: 'Pessoas',
    itens: [
      { rota: 'usuarios', texto: 'Usuários', icone: <Users /> },
      { rota: 'pedidos', texto: 'Pedidos de ficha', icone: <ClipboardList />, contador: 'pedidos' },
      { rota: 'exclusoes', texto: 'Pedidos de exclusão', icone: <UserX />, contador: 'exclusoes' },
    ],
  },
  {
    grupo: 'Conteúdo',
    itens: [
      { rota: 'motores', texto: 'Motores', icone: <Cog /> },
      { rota: 'ia-motores', texto: 'IA de motores', icone: <BrainCircuit /> },
      { rota: 'garimpo', texto: 'Garimpo do YouTube', icone: <Pickaxe /> },
      { rota: 'dados-sem-campo', texto: 'Dados sem campo', icone: <ListPlus /> },
    ],
  },
  {
    grupo: 'Configurar o app',
    itens: [
      { rota: 'planos', texto: 'Planos e limites', icone: <BadgeDollarSign /> },
      { rota: 'funcoes', texto: 'Funções do plano pago', icone: <Sparkles /> },
      { rota: 'sistema', texto: 'Sistema', icone: <Settings2 /> },
    ],
  },
  { grupo: 'Painel', itens: [{ rota: 'acessos', texto: 'Acessos', icone: <ShieldCheck />, contador: 'acessos', soDono: true }] },
];

/** Tela de detalhe acende o item da lista dela no menu. */
const MENU_DE: Record<string, string> = { usuario: 'usuarios', pedido: 'pedidos', motor: 'motores', ficha: 'motores', 'cadastro-video': 'motores', 'cadastro-pdf': 'motores' };

function useTema(): [Tema, () => void] {
  const [t, setT] = React.useState<Tema>(temaAtual());
  React.useEffect(() => {
    const f = (e: Event) => setT((e as CustomEvent<Tema>).detail);
    window.addEventListener('painel:tema', f);
    return () => window.removeEventListener('painel:tema', f);
  }, []);
  return [t, () => aplicarTema(t === 'escuro' ? 'claro' : 'escuro')];
}

function Marca() {
  return (
    <div className="flex items-center gap-3 px-2">
      <img src="./icone.svg" alt="" className="size-9 rounded-lg" />
      <div className="min-w-0 leading-tight">
        <b className="block text-[15px] font-semibold text-texto">Onze Motores</b>
        <span className="text-xs text-mudo">Painel admin</span>
      </div>
    </div>
  );
}

function Lateral({ aoEscolher, aoSair }: { aoEscolher?: () => void; aoSair: () => void }) {
  const { eu, contadores, teste } = usePainel();
  const { rota } = useRoteador();
  const ativa = MENU_DE[rota.rota] ?? rota.rota;
  const [tema, trocarTema] = useTema();
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="px-3 pt-5 pb-4">
        <Marca />
      </div>
      <nav aria-label="Menu do painel" className="min-h-0 flex-1 overflow-y-auto px-3 pb-4 rolagem-fina">
        {NAV.map((g, i) => {
          const itens = g.itens.filter((it) => !it.soDono || eu.dono);
          if (!itens.length) return null;
          return (
            <div key={i} className="mt-3 first:mt-0">
              {g.grupo ? <div className="px-3 pt-2 pb-1.5 text-[11px] font-semibold tracking-[0.08em] text-mudo uppercase">{g.grupo}</div> : null}
              <ul className="m-0 grid list-none gap-0.5 p-0">
                {itens.map((it) => {
                  const n = it.contador ? contadores[it.contador] : 0;
                  const marcado = ativa === it.rota;
                  return (
                    <li key={it.rota}>
                      <a
                        href={`#/${it.rota}`}
                        onClick={aoEscolher}
                        aria-current={marcado ? 'page' : undefined}
                        className={cn(
                          'relative flex h-9 items-center gap-3 rounded-lg px-3 text-sm no-underline transition-colors hover:no-underline [&_svg]:size-[17px] [&_svg]:shrink-0',
                          marcado ? 'bg-superficie2 font-medium text-texto' : 'text-texto2 hover:bg-superficie2/60 hover:text-texto',
                        )}
                      >
                        {marcado ? <span className="absolute top-2 bottom-2 left-0 w-[3px] rounded-full bg-acento" aria-hidden /> : null}
                        <span className={marcado ? 'text-texto' : 'text-mudo'}>{it.icone}</span>
                        <span className="min-w-0 flex-1 truncate">{it.texto}</span>
                        {n > 0 ? (
                          <span className="num min-w-6 rounded-full bg-acento px-1.5 text-center text-[11px] leading-5 font-semibold text-sobre-acento" aria-label={`${n} pendentes`}>
                            {n > 99 ? '99+' : n}
                          </span>
                        ) : null}
                      </a>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>
      <div className="border-t border-borda p-3">
        <div className="flex items-center gap-3 px-2 py-2">
          <Avatar nome={eu.nome || eu.email || 'Admin'} foto={eu.foto} />
          <div className="min-w-0 leading-tight">
            <b className="block truncate text-sm font-medium text-texto">{eu.nome || 'Administrador'}</b>
            <span className="block truncate text-xs text-mudo">{eu.email || (teste ? 'Token de teste' : '')}</span>
          </div>
        </div>
        <div className="mt-1 grid grid-cols-2 gap-2">
          <a
            href={SITE}
            className="col-span-2 inline-flex h-8 items-center justify-center gap-2 rounded-lg border border-borda text-[13px] text-texto2 no-underline hover:bg-superficie2 hover:text-texto hover:no-underline"
          >
            <ArrowLeft className="size-4" />
            Voltar ao site
          </a>
          <button
            type="button"
            onClick={trocarTema}
            className="inline-flex h-8 cursor-pointer items-center justify-center gap-2 rounded-lg border border-borda text-[13px] text-texto2 hover:bg-superficie2 hover:text-texto"
          >
            {tema === 'escuro' ? <Sun className="size-4" /> : <Moon className="size-4" />}
            {tema === 'escuro' ? 'Tema claro' : 'Tema escuro'}
          </button>
          <button
            type="button"
            onClick={aoSair}
            className="inline-flex h-8 cursor-pointer items-center justify-center gap-2 rounded-lg border border-borda text-[13px] text-texto2 hover:bg-superficie2 hover:text-texto"
          >
            <LogOut className="size-4" />
            Sair
          </button>
        </div>
      </div>
    </div>
  );
}

export function Casca({ children, aoSair }: { children: React.ReactNode; aoSair: () => void }) {
  const [menu, setMenu] = React.useState(false);
  const { visita } = useRoteador();
  React.useEffect(() => setMenu(false), [visita]);
  return (
    <div className="min-h-dvh">
      <aside className="fixed inset-y-0 left-0 z-20 hidden w-[264px] border-r border-borda bg-superficie/50 lg:block">
        <Lateral aoSair={aoSair} />
      </aside>
      <Dialog.Root open={menu} onOpenChange={setMenu}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-sobreposicao lg:hidden" />
          <Dialog.Content
            className="fixed inset-y-0 left-0 z-50 w-[280px] max-w-[86vw] border-r border-borda bg-superficie shadow-flutuante outline-none data-[state=open]:animate-[entrar_160ms_ease-out] lg:hidden"
            aria-describedby={undefined}
          >
            <Dialog.Title className="sr-only">Menu do painel</Dialog.Title>
            <Dialog.Close className="absolute top-5 right-3 inline-flex size-8 cursor-pointer items-center justify-center rounded-lg text-mudo hover:bg-superficie2" aria-label="Fechar o menu">
              <X className="size-4" />
            </Dialog.Close>
            <Lateral aoEscolher={() => setMenu(false)} aoSair={aoSair} />
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      <div className="lg:pl-[264px]">
        <div className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-borda bg-fundo/90 px-4 backdrop-blur lg:hidden">
          <button
            type="button"
            aria-label="Abrir o menu"
            onClick={() => setMenu(true)}
            className="inline-flex size-9 cursor-pointer items-center justify-center rounded-lg border border-borda text-texto2 hover:bg-superficie2"
          >
            <Menu className="size-[18px]" />
          </button>
          <img src="./icone.svg" alt="" className="size-7 rounded-md" />
          <b className="min-w-0 truncate text-[15px] font-semibold">Painel admin</b>
          <a
            href={SITE}
            aria-label="Voltar ao site"
            className="ml-auto inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-borda px-3 text-[13px] text-texto2 no-underline hover:bg-superficie2 hover:text-texto hover:no-underline"
          >
            <ArrowLeft className="size-4" />
            <span className="max-[359px]:hidden">Voltar ao site</span>
            <span className="min-[360px]:hidden">Site</span>
          </a>
        </div>
        <main className="mx-auto w-full max-w-[1240px] min-w-0 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</main>
      </div>
    </div>
  );
}
