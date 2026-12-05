/** Receita: assinaturas (estimativa pelos preços de hoje), anúncios premiados vistos e os ganhos do AdMob. */

import { lerResumo, lerAdmob, conectarAdmob, desconectarAdmob } from '../api.js';
import { h, criarTela, cabecalho, secao, cartao, kpi, dados, botao, aviso, esqueleto, falhaAoCarregar, graficoBarras, confirmar, avisar, vazio, selo } from '../ui.js';
import { dataBR, horaBR, dinheiro, numero, plural, quando, mensagemDeErro } from '../util.js';

const RETORNO = {
  ok: ['AdMob conectado. Os ganhos aparecem abaixo.', false],
  cancelado: ['A conexão com o AdMob foi cancelada na Google.', true],
  expirou: ['O pedido de conexão expirou. Tente conectar de novo.', true],
  negado: ['Só um administrador pode conectar o AdMob.', true],
  'nao-configurado': ['O servidor ainda não tem o cliente OAuth do AdMob.', true],
  'sem-conta': ['A conta Google escolhida não tem conta no AdMob. Conecte com a conta dona do app no AdMob.', true],
  'sem-refresh': ['A Google não devolveu a autorização permanente. Tente de novo e aceite todas as permissões.', true],
  erro: ['Não foi possível concluir a conexão com o AdMob. Tente de novo.', true],
};

const FORMATOS = {
  BANNER: 'Faixa (banner)',
  INTERSTITIAL: 'Tela cheia',
  REWARDED: 'Premiado',
  REWARDED_INTERSTITIAL: 'Tela cheia premiado',
  APP_OPEN: 'Abertura do app',
  NATIVE: 'Nativo',
  OUTRO: 'Outro',
};

const linha = (rotulo, v) => kpi({ rotulo, valor: dinheiro(v?.ganho ?? 0), pe: `${numero(v?.impressoes ?? 0)} impressões · ${numero(v?.cliques ?? 0)} cliques` });

