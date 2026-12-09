import Joi from "joi";

const texto = (max = 200) => Joi.string().trim().max(max).allow("");
const urlHttp = Joi.string().trim().max(2000).pattern(/^https?:\/\//i).allow("");
/** Só link do YouTube (youtube.com, m., music. ou youtu.be): o app abre o vídeo do motor por ele. Vazio tira o vídeo. */
export const LINK_YOUTUBE = /^https?:\/\/((www|m|music)\.)?(youtube\.com|youtu\.be)\/[^\s<>"']+$/i;
const urlYoutube = Joi.string().trim().max(500).pattern(LINK_YOUTUBE).allow("").messages({
  "string.pattern.base": "Use um link do YouTube (youtube.com ou youtu.be).",
});

const fio = Joi.object({
  quantidade: Joi.number().integer().min(1).max(50).required(),
  awg: Joi.number().min(0).max(60),
  mm: Joi.number().min(0).max(20),
}).or("awg", "mm");

const numeros = Joi.array().items(Joi.number().min(0).max(1000)).max(60);

export const bobinagemSchema = Joi.object({
  fases: Joi.number().valid(1, 3),
  polos: Joi.number().integer().min(2).max(48),
  ranhuras: Joi.number().integer().min(1).max(400),
  camadas: Joi.string().valid("unica", "dupla", "mista"),
  tipoEnrolamento: texto(40),
  passos: numeros,
  espiras: numeros,
  fios: Joi.array().items(fio).max(10),
  ligacao: texto(60),
  gruposPorFase: Joi.number().integer().min(0).max(100),
  bobinasPorGrupo: Joi.number().integer().min(0).max(100),
  auxiliar: Joi.object({
    passos: numeros,
    espiras: numeros,
    fios: Joi.array().items(fio).max(10),
    capacitor: texto(60),
  }),
  origem: Joi.string().valid("manual", "acervo"),
  acervoId: Joi.string().max(60),
});

const camposMotor = {
  marca: texto(),
  modelo: texto(),
  potencia: texto(60),
  rotacao: texto(60),
  voltagem: texto(60),
  frequencia: texto(40),
  fase: texto(40),
  amperagem: texto(60),
  ip: texto(20),
  pacote: texto(60),
  diametro: texto(60),
  canal: texto(40),
  area: texto(60),
  condutorPorRanhura: texto(60),
  gruposPorFase: texto(60),
  bobinasPorGrupo: texto(60),
  passe: texto(120),
  espiras: texto(120),
  bitolaFio: texto(120),
  ligacao: texto(120),
  possuiAuxiliar: Joi.boolean(),
  auxiliar: Joi.object({
    passe: texto(120),
    espiras: texto(120),
    fio: texto(120),
    capacitor: texto(60),
  }),
  fotoPlacaUrl: urlHttp,
  fotosMotorUrls: Joi.array().items(urlHttp).max(30),
  pdfMotorUrl: urlHttp,
  pdfMotorId: texto(120),
  pdfMotorName: texto(200),
  observacoes: texto(5000),
  videoUrl: urlYoutube,
  tags:Joi.array().items(Joi.string().trim().max(40)).max(30),
  bobinagem: bobinagemSchema.allow(null),
};

export const motorCriarSchema = Joi.object(camposMotor).min(1);
export const motorAtualizarSchema = Joi.object(camposMotor).min(1);

export const favoritoSchema = Joi.object({
  tipo: Joi.string().valid("motor", "acervo").required(),
  id: Joi.string().trim().max(60).required(),
});

export const arquivoSchema = Joi.object({
  base64: Joi.string().required(),
  mime: Joi.string().valid("image/jpeg", "image/png", "application/pdf").required(),
  nome: Joi.string().trim().max(120).required(),
  finalidade: Joi.string()
    .valid("motor-placa", "motor-foto", "motor-pdf", "cliente-foto", "logo", "assinatura", "documento")
    .required(),
  // Tipo do documento (só com finalidade "documento"): o termo de entrada e o de saída não pedem o plano pago de PDF.
  tipoDocumento: Joi.string().valid("entrada", "saida", "orcamento", "recibo", "laudo", "garantia").optional(),
});

/** Valida; retorna { valor } ou { erro } (mensagem pt-BR com os campos). */
export function validar(schema, corpo) {
  const { error, value } = schema.validate(corpo ?? {}, {
    abortEarly: false,
    stripUnknown: true, // descarta esquemaLigacao, uid, etc.
    convert: true,
  });
  if (error) {
    return {
      erro: error.details.map((d) => ({ campo: d.path.join("."), message: d.message })),
    };
  }
  return { valor: value };
}
