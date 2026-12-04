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

  // Funções do plano gratuito (app 2.0): livre, pago ou por dia, escolhido pelo admin. Aditivo: doc antigo
  // fica sem nada e vale o freeTier (o app antigo continua lendo o freeTier, que o servidor mantém espelhado).
  freeFeatures: Object.fromEntries(CHAVES_RECURSO.map((k) => [k, { type: recursoGratisSchema, default: undefined }])),

}, {
  timestamps: true,
});

const AppConfig = mongoose.model('AppConfig', appConfigSchema);

export default AppConfig;
