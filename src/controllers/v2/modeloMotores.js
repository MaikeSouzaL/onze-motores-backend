/**
 * Modelo de motores: o que aprendeu com o acervo e com os motores cadastrados, para a calculadora e o cadastro.
 * O treino roda sozinho (services/modeloMotores.service.js); o admin vê as versões e pode mandar treinar agora.
 */
import { conferirComModeloAtivo, estadoDoModelo, preverComModeloAtivo, treinarAgora } from "../../services/modeloMotores.service.js";

const texto = (v, max = 80) => (typeof v === "string" ? v.slice(0, max) : undefined);
const numero = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : undefined);

/** GET /modelo-motores: se o modelo está pronto, a versão e com quantos motores treinou. */
export async function verModelo(_req, res) {
  const e = await estadoDoModelo();
  res.json({
    success: true,
    pronto: e.pronto,
    treinando: e.treinando,
    versao: e.ativo?.versao ?? null,
    treinadoEm: e.ativo?.treinadoEm ?? null,
    motores: e.ativo?.motores ?? null,
  });
}

/** POST /modelo-motores/prever: sugestões para a entrada da calculadora (pelo núcleo). */
export async function preverModelo(req, res) {
  const b = req.body || {};
  if (!b.entrada || typeof b.entrada !== "object" || Array.isArray(b.entrada)) {
    return res.status(400).json({ success: false, codigo: "entrada", message: "Mande as medidas do motor (entrada)." });
  }
  const extra = { marca: texto(b.marca), aplicacao: texto(b.aplicacao), diametroExterno: numero(b.diametroExterno), diametroRotor: numero(b.diametroRotor), cv: numero(b.cv), corrente: numero(b.corrente) };
  const r = await preverComModeloAtivo(b.entrada, extra);
  res.json({ success: true, ...r });
}

/** POST /modelo-motores/conferir: confere um cadastro (antes de salvar) e sugere o que falta. */
export async function conferirMotorModelo(req, res) {
  const m = req.body?.motor;
  if (!m || typeof m !== "object" || Array.isArray(m)) return res.status(400).json({ success: false, codigo: "motor", message: "Mande o motor para conferir." });
  const r = await conferirComModeloAtivo(m);
  res.json({ success: true, ...r });
}

/** GET /admin/modelo-motores: versões guardadas, medidas de cada uma e o próximo treino. */
export async function verModeloAdmin(_req, res) {
  res.json({ success: true, ...(await estadoDoModelo({ completo: true })) });
}

/** POST /admin/modelo-motores/treinar: treina agora (roda em segundo plano; a tela acompanha pelo GET). */
export async function treinarModeloAdmin(_req, res) {
  treinarAgora("pedido do admin").catch(() => {});
  res.status(202).json({ success: true, message: "O treino começou. Leva uns minutos; a versão nova aparece aqui quando terminar." });
}
