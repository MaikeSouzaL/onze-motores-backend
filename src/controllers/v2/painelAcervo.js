/**
 * Fichas do acervo no painel admin: abrir e corrigir (só admin; nada de plano nem de acesso do dia, que são do app).
 * A ficha corrigida fica marcada (editadoNoPainel, editadoEm, editadoPor): o seed não a sobrescreve nem apaga,
 * e editadoEm entra na versão do pacote offline, então o app baixa a correção.
 * Não cria nem apaga fichas.
 */
import AcervoMotor from "../../models/AcervoMotor.js";
import User from "../../models/User.js";
import { docParaItemAcervo } from "../../utils/acervoNormalizacao.js";
import { validarEdicaoAcervo } from "../../utils/acervoEdicao.js";
import { dadosSemCampo } from "../../services/dadosSemCampo.service.js";

const idDoAcervo = (id) => typeof id === "string" && /^a_[0-9a-f]{16}(-\d+)?$/.test(id);

function erro(res, status, codigo, message, extra = {}) {
  return res.status(status).json({ success: false, codigo, message, ...extra });
}

async function fichaDoPainel(doc) {
  const quem = doc.editadoPor ? await User.findOne({ uid: doc.editadoPor }).select("uid name email").lean() : null;
  return {
    ...docParaItemAcervo(doc),
    textoOcr: doc.textoOcr ?? null,
    editadoNoPainel: doc.editadoNoPainel === true,
    editadoEm: doc.editadoEm ?? null,
    editadoPor: doc.editadoPor ? { uid: doc.editadoPor, nome: quem?.name ?? null, email: quem?.email ?? null } : null,
  };
}

/** GET /admin/painel/dados-sem-campo: o que a IA ouviu e a ficha não tem onde guardar, com como criar o campo. */
export async function dadosSemCampoPainel(_req, res) {
  res.json({ success: true, data: await dadosSemCampo() });
}

/** GET /api/v2/admin/painel/acervo/:id */
export async function obterAcervoPainel(req, res) {
  const id = String(req.params.id || "");
  if (!idDoAcervo(id)) return erro(res, 400, "ID_INVALIDO", "ID inválido.");
  const doc = await AcervoMotor.findOne({ chave: id }).select("-busca").lean();
  if (!doc) return erro(res, 404, "NAO_ENCONTRADO", "Ficha do acervo não encontrada.");
  return res.status(200).json({ success: true, data: { ficha: await fichaDoPainel(doc) } });
}

/** PUT /api/v2/admin/painel/acervo/:id  — corpo: só os campos que mudaram (null ou "" apaga o valor). */
export async function editarAcervoPainel(req, res) {
  const id = String(req.params.id || "");
  if (!idDoAcervo(id)) return erro(res, 400, "ID_INVALIDO", "ID inválido.");
  const atual = await AcervoMotor.findOne({ chave: id }).lean();
  if (!atual) return erro(res, 404, "NAO_ENCONTRADO", "Ficha do acervo não encontrada.");
  const r = validarEdicaoAcervo(req.body, atual);
  if (r.erros) return erro(res, 400, "DADOS_INVALIDOS", Object.values(r.erros)[0], { erros: r.erros });
  if (!Object.keys(r.set).length && !Object.keys(r.unset).length) return erro(res, 400, "SEM_MUDANCAS", "Nada mudou na ficha.");
  const update = {
    $set: { ...r.set, busca: r.busca, editadoNoPainel: true, editadoEm: new Date(), editadoPor: req.user.uid },
    ...(Object.keys(r.unset).length ? { $unset: r.unset } : {}),
  };
  await AcervoMotor.updateOne({ chave: id }, update);
  const doc = await AcervoMotor.findOne({ chave: id }).select("-busca").lean();
  console.log(`[PAINEL] ficha do acervo ${id} corrigida por ${req.user.uid}: ${[...Object.keys(r.set), ...Object.keys(r.unset)].join(", ")}`);
  return res.status(200).json({ success: true, data: { ficha: await fichaDoPainel(doc) } });
}
