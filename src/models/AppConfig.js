import mongoose from 'mongoose';
import { CHAVES_RECURSO, MODOS_RECURSO, POR_DIA_MAX, POR_DIA_MIN } from '../constants/recursos.js';

// Uma função do plano gratuito: livre, só no pago, ou N vezes por dia (app 2.0).
const recursoGratisSchema = new mongoose.Schema({
  mode: { type: String, enum: MODOS_RECURSO, required: true },
  perDay: { type: Number, min: POR_DIA_MIN, max: POR_DIA_MAX },
}, { _id: false });

const appConfigSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true, default: 'settings' }, // Singleton
  
  api: {
    useProduction: { type: Boolean, default: true },
    production: {
      url: { type: String },
      port: { type: Number },
    },
    development: {
      url: { type: String },
      port: { type: Number },
    },
  },
  
  pricing: {
    monthly: { type: Number, required: true },
    annual: { type: Number, required: true },
    annualDiscountPercent: { type: Number, default: 20 },
    useDynamicPricing: { type: Boolean, default: true },
  },
  
  freeTier: {
    maxMotors: { type: Number, default: 3 },
    canRegisterMotors: { type: Boolean, default: true },
    canEditMotors: { type: Boolean, default: true },
    canViewMotors: { type: Boolean, default: true },
    canGeneratePDF: { type: Boolean, default: false },
    canGenerateOrcamento: { type: Boolean, default: false },
    canGenerateLaudo: { type: Boolean, default: false },
    canGenerateRecibo: { type: Boolean, default: false },
    canGenerateGarantia: { type: Boolean, default: false },
    canAccessEsquemas: { type: Boolean, default: true },
    canOnlySeeOwnMotors: { type: Boolean, default: true },
  },
  
  paidTier: {
    maxMotors: { type: mongoose.Schema.Types.Mixed, default: 'unlimited' }, // Number ou 'unlimited'
    canRegisterMotors: { type: Boolean, default: true },
    canEditMotors: { type: Boolean, default: true },
    canViewMotors: { type: Boolean, default: true },
    canGeneratePDF: { type: Boolean, default: true },
    canGenerateOrcamento: { type: Boolean, default: true },
    canGenerateLaudo: { type: Boolean, default: true },
    canGenerateRecibo: { type: Boolean, default: true },
    canGenerateGarantia: { type: Boolean, default: true },
    canAccessEsquemas: { type: Boolean, default: true },
    canOnlySeeOwnMotors: { type: Boolean, default: false },
  },
  
  general: {
    appName: { type: String, default: 'Onze Motores' },
    maintenanceMode: { type: Boolean, default: false },
    // Texto da tela "Em manutenção" (app 2.0). Vazio = o app usa a frase padrão. Aditivo: doc antigo fica vazio.
    maintenanceMessage: { type: String, default: '', maxlength: 300, trim: true },
    forceUpdate: { type: Boolean, default: false },
    minVersion: { type: String, default: '1.0.0' },
    blockMotorsForFree: { type: Boolean, default: false },
  },
  
  freeTrial: {
    enabled: { type: Boolean, default: true },
    days: { type: Number, default: 7 },
  },

  // Oferta que o app 2.0 mostra a quem ainda não assina (aditivo: doc antigo fica desligado).
  // O texto é do admin; o preço cobrado continua o do Stripe (pricing só mostra).
  // everyDays 0 = sempre que abrir o app (com pausa de 4 h no app); 1 a 30 = a cada tantos dias.
  offer: {
    enabled: { type: Boolean, default: false },
    title: { type: String, default: '', maxlength: 60, trim: true },
    text: { type: String, default: '', maxlength: 200, trim: true },
    endsAt: { type: Date, default: null },
    everyDays: { type: Number, default: 0, min: 0, max: 30 },
  },

  // Promoção (pedido do dono em 06/12/2026): preço menor por plano, com prazo opcional (null = sem prazo).
  // Vale só com a cobrança pelo Stripe: no cartão, só na 1ª cobrança (a renovação é pelo preço normal); no Pix, no
  // pagamento. Preço vazio (null) = o plano fica sem promoção. Regras em services/promocao.js. Aditivo: doc antigo sem promoção.
  promotion: {
    enabled: { type: Boolean, default: false },
    monthly: { type: Number, default: null },
    annual: { type: Number, default: null },
    endsAt: { type: Date, default: null },
  },

  // Produtos da assinatura na Google Play (app Android). Aditivo: doc antigo usa os padrões.
  googlePlay: {
    monthlyProductId: { type: String, default: 'onze_motores_mensal', maxlength: 100, trim: true },
    annualProductId: { type: String, default: 'onze_motores_anual', maxlength: 100, trim: true },
    // Último envio dos preços do admin à Play (playPrecos.service.js): { em, ok, pendente, codigo?, mensagem?,
    // planos: { monthly|annual: { productId, acao, basePlanId, preco, anterior, estado } | { productId, erro } } }.
    // Escrito só pelo servidor; a rota pública da configuração não mostra.
    sync: { type: mongoose.Schema.Types.Mixed, default: null },
  },

  // Por onde o app cobra a assinatura (escolha do admin no painel). Aditivo: doc antigo fica na Google Play.
  // stripe: página segura do Stripe por cima do app; cartão renova sozinho, Pix (stripePix) vale pelo período pago.
  billing: {
    method: { type: String, enum: ['google_play', 'stripe'], default: 'google_play' },
    stripePix: { type: Boolean, default: false },
  },

  // Anúncios (AdMob) para quem não assina. Aditivo: desligado por padrão.
  // interstitialEveryMinutes: 0 = sem tela cheia; 3 a 120 = intervalo mínimo entre telas cheias.
  // interstitialEveryUses (pedido do dono em 06/12/2026): tela cheia a cada N usos de função (2 a 50), no app novo;
  // 0 = o app novo também vai pelo tempo. O app antigo só conhece interstitialEveryMinutes.
  ads: {
    enabled: { type: Boolean, default: false },
    banner: { type: Boolean, default: true },
    interstitialEveryMinutes: { type: Number, default: 0, min: 0, max: 120 },
    interstitialEveryUses: { type: Number, default: 5, min: 0, max: 50 },
    // IDs das unidades do AdMob (ca-app-pub-XXXX/YYYY). Vazio = o app usa o padrão dele.
    bannerUnitId: { type: String, default: '', maxlength: 100, trim: true },
    interstitialUnitId: { type: String, default: '', maxlength: 100, trim: true },
    // Anúncio premiado: quem não paga e travou numa função assiste a N anúncios até o fim e ganha 1 uso dela.
    // Só o aviso assinado do AdMob (verificação no servidor) conta um anúncio.
    rewardedEnabled: { type: Boolean, default: false },
    rewardedUnitId: { type: String, default: '', maxlength: 100, trim: true },
    rewardedAdsPerUnlock: { type: Number, default: 3, min: 1, max: 10 },
    rewardedMaxPerDay: { type: Number, default: 3, min: 1, max: 20 },
    // Também libera funções sem acesso grátis (0 por dia), não só as que acabaram o limite do dia.
    rewardedPaidFunctions: { type: Boolean, default: true },
  },

  // Funções do plano gratuito (app 2.0): livre, pago ou por dia, escolhido pelo admin. Aditivo: doc antigo
  // fica sem nada e vale o freeTier (o app antigo continua lendo o freeTier, que o servidor mantém espelhado).
  freeFeatures: Object.fromEntries(CHAVES_RECURSO.map((k) => [k, { type: recursoGratisSchema, default: undefined }])),

}, {
  timestamps: true,
});

const AppConfig = mongoose.model('AppConfig', appConfigSchema);

export default AppConfig;
