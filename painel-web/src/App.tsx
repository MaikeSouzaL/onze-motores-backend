/** Entrada (Google ou token de teste), conferência do acesso no servidor e as telas do painel. */
import * as React from 'react';
import { Toaster } from 'sonner';
import { ArrowLeft, LogIn } from 'lucide-react';
import { iniciarAuth, vigiarSessao, entrarComGoogle, entrarComTokenDeTeste, obterToken, sair, erroDeLogin, type Sessao } from './lib/auth';
import { configurarApi, lerEu, listarPedidos, listarExclusoes, listarAcessos, type ErroApi } from './lib/api';
import { mensagemDeErro, situacaoDoPedido } from './lib/util';
import { Botao } from './components/ui/botao';
import { Aviso, Esqueleto, FalhaAoCarregar, Giro } from './components/ui/diversos';
import { Dialogos, confirmar } from './components/dialogos';
import { BarraDoSite, SITE } from './components/site';
import { Casca } from './casca';
import { ContextoPainel, type Contadores, type Eu } from './contexto';
import { Roteador, TEXTO_SAIR, useRoteador } from './roteador';
import { temaAtual } from './tema';

const TELAS: Record<string, React.LazyExoticComponent<React.ComponentType>> = {
  '': React.lazy(() => import('./telas/Visao')),
  receita: React.lazy(() => import('./telas/Receita')),
  usuarios: React.lazy(() => import('./telas/Usuarios')),
  usuario: React.lazy(() => import('./telas/Usuario')),
  pedidos: React.lazy(() => import('./telas/Pedidos')),
  pedido: React.lazy(() => import('./telas/Pedido')),
  exclusoes: React.lazy(() => import('./telas/Exclusoes')),
  motores: React.lazy(() => import('./telas/Motores')),
  motor: React.lazy(() => import('./telas/Motor')),
  ficha: React.lazy(() => import('./telas/FichaAcervo')),
  'cadastro-video': React.lazy(() => import('./telas/CadastroVideo')),
  'cadastro-pdf': React.lazy(() => import('./telas/CadastroPdf')),
  planos: React.lazy(() => import('./telas/Planos')),
  funcoes: React.lazy(() => import('./telas/Funcoes')),
  sistema: React.lazy(() => import('./telas/Sistema')),
  'ia-motores': React.lazy(() => import('./telas/ModeloMotores')),
  garimpo: React.lazy(() => import('./telas/Garimpo')),
  'dados-sem-campo': React.lazy(() => import('./telas/DadosSemCampo')),
  acessos: React.lazy(() => import('./telas/Acessos')),
};
/** Telas só do dono do painel (o servidor também confere). */
const SO_DONO = new Set(['acessos']);

type Modos = { google: boolean; tokenDeTeste: boolean };
type Fase =
  // comBarra: a conferência começou numa tela de fora (entrada, sem acesso), e a barra do site fica no lugar.
  | { tipo: 'carregando'; comBarra?: boolean }
  | { tipo: 'entrada'; mensagem?: string; erro?: string | null }
  | { tipo: 'sem-acesso'; sessao: Sessao; codigo: string }
  | { tipo: 'falha'; sessao: Sessao; erro: string }
  | { tipo: 'dentro'; sessao: Sessao; eu: Eu }
  | { tipo: 'quebrado' };

/** Telas de fora do painel: a barra do site no topo (com o caminho de volta) e o cartão no meio. */
function TelaCheia({ children }: { children?: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col overflow-x-clip bg-fundo">
      <BarraDoSite />
      <main className="flex flex-1 items-center justify-center px-4 py-8">
        {children ? (
          <div className="relative w-full max-w-[420px]">
            <div className="pointer-events-none absolute -inset-x-16 -top-24 h-64 rounded-full bg-acento/10 blur-3xl" aria-hidden />
            <div className="relative animate-subir rounded-2xl border border-borda bg-superficie p-7 shadow-flutuante max-[420px]:p-5">{children}</div>
          </div>
        ) : (
          <Giro className="size-7 border-[3px]" />
        )}
      </main>
    </div>
  );
}