export default async function receita(alvo, ctx) {
  const t = criarTela(alvo, { r: null, admob: undefined, erro: null, carregando: true, lendoAdmob: false, conectando: false }, desenhar);

  const retorno = ctx.query.get('admob');
  if (retorno && RETORNO[retorno]) {
    avisar(RETORNO[retorno][0], { erro: RETORNO[retorno][1], tempo: 7000 });
    history.replaceState(null, '', '#/receita');
  }

  async function carregar() {
    t.mudar({ carregando: true, erro: null });
    try {
      const r = await lerResumo();
      t.mudar({ r, carregando: false });
    } catch (e) {
      t.mudar({ erro: mensagemDeErro(e), carregando: false });
    }
  }

  async function carregarAdmob(forcar = false) {
    t.mudar({ lendoAdmob: true });
    try {
      t.mudar({ admob: await lerAdmob(forcar), lendoAdmob: false });
    } catch (e) {
      t.mudar({ admob: { erroLeitura: mensagemDeErro(e, 'Não foi possível ler o AdMob agora.') }, lendoAdmob: false });
    }
  }

  async function conectar() {
    t.mudar({ conectando: true });
    try {
      const { url } = await conectarAdmob();
      location.assign(url);
    } catch (e) {
      t.mudar({ conectando: false });
      avisar(mensagemDeErro(e, 'Não foi possível começar a conexão com o AdMob.'), { erro: true });
    }
  }

  async function desconectar() {
    const ok = await confirmar({
      titulo: 'Desconectar o AdMob?',
      texto: 'O painel deixa de mostrar os ganhos com anúncios e a autorização é retirada na Google. Os anúncios no app continuam funcionando.',
      ok: 'Desconectar',
      perigo: true,
    });
    if (!ok) return;
    try {
      await desconectarAdmob();
      avisar('AdMob desconectado.');
      carregarAdmob(true);
    } catch (e) {
      avisar(mensagemDeErro(e, 'Não foi possível desconectar agora.'), { erro: true });
    }
  }

  function blocoAdmob(s) {
    const a = s.admob;
    if (a === undefined) return cartao({ titulo: 'Ganhos com anúncios (AdMob)', corpo: h('div', { class: 'cartao-corpo' }, esqueleto(3)) });
    if (a.erroLeitura)
      return cartao({
        titulo: 'Ganhos com anúncios (AdMob)',
        corpo: h(
          'div',
          { class: 'cartao-corpo' },
          aviso(a.erroLeitura, { tipo: 'erro' }),
          h('div', { style: { marginTop: '12px' } }, botao('Tentar de novo', { ic: 'atualizar', onClick: () => carregarAdmob(true) })),
        ),
      });
    if (!a.configurado) {
      return cartao({
        titulo: 'Ganhos com anúncios (AdMob)',
        corpo: h(
          'div',
          { class: 'cartao-corpo form' },
          aviso(
            'Para ver quanto os anúncios rendem, o servidor precisa de um cliente OAuth da Google com a AdMob API. Enquanto isso, o painel mostra os anúncios premiados contados pelo próprio servidor.',
          ),
          h(
            'ol',
            { class: 'afetados', style: { margin: 0 } },
            h('li', null, 'No Google Cloud (mesmo projeto do app), ative a AdMob API.'),
            h('li', null, 'Em APIs e serviços › Credenciais, crie um ID do cliente OAuth do tipo Aplicativo da Web.'),
            h('li', null, ['Em URIs de redirecionamento autorizados, ponha ', h('code', null, a.retorno || 'https://api.onzemotores.com.br/api/admob/oauth'), '.']),
            h('li', null, ['Ponha o ID e a chave no .env do servidor como ', h('code', null, 'ADMOB_OAUTH_CLIENT_ID'), ' e ', h('code', null, 'ADMOB_OAUTH_CLIENT_SECRET'), ' e reinicie a API.']),
            h('li', null, 'Volte aqui e toque em Conectar o AdMob, com a conta Google dona do AdMob.'),
          ),
        ),
      });
    }
    if (!a.conectado) {
      return cartao({
        titulo: 'Ganhos com anúncios (AdMob)',
        corpo: h(
          'div',
          { class: 'cartao-corpo form' },
          a.erro ? aviso(a.erro, { tipo: 'erro' }) : null,
          h(
            'p',
            { class: 'texto2', style: { margin: 0 } },
            'Conecte a conta Google dona do AdMob uma vez. O painel só lê os relatórios (permissão de leitura); não mexe nos anúncios nem nos pagamentos.',
          ),
          h('div', null, botao(s.conectando ? 'Abrindo a Google…' : 'Conectar o AdMob', { tipo: 'primario', ic: 'link', carregando: s.conectando, onClick: conectar })),
        ),
      });
    }
    const g = a.ganhos;
    return h(
      'div',
      null,
      h(
        'div',
        { class: 'cabecalho', style: { marginBottom: '12px' } },
        h(
          'div',
          null,
          h('h2', { style: { margin: 0, fontSize: '15px' } }, 'Ganhos com anúncios (AdMob)'),
          h(
            'p',
            { class: 'pequeno mudo', style: { margin: '4px 0 0' } },
            [a.publisherId ? `Conta ${a.publisherId}` : null, a.conectadoEm ? `conectada em ${dataBR(a.conectadoEm)}` : null, a.atualizadoEm ? `lido ${quando(a.atualizadoEm)}` : null]
              .filter(Boolean)
              .join(' · '),
          ),
        ),
        h(
          'div',
          { class: 'cabecalho-acoes' },
          selo('Conectado', { ponto: true }),
          botao('Ler de novo', { ic: 'atualizar', pequeno: true, carregando: s.lendoAdmob, onClick: () => carregarAdmob(true) }),
          botao('Desconectar', { tipo: 'texto', pequeno: true, onClick: desconectar }),
        ),
      ),
      a.erro ? h('div', { style: { marginBottom: '12px' } }, aviso(a.erro, { tipo: 'erro' })) : null,
      g
        ? [
            h(
              'div',
              { class: 'grade grade-kpi' },
              linha('Hoje (estimado)', g.hoje),
              linha('Ontem', g.ontem),
              linha('Últimos 7 dias', g.seteDias),
              linha('Este mês', g.mes),
              linha('Últimos 30 dias', g.trintaDias),
            ),
            h(
              'div',
              { class: 'grade grade-2', style: { marginTop: '16px' } },
              cartao({
                titulo: 'Ganho por dia',
                sub: 'Últimos 30 dias, em reais',
                corpo: graficoBarras(
                  g.porDia.map((d) => ({ dia: d.dia, n: d.ganho })),
                  { rotulo: 'Ganho com anúncios por dia', formatar: dinheiro },
                ),
              }),
              cartao({
                titulo: 'Por formato',
                sub: 'Últimos 30 dias e o mês atual',
                corpo: g.porFormato.length
                  ? h(
                      'div',
                      { class: 'tabela-caixa' },
                      h(
                        'table',
                        { class: 'tabela' },
                        h(
                          'thead',
                          null,
                          h('tr', null, h('th', null, 'Formato'), h('th', { class: 'direita' }, 'Ganho'), h('th', { class: 'direita' }, 'Impressões'), h('th', { class: 'direita' }, 'Cliques')),
                        ),
                        h(
                          'tbody',
                          null,
                          g.porFormato.map((f) =>
                            h(
                              'tr',
                              null,
                              h('td', null, FORMATOS[f.formato] ?? f.formato),
                              h('td', { class: 'direita num' }, dinheiro(f.ganho)),
                              h('td', { class: 'direita num' }, numero(f.impressoes)),
                              h('td', { class: 'direita num' }, numero(f.cliques)),
                            ),
                          ),
                        ),
                      ),
                    )
                  : vazio({ ic: 'anuncio', titulo: 'Sem anúncios no período', texto: 'Quando houver impressões, os ganhos aparecem por formato.' }),
              }),
            ),
            h('p', { class: 'rodape-pagina' }, 'Valores estimados pelo AdMob, em reais. O valor final é o do pagamento do AdMob, depois do fechamento do mês.'),
          ]
        : null,
    );
  }

  function desenhar(s) {
    const topo = cabecalho({
      titulo: 'Receita',
      texto: 'Quanto o app rende com assinaturas e anúncios.',
      acoes: botao('Atualizar', {
        ic: 'atualizar',
        carregando: (s.carregando && !!s.r) || s.lendoAdmob,
        onClick: () => {
          carregar();
          carregarAdmob(true);
        },
      }),
    });
    const resumo = s.r;
    return [
      topo,
      blocoAdmob(s),
      secao('Assinaturas', 'Estimativa com os preços de hoje'),
      resumo
        ? [
            h(
              'div',
              { class: 'grade grade-kpi' },
              kpi({
                rotulo: 'Receita mensal estimada',
                ic: 'receita',
                valor: dinheiro(resumo.pagantes.receitaMensal),
                pe: `${numero(resumo.pagantes.mensalCobrado)} mensal · ${numero(resumo.pagantes.anualCobrado)} anual (anual ÷ 12)`,
              }),
              kpi({
                rotulo: 'Assinantes pagantes',
                ic: 'planos',
                valor: numero(resumo.contas.pago),
                pe: `${numero(resumo.pagantes.cortesia)} por cortesia, sem cobrança`,
                href: '#/usuarios?filtro=pago',
              }),
              kpi({ rotulo: 'Pela Google Play', ic: 'loja', valor: numero(resumo.pagantes.googlePlay), pe: `${numero(resumo.pagantes.stripe)} pelo Stripe (app antigo)` }),
              kpi({ rotulo: 'Preços de hoje', ic: 'planos', valor: dinheiro(resumo.pagantes.precoMensal), pe: `por mês · anual ${dinheiro(resumo.pagantes.precoAnual)}`, href: '#/planos' }),
            ),
            h(
              'div',
              { class: 'grade grade-2', style: { marginTop: '16px' } },
              cartao({
                titulo: 'Situação das contas',
                corpo: dados([
                  ['Pagantes', numero(resumo.contas.pago)],
                  ['Em teste grátis', numero(resumo.contas.teste)],
                  ['Pagamento em atraso', numero(resumo.contas.atraso)],
                  ['Canceladas com acesso', numero(resumo.contas.cancelada)],
                  ['Plano gratuito', numero(resumo.contas.gratis)],
                  ['Administradores', numero(resumo.contas.admin)],
                ]),
              }),
              cartao({
                titulo: 'Anúncios premiados vistos',
                sub: 'Contados pelo servidor (cada liberação confirmada pela Google)',
                corpo: [
                  h(
                    'div',
                    { class: 'grafico-resumo' },
                    h('div', null, h('b', null, numero(resumo.premiados.hoje)), h('span', null, 'hoje')),
                    h('div', null, h('b', null, numero(resumo.premiados.seteDias)), h('span', null, '7 dias')),
                    h('div', null, h('b', null, numero(resumo.premiados.trintaDias)), h('span', null, '30 dias')),
                    h(
                      'div',
                      null,
                      h('b', null, numero(resumo.premiados.pessoasSeteDias)),
                      h('span', null, plural(resumo.premiados.pessoasSeteDias, 'pessoa em 7 dias', 'pessoas em 7 dias').replace(/^\S+ /, '')),
                    ),
                  ),
                  graficoBarras(resumo.series.premiados, { rotulo: 'Anúncios premiados por dia', formatar: (n) => plural(n, 'anúncio', 'anúncios') }),
                ],
              }),
            ),
            h(
              'p',
              { class: 'rodape-pagina' },
              `A receita das assinaturas é uma estimativa: soma quem paga pela Google Play ou pelo Stripe com o preço de hoje (quem assinou antes pode pagar outro valor). Cortesias não entram. Atualizado ${dataBR(resumo.geradoEm)} às ${horaBR(resumo.geradoEm)}.`,
            ),
          ]
        : s.erro
          ? falhaAoCarregar(s.erro, carregar)
          : esqueleto(6),
    ];
  }

  t.redesenhar();
  carregarAdmob();
  await carregar();
  return { sair: () => (t.vivo = false) };
}
