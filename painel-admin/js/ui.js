/** Peças de interface do painel, sem framework: h() monta o DOM; renderizar() redesenha mantendo o foco. */

import { iniciais, numero, dataCurta } from './util.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const TAGS_SVG = new Set(['svg', 'path', 'circle', 'rect', 'line', 'polyline', 'polygon', 'g', 'text', 'title', 'defs', 'linearGradient', 'stop']);
const PROPRIEDADES = new Set(['value', 'checked', 'disabled', 'selected', 'indeterminate', 'readOnly', 'multiple']);

function anexar(pai, filho) {
  if (filho === null || filho === undefined || filho === false || filho === true) return;
  if (Array.isArray(filho)) {
    for (const f of filho) anexar(pai, f);
    return;
  }
  pai.append(filho instanceof Node ? filho : document.createTextNode(String(filho)));
}

/** h('div', { class: 'x', onClick: fn, chave: 'campo-1' }, 'texto', outroNo) */
export function h(tag, props, ...filhos) {
  const svg = TAGS_SVG.has(tag);
  const el = svg ? document.createElementNS(SVG_NS, tag) : document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.setAttribute('class', Array.isArray(v) ? v.filter(Boolean).join(' ') : v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'chave') el.dataset.chave = v;
    else if (k === 'ref') v(el);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (!svg && PROPRIEDADES.has(k)) el[k] = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  anexar(el, filhos);
  return el;
}

/* ---------- ícones (traço, 24×24) ---------- */