function Logo({ titulo, texto }: { titulo: string; texto: React.ReactNode }) {
  return (
    <div className="mb-5">
      <img src="./icone.svg" alt="" className="mb-4 size-12 rounded-xl" />
      <h1 className="m-0 text-[22px] leading-tight font-semibold tracking-[-0.01em]">{titulo}</h1>
      <p className="m-0 mt-2 text-sm leading-6 text-texto2">{texto}</p>
    </div>
  );
}

function Entrada({ modos, mensagem, erro: erroInicial }: { modos: Modos; mensagem?: string; erro?: string | null }) {
  const [entrando, setEntrando] = React.useState(false);
  const [erro, setErro] = React.useState<string | null>(erroInicial ?? null);
  const [token, setToken] = React.useState('');
  return (
    <TelaCheia>
      <Logo titulo="Painel admin" texto="Área da administração da Onze Motores. Entre com a sua conta Google." />
      <div className="grid gap-3">
        {mensagem ? <Aviso tipo="alerta">{mensagem}</Aviso> : null}
        {erro ? <Aviso tipo="erro">{erro}</Aviso> : null}
        {modos.google ? (
          <Botao
            tipo="primario"
            tamanho="grande"
            largo
            carregando={entrando}
            icone={<LogIn />}
            onClick={async () => {
              setEntrando(true);
              setErro(null);
              try {
                await entrarComGoogle();
              } catch (e) {
                setErro(erroDeLogin(e));
                setEntrando(false);
              }
            }}
          >
            {entrando ? 'Entrando…' : 'Entrar com a Google'}
          </Botao>
        ) : (
          <Aviso tipo="alerta">O login com a Google ainda não está ligado neste servidor (falta FIREBASE_WEB_API_KEY no .env).</Aviso>
        )}
        {modos.tokenDeTeste ? (
          <details className="rounded-xl border border-borda px-4 py-3 text-sm">
            <summary className="cursor-pointer text-texto2">Teste local com token</summary>
            <div className="mt-3 grid gap-3">
              <p className="m-0 text-[13px] text-mudo">Só neste computador e fora de produção. O token fica só nesta aba.</p>
              <textarea
                rows={3}
                aria-label="Token de teste"
                spellCheck={false}
                value={token}
                onChange={(e) => setToken(e.currentTarget.value)}
                className="w-full resize-y rounded-lg border border-borda bg-campo px-3 py-2 font-mono text-xs text-texto outline-none focus:border-acento"
              />
              <Botao
                largo
                onClick={() => {
                  if (entrarComTokenDeTeste(token)) location.reload();
                }}
              >
                Entrar com o token
              </Botao>
            </div>
          </details>
        ) : null}
      </div>
      <p className="m-0 mt-6 border-t border-borda pt-4 text-[13px] leading-5 text-mudo">Só a administração entra. O acesso é conferido a cada ação.</p>
    </TelaCheia>
  );
}

function SemAcesso({ sessao, codigo, aoTentar, aoSair }: { sessao: Sessao; codigo: string; aoTentar: () => void; aoSair: () => void }) {
  const conta = sessao?.email ? `A conta ${sessao.email}` : 'Esta conta';
  const [titulo, texto] =
    codigo === 'PAINEL_AGUARDANDO'
      ? ['Pedido de acesso enviado', `${conta} ainda não tem acesso ao painel. Nós já recebemos o seu pedido; quando ele for aceito, é só entrar de novo.`]
      : codigo === 'PAINEL_RECUSADO'
        ? ['Acesso não liberado', `${conta} não tem acesso ao painel. Fale com a equipe do Onze Motores.`]
        : codigo === 'PAINEL_EMAIL_NAO_CONFIRMADO'
          ? ['Entre com a conta Google', `${conta} não tem o e-mail confirmado. Entre com uma conta Google.`]
          : ['Este painel é só da administração', `${conta} não tem acesso. Este painel é só para a administração da Onze Motores.`];
  return (
    <TelaCheia>
      <Logo titulo={titulo} texto={texto} />
      <div className="grid gap-2">
        <Botao tipo="primario" largo href={SITE} icone={<ArrowLeft />}>
          Voltar ao site
        </Botao>
        {codigo === 'PAINEL_AGUARDANDO' ? (
          <Botao largo onClick={aoTentar}>
            Já fui aceito, entrar de novo
          </Botao>
        ) : null}
        <Botao largo onClick={aoSair}>
          Entrar com outra conta
        </Botao>
      </div>
    </TelaCheia>
  );
}

