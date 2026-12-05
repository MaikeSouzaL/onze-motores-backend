/**
 * Funções do plano pago (ADM-02d do app). Cada função tem um interruptor: ligado, a função fica paga e o admin escolhe
 * quantos acessos por dia quem não paga ainda tem (0 = nenhum). Quem assina, quem está no teste grátis e os admins
 * usam tudo. O servidor guarda, conta o uso do dia e espelha no freeTier do app antigo.
 */

import { lerMe, listarUsuarios, salvarConfig } from '../api.js';
import { h, criarTela, cabecalho, secao, cartao, botao, campo, linhaInterruptor, aviso, esqueleto, falhaAoCarregar, dialogo, avisar, busca } from '../ui.js';
import { mensagemDeErro, plural, semAcento, situacaoDoUsuario } from '../util.js';
import { CHAVES_RECURSO, GRUPOS_RECURSO, POR_DIA_MAX, RECURSOS, estadoDaEscolha, lerUsoGratis, textoDoModo } from '../recursos.js';

const NAO_CONTA_DE_NOVO = {
  abrirFicha: 'A mesma ficha aberta de novo no dia não conta.',
  esquemas: 'Abrir de novo os desenhos do mesmo motor no dia não conta.',
  editarMotores: 'Mexer de novo no mesmo motor no dia não conta.',
  induzido: 'Ver de novo o mesmo induzido no dia não conta.',
  trocarTensao: 'Ver de novo a mesma conversão no dia não conta.',
};

function doServidor(atual) {
  return Object.fromEntries(
    CHAVES_RECURSO.map((k) => {
      const e = atual[k] ?? { modo: 'livre' };
      return [k, { pago: e.modo !== 'livre', usoGratis: e.modo === 'limite' ? String(e.porDia ?? 0) : '0' }];
    }),
  );
}

function ajudaDoCampo(k, l) {
  const n = lerUsoGratis(l.usoGratis);
  const [um, varios] = RECURSOS[k].unidade;
  if (n === null) return '';
  const base =
    n === 0
      ? 'Quem não paga não tem acesso: só quem assina usa. Digite quantos acessos por dia quem não paga pode ter.'
      : `Quem não paga tem ${n} ${n === 1 ? um : varios} por dia; depois, vê a tela para assinar. Zera à meia-noite.`;
  return n > 0 && NAO_CONTA_DE_NOVO[k] ? `${base} ${NAO_CONTA_DE_NOVO[k]}` : base;
}

