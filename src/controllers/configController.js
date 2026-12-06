import AppConfig from '../models/AppConfig.js';
import { normalizarRecursosGratis } from '../constants/recursos.js';
import { produtosDoConfig } from '../services/googlePlay.service.js';
import { sincronizarPrecosPlay } from '../services/playPrecos.service.js';
import { validarPromocao } from '../services/promocao.js';

/** Blocos que o admin pode alterar via POST /api/config (lista branca, D-003). */
const BLOCOS_PERMITIDOS = ['pricing', 'freeTier', 'paidTier', 'general', 'freeTrial', 'offer', 'googlePlay', 'ads', 'billing', 'promotion'];

/** Blocos da loja (Google Play e anúncios): gravados só depois de validados campo a campo. */
const ID_PRODUTO = /^[a-z0-9._]{1,100}$/;
function validarBlocosLoja(entrada) {
  const salvar = {};
  // Preço vira o preço cobrado na Google Play: número em reais, maior que zero, com até 2 casas.
  const p = entrada.pricing;
  if (p !== undefined && p !== null && typeof p === 'object' && !Array.isArray(p)) {
    for (const campo of ['monthly', 'annual']) {
      if (p[campo] === undefined) continue;
      const n = p[campo];
      if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0 || n > 100000 || Math.abs(Math.round(n * 100) - n * 100) > 1e-6) {
        return { erro: `pricing.${campo}: use um valor em reais maior que zero, com até 2 casas decimais.` };
      }
    }
  }
  const g = entrada.googlePlay;
  if (g !== undefined) {
    if (!g || typeof g !== 'object' || Array.isArray(g)) return { erro: 'googlePlay inválido.' };
    for (const campo of ['monthlyProductId', 'annualProductId']) {
      if (g[campo] === undefined) continue;
      if (typeof g[campo] !== 'string' || !ID_PRODUTO.test(g[campo])) {
        return { erro: `googlePlay.${campo}: use de 1 a 100 caracteres entre a-z, 0-9, ponto e sublinhado.` };
      }
      salvar[`googlePlay.${campo}`] = g[campo];
    }
  }
  // Meio de cobrança (Google Play ou Stripe) e Pix no Stripe.
  const b = entrada.billing;
  if (b !== undefined) {
    if (!b || typeof b !== 'object' || Array.isArray(b)) return { erro: 'billing inválido.' };
    if (b.method !== undefined) {
      if (!['google_play', 'stripe'].includes(b.method)) return { erro: 'billing.method: use "google_play" ou "stripe".' };
      salvar['billing.method'] = b.method;
    }
    if (b.stripePix !== undefined) {
      if (typeof b.stripePix !== 'boolean') return { erro: 'billing.stripePix deve ser verdadeiro ou falso.' };
      salvar['billing.stripePix'] = b.stripePix;
    }
  }
  const a = entrada.ads;
  if (a !== undefined) {
    if (!a || typeof a !== 'object' || Array.isArray(a)) return { erro: 'ads inválido.' };
    for (const campo of ['enabled', 'banner', 'rewardedEnabled', 'rewardedPaidFunctions']) {
      if (a[campo] === undefined) continue;
      if (typeof a[campo] !== 'boolean') return { erro: `ads.${campo} deve ser verdadeiro ou falso.` };
      salvar[`ads.${campo}`] = a[campo];
    }
    for (const campo of ['bannerUnitId', 'interstitialUnitId', 'rewardedUnitId']) {
      if (a[campo] === undefined) continue;
      const v = typeof a[campo] === 'string' ? a[campo].trim() : null;
      if (v === null || v.length > 100 || (v !== '' && !/^ca-app-pub-\d+\/\d+$/.test(v))) {
        return { erro: `ads.${campo}: use o formato ca-app-pub-<números>/<números> (até 100 caracteres) ou deixe vazio.` };
      }
      salvar[`ads.${campo}`] = v;
    }
    if (a.interstitialEveryMinutes !== undefined) {
      const n = a.interstitialEveryMinutes;
      if (!Number.isInteger(n) || !(n === 0 || (n >= 3 && n <= 120))) {
        return { erro: 'ads.interstitialEveryMinutes: use 0 (sem tela cheia) ou um número inteiro de 3 a 120.' };
      }
      salvar['ads.interstitialEveryMinutes'] = n;
    }
    if (a.interstitialEveryUses !== undefined) {
      const n = a.interstitialEveryUses;
      if (!Number.isInteger(n) || !(n === 0 || (n >= 2 && n <= 50))) {
        return { erro: 'ads.interstitialEveryUses: use 0 (vai pelo tempo) ou um número inteiro de 2 a 50.' };
      }
      salvar['ads.interstitialEveryUses'] = n;
    }
    // Anúncio premiado: quantos anúncios valem 1 uso e quantos usos por dia cada pessoa pode ganhar.
    for (const [campo, min, max] of [['rewardedAdsPerUnlock', 1, 10], ['rewardedMaxPerDay', 1, 20]]) {
      if (a[campo] === undefined) continue;
      const n = a[campo];
      if (!Number.isInteger(n) || n < min || n > max) return { erro: `ads.${campo}: use um número inteiro de ${min} a ${max}.` };
      salvar[`ads.${campo}`] = n;
    }
  }
  return { salvar };
}

/**
 * @desc    Obter configurações do aplicativo
 * @route   GET /api/config
 * @access  Public
 */
