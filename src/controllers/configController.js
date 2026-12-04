import AppConfig from '../models/AppConfig.js';
import { normalizarRecursosGratis } from '../constants/recursos.js';

/** Blocos que o admin pode alterar via POST /api/config (lista branca, D-003). */
const BLOCOS_PERMITIDOS = ['pricing', 'freeTier', 'paidTier', 'general', 'freeTrial', 'offer'];

/**
 * @desc    Obter configurações do aplicativo
 * @route   GET /api/config
 * @access  Public
 */
export const getAppConfig = async (req, res) => {
  try {
    // Busca o documento único de configuração (padrão 'settings')
    let config = await AppConfig.findOne({ key: 'settings' });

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
      const valor = entrada[bloco];
      if (valor === undefined) continue;
      if (valor && typeof valor === 'object' && !Array.isArray(valor)) {
        for (const [campo, v] of Object.entries(valor)) if (v !== undefined) updateData[`${bloco}.${campo}`] = v;
      } else updateData[bloco] = valor;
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

    const config = await AppConfig.findOneAndUpdate(
      { key: 'settings' },
      updateData,
      { new: true, upsert: true, runValidators: true }
    );

    res.status(200).json({
      success: true,
      data: config,
      message: 'Configurações atualizadas com sucesso'
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};
