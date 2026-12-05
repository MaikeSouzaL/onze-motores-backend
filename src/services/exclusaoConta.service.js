/**
 * Exclusão de conta (exigência da Google Play e da LGPD).
 *
 * Apaga tudo o que pertence ao uid, em todas as coleções do usuário, e os arquivos físicos (fotos, PDFs).
 * Fica de fora:
 *   - acervo de fábrica (AcervoMotor/AcervoFoto): não é do usuário;
 *   - PaymentReceipt: obrigação fiscal. O recibo é mantido, mas sem ligação com a pessoa (uid trocado por um
 *     código sem volta e dados de contato removidos).
 * É idempotente: rodar de novo sobre um uid já apagado devolve só zeros.
 */

import crypto from "node:crypto";
import User from "../models/User.js";
import Subscription from "../models/Subscription.js";
import Motor from "../models/Motor.js";
import Client from "../models/Client.js";
import Empresa from "../models/Empresa.js";
import Funcionario from "../models/Funcionario.js";
import Favorite from "../models/Favorite.js";
import FavoritoAcervo from "../models/FavoritoAcervo.js";
import SavedPDF from "../models/SavedPDF.js";
import SavedSchema from "../models/SavedSchema.js";
import PdfConfig from "../models/PdfConfig.js";
import SignatureConfig from "../models/SignatureConfig.js";
import UsoDiario from "../models/UsoDiario.js";
import UserPushToken from "../models/UserPushToken.js";
import Notification from "../models/Notification.js";
import TermoRetirada from "../models/TermoRetirada.js";
import TermoNotificationDismiss from "../models/TermoNotificationDismiss.js";
import EsquemaPedido from "../models/EsquemaPedido.js";
import Arquivo from "../models/Arquivo.js";
import PaymentReceipt from "../models/PaymentReceipt.js";
import { ID_BANCO, idDaUrlGuardada, obterProvedorArmazenamento } from "./armazenamento.service.js";
import { calcularEstadoPlano } from "../utils/planoUtils.js";
import { escapeRegExp } from "../utils/seguranca.js";

/** [nome no resumo, modelo, campo que guarda o uid] */
const COLECOES = [
  ["motores", Motor, "uid"],
  ["clientes", Client, "uid"],
  ["empresas", Empresa, "uid"],
  ["funcionarios", Funcionario, "uid"],
  ["favoritos", Favorite, "uid"],
  ["favoritosAcervo", FavoritoAcervo, "uid"],
  ["pdfsSalvos", SavedPDF, "uid"],
  ["esquemasSalvos", SavedSchema, "uid"],
  ["configPdf", PdfConfig, "uid"],
  ["configAssinatura", SignatureConfig, "uid"],
  ["usoDiario", UsoDiario, "uid"],
  ["tokensPush", UserPushToken, "userId"],
  ["notificacoes", Notification, "uid"],
  ["termosRetirada", TermoRetirada, "uid"],
  ["termosDispensados", TermoNotificationDismiss, "uid"],
  ["pedidosEsquema", EsquemaPedido, "uid"],
  ["assinaturas", Subscription, "uid"],
];

/** Onde os documentos do usuário citam fotos e PDFs guardados (URL com "?id=" ou o id solto). */
const CAMPOS_ARQUIVO = [
  [Motor, ["fotoPlacaUrl", "fotosMotorUrls", "pdfMotorUrl"], ["pdfMotorId"]],
  [Client, ["fotos"], []],
  [Empresa, ["logo"], []],
  [SavedPDF, ["fileUrl"], ["driveFileId"]],
  [TermoRetirada, ["thumbUrl"], ["thumbDriveFileId"]],
];

/** Ids dos arquivos guardados no banco que os documentos do uid citam. */
async function idsCitadosPeloUsuario(uid) {
  const ids = new Set();
  for (const [Modelo, urls, soltos] of CAMPOS_ARQUIVO) {
    const docs = await Modelo.find({ uid })
      .select([...urls, ...soltos].join(" "))
      .lean();
    for (const d of docs) {
      for (const c of urls) for (const v of [d[c]].flat()) if (idDaUrlGuardada(v)) ids.add(idDaUrlGuardada(v));
      for (const c of soltos) if (ID_BANCO.test(String(d[c] ?? ""))) ids.add(d[c]);
    }
  }
  return ids;
}

