/** Sistema (ADM-07 do app): manutenção, atualização obrigatória, versão mínima, assinatura pela Google Play e anúncios. */

import { lerConfig, salvarConfig } from '../api.js';
import { h, criarTela, cabecalho, cartao, botao, campo, linhaInterruptor, aviso, esqueleto, falhaAoCarregar, confirmar, avisar, dialogo } from '../ui.js';
import { mensagemDeErro } from '../util.js';

const VERSAO = /^\d+\.\d+(\.\d+)?$/;
const MAX_MENSAGEM = 300;
const PRODUTO = /^[a-z0-9._]{1,100}$/;
const BLOCO_ADMOB = /^ca-app-pub-\d+\/\d+$/;
/** Endereço que o AdMob chama quando alguém assiste ao anúncio premiado até o fim (verificação no servidor). */
const URL_RECOMPENSA = 'https://api.onzemotores.com.br/api/admob/recompensa';
const PRODUTOS_PADRAO = { mensal: 'onze_motores_mensal', anual: 'onze_motores_anual' };
const GERAL = ['maintenanceMode', 'forceUpdate', 'minVersion', 'blockMotorsForFree'];

const inteiroEntre = (texto, min, max) => {
  const n = Number(String(texto).trim());
  return String(texto).trim() !== '' && Number.isInteger(n) && n >= min && n <= max;
};

const playDe = (c) => ({ monthlyProductId: c.googlePlay?.monthlyProductId || PRODUTOS_PADRAO.mensal, annualProductId: c.googlePlay?.annualProductId || PRODUTOS_PADRAO.anual });
const anunciosDe = (c) => ({
  enabled: c.ads?.enabled === true,
  banner: c.ads?.banner !== false,
  interstitialEveryMinutes: String(c.ads?.interstitialEveryMinutes ?? 0),
  bannerUnitId: c.ads?.bannerUnitId ?? '',
  interstitialUnitId: c.ads?.interstitialUnitId ?? '',
  rewardedEnabled: c.ads?.rewardedEnabled === true,
  rewardedPaidFunctions: c.ads?.rewardedPaidFunctions !== false,
  rewardedAdsPerUnlock: String(c.ads?.rewardedAdsPerUnlock ?? 3),
  rewardedMaxPerDay: String(c.ads?.rewardedMaxPerDay ?? 3),
  rewardedUnitId: c.ads?.rewardedUnitId ?? '',
});
const formDe = (c) => ({ g: { ...c.general, maintenanceMessage: c.general.maintenanceMessage ?? '' }, gp: playDe(c), ad: anunciosDe(c) });

