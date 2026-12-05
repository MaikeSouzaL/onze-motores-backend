/** Casca do painel: entrada, menu, rotas (#/rota/param?x=y) e aviso de mudanças não salvas. */

import { iniciarAuth, vigiarSessao, entrarComGoogle, entrarComTokenDeTeste, obterToken, sair, erroDeLogin } from './auth.js';
import { configurarApi, lerEu, listarPedidos, listarExclusoes, listarAcessos } from './api.js';
import { h, icone, avatar, renderizar, avisar, confirmar, aviso, botao, falhaAoCarregar, esqueleto } from './ui.js';
import { mensagemDeErro, situacaoDoPedido } from './util.js';

const TELAS = {
  '': () => import('./telas/visao.js'),
  receita: () => import('./telas/receita.js'),
  usuarios: () => import('./telas/usuarios.js'),
  usuario: () => import('./telas/usuario.js'),
  pedidos: () => import('./telas/pedidos.js'),
  pedido: () => import('./telas/pedido.js'),
  exclusoes: () => import('./telas/exclusoes.js'),
  motores: () => import('./telas/motores.js'),
  motor: () => import('./telas/motor.js'),
  planos: () => import('./telas/planos.js'),
  funcoes: () => import('./telas/funcoes.js'),
  sistema: () => import('./telas/sistema.js'),
  acessos: () => import('./telas/acessos.js'),
};

/** Telas só do dono do painel (o servidor também confere). */
const SO_DONO = new Set(['acessos']);

/** Tela de detalhe acende o item da lista dela no menu. */
const MENU_DE = { usuario: 'usuarios', pedido: 'pedidos', motor: 'motores' };

const NAV = [
  {
    grupo: null,
    itens: [
      { rota: '', texto: 'Visão geral', ic: 'visao' },
      { rota: 'receita', texto: 'Receita', ic: 'receita' },
    ],
  },
  {
    grupo: 'Pessoas',
    itens: [
      { rota: 'usuarios', texto: 'Usuários', ic: 'usuarios' },
      { rota: 'pedidos', texto: 'Pedidos de ficha', ic: 'pedidos', contador: 'pedidos' },
      { rota: 'exclusoes', texto: 'Pedidos de exclusão', ic: 'exclusao', contador: 'exclusoes' },
    ],
  },
  { grupo: 'Conteúdo', itens: [{ rota: 'motores', texto: 'Motores', ic: 'motor' }] },
  {
    grupo: 'Configurar o app',
    itens: [
      { rota: 'planos', texto: 'Planos e limites', ic: 'planos' },
      { rota: 'funcoes', texto: 'Funções do plano pago', ic: 'funcoes' },
      { rota: 'sistema', texto: 'Sistema', ic: 'sistema' },
    ],
  },
  { grupo: 'Painel', itens: [{ rota: 'acessos', texto: 'Acessos', ic: 'escudo', contador: 'acessos' }] },
];

const raiz = document.getElementById('raiz');
const estado = {
  modos: { google: false, tokenDeTeste: false },
  eu: null,
  contadores: { pedidos: 0, exclusoes: 0, acessos: 0 },
  tela: null,
  hash: location.hash,
  forcarSaida: false,
  menuAberto: false,
  sessao: null,
};

/* ---------- tema ---------- */

const CHAVE_TEMA = 'painel:tema';
const temaAtual = () => (document.documentElement.dataset.tema === 'claro' ? 'claro' : 'escuro');
function aplicarTema(t) {
  document.documentElement.dataset.tema = t;
  try {
    localStorage.setItem(CHAVE_TEMA, t);
  } catch {
    /* sem armazenamento */
  }
}
try {
  if (localStorage.getItem(CHAVE_TEMA) === 'claro') document.documentElement.dataset.tema = 'claro';
} catch {
  /* sem armazenamento */
}

/* ---------- rotas ---------- */

