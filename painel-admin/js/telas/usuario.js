/** Um usuário: plano, cobrança, motores, pedidos de ficha, uso de hoje e concessão manual de plano (ADM-04 do app). */

import { lerUsuario, definirAssinatura } from '../api.js';
import { h, criarTela, cabecalho, cartao, dados, botao, avatar, selo, esqueleto, falhaAoCarregar, vazio, dialogo, confirmar, avisar, ranking, icone } from '../ui.js';
import { dataBR, horaBR, descricaoLonga, mensagemDeErro, nomeDoUsuario, numero, plural, quando, situacaoDoPedido, TEXTO_PEDIDO } from '../util.js';
import { tituloDoRecurso } from '../recursos.js';

const DIA = 24 * 60 * 60 * 1000;

/** Cortesia: libera o plano sem cobrança (o mesmo do app). */
const CONCESSOES = [
  { chave: 'teste7', titulo: 'Teste de 7 dias', texto: 'Libera os recursos pagos por 7 dias.', corpo: { status: 'active', plan: null }, dias: 7 },
  { chave: 'mensal', titulo: 'Plano mensal por 30 dias', texto: 'Cortesia, sem cobrança.', corpo: { status: 'active', plan: 'monthly' }, dias: 30 },
  { chave: 'anual', titulo: 'Plano anual por 365 dias', texto: 'Cortesia, sem cobrança.', corpo: { status: 'active', plan: 'annual' }, dias: 365 },
];

const COBRANCA = { google_play: 'Google Play', stripe: 'Stripe', cortesia: 'Cortesia do admin (sem cobrança)' };
const ESTADO_PLAY = {
  SUBSCRIPTION_STATE_ACTIVE: 'Ativa',
  SUBSCRIPTION_STATE_CANCELED: 'Cancelada (acesso até o fim do período)',
  SUBSCRIPTION_STATE_IN_GRACE_PERIOD: 'Em carência (pagamento com problema)',
  SUBSCRIPTION_STATE_ON_HOLD: 'Suspensa (pagamento recusado)',
  SUBSCRIPTION_STATE_PAUSED: 'Pausada',
  SUBSCRIPTION_STATE_EXPIRED: 'Vencida',
  SUBSCRIPTION_STATE_PENDING: 'Aguardando pagamento',
};