export default async function sistema(alvo) {
  const t = criarTela(alvo, { config: null, f: null, erro: null, carregando: true, salvando: false, erroSalvar: null }, desenhar);

  async function carregar() {
    t.mudar({ carregando: true, erro: null });
    try {
      const config = await lerConfig();
      if (!config) throw new Error('O servidor não devolveu as configurações.');
      t.mudar({ config, f: formDe(config), carregando: false });
    } catch (e) {
      t.mudar({ erro: mensagemDeErro(e), carregando: false });
    }
  }

  function calcular(s) {
    const { config, f } = s;
    const { g, gp, ad } = f;
    const servidorNovo = config.googlePlay !== undefined || config.ads !== undefined;
    const temPremiado = !!config.ads && config.ads.rewardedEnabled !== undefined;
    const mudouGeral = GERAL.some((k) => config.general[k] !== g[k]) || (config.general.maintenanceMessage ?? '').trim() !== (g.maintenanceMessage ?? '').trim();
    const playAntes = playDe(config);
    const anunciosAntes = anunciosDe(config);
    const mudouPlay = gp.monthlyProductId.trim() !== playAntes.monthlyProductId || gp.annualProductId.trim() !== playAntes.annualProductId;
    const mudouAnuncios = Object.keys(ad).some((k) => String(ad[k]).trim() !== String(anunciosAntes[k]).trim());
    const minutos = Number(ad.interstitialEveryMinutes.trim() || '0');
    const v = {
      versao: VERSAO.test(g.minVersion.trim()),
      mensagem: (g.maintenanceMessage ?? '').trim().length <= MAX_MENSAGEM,
      mensal: PRODUTO.test(gp.monthlyProductId.trim()),
      anual: PRODUTO.test(gp.annualProductId.trim()),
      minutos: Number.isInteger(minutos) && (minutos === 0 || (minutos >= 3 && minutos <= 120)),
      banner: !ad.bannerUnitId.trim() || BLOCO_ADMOB.test(ad.bannerUnitId.trim()),
      telaCheia: !ad.interstitialUnitId.trim() || BLOCO_ADMOB.test(ad.interstitialUnitId.trim()),
      porLiberacao: inteiroEntre(ad.rewardedAdsPerUnlock, 1, 10),
      maxPorDia: inteiroEntre(ad.rewardedMaxPerDay, 1, 20),
      premiadoId: !ad.rewardedUnitId.trim() || BLOCO_ADMOB.test(ad.rewardedUnitId.trim()),
      premiadoComBloco: !ad.rewardedEnabled || !!ad.rewardedUnitId.trim(),
    };
    const tudoOk = Object.values(v).every(Boolean);
    return { servidorNovo, temPremiado, mudouGeral, mudouPlay, mudouAnuncios, mudou: mudouGeral || mudouPlay || mudouAnuncios, minutos, v, tudoOk, anunciosAntes };
  }

  async function salvar() {
    const s = t.estado;
    const k = calcular(s);
    if (!k.mudou || !k.tudoOk) return;
    const { config } = s;
    const { g, gp, ad } = s.f;
    const efeitos = [];
    if (g.maintenanceMode && !config.general.maintenanceMode) efeitos.push('Ligar a manutenção impede o uso do app para todos os usuários.');
    if (g.forceUpdate && (!config.general.forceUpdate || g.minVersion !== config.general.minVersion))
      efeitos.push(`Quem estiver com versão abaixo de ${g.minVersion.trim()} será obrigado a atualizar.`);
    if (g.blockMotorsForFree && !config.general.blockMotorsForFree) efeitos.push('Usuários do plano gratuito deixam de usar os motores.');
    if (k.mudouPlay) efeitos.push('Os IDs dos planos precisam ser iguais aos das assinaturas criadas na Play Console; se não forem, ninguém consegue assinar.');
    if (ad.enabled && !k.anunciosAntes.enabled) efeitos.push('Quem usa o plano grátis passa a ver anúncios. Quem assina, está no teste ou é admin não vê.');
    if (ad.rewardedEnabled && !k.anunciosAntes.rewardedEnabled)
      efeitos.push(`Quem usa o plano grátis e travar numa função pode assistir a ${ad.rewardedAdsPerUnlock.trim()} anúncios até o fim para usar mais 1 vez.`);
    if (efeitos.length) {
      const ok = await dialogo({
        titulo: 'Confirmar mudança no sistema?',
        corpo: h(
          'ul',
          { class: 'afetados', style: { marginTop: 0 } },
          efeitos.map((e) => h('li', null, e)),
        ),
        botoes: [
          { texto: 'Voltar', valor: null },
          { texto: 'Salvar', valor: true, tipo: 'perigo-cheio' },
        ],
      });
      if (ok !== true) return;
    }
    t.mudar({ salvando: true, erroSalvar: null });
    try {
      const blocos = { general: { ...config.general, ...g, minVersion: g.minVersion.trim(), maintenanceMessage: (g.maintenanceMessage ?? '').trim() } };
      if (k.mudouPlay) blocos.googlePlay = { monthlyProductId: gp.monthlyProductId.trim(), annualProductId: gp.annualProductId.trim() };
      if (k.mudouAnuncios) {
        blocos.ads = {
          enabled: ad.enabled,
          banner: ad.banner,
          interstitialEveryMinutes: k.minutos,
          bannerUnitId: ad.bannerUnitId.trim(),
          interstitialUnitId: ad.interstitialUnitId.trim(),
          rewardedEnabled: ad.rewardedEnabled,
          rewardedPaidFunctions: ad.rewardedPaidFunctions,
          rewardedAdsPerUnlock: Number(ad.rewardedAdsPerUnlock.trim()),
          rewardedMaxPerDay: Number(ad.rewardedMaxPerDay.trim()),
          rewardedUnitId: ad.rewardedUnitId.trim(),
        };
      }
      const resp = await salvarConfig(blocos);
      const novo = resp?.data;
      if (!novo) throw new Error('O servidor não confirmou o salvamento.');
      const faltou = [];
      if ((g.maintenanceMessage ?? '').trim() && novo.general.maintenanceMessage === undefined) faltou.push('a mensagem de manutenção');
      if ((k.mudouPlay && novo.googlePlay === undefined) || (k.mudouAnuncios && novo.ads === undefined)) faltou.push('a Google Play e os anúncios');
      else if (k.mudouAnuncios && novo.ads && novo.ads.rewardedEnabled === undefined) faltou.push('o anúncio premiado');
      t.mudar({ config: novo, f: formDe(novo), salvando: false, erroSalvar: faltou.length ? `O servidor ainda não guarda ${faltou.join(' nem ')}. O resto foi salvo.` : null });
      avisar('Configurações do sistema salvas.');
    } catch (e) {
      t.mudar({ salvando: false, erroSalvar: mensagemDeErro(e, 'Não foi possível salvar. Nada foi alterado.') });
    }
  }

  const mudarG = (p) => t.mudar((s) => ({ f: { ...s.f, g: { ...s.f.g, ...p } } }));
  const mudarGp = (p) => t.mudar((s) => ({ f: { ...s.f, gp: { ...s.f.gp, ...p } } }));
  const mudarAd = (p) => t.mudar((s) => ({ f: { ...s.f, ad: { ...s.f.ad, ...p } } }));
  const digitos = (fn, chave) => (v, e) => {
    const limpo = v.replace(/[^0-9]/g, '');
    if (limpo !== v) e.currentTarget.value = limpo;
    fn({ [chave]: limpo });
  };

  function desenhar(s) {
    const topo = cabecalho({
      titulo: 'Sistema',
      texto: 'Manutenção, versão mínima, IDs da assinatura na Google Play e anúncios para quem usa o plano grátis.',
      acoes: botao('Atualizar', {
        ic: 'atualizar',
        carregando: s.carregando && !!s.f,
        onClick: async () => {
          if (s.f && calcular(s).mudou && !(await confirmar({ titulo: 'Descartar as mudanças?', texto: 'Atualizar lê de novo o que está salvo no servidor.', ok: 'Descartar', perigo: true }))) return;
          carregar();
        },
      }),
    });
    if (!s.f) return [topo, s.erro ? falhaAoCarregar(s.erro, carregar) : esqueleto(10)];
    const k = calcular(s);
    const { g, gp, ad } = s.f;
    const ID_ERRO = 'Use o formato ca-app-pub-números/números, ou deixe vazio.';
    return [
      topo,
      g.maintenanceMode ? h('div', { style: { marginBottom: '16px' } }, aviso('A manutenção está ligada: ninguém usa o app enquanto estiver assim.', { tipo: 'alerta', ic: 'ferramenta' })) : null,
      h(
        'div',
        { class: 'grade grade-2' },
        h(
          'div',
          null,
          cartao({
            titulo: 'Manutenção',
            corpo: [
              linhaInterruptor({
                titulo: 'Modo manutenção',
                texto: 'Impede o uso do app enquanto está ligado',
                ligado: g.maintenanceMode,
                chave: 'manutencao',
                aoMudar: (v) => mudarG({ maintenanceMode: v }),
              }),
              h(
                'div',
                { class: 'cartao-corpo', style: { borderTop: '1px solid var(--borda)' } },
                campo({
                  rotulo: 'Mensagem na tela de manutenção (opcional)',
                  chave: 'mensagem',
                  linhas: 3,
                  max: MAX_MENSAGEM,
                  valor: g.maintenanceMessage ?? '',
                  placeholder: 'Ex.: Voltamos às 14 h.',
                  ortografia: true,
                  erro: k.v.mensagem ? null : `Use até ${MAX_MENSAGEM} letras.`,
                  ajuda: 'Em branco, o app diz que o servidor está sendo atualizado e pede para tentar em alguns minutos.',
                  aoDigitar: (v) => mudarG({ maintenanceMessage: v }),
                }),
              ),
            ],
          }),
          cartao({
            titulo: 'Versão do app',
            corpo: [
              linhaInterruptor({
                titulo: 'Exigir atualização',
                texto: 'Versões abaixo da mínima precisam atualizar',
                ligado: g.forceUpdate,
                chave: 'forcar',
                aoMudar: (v) => mudarG({ forceUpdate: v }),
              }),
              h(
                'div',
                { class: 'cartao-corpo', style: { borderTop: '1px solid var(--borda)', maxWidth: '360px' } },
                campo({
                  rotulo: 'Versão mínima',
                  chave: 'versao',
                  valor: g.minVersion,
                  placeholder: '2.0.0',
                  erro: k.v.versao ? null : 'Use o formato 2.0.0.',
                  aoDigitar: (v) => mudarG({ minVersion: v }),
                }),
              ),
            ],
          }),
          cartao({
            titulo: 'Plano gratuito',
            corpo: linhaInterruptor({
              titulo: 'Bloquear motores no gratuito',
              texto: 'Use só em emergência',
              ligado: g.blockMotorsForFree,
              chave: 'bloquear',
              aoMudar: (v) => mudarG({ blockMotorsForFree: v }),
            }),
          }),
          cartao({
            titulo: 'Assinatura pela Google Play',
            corpo: h(
              'div',
              { class: 'cartao-corpo form' },
              campo({
                rotulo: 'ID do plano mensal',
                chave: 'idMensal',
                valor: gp.monthlyProductId,
                desabilitado: !k.servidorNovo,
                erro: k.v.mensal ? null : 'Use letras minúsculas, números, ponto e sublinhado.',
                aoDigitar: (v) => mudarGp({ monthlyProductId: v }),
              }),
              campo({
                rotulo: 'ID do plano anual',
                chave: 'idAnual',
                valor: gp.annualProductId,
                desabilitado: !k.servidorNovo,
                erro: k.v.anual ? null : 'Use letras minúsculas, números, ponto e sublinhado.',
                ajuda: 'Iguais aos IDs das assinaturas na Play Console › Monetizar › Assinaturas. O preço é trocado em Planos e limites.',
                aoDigitar: (v) => mudarGp({ annualProductId: v }),
              }),
            ),
          }),
        ),
        h(
          'div',
          null,
          cartao({
            titulo: 'Anúncios no plano grátis',
            corpo: [
              linhaInterruptor({
                titulo: 'Mostrar anúncios',
                texto: 'Só para quem usa o plano grátis. Quem assina, está no teste ou é admin não vê.',
                ligado: ad.enabled,
                chave: 'anuncios',
                desabilitado: !k.servidorNovo,
                aoMudar: (v) => mudarAd({ enabled: v }),
              }),
              linhaInterruptor({
                titulo: 'Faixa acima das abas',
                texto: 'Banner pequeno no rodapé',
                ligado: ad.banner,
                chave: 'banner',
                desabilitado: !k.servidorNovo,
                aoMudar: (v) => mudarAd({ banner: v }),
              }),
              h(
                'div',
                { class: 'cartao-corpo form', style: { borderTop: '1px solid var(--borda)' } },
                campo({
                  rotulo: 'Anúncio de tela cheia a cada',
                  unidade: 'minutos',
                  chave: 'minutos',
                  modo: 'numeric',
                  valor: ad.interstitialEveryMinutes,
                  desabilitado: !k.servidorNovo,
                  erro: k.v.minutos ? null : 'Use 0 (sem tela cheia) ou de 3 a 120 minutos.',
                  ajuda: 'Aparece só na troca de aba e nunca no primeiro minuto de uso. 0 = nunca.',
                  aoDigitar: digitos(mudarAd, 'interstitialEveryMinutes'),
                }),
                campo({
                  rotulo: 'ID do bloco da faixa (AdMob)',
                  chave: 'idBanner',
                  valor: ad.bannerUnitId,
                  placeholder: 'ca-app-pub-0000000000000000/0000000000',
                  desabilitado: !k.servidorNovo,
                  erro: k.v.banner ? null : ID_ERRO,
                  aoDigitar: (v) => mudarAd({ bannerUnitId: v }),
                }),
                campo({
                  rotulo: 'ID do bloco de tela cheia (AdMob)',
                  chave: 'idTelaCheia',
                  valor: ad.interstitialUnitId,
                  placeholder: 'ca-app-pub-0000000000000000/0000000000',
                  desabilitado: !k.servidorNovo,
                  erro: k.v.telaCheia ? null : ID_ERRO,
                  ajuda: 'Vazio: aparecem os anúncios de teste da Google (sem receita), bons para conferir antes de ligar os de verdade.',
                  aoDigitar: (v) => mudarAd({ interstitialUnitId: v }),
                }),
              ),
            ],
          }),
          cartao({
            titulo: 'Liberar função com anúncio',
            corpo: [
              linhaInterruptor({
                titulo: 'Anúncio premiado',
                texto: 'Quem não paga e travou numa função assiste a anúncios até o fim e usa mais 1 vez. Vale mesmo com os outros anúncios desligados.',
                ligado: ad.rewardedEnabled,
                chave: 'premiado',
                desabilitado: !k.temPremiado,
                aoMudar: (v) => mudarAd({ rewardedEnabled: v }),
              }),
              linhaInterruptor({
                titulo: 'Também nas funções pagas',
                texto: 'Libera as que não têm uso grátis, não só as que acabaram o limite do dia',
                ligado: ad.rewardedPaidFunctions,
                chave: 'premiadoPagas',
                desabilitado: !k.temPremiado,
                aoMudar: (v) => mudarAd({ rewardedPaidFunctions: v }),
              }),
              h(
                'div',
                { class: 'cartao-corpo form', style: { borderTop: '1px solid var(--borda)' } },
                h(
                  'div',
                  { class: 'form-linha' },
                  campo({
                    rotulo: 'Anúncios para liberar 1 uso',
                    chave: 'porLiberacao',
                    modo: 'numeric',
                    valor: ad.rewardedAdsPerUnlock,
                    desabilitado: !k.temPremiado,
                    erro: k.v.porLiberacao ? null : 'Use de 1 a 10.',
                    aoDigitar: digitos(mudarAd, 'rewardedAdsPerUnlock'),
                  }),
                  campo({
                    rotulo: 'Usos liberados por dia, no máximo',
                    chave: 'maxPorDia',
                    modo: 'numeric',
                    valor: ad.rewardedMaxPerDay,
                    desabilitado: !k.temPremiado,
                    erro: k.v.maxPorDia ? null : 'Use de 1 a 20.',
                    ajuda: 'Somando todas as funções, por pessoa.',
                    aoDigitar: digitos(mudarAd, 'rewardedMaxPerDay'),
                  }),
                ),
                campo({
                  rotulo: 'ID do bloco premiado (AdMob)',
                  chave: 'idPremiado',
                  valor: ad.rewardedUnitId,
                  placeholder: 'ca-app-pub-0000000000000000/0000000000',
                  desabilitado: !k.temPremiado,
                  erro: !k.v.premiadoId ? ID_ERRO : !k.v.premiadoComBloco ? 'Para ligar, ponha o ID do bloco premiado.' : null,
                  ajuda: `Bloco do tipo Premiado, com a verificação no servidor ligada para ${URL_RECOMPENSA}. Só esse aviso da Google conta um anúncio.`,
                  aoDigitar: (v) => mudarAd({ rewardedUnitId: v }),
                }),
              ),
            ],
          }),
          k.servidorNovo && !k.temPremiado ? aviso('O servidor ainda não tem o anúncio premiado. Atualize o servidor para mudar esses campos.') : null,
          !k.servidorNovo ? aviso('O servidor ainda não tem a Google Play e os anúncios. Atualize o servidor para mudar esses campos.') : null,
        ),
      ),
      s.erroSalvar ? h('div', { style: { marginTop: '16px' } }, aviso(s.erroSalvar, { tipo: 'erro' })) : null,
      k.mudou
        ? h(
            'div',
            { class: ['barra-salvar', !k.tudoOk && 'erro'] },
            h('span', null, k.tudoOk ? 'Há mudanças para salvar.' : 'Corrija os campos marcados para salvar.'),
            h(
              'div',
              { style: { display: 'flex', gap: '8px' } },
              botao('Descartar', { tipo: 'texto', desabilitado: s.salvando, onClick: () => t.mudar({ f: formDe(s.config), erroSalvar: null }) }),
              botao(s.salvando ? 'Salvando…' : 'Salvar', { tipo: 'primario', desabilitado: !k.tudoOk, carregando: s.salvando, onClick: salvar }),
            ),
          )
        : null,
    ];
  }

  t.redesenhar();
  await carregar();
  return {
    temMudancas: () => !!t.estado.f && !t.estado.salvando && calcular(t.estado).mudou,
    sair: () => (t.vivo = false),
  };
}