function lerRota() {
  const bruto = location.hash.replace(/^#\/?/, '');
  const [caminho, busca = ''] = bruto.split('?');
  const [rota = '', ...resto] = caminho.split('/').map((p) => decodeURIComponent(p));
  const existe = !!TELAS[rota] && (!SO_DONO.has(rota) || !!estado.eu?.dono);
  return { rota: existe ? rota : '', param: resto.join('/') || null, query: new URLSearchParams(busca), existe };
}

export function ir(caminho) {
  location.hash = `#/${caminho}`;
}

/* ---------- entrada ---------- */

function telaEntrada({ mensagem, erro } = {}) {
  let token = '';
  let entrando = false;
  const desenhar = () =>
    h(
      'div',
      { class: 'entrada' },
      h(
        'div',
        { class: 'entrada-cartao' },
        h('img', { src: 'icone.svg', alt: '' }),
        h('h1', null, 'Painel admin'),
        h('p', null, 'Entre com a sua conta Google. Só o dono do painel e quem ele liberou entram.'),
        mensagem ? aviso(mensagem, { tipo: 'alerta' }) : null,
        erro ? aviso(erro, { tipo: 'erro' }) : null,
        estado.modos.google
          ? botao(entrando ? 'Entrando…' : 'Entrar com a Google', {
              tipo: 'primario',
              ic: 'google',
              largo: true,
              carregando: entrando,
              onClick: async () => {
                entrando = true;
                erro = null;
                renderizar(raiz, desenhar);
                try {
                  await entrarComGoogle();
                } catch (e) {
                  erro = erroDeLogin(e);
                  entrando = false;
                  renderizar(raiz, desenhar);
                }
              },
            })
          : aviso('O login com a Google ainda não está ligado neste servidor (falta FIREBASE_WEB_API_KEY no .env).', { tipo: 'alerta' }),
        estado.modos.tokenDeTeste
          ? h(
              'details',
              null,
              h('summary', null, 'Teste local com token'),
              h(
                'div',
                { class: 'form', style: { marginTop: '12px' } },
                h('p', { class: 'pequeno mudo', style: { margin: 0 } }, 'Só neste computador e fora de produção. O token fica só nesta aba.'),
                h(
                  'div',
                  { class: 'campo' },
                  h('div', { class: 'campo-caixa' }, h('textarea', { rows: 3, 'aria-label': 'Token de teste', chave: 'token', onInput: (e) => (token = e.currentTarget.value), spellcheck: 'false' })),
                ),
                botao('Entrar com o token', {
                  tipo: 'secundario',
                  largo: true,
                  onClick: () => {
                    if (entrarComTokenDeTeste(token)) location.reload();
                  },
                }),
              ),
            )
          : null,
        h('div', { class: 'entrada-rodape' }, 'Outra conta vira um pedido de acesso para o dono aceitar. O servidor confere o acesso a cada ação.'),
      ),
    );
  renderizar(raiz, desenhar);
}

/** Sem acesso: pedido enviado ao dono, recusado, conta sem e-mail confirmado ou (sem lista) conta que não é admin. */
function telaNaoAdmin(usuario, codigo) {
  const conta = usuario?.email ? `A conta ${usuario.email}` : 'Esta conta';
  const [titulo, texto] =
    codigo === 'PAINEL_AGUARDANDO'
      ? ['Pedido de acesso enviado', `${conta} ainda não tem acesso ao painel. O dono já recebeu o seu pedido; quando ele aceitar, é só entrar de novo.`]
      : codigo === 'PAINEL_RECUSADO'
        ? ['Acesso não liberado', `${conta} não tem acesso ao painel. Fale com o dono do Onze Motores.`]
        : codigo === 'PAINEL_EMAIL_NAO_CONFIRMADO'
          ? ['Entre com a conta Google', `${conta} não tem o e-mail confirmado. Entre com uma conta Google.`]
          : ['Acesso só para administradores', `${conta} não é de administrador do Onze Motores.`];
  renderizar(raiz, () =>
    h(
      'div',
      { class: 'entrada' },
      h(
        'div',
        { class: 'entrada-cartao' },
        h('img', { src: 'icone.svg', alt: '' }),
        h('h1', null, titulo),
        h('p', null, texto),
        codigo === 'PAINEL_AGUARDANDO' ? botao('Já fui aceito, entrar de novo', { tipo: 'secundario', largo: true, onClick: () => verificarAdmin(usuario) }) : null,
        botao('Sair e entrar com outra conta', {
          tipo: 'primario',
          largo: true,
          onClick: async () => {
            await sair();
            telaEntrada();
          },
        }),
      ),
    ),
  );
}

function telaCarregando() {
  renderizar(raiz, () => h('div', { class: 'carregando-tela' }, h('div', { class: 'giro', role: 'progressbar', 'aria-label': 'Carregando' })));
}

/* ---------- casca ---------- */

let casca = null;
let conteudo = null;
let lateral = null;

function desenharLateral() {
  const { rota } = lerRota();
  const ativa = MENU_DE[rota] ?? rota;
  const eu = estado.eu ?? {};
  return [
    h('div', { class: 'marca' }, h('img', { src: 'icone.svg', alt: '' }), h('div', null, h('b', null, 'Onze Motores'), h('span', null, 'Painel admin'))),
    h(
      'nav',
      { class: 'nav', 'aria-label': 'Menu do painel' },
      NAV.map((g) => {
        const itens = g.itens.filter((i) => !SO_DONO.has(i.rota) || eu.dono);
        if (!itens.length) return null;
        return [
          g.grupo ? h('div', { class: 'nav-grupo' }, g.grupo) : null,
          itens.map((i) => {
            const n = i.contador ? estado.contadores[i.contador] : 0;
            return h(
              'a',
              { href: `#/${i.rota}`, class: ativa === i.rota ? 'ativo' : null, 'aria-current': ativa === i.rota ? 'page' : undefined, onClick: () => fecharMenu() },
              icone(i.ic),
              h('span', null, i.texto),
              n > 0 ? h('span', { class: 'contador', 'aria-label': `${n} pendentes` }, n > 99 ? '99+' : String(n)) : null,
            );
          }),
        ];
      }),
    ),
    h(
      'div',
      { class: 'lateral-pe' },
      h(
        'div',
        { class: 'quem' },
        avatar(eu.nome || eu.email || 'Admin', eu.foto),
        h('div', null, h('b', null, eu.nome || 'Administrador'), h('span', null, eu.email || (estado.sessao?.teste ? 'Token de teste' : ''))),
      ),
      h(
        'div',
        { class: 'lateral-acoes' },
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-secundario btn-pequeno',
            style: { flex: 1 },
            onClick: () => {
              aplicarTema(temaAtual() === 'escuro' ? 'claro' : 'escuro');
              redesenharLateral();
            },
          },
          icone(temaAtual() === 'escuro' ? 'sol' : 'lua'),
          temaAtual() === 'escuro' ? 'Tema claro' : 'Tema escuro',
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-secundario btn-pequeno',
            style: { flex: 1 },
            onClick: async () => {
              if (
                estado.tela?.temMudancas?.() &&
                !(await confirmar({ titulo: 'Sair sem salvar?', texto: 'As mudanças desta tela ainda não foram salvas e serão perdidas.', ok: 'Sair', perigo: true }))
              )
                return;
              estado.tela = null;
              await sair();
              estado.eu = null;
              casca = null;
              telaEntrada();
            },
          },
          icone('sair'),
          'Sair',
        ),
      ),
    ),
  ];
}