export default async function usuario(alvo, ctx) {
  const uid = ctx.param;
  const t = criarTela(alvo, { d: null, erro: null, carregando: true, aplicando: false }, desenhar);

  async function carregar() {
    t.mudar({ carregando: true, erro: null });
    try {
      t.mudar({ d: await lerUsuario(uid), carregando: false });
    } catch (e) {
      t.mudar({ erro: e.status === 404 ? 'Usuário não encontrado.' : mensagemDeErro(e), carregando: false });
    }
  }

  /** O usuário no formato das regras de plano (o mesmo da lista). */
  const comoLista = (d) => ({ ...d.usuario, status: d.assinatura?.status ?? 'free', plan: d.assinatura?.plan ?? null, endDate: d.assinatura?.endDate ?? undefined });

  async function aplicar(corpo, texto) {
    t.mudar({ aplicando: true });
    try {
      await definirAssinatura(uid, corpo);
      avisar(texto);
      await carregar();
      return true;
    } catch (e) {
      avisar(mensagemDeErro(e, 'Não foi possível alterar o plano. Nada foi mudado.'), { erro: true });
      return false;
    } finally {
      t.mudar({ aplicando: false });
    }
  }

  function avisoDaLoja(d) {
    const cobranca = d.assinatura?.cobranca;
    if (cobranca === 'google_play') return ' A assinatura na Google Play continua lá: cancelar ou reembolsar só pela Play Console.';
    if (d.assinatura?.stripe) return ' Se houver assinatura no Stripe, ela continua lá e precisa ser cancelada pelo painel do Stripe.';
    return '';
  }

  /** Diálogo de concessão com as três opções; cada uma pede confirmação com a data de fim. */
  async function abrirConcessao(d) {
    const nome = nomeDoUsuario(d.usuario);
    const chave = await dialogo({
      titulo: 'Conceder plano',
      corpo: (fechar) =>
        h(
          'div',
          null,
          h('p', null, `Escolha o que ${nome} recebe. Nenhuma opção cria cobrança.`),
          CONCESSOES.map((c) => h('button', { type: 'button', class: 'opcao', onClick: () => fechar(c.chave) }, h('b', null, c.titulo), h('span', null, c.texto))),
        ),
      botoes: [{ texto: 'Cancelar', valor: null }],
    });
    const escolhida = CONCESSOES.find((c) => c.chave === chave);
    if (!escolhida) return;
    const fim = new Date(Date.now() + escolhida.dias * DIA);
    const ok = await confirmar({
      titulo: `${escolhida.titulo}?`,
      texto: `${nome} ficará com acesso até ${dataBR(fim)}. Isto não cria cobrança.${avisoDaLoja(d)}`,
      ok: 'Conceder',
      cancelar: 'Voltar',
    });
    if (!ok) return;
    await aplicar({ ...escolhida.corpo, endDate: fim.toISOString() }, 'Plano concedido.');
  }

  async function voltarAoGratuito(d) {
    const nome = nomeDoUsuario(d.usuario);
    const ok = await confirmar({
      titulo: 'Voltar para o plano gratuito?',
      texto: `${nome} perde os recursos pagos agora.${avisoDaLoja(d)}`,
      ok: 'Voltar ao gratuito',
      cancelar: 'Manter',
      perigo: true,
    });
    if (!ok) return;
    await aplicar({ status: 'free', plan: null }, 'Usuário no plano gratuito.');
  }

  function desenhar(s) {
    const migalha = [{ texto: 'Usuários', href: '#/usuarios' }, { texto: 'Usuário' }];
    if (!s.d) return [cabecalho({ migalha, titulo: 'Usuário' }), s.erro ? falhaAoCarregar(s.erro, carregar) : esqueleto(8)];
    const d = s.d;
    const u = comoLista(d);
    const nome = nomeDoUsuario(d.usuario);
    const a = d.assinatura;
    const pendentes = d.pedidos.filter((p) => situacaoDoPedido(p.status) === 'aguardando').length;

    return [
      cabecalho({
        migalha: [{ texto: 'Usuários', href: '#/usuarios' }, { texto: nome }],
        titulo: h('span', { style: { display: 'flex', alignItems: 'center', gap: '14px' } }, avatar(nome, d.usuario.photoUrl, true), h('span', null, nome)),
        texto: d.usuario.email ?? undefined,
        acoes: d.usuario.isAdmin
          ? [selo('Administrador', { forte: true })]
          : [
              d.situacao !== 'gratis' ? botao('Voltar para o plano gratuito', { tipo: 'perigo', ic: 'atualizar', desabilitado: s.aplicando, onClick: () => voltarAoGratuito(d) }) : null,
              botao('Conceder plano', { tipo: 'primario', ic: 'presente', carregando: s.aplicando, onClick: () => abrirConcessao(d) }),
            ],
      }),
      h(
        'div',
        { class: 'grade grade-2' },
        cartao({
          titulo: 'Plano',
          corpo: dados([
            ['Situação', descricaoLonga(u)],
            ['Papel', d.usuario.isAdmin ? 'Administrador' : 'Usuário'],
            ['Cobrança', a?.cobranca ? COBRANCA[a.cobranca] : 'Nenhuma'],
            a?.googlePlay ? ['Na Google Play', `${ESTADO_PLAY[a.googlePlay.estado] ?? a.googlePlay.estado ?? '—'}${a.googlePlay.autoRenewing === false ? ' · sem renovação automática' : ''}`] : null,
            a?.googlePlay?.productId ? ['Produto da Play', h('code', null, a.googlePlay.productId)] : null,
            ['Assinatura no Stripe', a?.stripe ? 'Sim' : 'Não'],
            a?.startDate ? ['Início', dataBR(a.startDate)] : null,
            a?.endDate ? [d.situacao === 'pago' ? 'Renova ou vence em' : 'Acesso até', dataBR(a.endDate)] : null,
            ['Teste grátis', a?.trial?.isTrial ? `Em teste até ${dataBR(a.trial.trialEndDate)}` : a?.trial?.trialUsed ? 'Já usou' : 'Ainda não usou'],
          ]),
        }),
        cartao({
          titulo: 'Conta',
          corpo: dados([
            ['Cadastro', d.usuario.createdAt ? `${dataBR(d.usuario.createdAt)} às ${horaBR(d.usuario.createdAt)}` : null],
            ['Conta ativa', d.usuario.active ? 'Sim' : 'Não'],
            ['Aceite dos termos', d.usuario.aceiteTermos?.em ? `${dataBR(d.usuario.aceiteTermos.em)}${d.usuario.aceiteTermos.versao ? ` · versão ${d.usuario.aceiteTermos.versao}` : ''}` : null],
            ['Motores cadastrados', d.motores > 0 ? h('a', { href: `#/motores?uid=${encodeURIComponent(uid)}` }, numero(d.motores)) : '0'],
            ['Anúncios premiados hoje', numero(d.premiadosHoje)],
            ['ID', h('code', { class: 'pequeno' }, uid)],
          ]),
        }),
      ),
      h(
        'div',
        { class: 'grade grade-2', style: { marginTop: '16px' } },
        cartao({
          titulo: 'Pedidos de ficha',
          sub: pendentes > 0 ? `${plural(pendentes, 'pedido aguardando', 'pedidos aguardando')} resposta` : plural(d.pedidos.length, 'pedido', 'pedidos'),
          corpo: d.pedidos.length
            ? h(
                'ul',
                { class: 'lista-simples' },
                d.pedidos.map((p) => {
                  const sit = situacaoDoPedido(p.status);
                  const abrir = () => ctx.ir(`pedido/${encodeURIComponent(p._id)}`);
                  return h(
                    'li',
                    { class: 'clicavel', tabindex: 0, onClick: abrir, onKeydown: (e) => e.key === 'Enter' && abrir() },
                    h('div', null, h('div', null, String(p.motorDados?.modelo || 'Pedido sem modelo')), h('div', { class: 'pequeno mudo' }, quando(p.createdAt))),
                    h('span', { style: { display: 'flex', gap: '8px', alignItems: 'center' } }, selo(TEXTO_PEDIDO[sit], { forte: sit === 'aguardando' }), icone('seta')),
                  );
                }),
              )
            : vazio({ ic: 'pedidos', titulo: 'Sem pedidos', texto: 'Este usuário ainda não fez pedidos.' }),
        }),
        cartao({
          titulo: 'Uso hoje',
          sub: 'Funções contadas para quem não paga',
          corpo: d.usoHoje.length
            ? ranking(d.usoHoje.map((x) => ({ rotulo: tituloDoRecurso(x.recurso), valor: x.total })))
            : vazio({ ic: 'funcoes', titulo: 'Nada contado hoje', texto: 'Quem assina, está no teste ou é admin não tem uso contado.' }),
        }),
      ),
      d.usuario.isAdmin ? null : h('p', { class: 'rodape-pagina' }, 'Mudar papel, bloquear acesso e abrir no Stripe ainda não existem no servidor.'),
    ];
  }

  t.redesenhar();
  await carregar();
  return { sair: () => (t.vivo = false) };
}