const I = {
  visao: [
    ['rect', { x: 3, y: 3, width: 7, height: 9, rx: 1 }],
    ['rect', { x: 14, y: 3, width: 7, height: 5, rx: 1 }],
    ['rect', { x: 14, y: 12, width: 7, height: 9, rx: 1 }],
    ['rect', { x: 3, y: 16, width: 7, height: 5, rx: 1 }],
  ],
  receita: [
    ['polyline', { points: '22 7 13.5 15.5 8.5 10.5 2 17' }],
    ['polyline', { points: '16 7 22 7 22 13' }],
  ],
  usuarios: [
    ['path', { d: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2' }],
    ['circle', { cx: 9, cy: 7, r: 4 }],
    ['path', { d: 'M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75' }],
  ],
  pedidos: [
    ['path', { d: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z' }],
    ['polyline', { points: '14 2 14 8 20 8' }],
    ['path', { d: 'M16 13H8M16 17H8' }],
  ],
  exclusao: [
    ['path', { d: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2' }],
    ['circle', { cx: 9, cy: 7, r: 4 }],
    ['path', { d: 'm17 8 5 5M22 8l-5 5' }],
  ],
  motor: [
    ['rect', { x: 2, y: 7, width: 14, height: 11, rx: 2 }],
    ['path', { d: 'M16 11h3l3-1.5v5L19 13h-3M6 7V4h6v3M6 11v3M9 11v3M12 11v3' }],
  ],
  acervo: [['path', { d: 'M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20' }]],
  planos: [
    ['rect', { x: 2, y: 5, width: 20, height: 14, rx: 2 }],
    ['path', { d: 'M2 10h20M6 15h4' }],
  ],
  funcoes: [['path', { d: 'M21 4h-7M10 4H3M21 12h-9M8 12H3M21 20h-5M12 20H3M14 2v4M8 10v4M16 18v4' }]],
  sistema: [
    [
      'path',
      {
        d: 'M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z',
      },
    ],
    ['circle', { cx: 12, cy: 12, r: 3 }],
  ],
  sol: [
    ['circle', { cx: 12, cy: 12, r: 4 }],
    ['path', { d: 'M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41' }],
  ],
  lua: [['path', { d: 'M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z' }]],
  sair: [
    ['path', { d: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4' }],
    ['polyline', { points: '16 17 21 12 16 7' }],
    ['path', { d: 'M21 12H9' }],
  ],
  menu: [['path', { d: 'M4 6h16M4 12h16M4 18h16' }]],
  fechar: [['path', { d: 'M18 6 6 18M6 6l12 12' }]],
  busca: [
    ['circle', { cx: 11, cy: 11, r: 8 }],
    ['path', { d: 'm21 21-4.3-4.3' }],
  ],
  mais: [['path', { d: 'M12 5v14M5 12h14' }]],
  lixeira: [['path', { d: 'M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M10 11v6M14 11v6' }]],
  editar: [['path', { d: 'M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z' }]],
  voltar: [['path', { d: 'm12 19-7-7 7-7M19 12H5' }]],
  seta: [['path', { d: 'm9 18 6-6-6-6' }]],
  atualizar: [['path', { d: 'M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8M3 3v5h5M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16M16 16h5v5' }]],
  alerta: [['path', { d: 'm21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3ZM12 9v4M12 17h.01' }]],
  info: [
    ['circle', { cx: 12, cy: 12, r: 10 }],
    ['path', { d: 'M12 16v-4M12 8h.01' }],
  ],
  ok: [['path', { d: 'M20 6 9 17l-5-5' }]],
  erro: [
    ['circle', { cx: 12, cy: 12, r: 10 }],
    ['path', { d: 'M12 8v4M12 16h.01' }],
  ],
  externo: [['path', { d: 'M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6' }]],
  foto: [
    ['rect', { x: 3, y: 3, width: 18, height: 18, rx: 2 }],
    ['circle', { cx: 9, cy: 9, r: 2 }],
    ['path', { d: 'm21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21' }],
  ],
  enviar: [['path', { d: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12' }]],
  anuncio: [
    ['rect', { x: 2, y: 4, width: 20, height: 16, rx: 2 }],
    ['path', { d: 'm10 9 5 3-5 3z' }],
  ],
  premio: [
    ['rect', { x: 3, y: 8, width: 18, height: 4, rx: 1 }],
    ['path', { d: 'M12 8v13M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7M7.5 8a2.5 2.5 0 0 1 0-5C10 3 12 8 12 8s2-5 4.5-5a2.5 2.5 0 0 1 0 5' }],
  ],
  relogio: [
    ['circle', { cx: 12, cy: 12, r: 10 }],
    ['polyline', { points: '12 6 12 12 16 14' }],
  ],
  escudo: [['path', { d: 'M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z' }]],
  loja: [['path', { d: 'M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4ZM3 6h18M16 10a4 4 0 0 1-8 0' }]],
  ferramenta: [
    [
      'path',
      {
        d: 'M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z',
      },
    ],
  ],
  cadeado: [
    ['rect', { x: 3, y: 11, width: 18, height: 11, rx: 2 }],
    ['path', { d: 'M7 11V7a5 5 0 0 1 10 0v4' }],
  ],
  link: [['path', { d: 'M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71' }]],
  presente: [
    ['path', { d: 'M20 12v10H4V12M2 7h20v5H2zM12 22V7' }],
    ['path', { d: 'M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7zM12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z' }],
  ],
  google: [
    [
      'path',
      {
        d: 'M21.35 11.1H12v2.98h5.35c-.23 1.4-1.66 4.1-5.35 4.1a6.18 6.18 0 0 1 0-12.36c1.92 0 3.2.82 3.94 1.52l2.68-2.58C16.9 3.17 14.66 2 12 2a10 10 0 1 0 0 20c5.77 0 9.6-4.06 9.6-9.77 0-.66-.07-1.16-.25-1.13z',
      },
    ],
  ],
};

export function icone(nome, props) {
  const partes = I[nome] ?? I.info;
  return h('svg', { class: 'ic', viewBox: '0 0 24 24', 'aria-hidden': 'true', ...props }, ...partes.map(([t, a]) => h(t, a)));
}

/* ---------- redesenho ---------- */

/** Troca o conteúdo de `alvo` pelo que `desenhar()` devolve, mantendo o foco e o cursor do campo marcado com `chave`. */
export function renderizar(alvo, desenhar) {
  const ativo = document.activeElement;
  let chave = null;
  let selecao = null;
  if (ativo && alvo.contains(ativo) && ativo.dataset?.chave) {
    chave = ativo.dataset.chave;
    try {
      selecao = [ativo.selectionStart, ativo.selectionEnd];
    } catch {
      selecao = null;
    }
  }
  const novo = desenhar();
  alvo.replaceChildren(...(Array.isArray(novo) ? novo.flat(Infinity).filter((n) => n instanceof Node) : [novo]));
  if (chave) {
    const el = alvo.querySelector(`[data-chave="${CSS.escape(chave)}"]`);
    if (el) {
      el.focus({ preventScroll: true });
      if (selecao && selecao[0] !== null && typeof el.setSelectionRange === 'function') {
        try {
          el.setSelectionRange(selecao[0], selecao[1]);
        } catch {
          /* campo sem cursor (number, select) */
        }
      }
    }
  }
}

/**
 * Tela com estado: `const t = criarTela(alvo, estado, desenhar)`; `t.mudar({...})` mescla e redesenha.
 * `desenhar(estado, mudar)` devolve os nós.
 */
export function criarTela(alvo, estadoInicial, desenhar) {
  const t = {
    estado: estadoInicial,
    vivo: true,
    mudar(parcial) {
      if (!t.vivo) return;
      t.estado = { ...t.estado, ...(typeof parcial === 'function' ? parcial(t.estado) : parcial) };
      renderizar(alvo, () => desenhar(t.estado, t.mudar));
    },
    redesenhar() {
      if (t.vivo) renderizar(alvo, () => desenhar(t.estado, t.mudar));
    },
  };
  return t;
}

/* ---------- avisos flutuantes ---------- */

export function avisar(texto, { erro = false, tempo = 4200 } = {}) {
  const caixa = document.getElementById('avisos');
  if (!caixa) return;
  const t = h('div', { class: ['toast', erro && 'erro'], role: erro ? 'alert' : 'status' }, icone(erro ? 'erro' : 'ok'), h('span', null, texto));
  caixa.append(t);
  setTimeout(() => t.remove(), tempo);
}

/* ---------- diálogos ---------- */

/**
 * Abre um diálogo modal e resolve com o `valor` do botão escolhido (ou null ao fechar).
 * botoes: [{ texto, valor, tipo: 'primario'|'secundario'|'perigo'|'texto', desabilitado }]
 * `aoConfirmar(valor)`: se devolver false (ou uma promessa de false), o diálogo fica aberto.
 */
export function dialogo({ titulo, corpo, botoes = [{ texto: 'Fechar', valor: null, tipo: 'secundario' }], largo = false, gaveta = false, aoConfirmar }) {
  return new Promise((resolver) => {
    let fechado = false;
    const d = h('dialog', { class: [gaveta ? 'gaveta' : 'dialogo', largo && 'largo'], 'aria-label': titulo });
    const fechar = (valor) => {
      if (fechado) return;
      fechado = true;
      d.close();
      d.remove();
      resolver(valor);
    };
    const pe = h(
      'div',
      { class: 'dialogo-pe' },
      botoes.map((b) =>
        h(
          'button',
          {
            type: 'button',
            class: ['btn', `btn-${b.tipo ?? 'secundario'}`],
            disabled: b.desabilitado,
            onClick: async (ev) => {
              if (aoConfirmar && b.valor !== null && b.valor !== undefined) {
                const botao = ev.currentTarget;
                botao.disabled = true;
                try {
                  const ok = await aoConfirmar(b.valor, d);
                  if (ok === false) return;
                } finally {
                  botao.disabled = false;
                }
              }
              fechar(b.valor ?? null);
            },
          },
          b.texto,
        ),
      ),
    );
    d.append(
      h('div', { class: 'dialogo-cabeca' }, h('h2', null, titulo), h('button', { type: 'button', class: 'btn btn-icone', 'aria-label': 'Fechar', onClick: () => fechar(null) }, icone('fechar'))),
      h('div', { class: 'dialogo-corpo' }, typeof corpo === 'string' ? h('p', null, corpo) : typeof corpo === 'function' ? corpo(fechar) : corpo),
      pe,
    );
    d.addEventListener('cancel', (ev) => {
      ev.preventDefault();
      fechar(null);
    });
    d.addEventListener('click', (ev) => {
      if (ev.target === d) fechar(null);
    });
    document.body.append(d);
    d.showModal();
    const primeiro = d.querySelector('input, select, textarea') ?? pe.querySelector('.btn-primario, .btn-perigo-cheio') ?? pe.querySelector('button');
    primeiro?.focus();
  });
}

export async function confirmar({ titulo, texto, ok = 'Confirmar', cancelar = 'Cancelar', perigo = false }) {
  const r = await dialogo({
    titulo,
    corpo: texto,
    botoes: [
      { texto: cancelar, valor: null, tipo: 'secundario' },
      { texto: ok, valor: true, tipo: perigo ? 'perigo-cheio' : 'primario' },
    ],
  });
  return r === true;
}

export function verFoto(url, titulo = 'Foto') {
  return dialogo({
    titulo,
    largo: true,
    corpo: h('img', { class: 'foto-grande', src: url, alt: titulo }),
    botoes: [
      { texto: 'Abrir em outra aba', valor: 'abrir', tipo: 'texto' },
      { texto: 'Fechar', valor: null },
    ],
  }).then((v) => {
    if (v === 'abrir') window.open(url, '_blank', 'noopener');
  });
}

/* ---------- blocos ---------- */

export function cabecalho({ migalha, titulo, texto, acoes }) {
  return h(
    'header',
    { class: 'cabecalho' },
    h(
      'div',
      null,
      migalha
        ? h(
            'div',
            { class: 'migalha' },
            migalha.map((m, i) => [i > 0 ? icone('seta', { width: 14, height: 14 }) : null, m.href ? h('a', { href: m.href }, m.texto) : h('span', null, m.texto)]),
          )
        : null,
      h('h1', null, titulo),
      texto ? h('p', null, texto) : null,
    ),
    acoes ? h('div', { class: 'cabecalho-acoes' }, acoes) : null,
  );
}

export function secao(titulo, extra) {
  return h('div', { class: 'secao-titulo' }, h('h2', null, titulo), extra ? (typeof extra === 'string' ? h('span', null, extra) : extra) : null);
}

export function cartao({ titulo, sub, acoes, corpo, classe, chave }) {
  return h(
    'section',
    { class: ['cartao', classe], chave },
    titulo ? h('div', { class: 'cartao-titulo' }, h('div', null, h('h3', null, titulo), sub ? h('span', null, sub) : null), acoes ?? null) : null,
    corpo,
  );
}

export function kpi({ rotulo, valor, pe, ic, href }) {
  return h(
    href ? 'a' : 'div',
    { class: 'kpi', href },
    h('div', { class: 'kpi-rotulo' }, ic ? icone(ic, { width: 16, height: 16 }) : null, rotulo),
    h('div', { class: 'kpi-valor', title: typeof valor === 'string' || typeof valor === 'number' ? String(valor) : undefined }, valor),
    h('div', { class: 'kpi-pe' }, pe ?? ''),
  );
}

export function dados(linhas) {
  return h(
    'dl',
    { class: 'dados', style: { margin: 0 } },
    linhas.filter(Boolean).map(([r, v]) => h('div', { class: 'dado' }, h('dt', null, r), h('dd', null, v === null || v === undefined || v === '' ? h('span', { class: 'mudo' }, '—') : v))),
  );
}

export function avatar(nome, foto, grande = false) {
  return h(
    'span',
    { class: ['avatar', grande && 'grande'], 'aria-hidden': 'true' },
    foto ? h('img', { src: foto, alt: '', referrerpolicy: 'no-referrer', loading: 'lazy', onError: (e) => e.currentTarget.replaceWith(document.createTextNode(iniciais(nome))) }) : iniciais(nome),
  );
}

export function selo(texto, { forte = false, erro = false, ponto } = {}) {
  return h('span', { class: ['selo', forte && 'forte', erro && 'erro'] }, ponto !== undefined ? h('i', { class: ['ponto', ponto && 'ligado'] }) : null, texto);
}

export function aviso(conteudo, { tipo = 'info', ic } = {}) {
  const textos = Array.isArray(conteudo) ? conteudo : [conteudo];
  return h(
    'div',
    { class: ['aviso', tipo === 'erro' && 'erro', tipo === 'alerta' && 'alerta'], role: tipo === 'erro' ? 'alert' : undefined },
    icone(ic ?? (tipo === 'erro' ? 'erro' : tipo === 'alerta' ? 'alerta' : 'info')),
    h(
      'div',
      { class: 'aviso-texto' },
      textos.map((t) => (typeof t === 'string' ? h('p', null, t) : t)),
    ),
  );
}

export function esqueleto(linhas = 5) {
  return h(
    'div',
    { class: 'esqueleto', 'aria-busy': 'true', 'aria-label': 'Carregando' },
    Array.from({ length: linhas }, () => h('div')),
  );
}

export function vazio({ ic = 'info', titulo, texto, acao }) {
  return h('div', { class: 'vazio' }, icone(ic), h('b', null, titulo), texto ? h('span', null, texto) : null, acao ?? null);
}

/** Tela de erro ao carregar, com "Tentar de novo". */
export function falhaAoCarregar(mensagem, tentar) {
  return cartao({
    corpo: vazio({
      ic: 'erro',
      titulo: 'Não foi possível carregar',
      texto: mensagem,
      acao: h('button', { type: 'button', class: 'btn btn-secundario', onClick: tentar }, icone('atualizar'), 'Tentar de novo'),
    }),
  });
}

export function botao(texto, { tipo = 'secundario', ic, onClick, desabilitado, carregando, pequeno, rotulo, chave, href, largo } = {}) {
  const conteudo = [carregando ? h('span', { class: 'giro pequeno-giro' }) : ic ? icone(ic) : null, texto];
  if (href) return h('a', { class: ['btn', `btn-${tipo}`, pequeno && 'btn-pequeno', largo && 'btn-largo'], href, 'aria-label': rotulo }, conteudo);
  return h(
    'button',
    { type: 'button', class: ['btn', `btn-${tipo}`, pequeno && 'btn-pequeno', largo && 'btn-largo'], disabled: desabilitado || carregando, onClick, 'aria-label': rotulo, chave },
    conteudo,
  );
}

/* ---------- campos ---------- */

let seqCampo = 0;

/**
 * Campo com rótulo, ajuda e erro. `entrada` é o input/select/textarea já montado (ou use as opções abaixo).
 * Opções: { rotulo, ajuda, erro, unidade, antes, chave, valor, aoDigitar, tipo, placeholder, max, modo, desabilitado, opcoes, linhas }
 */
export function campo(op) {
  const id = op.id ?? `c${++seqCampo}`;
  let entrada = op.entrada;
  if (!entrada) {
    const comum = {
      id,
      chave: op.chave,
      disabled: op.desabilitado,
      'aria-invalid': op.erro ? 'true' : undefined,
      'aria-describedby': op.erro || op.ajuda ? `${id}-d` : undefined,
      onInput: op.aoDigitar ? (e) => op.aoDigitar(e.currentTarget.value, e) : undefined,
      onChange: op.aoMudar ? (e) => op.aoMudar(e.currentTarget.value, e) : undefined,
      onBlur: op.aoSair ? (e) => op.aoSair(e.currentTarget.value, e) : undefined,
    };
    if (op.opcoes) {
      entrada = h(
        'select',
        comum,
        op.opcoes.map((o) => h('option', { value: o.valor, selected: String(o.valor) === String(op.valor ?? '') }, o.texto)),
      );
    } else if (op.linhas) {
      entrada = h('textarea', { ...comum, rows: op.linhas, maxlength: op.max, placeholder: op.placeholder, value: op.valor ?? '' });
    } else {
      entrada = h('input', {
        ...comum,
        type: op.tipo ?? 'text',
        value: op.valor ?? '',
        maxlength: op.max,
        placeholder: op.placeholder,
        inputmode: op.modo,
        autocomplete: 'off',
        spellcheck: op.tipo === 'text' || !op.tipo ? (op.ortografia ? 'true' : 'false') : undefined,
      });
    }
  }
  return h(
    'div',
    { class: ['campo', op.erro && 'com-erro', op.desabilitado && 'desabilitado'], style: op.estilo },
    op.rotulo ? h('label', { for: id }, op.rotulo) : null,
    h('div', { class: 'campo-caixa' }, op.antes ? h('span', { class: 'campo-unidade antes' }, op.antes) : null, entrada, op.unidade ? h('span', { class: 'campo-unidade' }, op.unidade) : null),
    op.erro ? h('div', { class: 'campo-erro', id: `${id}-d` }, op.erro) : op.ajuda ? h('div', { class: 'campo-ajuda', id: `${id}-d` }, op.ajuda) : null,
  );
}

export function interruptor({ ligado, aoMudar, rotulo, desabilitado, chave }) {
  return h('button', {
    type: 'button',
    role: 'switch',
    class: 'interruptor',
    'aria-checked': ligado ? 'true' : 'false',
    'aria-label': rotulo,
    disabled: desabilitado,
    chave,
    onClick: () => aoMudar(!ligado),
  });
}

export function linhaInterruptor({ titulo, texto, ligado, aoMudar, desabilitado, chave, extra }) {
  return h(
    'div',
    { class: 'linha-interruptor' },
    h('div', null, h('b', null, titulo), texto ? h('span', null, texto) : null, extra ?? null),
    interruptor({ ligado, aoMudar, rotulo: titulo, desabilitado, chave }),
  );
}

export function segmentado(opcoes, atual, aoMudar, rotulo) {
  return h(
    'div',
    { class: 'segmentado', role: 'group', 'aria-label': rotulo },
    opcoes.map((o) => h('button', { type: 'button', 'aria-pressed': String(o.valor) === String(atual) ? 'true' : 'false', disabled: o.desabilitado, onClick: () => aoMudar(o.valor) }, o.texto)),
  );
}

export function filtros(opcoes, atual, aoMudar, rotulo) {
  return h(
    'div',
    { class: 'filtros', role: 'group', 'aria-label': rotulo },
    opcoes.map((o) =>
      h(
        'button',
        { type: 'button', class: 'filtro', 'aria-pressed': o.valor === atual ? 'true' : 'false', onClick: () => aoMudar(o.valor) },
        o.n !== undefined ? `${o.texto} · ${numero(o.n)}` : o.texto,
      ),
    ),
  );
}

export function busca({ valor, aoDigitar, placeholder = 'Buscar', chave = 'busca' }) {
  return h(
    'div',
    { class: 'campo busca' },
    h(
      'div',
      { class: 'campo-caixa' },
      icone('busca'),
      h('input', { type: 'search', value: valor ?? '', placeholder, 'aria-label': placeholder, chave, autocomplete: 'off', onInput: (e) => aoDigitar(e.currentTarget.value) }),
    ),
  );
}

/* ---------- gráficos ---------- */

/** Barras verticais de uma série por dia [{ dia: 'AAAA-MM-DD', n }]. `formatar(n)` monta o texto da dica. */
export function graficoBarras(serie, { formatar = numero, rotulo = 'Gráfico' } = {}) {
  const pontos = Array.isArray(serie) ? serie : [];
  const L = 600;
  const A = 140;
  const max = Math.max(1, ...pontos.map((p) => Number(p.n) || 0));
  const passo = pontos.length ? L / pontos.length : L;
  const larg = Math.max(2, passo * 0.62);
  const dica = h('div', { class: 'grafico-dica', role: 'presentation' });
  const caixa = h('div', { class: 'grafico' });
  const diaDe = (s) => {
    const [a, m, d] = String(s).split('-').map(Number);
    return new Date(a, (m || 1) - 1, d || 1);
  };
  const barras = pontos.map((p, i) => {
    const v = Number(p.n) || 0;
    const alt = v > 0 ? Math.max(2, (v / max) * (A - 8)) : 0;
    const x = i * passo + (passo - larg) / 2;
    const texto = `${dataCurta(diaDe(p.dia))}: ${formatar(v)}`;
    return h(
      'g',
      {
        onMouseenter: (ev) => {
          const r = caixa.getBoundingClientRect();
          const b = ev.currentTarget.querySelector('.barra').getBoundingClientRect();
          dica.textContent = texto;
          dica.style.left = `${b.left - r.left + b.width / 2}px`;
          dica.style.top = `${Math.max(0, b.top - r.top - 6)}px`;
          dica.classList.add('visivel');
        },
        onMouseleave: () => dica.classList.remove('visivel'),
      },
      h('rect', { x: i * passo, y: 0, width: passo, height: A, fill: 'transparent' }),
      h('rect', { class: 'barra', x, y: A - alt, width: larg, height: alt, rx: Math.min(3, larg / 2) }),
      h('title', null, texto),
    );
  });
  const marcas = pontos.length ? [0, Math.floor((pontos.length - 1) / 2), pontos.length - 1] : [];
  const eixos = [...new Set(marcas)].map((i) =>
    h('text', { class: 'eixo', x: i * passo + passo / 2, y: A + 16, 'text-anchor': i === 0 ? 'start' : i === pontos.length - 1 ? 'end' : 'middle' }, dataCurta(diaDe(pontos[i].dia))),
  );
  caixa.append(
    h(
      'svg',
      { viewBox: `0 0 ${L} ${A + 20}`, preserveAspectRatio: 'none', role: 'img', 'aria-label': rotulo },
      barras,
      h('line', { class: 'linha-base', x1: 0, x2: L, y1: A + 0.5, y2: A + 0.5 }),
      eixos,
    ),
    dica,
  );
  return caixa;
}

/** Barras horizontais: [{ rotulo, valor, texto }] */
export function ranking(itens) {
  const max = Math.max(1, ...itens.map((i) => i.valor || 0));
  return h(
    'div',
    { class: 'ranking' },
    itens.map((i) =>
      h(
        'div',
        { class: 'ranking-linha' },
        h('span', { class: 'texto2', title: i.rotulo, style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, i.rotulo),
        h('div', { class: 'ranking-barra' }, h('i', { style: { width: `${Math.round(((i.valor || 0) / max) * 100)}%` } })),
        h('span', { class: 'num pequeno' }, i.texto ?? numero(i.valor)),
      ),
    ),
  );
}

/** Espera `ms` sem chamar de novo (busca enquanto digita). */
export function adiar(fn, ms = 300) {
  let t = null;
  return (...a) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
}