function Telas() {
  const { rota, visita, ir } = useRoteador();
  const { eu } = React.useContext(ContextoPainel);
  const existe = !!TELAS[rota.rota] && (!SO_DONO.has(rota.rota) || !!eu.dono);
  React.useEffect(() => {
    if (!existe && location.hash && location.hash !== '#/' && location.hash !== '#') ir('');
  }, [existe, ir]);
  const Tela = TELAS[existe ? rota.rota : ''];
  return (
    <ErroDeTela key={visita}>
      <React.Suspense fallback={<Esqueleto linhas={6} />}>
        <Tela key={visita} />
      </React.Suspense>
    </ErroDeTela>
  );
}

class ErroDeTela extends React.Component<{ children: React.ReactNode }, { erro: Error | null }> {
  state = { erro: null as Error | null };
  static getDerivedStateFromError(erro: Error) {
    return { erro };
  }
  componentDidCatch(e: Error) {
    console.error(e);
  }
  render() {
    if (this.state.erro)
      return (
        <FalhaAoCarregar
          mensagem={/Failed to fetch dynamically|Importing a module/i.test(this.state.erro.message) ? 'O painel foi atualizado. Recarregue a página.' : 'Não foi possível abrir esta tela.'}
          tentar={() => location.reload()}
        />
      );
    return this.props.children;
  }
}

function Dentro({ sessao, eu, aoSair }: { sessao: Sessao; eu: Eu; aoSair: () => void }) {
  const [contadores, setContadores] = React.useState<Contadores>({ pedidos: 0, exclusoes: 0, acessos: 0 });
  const definirContadores = React.useCallback((p: Partial<Contadores>) => setContadores((c) => ({ ...c, ...p })), []);
  React.useEffect(() => {
    let vivo = true;
    Promise.all([listarPedidos().catch(() => null), listarExclusoes().catch(() => null), eu.dono ? listarAcessos().catch(() => null) : null]).then(([pedidos, exclusoes, acessos]) => {
      if (!vivo) return;
      const novo: Partial<Contadores> = {};
      if (acessos) novo.acessos = acessos.lista.filter((p: { estado: string }) => p.estado === 'pendente').length;
      if (pedidos) novo.pedidos = pedidos.filter((p: { status: string }) => situacaoDoPedido(p.status) === 'aguardando').length;
      if (exclusoes) novo.exclusoes = exclusoes.filter((p: { status: string }) => p.status === 'pendente').length;
      definirContadores(novo);
    });
    return () => {
      vivo = false;
    };
  }, [eu.dono, definirContadores]);
  const valor = React.useMemo(() => ({ eu, contadores, definirContadores, teste: !!sessao.teste }), [eu, contadores, definirContadores, sessao.teste]);
  return (
    <ContextoPainel.Provider value={valor}>
      <SairComConfirmacao aoSair={aoSair}>{(sairSeguro) => <Casca aoSair={sairSeguro}>{<Telas />}</Casca>}</SairComConfirmacao>
    </ContextoPainel.Provider>
  );
}

function SairComConfirmacao({ aoSair, children }: { aoSair: () => void; children: (sair: () => void) => React.ReactNode }) {
  const { temMudancas, registrarSujo } = useRoteador();
  const sairSeguro = async () => {
    if (temMudancas() && !(await confirmar({ ...TEXTO_SAIR, ok: 'Sair' }))) return;
    registrarSujo(null);
    aoSair();
  };
  return <>{children(sairSeguro)}</>;
}

