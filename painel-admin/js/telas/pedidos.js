/** Pedidos de ficha dos usuários, separados em pendentes e respondidos (ADM-05 do app). */

import { listarPedidos, listarUsuarios } from '../api.js';
import { h, criarTela, cabecalho, cartao, botao, busca, segmentado, selo, esqueleto, falhaAoCarregar, vazio, icone } from '../ui.js';
import { mensagemDeErro, nomeDoUsuario, numero, quando, semAcento, situacaoDoPedido, TEXTO_PEDIDO, dataBR } from '../util.js';

const faseDe = (v) => (/^mono/i.test(String(v ?? '')) ? 'Monofásico' : /^tri/i.test(String(v ?? '')) ? 'Trifásico' : '');

export default async function pedidos(alvo, ctx) {
  const t = criarTela(alvo, { pedidos: null, nomes: {}, erro: null, carregando: true, aba: ctx.query.get('aba') === 'respondidos' ? 'respondidos' : 'pendentes', q: '' }, desenhar);

  async function carregar() {
    t.mudar({ carregando: true, erro: null });
    try {
      const [pedidos, usuarios] = await Promise.all([listarPedidos(), listarUsuarios().catch(() => [])]);
      const nomes = {};
      for (const u of usuarios) nomes[u.uid] = nomeDoUsuario(u);
      ctx.contadores({ pedidos: pedidos.filter((p) => situacaoDoPedido(p.status) === 'aguardando').length });
      t.mudar({ pedidos, nomes, carregando: false });
    } catch (e) {
      t.mudar({ erro: mensagemDeErro(e), carregando: false });
    }
  }

  function desenhar(s) {
    const topo = cabecalho({
      titulo: 'Pedidos de ficha',
      texto: 'Fichas que os usuários pediram e não acharam no acervo. Quem pediu vê a sua resposta no aviso do app.',
      acoes: botao('Atualizar', { ic: 'atualizar', carregando: s.carregando && !!s.pedidos, onClick: carregar }),
    });
    if (!s.pedidos) return [topo, s.erro ? falhaAoCarregar(s.erro, carregar) : esqueleto(6)];
    const pendentes = s.pedidos.filter((p) => situacaoDoPedido(p.status) === 'aguardando').length;
    const q = semAcento(s.q.trim());
    const lista = s.pedidos.filter((p) => {
      if ((s.aba === 'pendentes') !== (situacaoDoPedido(p.status) === 'aguardando')) return false;
      if (!q) return true;
      const m = p.motorDados ?? {};
      return semAcento(`${m.modelo ?? ''} ${m.marca ?? ''} ${s.nomes[p.uid] ?? ''}`).includes(q);
    });
    return [
      topo,
      h(
        'div',
        { class: 'barra-ferramentas' },
        segmentado(
          [
            { valor: 'pendentes', texto: pendentes > 0 ? `Pendentes · ${numero(pendentes)}` : 'Pendentes' },
            { valor: 'respondidos', texto: 'Respondidos' },
          ],
          s.aba,
          (aba) => {
            t.mudar({ aba });
            history.replaceState(null, '', aba === 'respondidos' ? '#/pedidos?aba=respondidos' : '#/pedidos');
          },
          'Situação',
        ),
        busca({ valor: s.q, placeholder: 'Modelo, marca ou quem pediu', aoDigitar: (v) => t.mudar({ q: v }) }),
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
                    h('th', null, 'Motor'),
                    h('th', { class: 'larga' }, 'Quem pediu'),
                    h('th', { class: 'larga' }, 'Quando'),
                    h('th', null, 'Situação'),
                    h('th', { class: 'larga', 'aria-label': 'Abrir' }),
                  ),
                ),
                h(
                  'tbody',
                  null,
                  lista.map((p) => {
                    const m = p.motorDados ?? {};
                    const sit = situacaoDoPedido(p.status);
                    const abrir = () => ctx.ir(`pedido/${encodeURIComponent(p._id)}`);
                    const detalhe = [faseDe(m.faseTipo), m.quantidadeCanais ? `${m.quantidadeCanais} ranhuras` : '', m.marca ?? ''].filter(Boolean).join(' · ');
                    return h(
                      'tr',
                      { class: 'clicavel', tabindex: 0, onClick: abrir, onKeydown: (e) => e.key === 'Enter' && abrir() },
                      h('td', null, h('div', { class: 'celula-pessoa' }, h('div', null, h('b', null, String(m.modelo || 'Pedido sem modelo')), h('span', null, detalhe)))),
                      h('td', { class: 'texto2 larga' }, s.nomes[p.uid] ?? 'Usuário'),
                      h('td', { class: 'texto2 larga', title: dataBR(p.createdAt) }, quando(p.createdAt)),
                      h('td', null, selo(TEXTO_PEDIDO[sit], { forte: sit === 'aguardando' })),
                      h('td', { class: 'direita mudo larga' }, icone('seta')),
                    );
                  }),
                ),
              ),
            )
          : vazio({
              ic: 'pedidos',
              titulo: q ? 'Nenhum pedido encontrado' : s.aba === 'pendentes' ? 'Nenhum pedido pendente' : 'Nenhum pedido respondido',
              texto: q ? 'Mude a busca.' : s.aba === 'pendentes' ? 'Quando um usuário pedir uma ficha, ela aparece aqui.' : 'Os pedidos que você responder ficam aqui.',
            }),
      }),
    ];
  }

  t.redesenhar();
  await carregar();
  return { sair: () => (t.vivo = false) };
}
