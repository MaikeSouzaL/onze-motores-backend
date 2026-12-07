/**
 * Exclusão de conta pedida no app, com 30 dias para voltar atrás (pedido do dono em 07/12/2026).
 *
 *   1. O pedido chega com a assinatura feita na tela e a foto do fim da prova de vida (gestos com o rosto).
 *   2. A conta some na hora: o servidor recusa tudo menos /me e o cancelamento, os motores dela saem do catálogo e os
 *      avisos do celular param.
 *   3. Quem entra de novo dentro dos 30 dias vê "Bem-vindo de volta" e pode cancelar: tudo volta como estava, e a
 *      assinatura e a foto saem do registro na hora.
 *   4. Passados os 30 dias, a tarefa de hora em hora apaga tudo (apagarDadosDaConta). O registro do pedido fica como
 *      prova por 5 anos e depois some sozinho (índice TTL).
 */
import User from "../models/User.js";
import ExclusaoConta from "../models/ExclusaoConta.js";
import UserPushToken from "../models/UserPushToken.js";
import { apagarDadosDaConta } from "./exclusaoConta.service.js";

export const DIAS_PARA_APAGAR = 30;
export const ANOS_GUARDAR_PROVA = 5;
/** Registro de um pedido cancelado: fica só com datas (sem assinatura nem foto) por 6 meses. */
const DIAS_GUARDAR_CANCELADA = 180;
const DIA = 24 * 60 * 60 * 1000;

const TIPOS = {
  "image/png": (b) => b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47,
  "image/jpeg": (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
};

/**
 * Lê uma imagem "data:image/...;base64,..." e confere o tipo pelos primeiros bytes.
 * Devolve { mime, dados } ou null se não for imagem aceita, vier vazia ou passar do limite.
 */
export function lerImagem(dataUrl, aceitos, limiteBytes) {
  if (typeof dataUrl !== "string") return null;
  const m = /^data:(image\/[a-z]+);base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl.trim());
  if (!m) return null;
  const mime = m[1] === "image/jpg" ? "image/jpeg" : m[1];
  if (!aceitos.includes(mime) || !TIPOS[mime]) return null;
  const dados = Buffer.from(m[2].replace(/\s+/g, ""), "base64");
  if (dados.length < 100 || dados.length > limiteBytes) return null;
  if (!TIPOS[mime](dados)) return null;
  return { mime, dados };
}

const somarDias = (d, dias) => new Date(d.getTime() + dias * DIA);
const somarAnos = (d, anos) => {
  const r = new Date(d);
  r.setUTCFullYear(r.getUTCFullYear() + anos);
  return r;
};

/** O pedido aberto do uid, sem as imagens. */
export function pedidoAberto(uid) {
  return ExclusaoConta.findOne({ uid, situacao: "agendada" }).select("-assinatura -selfie").lean();
}

/**
 * Agenda a exclusão. Se já existe um pedido aberto, devolve o mesmo (dois toques não criam dois pedidos nem mudam a
 * data). Devolve { pedidaEm, apagarEm, novo }.
 */
export async function agendarExclusao({ user, assinatura, nomeAssinatura = "", selfie, gestos, concluidaEm, app = {}, ip = "", agora = new Date() }) {
  const uid = user.uid;
  const existente = await pedidoAberto(uid);
  if (existente) return { pedidaEm: existente.pedidaEm, apagarEm: existente.apagarEm, novo: false };

  const pedidaEm = agora;
  const apagarEm = somarDias(agora, DIAS_PARA_APAGAR);
  try {
    await ExclusaoConta.create({
      uid,
      email: user.email || "",
      nome: user.name || "",
      situacao: "agendada",
      pedidaEm,
      apagarEm,
      nomeAssinatura: String(nomeAssinatura || "").slice(0, 120),
      assinatura,
      selfie,
      provaDeVida: { gestos, concluidaEm },
      app: { versao: String(app.versao || "").slice(0, 30), plataforma: String(app.plataforma || "").slice(0, 20) },
      ip: String(ip || "").slice(0, 64),
    });
  } catch (e) {
    // Outro pedido do mesmo uid entrou ao mesmo tempo (índice único dos abertos): vale o que entrou primeiro.
    if (e?.code === 11000) {
      const outro = await pedidoAberto(uid);
      if (outro) return { pedidaEm: outro.pedidaEm, apagarEm: outro.apagarEm, novo: false };
    }
    throw e;
  }
  await User.updateOne({ uid }, { $set: { exclusaoAgendada: { pedidaEm, apagarEm } } });
  // Sem avisos no celular enquanto a conta está escondida; ao voltar, o app registra o aparelho de novo.
  await UserPushToken.deleteMany({ userId: uid });
  return { pedidaEm, apagarEm, novo: true };
}

