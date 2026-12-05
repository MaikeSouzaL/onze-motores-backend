/**
 * Pedidos de exclusão feitos pela página pública /excluir-conta, por quem não consegue entrar no app (ADM-09 do app).
 * A Google Play exige esse caminho fora do app; quem está no app exclui sozinho em Perfil › Excluir minha conta.
 */

import { listarExclusoes, concluirExclusao } from '../api.js';
import { h, criarTela, cabecalho, cartao, dados, botao, segmentado, selo, esqueleto, falhaAoCarregar, vazio, dialogo, confirmar, avisar, icone } from '../ui.js';
import { dataBR, mensagemDeErro, numero, quando } from '../util.js';

const SITUACAO = { pendente: 'Pendente', concluido: 'Resolvido', 'nao-encontrado': 'Sem conta' };

export default async function exclusoes(alvo, ctx) {
  const t = criarTela(alvo, { lista: null, erro: null, carregando: true, aba: 'pendentes' }, desenhar);

  async function carregar() {
    t.mudar({ carregando: true, erro: null });
    try {
      const lista = await listarExclusoes();
      ctx.contadores({ exclusoes: lista.filter((p) => p.status === 'pendente').length });
      t.mudar({ lista, carregando: false });
    } catch (e) {
      t.mudar({ erro: mensagemDeErro(e), carregando: false });
    }
  }

  async function concluir(p, apagarDados) {
    const ok = await confirmar(
      apagarDados
        ? {
            titulo: 'Apagar a conta e os dados?',
            texto: `Apaga a conta de ${p.email}, os motores, documentos, clientes e fotos. Não tem volta. Se o e-mail não tiver conta, o pedido fica como "Sem conta".`,
            ok: 'Apagar tudo',
            cancelar: 'Voltar',
            perigo: true,
          }
        : { titulo: 'Marcar como resolvido?', texto: 'Nada é apagado. Use quando já resolveu com a pessoa por outro caminho.', ok: 'Marcar', cancelar: 'Voltar' },
    );
    if (!ok) return false;
    try {
      const novo = await concluirExclusao(p._id, apagarDados);
      const lista = t.estado.lista.map((x) => (x._id === novo._id ? novo : x));
      ctx.contadores({ exclusoes: lista.filter((x) => x.status === 'pendente').length });
      t.mudar({ lista });
      avisar(novo.status === 'nao-encontrado' ? 'Nenhuma conta com esse e-mail. Pedido encerrado.' : apagarDados ? 'Conta e dados apagados.' : 'Pedido marcado como resolvido.');
      return true;
    } catch (e) {
      avisar(mensagemDeErro(e, 'Não foi possível concluir agora. Nada foi apagado.'), { erro: true });
      return false;
    }
  }

  function abrir(p) {
    const pendente = p.status === 'pendente';
    dialogo({
      titulo: 'Pedido de exclusão',
      gaveta: true,
      corpo: h(
        'div',
        null,
        h(
          'div',
          { class: 'cartao' },
          dados([
            ['E-mail', p.email],
            ['Pedido em', dataBR(p.createdAt)],
            ['Situação', SITUACAO[p.status] ?? p.status],
            p.origem ? ['Origem', p.origem === 'app' ? 'App' : 'Site'] : null,
            p.motivo ? ['Motivo', p.motivo] : null,
            p.concluidoEm ? ['Concluído em', dataBR(p.concluidoEm)] : null,
            p.uid ? ['Conta', h('code', { class: 'pequeno' }, p.uid)] : null,
          ]),
        ),
        pendente ? h('p', { style: { marginTop: '16px' } }, 'Responda em até 30 dias. "Apagar a conta e os dados" apaga tudo da conta com este e-mail; "Marcar como resolvido" não apaga nada.') : null,
      ),
      botoes: pendente
        ? [
            { texto: 'Marcar como resolvido', valor: 'resolver', tipo: 'secundario' },
            { texto: 'Apagar a conta e os dados', valor: 'apagar', tipo: 'perigo-cheio' },
          ]
        : [{ texto: 'Fechar', valor: null }],
      aoConfirmar: (valor) => concluir(p, valor === 'apagar'),
    });
  }

  function desenhar(s) {
    const topo = cabecalho({
      titulo: 'Pedidos de exclusão',
      texto: 'Pedidos feitos pela página de exclusão do site, por quem não consegue entrar no app. Responda em até 30 dias.',
      acoes: botao('Atualizar', { ic: 'atualizar', carregando: s.carregando && !!s.lista, onClick: carregar }),
    });
    if (!s.lista) return [topo, s.erro ? falhaAoCarregar(s.erro, carregar) : esqueleto(5)];
    const pendentes = s.lista.filter((p) => p.status === 'pendente').length;
    const lista = s.lista.filter((p) => (s.aba === 'pendentes') === (p.status === 'pendente'));
    return [
      topo,
      h(
        'div',
        { class: 'barra-ferramentas' },
        segmentado(
          [
            { valor: 'pendentes', texto: pendentes > 0 ? `Pendentes · ${numero(pendentes)}` : 'Pendentes' },
            { valor: 'resolvidos', texto: 'Resolvidos' },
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
                    h('th', null, 'E-mail'),
                    h('th', { class: 'larga' }, 'Motivo'),
                    h('th', { class: 'larga' }, 'Quando'),
                    h('th', null, 'Situação'),
                    h('th', { class: 'larga', 'aria-label': 'Abrir' }),
                  ),
                ),
                h(
                  'tbody',
                  null,
                  lista.map((p) =>
                    h(
                      'tr',
                      { class: 'clicavel', tabindex: 0, onClick: () => abrir(p), onKeydown: (e) => e.key === 'Enter' && abrir(p) },
                      h('td', null, h('b', { style: { fontWeight: 500 } }, p.email)),
                      h('td', { class: 'texto2 larga' }, p.motivo || h('span', { class: 'mudo' }, '—')),
                      h('td', { class: 'texto2 larga', title: dataBR(p.createdAt) }, quando(p.createdAt)),
                      h('td', null, selo(SITUACAO[p.status] ?? p.status, { forte: p.status === 'pendente' })),
                      h('td', { class: 'direita mudo larga' }, icone('seta')),
                    ),
                  ),
                ),
              ),
            )
          : vazio({
              ic: 'exclusao',
              titulo: s.aba === 'pendentes' ? 'Nenhum pedido pendente' : 'Nenhum pedido resolvido',
              texto: s.aba === 'pendentes' ? 'Quando alguém pedir a exclusão pelo site, o pedido aparece aqui.' : 'Os pedidos que você concluir ficam aqui.',
            }),
      }),
    ];
  }

  t.redesenhar();
  await carregar();
  return { sair: () => (t.vivo = false) };
}