function redesenharLateral() {
  if (lateral) renderizar(lateral, desenharLateral);
}

function fecharMenu() {
  estado.menuAberto = false;
  casca?.classList.remove('menu-aberto');
}

function montarCasca() {
  lateral = h('aside', { class: 'lateral' });
  conteudo = h('div', { class: 'conteudo' });
  casca = h(
    'div',
    {
      class: 'casca',
      onClick: (e) => {
        if (estado.menuAberto && e.target === casca) fecharMenu();
      },
    },
    lateral,
    h(
      'main',
      { class: 'principal' },
      h(
        'div',
        { class: 'topo-celular' },
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-icone',
            'aria-label': 'Abrir o menu',
            onClick: () => {
              estado.menuAberto = true;
              casca.classList.add('menu-aberto');
            },
          },
          icone('menu'),
        ),
        h('img', { src: 'icone.svg', alt: '' }),
        h('b', null, 'Painel admin'),
      ),
      conteudo,
    ),
  );
  raiz.replaceChildren(casca);
  redesenharLateral();
}

/** As telas avisam os números do menu (pedidos e exclusões pendentes). */
function definirContadores(parcial) {
  estado.contadores = { ...estado.contadores, ...parcial };
  redesenharLateral();
}

async function carregarContadores() {
  const [pedidos, exclusoes, acessos] = await Promise.all([listarPedidos().catch(() => null), listarExclusoes().catch(() => null), estado.eu?.dono ? listarAcessos().catch(() => null) : null]);
  const novo = {};
  if (acessos) novo.acessos = acessos.lista.filter((p) => p.estado === 'pendente').length;
  if (pedidos) novo.pedidos = pedidos.filter((p) => situacaoDoPedido(p.status) === 'aguardando').length;
  if (exclusoes) novo.exclusoes = exclusoes.filter((p) => p.status === 'pendente').length;
  definirContadores(novo);
}