/** Volta atrás: a conta reaparece como estava. Devolve true se havia pedido aberto. */
export async function cancelarExclusao(uid, agora = new Date()) {
  const r = await ExclusaoConta.updateMany(
    { uid, situacao: "agendada" },
    { $set: { situacao: "cancelada", canceladaEm: agora, guardarAte: somarDias(agora, DIAS_GUARDAR_CANCELADA) }, $unset: { assinatura: "", selfie: "" } }
  );
  await User.updateOne({ uid }, { $unset: { exclusaoAgendada: "" } });
  return r.modifiedCount > 0;
}

/** Uids com exclusão em andamento: os motores deles não aparecem para as outras contas. */
export function uidsEmExclusao() {
  return ExclusaoConta.distinct("uid", { situacao: { $in: ["agendada", "apagando"] } });
}

/**
 * Apaga as contas cujo prazo acabou. Cada pedido é marcado "apagando" antes (outra execução não pega o mesmo); se a
 * exclusão falhar, volta para "agendada" e é tentada na próxima hora. Um "apagando" parado há mais de 1 hora (o
 * servidor caiu no meio) volta para a fila: apagarDadosDaConta pode rodar de novo sem estrago.
 */
export async function executarExclusoesVencidas(agora = new Date()) {
  await ExclusaoConta.updateMany({ situacao: "apagando", updatedAt: { $lt: new Date(agora.getTime() - 60 * 60 * 1000) } }, { $set: { situacao: "agendada" } });
  const feitas = [];
  const falhas = [];
  const vistos = new Set();
  for (;;) {
    const pedido = await ExclusaoConta.findOneAndUpdate(
      { situacao: "agendada", apagarEm: { $lte: agora }, _id: { $nin: [...vistos] } },
      { $set: { situacao: "apagando" } },
      { sort: { apagarEm: 1 }, new: true, projection: { uid: 1 } }
    ).lean();
    if (!pedido) break;
    vistos.add(pedido._id);
    try {
      const user = await User.findOne({ uid: pedido.uid }).select("role").lean();
      if (user?.role === "admin") throw new Error("conta de administrador não é apagada por aqui");
      const resumo = await apagarDadosDaConta(pedido.uid);
      await ExclusaoConta.updateOne(
        { _id: pedido._id },
        { $set: { situacao: "apagada", apagadaEm: agora, guardarAte: somarAnos(agora, ANOS_GUARDAR_PROVA), resumo } }
      );
      feitas.push(pedido.uid);
    } catch (e) {
      await ExclusaoConta.updateOne({ _id: pedido._id }, { $set: { situacao: "agendada" } });
      falhas.push(pedido.uid);
      console.error(`[EXCLUSAO] não foi possível apagar a conta do pedido ${pedido._id}:`, e?.message || e);
    }
  }
  return { apagadas: feitas.length, falhas: falhas.length };
}

let tarefa = null;

/** Agenda a exclusão das contas vencidas de hora em hora. Só chamar do server.js (nunca nos testes). */
export async function iniciarExclusoesAgendadas() {
  if (tarefa) return;
  const { default: cron } = await import("node-cron");
  const rodar = async () => {
    try {
      const r = await executarExclusoesVencidas();
      if (r.apagadas || r.falhas) console.log(`[EXCLUSAO] contas apagadas no prazo: ${r.apagadas}, falhas: ${r.falhas}`);
    } catch (e) {
      console.error("[EXCLUSAO] erro na tarefa de exclusão:", e?.message || e);
    }
  };
  tarefa = cron.schedule("17 * * * *", rodar);
  console.log("✅ Exclusão de contas no prazo agendada (de hora em hora)");
}