export default function App() {
  const [modos, setModos] = React.useState<Modos>({ google: false, tokenDeTeste: false });
  const [fase, setFase] = React.useState<Fase>({ tipo: 'carregando' });
  const vista = React.useRef(false);
  const dentro = React.useRef(false);

  const verificar = React.useCallback(async (sessao: Sessao) => {
    setFase((f) => ({ tipo: 'carregando', comBarra: f.tipo === 'entrada' || f.tipo === 'sem-acesso' || f.tipo === 'falha' || (f.tipo === 'carregando' && !!f.comBarra) }));
    try {
      const eu = await lerEu();
      dentro.current = true;
      setFase({ tipo: 'dentro', sessao, eu: { ...(eu ?? {}), foto: eu?.foto ?? sessao.foto ?? null } });
    } catch (e) {
      const x = e as ErroApi;
      if (x.status === 403) return setFase({ tipo: 'sem-acesso', sessao, codigo: x.codigo });
      if (x.status === 401) {
        await sair();
        return setFase({ tipo: 'entrada', erro: sessao?.teste ? 'O token de teste não vale neste servidor.' : 'Não foi possível confirmar a sua conta. Entre de novo.' });
      }
      setFase({ tipo: 'falha', sessao, erro: mensagemDeErro(e, 'Não foi possível falar com o servidor.') });
    }
  }, []);

  React.useEffect(() => {
    let vivo = true;
    (async () => {
      const m = await iniciarAuth();
      if (!vivo) return;
      setModos(m);
      configurarApi({
        token: obterToken,
        sessaoInvalida: () => {
          if (!dentro.current) return;
          dentro.current = false;
          sair().finally(() => setFase({ tipo: 'entrada', mensagem: 'A sua sessão terminou. Entre de novo.' }));
        },
      });
      vigiarSessao((sessao) => {
        if (sessao) {
          vista.current = true;
          verificar(sessao);
        } else {
          dentro.current = false;
          setFase({ tipo: 'entrada', mensagem: vista.current ? 'Você saiu do painel.' : undefined });
        }
      });
    })().catch((e) => {
      console.error(e);
      setFase({ tipo: 'quebrado' });
    });
    return () => {
      vivo = false;
    };
  }, [verificar]);

  const sairDoPainel = React.useCallback(async () => {
    dentro.current = false;
    await sair();
    setFase({ tipo: 'entrada' });
  }, []);

  let conteudo: React.ReactNode;
  switch (fase.tipo) {
    case 'carregando':
      conteudo = fase.comBarra ? (
        <TelaCheia />
      ) : (
        <div className="flex min-h-dvh items-center justify-center">
          <Giro className="size-7 border-[3px]" />
        </div>
      );
      break;
    case 'entrada':
      conteudo = <Entrada modos={modos} mensagem={fase.mensagem} erro={fase.erro} />;
      break;
    case 'sem-acesso':
      conteudo = <SemAcesso sessao={fase.sessao} codigo={fase.codigo} aoTentar={() => verificar(fase.sessao)} aoSair={sairDoPainel} />;
      break;
    case 'falha':
      conteudo = (
        <TelaCheia>
          <FalhaAoCarregar mensagem={fase.erro} tentar={() => verificar(fase.sessao)} />
        </TelaCheia>
      );
      break;
    case 'quebrado':
      conteudo = (
        <TelaCheia>
          <Aviso tipo="erro">Não foi possível abrir o painel. Recarregue a página.</Aviso>
        </TelaCheia>
      );
      break;
    case 'dentro':
      conteudo = (
        <Roteador>
          <Dentro sessao={fase.sessao} eu={fase.eu} aoSair={sairDoPainel} />
        </Roteador>
      );
      break;
  }
  return (
    <>
      {conteudo}
      <Dialogos />
      <TemaDoAviso />
    </>
  );
}

/** Os avisos do canto seguem o tema do painel. */
function TemaDoAviso() {
  const [tema, setTema] = React.useState(temaAtual());
  React.useEffect(() => {
    const f = (e: Event) => setTema((e as CustomEvent).detail);
    window.addEventListener('painel:tema', f);
    return () => window.removeEventListener('painel:tema', f);
  }, []);
  return (
    <Toaster
      theme={tema === 'claro' ? 'light' : 'dark'}
      position="bottom-right"
      // Com a barra de salvar na tela, o aviso sobe acima dela (a barra põe a própria altura em --avisos-baixo).
      offset={{ bottom: 'var(--avisos-baixo, 24px)' }}
      mobileOffset={{ bottom: 'var(--avisos-baixo, 16px)' }}
      closeButton
      toastOptions={{ classNames: { toast: '!bg-superficie !border-borda !text-texto !shadow-flutuante !rounded-xl', description: '!text-texto2', error: '!border-erro/50' } }}
    />
  );
}