export default async function funcoes(alvo) {
  const t = criarTela(alvo, { atual: null, r: null, usuarios: [], erro: null, carregando: true, salvando: false, semServidor: false, q: '' }, desenhar);

  async function carregar() {
    t.mudar({ carregando: true, erro: null });
    try {
      const [me, usuarios] = await Promise.all([lerMe(), listarUsuarios().catch(() => [])]);
      const atual = me?.recursosPlanoGratis ?? null;
      t.mudar({ atual, r: atual ? doServidor(atual) : null, semServidor: !atual, usuarios, carregando: false });
    } catch (e) {
      t.mudar({ erro: mensagemDeErro(e), carregando: false });
    }
  }

  const estados = (r) => Object.fromEntries(CHAVES_RECURSO.map((k) => [k, estadoDaEscolha(r[k].pago, r[k].usoGratis)]));

  function calcular(s) {
    const est = estados(s.r);
    const erros = {};
    for (const k of CHAVES_RECURSO) if (!est[k]) erros[k] = `Digite de 0 a ${POR_DIA_MAX}.`;
    const mudancas = CHAVES_RECURSO.flatMap((k) => {
      const novo = est[k];
      if (!novo) return [];
      const antes = textoDoModo(k, s.atual[k] ?? { modo: 'livre' });
      const depois = textoDoModo(k, novo);
      return antes === depois ? [] : [{ chave: k, antes, depois, novo }];
    });
    const sujo = JSON.stringify(s.r) !== JSON.stringify(doServidor(s.atual));
    return { est, erros, mudancas, sujo, valido: Object.keys(erros).length === 0 };
  }

  function afetados(mudancas, usuarios) {
    const lista = [];
    if (!mudancas.length) return lista;
    const gratuitos = usuarios.filter((u) => situacaoDoUsuario(u) === 'gratis').length;
    if (usuarios.length) lista.push(`${plural(gratuitos, 'usuário no plano gratuito passa', 'usuários no plano gratuito passam')} a valer a escolha nova na próxima vez que abrir o app.`);
    if (mudancas.some((m) => m.novo.modo !== 'livre')) lista.push('Quem não paga e tentar uma função paga sem acesso, ou passar dos acessos do dia, vê a tela para assinar.');
    if (mudancas.some((m) => m.novo.modo === 'limite')) lista.push('Os acessos do dia zeram à meia-noite (horário de Brasília).');
    if (mudancas.some((m) => m.novo.modo === 'limite' && RECURSOS[m.chave].permissao)) lista.push('No app antigo (versão 1) não há contagem: lá, uma função paga com acessos por dia fica livre.');
    const semTravaNoAntigo = mudancas.filter((m) => m.novo.modo !== 'livre' && !RECURSOS[m.chave].permissao).map((m) => RECURSOS[m.chave].titulo);
    if (semTravaNoAntigo.length) lista.push(`No app antigo (versão 1) não existe esta trava, e lá continua livre: ${semTravaNoAntigo.join(', ')}.`);
    lista.push('Quem assina, quem está no teste grátis e os admins continuam usando tudo.');
    return lista;
  }

  async function revisar() {
    const s = t.estado;
    const { est, mudancas, valido } = calcular(s);
    if (!valido || !mudancas.length) return;
    const quem = afetados(mudancas, s.usuarios);
    await dialogo({
      titulo: 'Confirmar mudanças',
      largo: true,
      corpo: h(
        'div',
        null,
        h(
          'div',
          { class: 'mudancas' },
          mudancas.map((m) => h('div', { class: 'mudanca' }, h('b', { style: { fontWeight: 500 } }, RECURSOS[m.chave].titulo), h('div', null, h('span', null, `${m.antes} → `), m.depois))),
        ),
        quem.length
          ? [
              h('h3', { class: 'subtitulo-dialogo' }, 'Quem é afetado'),
              h(
                'ul',
                { class: 'afetados' },
                quem.map((a) => h('li', null, a)),
              ),
            ]
          : null,
      ),
      botoes: [
        { texto: 'Voltar e revisar', valor: null },
        { texto: 'Salvar mudanças', valor: 'salvar', tipo: 'primario' },
      ],
      aoConfirmar: async () => {
        t.mudar({ salvando: true });
        try {
          const freeFeatures = Object.fromEntries(CHAVES_RECURSO.map((k) => [k, est[k].modo === 'limite' ? { mode: 'limite', perDay: est[k].porDia } : { mode: est[k].modo }]));
          await salvarConfig({ freeFeatures });
          const me = await lerMe().catch(() => null);
          const atual = me?.recursosPlanoGratis ?? t.estado.atual;
          t.mudar({ atual, r: doServidor(atual), salvando: false });
          avisar('Funções do plano pago salvas.');
          return true;
        } catch (e) {
          t.mudar({ salvando: false });
          avisar(mensagemDeErro(e, 'Não foi possível salvar. Nada foi alterado.'), { erro: true });
          return false;
        }
      },
    });
  }

  const mudarLinha = (k, p) => t.mudar((s) => ({ r: { ...s.r, [k]: { ...s.r[k], ...p } } }));

  function desenhar(s) {
    const topo = cabecalho({
      titulo: 'Funções do plano pago',
      texto:
        'Ligue o interruptor para a função ficar paga. Quem assina usa sem limite; quem não paga tem só os acessos por dia que você escolher (0 = nenhum). Quem está no teste grátis e os admins também usam sem limite.',
    });
    if (s.semServidor) {
      return [
        topo,
        aviso(
          'O servidor em uso ainda não tem as funções pagas. Hoje vale só o que está em Planos e limites (motores do plano gratuito) e os PDFs ficam no plano pago. Publique a versão nova do servidor para escolher função por função.',
        ),
      ];
    }
    if (!s.r) return [topo, s.erro ? falhaAoCarregar(s.erro, carregar) : esqueleto(10)];
    const { erros, mudancas, sujo, valido } = calcular(s);
    const pagas = CHAVES_RECURSO.filter((k) => s.r[k].pago).length;
    const q = semAcento(s.q.trim());
    return [
      topo,
      h(
        'div',
        { class: 'barra-ferramentas' },
        busca({ valor: s.q, placeholder: 'Buscar função', aoDigitar: (v) => t.mudar({ q: v }) }),
        h('span', { class: 'mudo pequeno' }, `${plural(pagas, 'função paga', 'funções pagas')} de ${CHAVES_RECURSO.length}`),
      ),
      GRUPOS_RECURSO.map((grupo) => {
        const chaves = CHAVES_RECURSO.filter((k) => RECURSOS[k].grupo === grupo && (!q || semAcento(`${RECURSOS[k].titulo} ${RECURSOS[k].texto}`).includes(q)));
        if (!chaves.length) return null;
        return [
          secao(grupo, `${chaves.filter((k) => s.r[k].pago).length} pagas`),
          cartao({
            corpo: chaves.map((k) => {
              const def = RECURSOS[k];
              const l = s.r[k];
              return h(
                'div',
                null,
                linhaInterruptor({
                  titulo: def.titulo,
                  texto: `${l.pago ? 'Paga' : 'Livre para todos'} · ${def.texto}`,
                  ligado: l.pago,
                  chave: `liga-${k}`,
                  aoMudar: (pago) => mudarLinha(k, { pago }),
                }),
                l.pago
                  ? h(
                      'div',
                      { style: { padding: '0 20px 16px', maxWidth: '520px' } },
                      campo({
                        rotulo: 'Acessos por dia para quem não paga',
                        unidade: def.unidade[1],
                        chave: `dia-${k}`,
                        modo: 'numeric',
                        max: 4,
                        valor: l.usoGratis,
                        aoDigitar: (v, e) => {
                          const limpo = v.replace(/\D/g, '').slice(0, 4);
                          if (limpo !== v) e.currentTarget.value = limpo;
                          mudarLinha(k, { usoGratis: limpo });
                        },
                        erro: erros[k],
                        ajuda: erros[k] ? undefined : ajudaDoCampo(k, l),
                      }),
                    )
                  : null,
              );
            }),
          }),
        ];
      }),
      h(
        'p',
        { class: 'rodape-pagina' },
        'O limite de motores guardados fica em Planos e limites. Os PDFs dos documentos da oficina contam também em "Compartilhar e imprimir PDF". Antes de salvar você vê o que muda e quem é afetado.',
      ),
      sujo || mudancas.length
        ? h(
            'div',
            { class: ['barra-salvar', !valido && 'erro'] },
            h('span', null, !valido ? 'Há números para corrigir.' : mudancas.length ? `${plural(mudancas.length, 'mudança', 'mudanças')} para salvar.` : 'Nada muda no que vale hoje.'),
            h(
              'div',
              { style: { display: 'flex', gap: '8px' } },
              botao('Descartar', { tipo: 'texto', desabilitado: s.salvando, onClick: () => t.mudar({ r: doServidor(s.atual) }) }),
              botao('Revisar e salvar', { tipo: 'primario', desabilitado: !valido || mudancas.length === 0, carregando: s.salvando, onClick: revisar }),
            ),
          )
        : null,
    ];
  }

  t.redesenhar();
  await carregar();
  return {
    temMudancas: () => !!t.estado.r && !!t.estado.atual && !t.estado.salvando && calcular(t.estado).sujo,
    sair: () => (t.vivo = false),
  };
}
