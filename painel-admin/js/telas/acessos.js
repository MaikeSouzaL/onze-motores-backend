/**
 * Quem entra no painel (só o dono vê esta tela). O dono vem do servidor (PAINEL_DONO_EMAIL) e não sai por aqui.
 * Quem tenta entrar com outra conta Google vira pedido; o dono aceita ou recusa. Quem tem acesso é administrador.
 */

import { listarAcessos, adicionarAcesso, liberarAcesso, recusarAcesso, apagarAcesso } from '../api.js';
import { h, criarTela, cabecalho, cartao, botao, campo, segmentado, selo, avatar, esqueleto, falhaAoCarregar, vazio, confirmar, avisar } from '../ui.js';
import { dataBR, mensagemDeErro, numero, plural, quando } from '../util.js';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const pendentes = (lista) => lista.filter((x) => x.estado === 'pendente').length;

export default async function acessos(alvo, ctx) {
  const t = criarTela(alvo, { donos: [], lista: null, erro: null, carregando: true, aba: 'pendente', email: '', erroEmail: null, salvando: false, ocupado: null }, desenhar);

  async function carregar() {
    t.mudar({ carregando: true, erro: null });
    try {
      const { donos, lista } = await listarAcessos();
      ctx.contadores({ acessos: pendentes(lista) });
      t.mudar({ donos, lista, carregando: false });
    } catch (e) {
      t.mudar({ erro: mensagemDeErro(e), carregando: false });
    }
  }

  function guardar(doc, extra = {}) {
    const antes = t.estado.lista ?? [];
    const lista = antes.some((x) => x._id === doc._id) ? antes.map((x) => (x._id === doc._id ? doc : x)) : [doc, ...antes];
    ctx.contadores({ acessos: pendentes(lista) });
    t.mudar({ lista, ocupado: null, ...extra });
  }

  const TEXTOS = {
    liberar: (p) => ({
      titulo: 'Dar acesso ao painel?',
      texto: `${p.email} vai entrar como administrador e poderá ver e mudar tudo: usuários, motores, preços e configurações do app.`,
      ok: 'Dar acesso',
    }),
    recusar: (p) =>
      p.estado === 'liberado'
        ? { titulo: 'Tirar o acesso?', texto: `${p.email} deixa de ser administrador e sai do painel na próxima ação. Dá para liberar de novo depois.`, ok: 'Tirar acesso', perigo: true }
        : { titulo: 'Recusar o pedido?', texto: `${p.email} não entra no painel. Novas tentativas dessa conta não voltam a aparecer como pedido.`, ok: 'Recusar', perigo: true },
    apagar: (p) => ({ titulo: 'Apagar da lista?', texto: `Se ${p.email} tentar entrar de novo, aparece outra vez em Pedidos.`, ok: 'Apagar', perigo: true }),
  };

  async function agir(p, tipo) {
    if (!(await confirmar({ ...TEXTOS[tipo](p), cancelar: 'Voltar' }))) return;
    t.mudar({ ocupado: `${p._id}:${tipo}` });
    try {
      if (tipo === 'apagar') {
        await apagarAcesso(p._id);
        const lista = t.estado.lista.filter((x) => x._id !== p._id);
        ctx.contadores({ acessos: pendentes(lista) });
        t.mudar({ lista, ocupado: null });
        avisar('Apagado da lista.');
        return;
      }
      guardar(tipo === 'liberar' ? await liberarAcesso(p._id) : await recusarAcesso(p._id));
      avisar(tipo === 'liberar' ? `${p.email} já pode entrar no painel.` : p.estado === 'liberado' ? 'Acesso tirado.' : 'Pedido recusado.');
    } catch (e) {
      t.mudar({ ocupado: null });
      avisar(mensagemDeErro(e), { erro: true });
    }
  }

  async function adicionar() {
    const email = t.estado.email.trim().toLowerCase();
    if (!EMAIL.test(email)) return t.mudar({ erroEmail: 'Digite um e-mail válido.' });
    if (t.estado.donos.includes(email)) return t.mudar({ erroEmail: 'Este é o e-mail do dono: já tem acesso.' });
    const ja = t.estado.lista?.find((x) => x.email === email);
    if (ja?.estado === 'liberado') return t.mudar({ erroEmail: 'Este e-mail já tem acesso.' });
    const ok = await confirmar({
      titulo: 'Dar acesso ao painel?',
      texto: `${email} vai entrar como administrador, com a conta Google desse e-mail, e poderá ver e mudar tudo: usuários, motores, preços e configurações do app.`,
      ok: 'Dar acesso',
      cancelar: 'Voltar',
    });
    if (!ok) return;
    t.mudar({ salvando: true, erroEmail: null });
    try {
      guardar(await adicionarAcesso(email), { email: '', salvando: false, aba: 'liberado' });
      avisar(`${email} já pode entrar no painel.`);
    } catch (e) {
      t.mudar({ salvando: false, erroEmail: mensagemDeErro(e) });
    }
  }

  function acoes(p) {
    const b = (texto, tipo, estilo) =>
      botao(texto, { tipo: estilo, pequeno: true, carregando: t.estado.ocupado === `${p._id}:${tipo}`, desabilitado: !!t.estado.ocupado, onClick: () => agir(p, tipo) });
    if (p.estado === 'pendente') return [b('Recusar', 'recusar', 'secundario'), b('Aceitar', 'liberar', 'primario')];
    if (p.estado === 'liberado') return [b('Tirar acesso', 'recusar', 'perigo')];
    return [b('Apagar', 'apagar', 'texto'), b('Liberar', 'liberar', 'secundario')];
  }

  function detalhe(p) {
    if (p.estado === 'liberado') {
      const como = p.origem === 'manual' ? 'Liberado por e-mail' : 'Pedido aceito';
      return [como, p.decididoEm ? ` · ${dataBR(p.decididoEm)}` : '', p.ultimoAcessoEm ? ` · entrou ${quando(p.ultimoAcessoEm)}` : ' · ainda não entrou'].join('');
    }
    const tentativas = p.tentativas > 0 ? plural(p.tentativas, 'tentativa', 'tentativas') : null;
    const ultima = p.ultimaTentativaEm ? quando(p.ultimaTentativaEm) : null;
    return [tentativas, ultima].filter(Boolean).join(' · ') || '—';
  }

  function desenhar(s) {
    const topo = cabecalho({
      titulo: 'Acessos ao painel',
      texto: 'Só você e os e-mails liberados aqui entram. Quem tenta entrar com outra conta Google aparece em Pedidos para você aceitar ou recusar. Quem tem acesso é administrador do app.',
      acoes: botao('Atualizar', { ic: 'atualizar', carregando: s.carregando && !!s.lista, onClick: carregar }),
    });
    if (!s.lista) return [topo, s.erro ? falhaAoCarregar(s.erro, carregar) : esqueleto(5)];

    const nPendentes = pendentes(s.lista);
    const lista = s.lista.filter((x) => x.estado === s.aba);
    const formulario = cartao({
      titulo: 'Liberar um e-mail',
      sub: 'A pessoa entra com a conta Google desse e-mail. Não precisa esperar o pedido.',
      corpo: h(
        'form',
        {
          class: 'cartao-corpo linha-adicionar',
          novalidate: true,
          onSubmit: (e) => {
            e.preventDefault();
            adicionar();
          },
        },
        campo({
          rotulo: 'E-mail',
          tipo: 'email',
          chave: 'novo-email',
          valor: s.email,
          placeholder: 'nome@gmail.com',
          erro: s.erroEmail,
          desabilitado: s.salvando,
          aoDigitar: (v) => {
            t.estado.email = v;
            if (t.estado.erroEmail) t.mudar({ erroEmail: null });
          },
        }),
        botao('Dar acesso', { tipo: 'primario', ic: 'mais', carregando: s.salvando, onClick: adicionar }),
      ),
    });

    const donos = cartao({
      titulo: 'Dono do painel',
      sub: 'Definido no servidor. Sempre entra e é o único que cuida desta lista.',
      corpo: h(
        'div',
        { class: 'cartao-corpo lista-donos' },
        s.donos.map((e) =>
          h('div', { class: 'celula-pessoa' }, avatar(e, ctx.eu?.email === e ? ctx.eu?.foto : null), h('div', null, h('b', null, e), h('span', null, ctx.eu?.email === e ? 'Você' : 'Dono'))),
        ),
      ),
    });

    return [
      topo,
      h('div', { class: 'grade grade-2' }, donos, formulario),
      h(
        'div',
        { class: 'barra-ferramentas', style: { marginTop: '24px' } },
        segmentado(
          [
            { valor: 'pendente', texto: nPendentes > 0 ? `Pedidos · ${numero(nPendentes)}` : 'Pedidos' },
            { valor: 'liberado', texto: 'Com acesso' },
            { valor: 'recusado', texto: 'Recusados' },
          ],
          s.aba,
          (aba) => t.mudar({ aba }),
          'Situação',
        ),
      ),
      cartao({
        corpo: lista.length
          ? h(
              'div',
              { class: 'tabela-caixa' },
              h(
                'table',
                { class: 'tabela' },
                h(
                  'thead',
                  null,
                  h(
                    'tr',
                    null,
                    h('th', null, 'Conta'),
                    h('th', { class: 'larga' }, s.aba === 'liberado' ? 'Acesso' : 'Tentativas'),
                    h('th', { class: 'direita' }, h('span', { class: 'so-leitor' }, 'Ações')),
                  ),
                ),
                h(
                  'tbody',
                  null,
                  lista.map((p) =>
                    h(
                      'tr',
                      null,
                      h(
                        'td',
                        null,
                        h(
                          'div',
                          { class: 'celula-pessoa' },
                          avatar(p.nome || p.email, p.foto),
                          h('div', null, h('b', null, p.nome || p.email), h('span', null, p.nome ? p.email : s.aba === 'pendente' ? 'Sem nome na conta Google' : '')),
                        ),
                      ),
                      h('td', { class: 'texto2 larga', title: p.ultimaTentativaEm ? dataBR(p.ultimaTentativaEm) : undefined }, detalhe(p)),
                      h('td', { class: 'direita' }, h('div', { class: 'acoes-linha' }, acoes(p))),
                    ),
                  ),
                ),
              ),
            )
          : vazio({
              ic: 'escudo',
              titulo: s.aba === 'pendente' ? 'Nenhum pedido de acesso' : s.aba === 'liberado' ? 'Só você tem acesso' : 'Nenhum pedido recusado',
              texto:
                s.aba === 'pendente'
                  ? 'Quando alguém tentar entrar no painel com a conta Google, o pedido aparece aqui.'
                  : s.aba === 'liberado'
                    ? 'Libere um e-mail acima ou aceite um pedido.'
                    : 'Os pedidos que você recusar ficam aqui. Novas tentativas dessas contas não voltam a pedir.',
            }),
      }),
      s.lista.some((x) => x.estado === 'liberado') && s.aba !== 'liberado'
        ? h('p', { class: 'mudo pequeno', style: { marginTop: '12px' } }, `${plural(s.lista.filter((x) => x.estado === 'liberado').length, 'pessoa tem', 'pessoas têm')} acesso além de você.`)
        : null,
    ];
  }

  t.redesenhar();
  await carregar();
  return { sair: () => (t.vivo = false) };
}
