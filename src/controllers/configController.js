import AppConfig from '../models/AppConfig.js';

/** Blocos que o admin pode alterar via POST /api/config (lista branca, D-003). */
const BLOCOS_PERMITIDOS = ['pricing', 'freeTier', 'paidTier', 'general', 'freeTrial'];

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

    const updateData = {};
    for (const bloco of permitidos) {
      if (entrada[bloco] !== undefined) updateData[bloco] = entrada[bloco];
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