let seqAbrir = 0;

async function abrirTela() {
  if (!casca) return;
  const meu = ++seqAbrir;
  const { rota, param, query, existe } = lerRota();
  if (!existe && location.hash && location.hash !== '#/' && location.hash !== '#') {
    history.replaceState(null, '', '#/');
  }
  estado.hash = location.hash;
  estado.tela?.sair?.();
  estado.tela = null;
  redesenharLateral();
  fecharMenu();
  conteudo.replaceChildren(esqueleto(6));
  window.scrollTo({ top: 0 });
  try {
    const modulo = await TELAS[rota]();
    if (meu !== seqAbrir) return;
    const alvo = h('div');
    conteudo.replaceChildren(alvo);
    const ctx = { param, query, ir, eu: estado.eu, contadores: definirContadores, redesenharMenu: redesenharLateral };
    estado.tela = (await modulo.default(alvo, ctx)) ?? {};
    if (meu !== seqAbrir) estado.tela?.sair?.();
  } catch (e) {
    if (meu !== seqAbrir) return;
    console.error(e);
    conteudo.replaceChildren(falhaAoCarregar(mensagemDeErro(e, 'Não foi possível abrir esta tela.'), abrirTela));
  }
}

window.addEventListener('hashchange', async () => {
  const novo = location.hash;
  if (estado.forcarSaida) {
    estado.forcarSaida = false;
    abrirTela();
    return;
  }
  if (estado.tela?.temMudancas?.()) {
    history.replaceState(null, '', estado.hash);
    const ok = await confirmar({
      titulo: 'Sair sem salvar?',
      texto: 'As mudanças desta tela ainda não foram salvas e serão perdidas.',
      ok: 'Sair sem salvar',
      cancelar: 'Continuar editando',
      perigo: true,
    });
    if (!ok) return;
    estado.forcarSaida = true;
    location.hash = novo;
    return;
  }
  abrirTela();
});

window.addEventListener('beforeunload', (e) => {
  if (estado.tela?.temMudancas?.()) {
    e.preventDefault();
    e.returnValue = '';
  }
});

/* ---------- início ---------- */

async function verificarAdmin(sessao) {
  estado.sessao = sessao;
  telaCarregando();
  try {
    estado.eu = await lerEu();
  } catch (e) {
    if (e.status === 403) {
      telaNaoAdmin(sessao, e.codigo);
      return;
    }
    if (e.status === 401) {
      await sair();
      telaEntrada({ erro: sessao?.teste ? 'O token de teste não vale neste servidor.' : 'Não foi possível confirmar a sua conta. Entre de novo.' });
      return;
    }
    renderizar(raiz, () =>
      h(
        'div',
        { class: 'entrada' },
        h(
          'div',
          { class: 'entrada-cartao' },
          falhaAoCarregar(mensagemDeErro(e, 'Não foi possível falar com o servidor.'), () => verificarAdmin(sessao)),
        ),
      ),
    );
    return;
  }
  montarCasca();
  abrirTela();
  carregarContadores();
}

let sessaoVista = false;

async function iniciar() {
  estado.modos = await iniciarAuth();
  configurarApi({
    token: obterToken,
    sessaoInvalida: () => {
      if (!casca) return;
      estado.tela = null;
      casca = null;
      sair().finally(() => telaEntrada({ mensagem: 'A sua sessão terminou. Entre de novo.' }));
    },
  });
  vigiarSessao((sessao) => {
    if (sessao) {
      sessaoVista = true;
      verificarAdmin(sessao);
    } else {
      estado.eu = null;
      casca = null;
      estado.tela = null;
      telaEntrada(sessaoVista ? { mensagem: 'Você saiu do painel.' } : {});
    }
  });
}

iniciar().catch((e) => {
  console.error(e);
  renderizar(raiz, () => h('div', { class: 'entrada' }, h('div', { class: 'entrada-cartao' }, aviso('Não foi possível abrir o painel. Recarregue a página.', { tipo: 'erro' }))));
});

export { avisar };
