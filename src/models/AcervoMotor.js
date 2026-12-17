import mongoose from "mongoose";

/**
 * Acervo de referência (motores de catálogo/fichas de fábrica) — coleção própria "acervomotors".
 * Populado por `npm run seed:acervo` a partir de data/acervo-motores.json.
 * O app só lê. O admin pode corrigir uma ficha pelo painel (PUT /api/v2/admin/painel/acervo/:id): ela fica marcada
 * com `editadoNoPainel`, o seed não a sobrescreve nem apaga, e `editadoEm` entra na versão do pacote offline
 * para o app baixar a correção. Nenhum documento de usuário é tocado.
 */
const acervoSchema = new mongoose.Schema(
  {
    chave: { type: String, required: true, unique: true }, // chave estável (hash do registro)
    seedVersao: { type: String, index: true }, // "gerado" do arquivo de origem

    marca: String, // m
    tipo: String, // m | t | ? (monofásico / trifásico / desconhecido)
    fase: Number, // 1 | 3 | null (derivado de tipo)
    aplicacao: String, // a
    potenciaCv: Number, // cv
    potenciaCvTexto: String, // cvt
    potenciaKw: Number, // kw
    polos: Number, // p
    tensao: String, // v
    frequencia: Number, // hz
    carcaca: String, // c
    ranhuras: Number, // z
    diametroInterno: Number, // di (mm)
    diametroExterno: Number, // de
    diametroRotor: Number, // dr
    comprimento: Number, // l (mm)
    capacitor: String, // cap
    codigo: String, // cod
    esquemaCodigo: String, // esq
    correnteNominal: Number, // in
    correnteVazio: Number, // io
    rpm: Number,
    cabos: mongoose.Schema.Types.Mixed, // cab
    confiabilidade: String, // cf: a | m | b | t
    estimados: [String], // nom
    avisos: [String], // av
    textoOcr: String, // tt
    arquivoOrigem: String, // arq
    pagina: Number, // pag
    relacionados: [String], // ds
    hashOrigem: String, // th
    enrolamentos: [mongoose.Schema.Types.Mixed], // e[]

    // Foto do motor (id em "acervofotos"), gravada por `npm run seed:acervo-fotos`; o seed do acervo não mexe nela.
    foto: String,
    fotoVersao: String, // versão do lote de fotos: entra na versão do pacote offline
    // Ficha do garimpo do YouTube: as imagens do vídeo que mostram o motor e o selo (ids em "acervofotos"), o motor
    // primeiro; `foto` é a primeira do motor (nunca o selo). `fotosEm`: quando o garimpo viu as fotos (entra na versão
    // do pacote offline); sem ele, ainda falta ver.
    fotos: { type: [{ id: String, tipo: { type: String, enum: ["motor", "selo"] }, _id: false }], default: undefined },
    fotosEm: Date,

    busca: String, // texto normalizado (sem acento, minúsculo) para busca "contém"

    // Ficha que veio de fora do arquivo do acervo (16/12/2026: "youtube", o garimpo de vídeos aprovado pelo admin).
    // O seed não mexe nela e o --limpar não a apaga.
    origem: String,
    video: String, // link do vídeo de onde os dados foram tirados (crédito a quem gravou)
    // "Outros dados" (17/12/2026, pedido do dono: "nenhuma informação de fora"): o que foi dito do motor e não tem campo
    // na ficha. A tela "Dados sem campo" do painel junta os nomes e mostra como criar o campo.
    extras: { type: [{ nome: String, valor: String, unidade: String, _id: false }], default: undefined },
    aprovadoEm: Date, // quando o admin aprovou (entra na versão do pacote offline)

    // Correção feita pelo admin no painel (o seed pula estas fichas).
    editadoNoPainel: Boolean,
    editadoEm: Date,
    editadoPor: String, // uid de quem salvou
  },
  { timestamps: true, collection: "acervomotors" }
);

acervoSchema.index({ marca: 1 });
acervoSchema.index({ polos: 1, ranhuras: 1 });
acervoSchema.index({ fase: 1 });
acervoSchema.index({ potenciaCv: 1 });
acervoSchema.index({ diametroInterno: 1, comprimento: 1 });
acervoSchema.index({ marca: 1, potenciaCv: 1 });

export default mongoose.model("AcervoMotor", acervoSchema);