/** Outra conta também usa o arquivo? (ex.: motor duplicado no painel leva as mesmas fotos) */
async function usadoPorOutraConta(id, uid) {
  const rx = new RegExp(`[?&]id=${escapeRegExp(id)}(?:[&#]|$)`);
  for (const [Modelo, urls, soltos] of CAMPOS_ARQUIVO) {
    const ou = [...urls.map((c) => ({ [c]: rx })), ...soltos.map((c) => ({ [c]: id }))];
    if (await Modelo.exists({ uid: { $ne: uid }, $or: ou })) return true;
  }
  return false;
}

/** Campos de contato que, se existirem num recibo, são removidos. */
const CAMPOS_CONTATO_RECIBO = ["nome", "name", "email", "telefone", "phone", "customerEmail", "customerName", "stripeCustomerId"];

/** Código sem volta que substitui o uid nos recibos mantidos. */
export function uidAnonimo(uid) {
  return `excluido-${crypto.createHash("sha256").update(`onze-excluido:${uid}`).digest("hex").slice(0, 24)}`;
}

/**
 * A assinatura está viva em algum provedor e continuaria cobrando? (o app avisa para cancelar antes)
 * Deve ser chamada ANTES de apagar os dados.
 */
export async function assinaturasAtivasDoUsuario(uid, agora = new Date()) {
  const sub = await Subscription.findOne({ uid }).lean();
  if (!sub) return { play: false, stripe: false };
  const premium = calcularEstadoPlano(sub, agora).isPremium;
  const cobrando = (premium && sub.status !== "canceled") || sub.status === "past_due";
  const play = sub.provider === "google_play" && !!sub.googlePlay?.purchaseToken && cobrando && sub.googlePlay.autoRenewing !== false;
  const stripe = !!sub.stripeSubscriptionId && sub.provider !== "google_play" && premium && sub.status === "active";
  return { play, stripe };
}

/**
 * Apaga os dados do uid. Retorna o resumo de contagens.
 * O User é o último a sair: se algo falhar no meio, ele ainda existe e o pedido pode ser repetido.
 */
export async function apagarDadosDaConta(uid) {
  if (typeof uid !== "string" || !uid.trim()) throw new Error("uid obrigatório");
  const resumo = {};

  // Arquivos físicos: os registrados no nome do uid e os que os documentos dele citam. O que outra conta também
  // usa fica. Falha em um arquivo não impede a exclusão: vai para o log.
  const arquivos = await Arquivo.find({ uid }).select("driveId").lean();
  const ids = new Set([...arquivos.map((a) => a.driveId), ...(await idsCitadosPeloUsuario(uid))]);
  const provedor = obterProvedorArmazenamento();
  let removidos = 0;
  let falhas = 0;
  let mantidos = 0;
  for (const id of ids) {
    try {
      if (await usadoPorOutraConta(id, uid)) {
        mantidos += 1;
        continue;
      }
      await provedor.apagar(id);
      removidos += 1;
    } catch (e) {
      falhas += 1;
      console.error(`[EXCLUSAO] não foi possível apagar o arquivo ${id}:`, e?.message || e);
    }
  }
  resumo.arquivos = (await Arquivo.deleteMany({ uid })).deletedCount;
  resumo.arquivosFisicosRemovidos = removidos;
  resumo.arquivosFisicosComFalha = falhas;
  resumo.arquivosMantidosPorOutraConta = mantidos;

  for (const [nome, Modelo, campo] of COLECOES) {
    resumo[nome] = (await Modelo.deleteMany({ [campo]: uid })).deletedCount;
  }

  // Recibos: ficam, sem ligação com a pessoa.
  const anonimo = uidAnonimo(uid);
  const unset = Object.fromEntries(CAMPOS_CONTATO_RECIBO.map((c) => [c, ""]));
  const r = await PaymentReceipt.collection.updateMany({ uid }, { $set: { uid: anonimo, anonimizado: true }, $unset: unset });
  resumo.recibosAnonimizados = r.modifiedCount;

  resumo.usuarios = (await User.deleteMany({ uid })).deletedCount;
  return resumo;
}