export const getAppConfig = async (req, res) => {
  try {
    // Busca o documento único de configuração (padrão 'settings'). A rota é pública: o resultado do envio dos
    // preços à Google Play fica só para o admin (GET /api/v2/admin/google-play).
    let config = await AppConfig.findOne({ key: 'settings' }).select('-googlePlay.sync');

    if (!config) {
      // Se não existir, cria com valores padrão
      config = await AppConfig.create({
        key: 'settings',
        pricing: {
          monthly: 29.90,
          annual: 288.00,
          annualDiscountPercent: 20,
          useDynamicPricing: true
        }
      });
    }

    res.status(200).json({
      success: true,
      data: config,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * @desc    Atualizar configurações (Admin)
 * @route   POST /api/config
 * @access  Private (Admin) — exigirAdmin na rota
 *
 * Só os blocos da lista branca são gravados. O bloco "api" (URLs do servidor) só
 * é aceito com CONFIG_PERMITE_API=1 (evita redirecionar o app para outro servidor).
 */
export const updateAppConfig = async (req, res) => {
  try {
    const entrada = req.body && typeof req.body === 'object' ? req.body : {};
    const permitidos = [...BLOCOS_PERMITIDOS];
    if (process.env.CONFIG_PERMITE_API === '1') permitidos.push('api');

    // Cada bloco é gravado campo a campo: quem manda só parte do bloco (o app 2.0 manda só
    // freeTier.maxMotors) não apaga o resto, e um rascunho antigo de uma tela não desfaz o que outra
    // tela acabou de gravar. Quem manda o bloco inteiro (app antigo) fica com o mesmo resultado de antes.
    const updateData = {};
    for (const bloco of permitidos) {
      if (bloco === 'googlePlay' || bloco === 'ads' || bloco === 'billing' || bloco === 'promotion') continue; // validados abaixo
      const valor = entrada[bloco];
      if (valor === undefined) continue;
      if (valor && typeof valor === 'object' && !Array.isArray(valor)) {
        for (const [campo, v] of Object.entries(valor)) if (v !== undefined) updateData[`${bloco}.${campo}`] = v;
      } else updateData[bloco] = valor;
    }

    // Google Play, anúncios e meio de cobrança: só os campos conhecidos e válidos.
    const loja = validarBlocosLoja(entrada);
    if (loja.erro) return res.status(400).json({ success: false, codigo: 'CONFIG_INVALIDA', message: loja.erro });
    Object.assign(updateData, loja.salvar);

    // Promoção: preço menor que o normal (o novo, se veio junto), com prazo opcional. Vale só no Stripe.
    if (entrada.promotion !== undefined) {
      const atual = await AppConfig.findOne({ key: 'settings' }).select('pricing promotion').lean();
      const precos = { ...(atual?.pricing || {}) };
      for (const k of ['monthly', 'annual']) if (typeof entrada.pricing?.[k] === 'number') precos[k] = entrada.pricing[k];
      const r = validarPromocao(entrada.promotion, precos, atual?.promotion);
      if (r.erro) return res.status(400).json({ success: false, codigo: 'PROMOCAO_INVALIDA', message: r.erro });
      Object.assign(updateData, r.salvar);
    }

    // Funções do plano gratuito (app 2.0). Grava só as funções enviadas e espelha no freeTier o que
    // o app antigo entende (pago = false; livre ou por dia = true).
    if (entrada.freeFeatures !== undefined) {
      const r = normalizarRecursosGratis(entrada.freeFeatures);
      if (r.erro) return res.status(400).json({ success: false, codigo: 'RECURSOS_INVALIDOS', message: r.erro });
      for (const [chave, valor] of Object.entries(r.salvar)) updateData[`freeFeatures.${chave}`] = valor;
      // Escolha nova do admin vale sobre um freeTier mandado junto.
      for (const [campo, valor] of Object.entries(r.legado)) updateData[`freeTier.${campo}`] = valor;
    }

    const antes = await AppConfig.findOne({ key: 'settings' }).select('pricing googlePlay').lean();
    let config = await AppConfig.findOneAndUpdate(
      { key: 'settings' },
      updateData,
      { new: true, upsert: true, runValidators: true }
    );

    // Preço ou produto mudou: o servidor manda o preço novo para a Google Play (pedido do dono em 05/12/2026).
    // O salvamento já valeu; o resultado do envio volta em playSync e fica guardado para o admin.
    const precoDe = (c, k) => Math.round(Number(c?.pricing?.[k]) * 100);
    const pa = produtosDoConfig(antes);
    const pd = produtosDoConfig(config);
    const mudouLoja =
      !antes || precoDe(antes, 'monthly') !== precoDe(config, 'monthly') || precoDe(antes, 'annual') !== precoDe(config, 'annual') || pa.mensal !== pd.mensal || pa.anual !== pd.anual;
    let playSync;
    if (mudouLoja) {
      // Espera a Google até 12 s (o app desiste em 20 s). Se demorar mais, o envio continua e o resultado fica
      // guardado: o admin vê em Planos e limites.
      const envio = sincronizarPrecosPlay().catch((e) => {
        console.error('[GOOGLE_PLAY] envio dos preços falhou:', e?.message || e);
        return null;
      });
      let relogio;
      const limite = new Promise((ok) => {
        relogio = setTimeout(() => ok('demorou'), 12000);
      });
      const r = await Promise.race([envio, limite]);
      clearTimeout(relogio);
      playSync =
        r && r !== 'demorou'
          ? r
          : { em: new Date(), ok: false, pendente: true, emAndamento: r === 'demorou', mensagem: r === 'demorou' ? 'A Google Play está demorando. O envio continua e o resultado aparece em Planos e limites em instantes.' : 'Não foi possível enviar os preços à Google Play agora. Tente de novo em Planos e limites.', planos: {} };
      config = await AppConfig.findOne({ key: 'settings' });
    }

    res.status(200).json({
      success: true,
      data: config,
      ...(playSync ? { playSync } : {}),
      message: 'Configurações atualizadas com sucesso'
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};
