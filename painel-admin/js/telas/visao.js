/** Visão geral: os números do app (contas, assinaturas, motores, anúncios, uso) e o estado do sistema. */

import { lerResumo, lerAdmob } from '../api.js';
import { h, criarTela, cabecalho, secao, cartao, kpi, dados, aviso, botao, esqueleto, falhaAoCarregar, graficoBarras, ranking, vazio, selo } from '../ui.js';
import { dinheiro, numero, plural, dataBR, horaBR, mensagemDeErro } from '../util.js';
import { tituloDoRecurso } from '../recursos.js';

const soma = (serie) => (serie ?? []).reduce((a, p) => a + (Number(p.n) || 0), 0);

export default async function visao(alvo, ctx) {
  const t = criarTela(alvo, { r: null, admob: null, erro: null, carregando: true }, desenhar);

  async function carregar() {
    t.mudar({ carregando: true, erro: null });
    try {
      const [r, admob] = await Promise.all([lerResumo(), lerAdmob().catch(() => null)]);
      ctx.contadores({ pedidos: r.pedidosFicha.pendentes, exclusoes: r.exclusoesPendentes });
      t.mudar({ r, admob, carregando: false });
    } catch (e) {
      t.mudar({ erro: mensagemDeErro(e), carregando: false });
    }
  }

  function desenhar(s) {
    const topo = cabecalho({
      titulo: 'Visão geral',
      texto: s.r ? `Números de hoje, ${dataBR(s.r.geradoEm)}, às ${horaBR(s.r.geradoEm)}.` : 'Os números do Onze Motores.',
      acoes: [botao('Atualizar', { ic: 'atualizar', carregando: s.carregando && !!s.r, onClick: carregar }), botao('Adicionar motor', { tipo: 'primario', ic: 'mais', href: '#/motor/novo' })],
    });
    if (!s.r) return [topo, s.erro ? falhaAoCarregar(s.erro, carregar) : esqueleto(8)];
    const { contas, pagantes, motores, pedidosFicha, exclusoesPendentes, premiados, usoGratis, series, sistema } = s.r;
    const ganhos = s.admob?.conectado && s.admob.ganhos ? s.admob.ganhos : null;

    const alertas = [
      sistema.manutencao
        ? aviso([h('p', null, h('b', null, 'O app está em manutenção.'), ' Quem abre vê só o aviso de manutenção. ', h('a', { href: '#/sistema' }, 'Abrir Sistema'))], {
            tipo: 'alerta',
            ic: 'ferramenta',
          })
        : null,
      sistema.exigirAtualizacao ? aviso([h('p', null, `Atualização obrigatória ligada: quem tem versão abaixo de ${sistema.versaoMinima} precisa atualizar para entrar.`)], { tipo: 'alerta' }) : null,
    ].filter(Boolean);

    return [
      topo,
      alertas.length ? h('div', { style: { marginBottom: '20px' } }, alertas) : null,
      h(
        'div',
        { class: 'grade grade-kpi' },
        kpi({ rotulo: 'Usuários', ic: 'usuarios', valor: numero(contas.total), pe: `+${numero(contas.novos7)} nos últimos 7 dias`, href: '#/usuarios' }),
        kpi({ rotulo: 'Assinantes pagantes', ic: 'planos', valor: numero(contas.pago), pe: `${numero(pagantes.mensal)} mensal · ${numero(pagantes.anual)} anual`, href: '#/usuarios?filtro=pago' }),
        kpi({ rotulo: 'Receita mensal estimada', ic: 'receita', valor: dinheiro(pagantes.receitaMensal), pe: 'Assinaturas cobradas, preço de hoje', href: '#/receita' }),
        ganhos
          ? kpi({ rotulo: 'Anúncios neste mês', ic: 'anuncio', valor: dinheiro(ganhos.mes.ganho), pe: `Hoje ${dinheiro(ganhos.hoje.ganho)} · AdMob`, href: '#/receita' })
          : kpi({
              rotulo: 'Anúncios premiados',
              ic: 'anuncio',
              valor: numero(premiados.seteDias),
              pe: `nos últimos 7 dias · ${plural(premiados.pessoasSeteDias, 'pessoa', 'pessoas')}`,
              href: '#/receita',
            }),
      ),
      secao('Contas', `${numero(contas.novos30)} novas nos últimos 30 dias`),
      h(
        'div',
        { class: 'grade grade-kpi' },
        kpi({ rotulo: 'Em teste grátis', valor: numero(contas.teste), href: '#/usuarios?filtro=teste' }),
        kpi({ rotulo: 'Plano gratuito', valor: numero(contas.gratis), href: '#/usuarios?filtro=gratis' }),
        kpi({ rotulo: 'Pagamento em atraso', valor: numero(contas.atraso), href: '#/usuarios?filtro=atraso' }),
        kpi({ rotulo: 'Canceladas com acesso', valor: numero(contas.cancelada), pe: 'Até o fim do período pago', href: '#/usuarios?filtro=cancelada' }),
      ),
      secao('Motores e pedidos'),
      h(
        'div',
        { class: 'grade grade-kpi' },
        kpi({ rotulo: 'Motores cadastrados', ic: 'motor', valor: numero(motores.total), pe: `${plural(motores.contasComMotor, 'conta tem', 'contas têm')} motor`, href: '#/motores' }),
        kpi({ rotulo: 'Motores da sua conta', ic: 'motor', valor: numero(motores.daContaAdmin), pe: 'Aparecem para quem vê outras contas', href: '#/motores?dono=admin' }),
        kpi({ rotulo: 'Fichas no acervo', ic: 'acervo', valor: numero(motores.acervo), pe: 'Acervo de fábrica' }),
        kpi({ rotulo: 'Pedidos de ficha', ic: 'pedidos', valor: numero(pedidosFicha.pendentes), pe: `pendentes de ${numero(pedidosFicha.total)}`, href: '#/pedidos' }),
        kpi({ rotulo: 'Pedidos de exclusão', ic: 'exclusao', valor: numero(exclusoesPendentes), pe: 'pendentes (responder em até 30 dias)', href: '#/exclusoes' }),
      ),
      secao('Últimos 30 dias'),
      h(
        'div',
        { class: 'grade grade-3' },
        cartao({
          titulo: 'Contas novas',
          sub: `${numero(soma(series.contasNovas))} no período`,
          corpo: graficoBarras(series.contasNovas, { rotulo: 'Contas novas por dia', formatar: (n) => plural(n, 'conta', 'contas') }),
        }),
        cartao({
          titulo: 'Motores novos',
          sub: `${numero(soma(series.motoresNovos))} no período`,
          corpo: graficoBarras(series.motoresNovos, { rotulo: 'Motores novos por dia', formatar: (n) => plural(n, 'motor', 'motores') }),
        }),
        cartao({
          titulo: 'Anúncios premiados vistos',
          sub: `${numero(premiados.trintaDias)} no período`,
          corpo: graficoBarras(series.premiados, { rotulo: 'Anúncios premiados por dia', formatar: (n) => plural(n, 'anúncio', 'anúncios') }),
        }),
      ),
      h(
        'div',
        { class: 'grade grade-2', style: { marginTop: '16px' } },
        cartao({
          titulo: 'Uso das funções por quem não paga',
          sub: 'Últimos 7 dias, funções com acessos por dia',
          corpo: usoGratis.length
            ? ranking(usoGratis.map((u) => ({ rotulo: tituloDoRecurso(u.recurso), valor: u.total, texto: `${numero(u.total)} · ${plural(u.pessoas, 'pessoa', 'pessoas')}` })))
            : vazio({ ic: 'funcoes', titulo: 'Sem uso contado', texto: 'Aparece aqui quando há funções pagas com acessos por dia para quem não paga.' }),
        }),
        cartao({
          titulo: 'Estado do app',
          acoes: botao('Abrir Sistema', { tipo: 'texto', pequeno: true, href: '#/sistema' }),
          corpo: dados([
            ['Manutenção', sistema.manutencao ? selo('Ligada', { forte: true, ponto: true }) : 'Desligada'],
            ['Versão mínima', `${sistema.versaoMinima || '—'}${sistema.exigirAtualizacao ? ' · atualização obrigatória' : ''}`],
            ['Anúncios', sistema.anuncios ? selo('Ligados', { ponto: true }) : 'Desligados'],
            ['Anúncio premiado', sistema.premiado ? selo('Ligado', { ponto: true }) : 'Desligado'],
            ['Teste grátis', sistema.testeGratis ? `Ligado${sistema.diasTeste ? `, ${plural(sistema.diasTeste, 'dia', 'dias')}` : ''}` : 'Desligado'],
            ['Motores no plano gratuito', sistema.motoresNoGratuito === null ? null : numero(sistema.motoresNoGratuito)],
            ['Assinaturas por loja', `${numero(pagantes.googlePlay)} Google Play · ${numero(pagantes.stripe)} Stripe · ${numero(pagantes.cortesia)} cortesia`],
          ]),
        }),
      ),
      secao('Configurar o app'),
      h(
        'div',
        { class: 'grade grade-3' },
        atalho('#/planos', 'planos', 'Planos e limites', 'Preços, limite do gratuito, teste grátis e oferta'),
        atalho('#/funcoes', 'funcoes', 'Funções do plano pago', 'O que é pago e os acessos por dia de quem não paga'),
        atalho(
          '#/sistema',
          'sistema',
          'Sistema',
          `Manutenção ${sistema.manutencao ? 'ligada' : 'desligada'} · mínima ${sistema.versaoMinima || '—'} · anúncios ${sistema.anuncios ? 'ligados' : 'desligados'}`,
        ),
      ),
    ];
  }

  function atalho(href, ic, titulo, texto) {
    return kpi({ rotulo: titulo, ic, valor: h('span', { style: { fontSize: '14px', fontWeight: 400, whiteSpace: 'normal', color: 'var(--texto2)' } }, texto), href });
  }

  t.redesenhar();
  await carregar();
  return { sair: () => (t.vivo = false) };
}
