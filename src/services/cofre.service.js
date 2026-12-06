/**
 * Cofre de segredos que o admin cola pelo painel (hoje: a chave do Stripe, pedido do dono em 06/12/2026 para ligar o
 * Stripe pelo celular). Fica no banco cifrado (AES-256-GCM) com uma chave que só existe no servidor:
 *   - COFRE_CHAVE no .env (32 bytes em base64), ou
 *   - o arquivo COFRE_ARQUIVO (padrão: .cofre-chave na pasta do servidor), criado sozinho com permissão 0600 e fora do git.
 * O backup do banco (que vai para o Drive) leva só o texto cifrado. Nada daqui vai para log nem para resposta.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import mongoose from "mongoose";

const esquema = new mongoose.Schema(
  {
    nome: { type: String, required: true, unique: true },
    cifrado: { type: String, required: true },
    atualizadoPor: { type: String },
  },
  { timestamps: true, collection: "cofre" }
);
const Cofre = mongoose.models.Cofre || mongoose.model("Cofre", esquema);

let chaveMestra = null;

function lerChaveMestra() {
  if (chaveMestra) return chaveMestra;
  const doEnv = String(process.env.COFRE_CHAVE || "").trim();
  let base64 = doEnv;
  if (!base64) {
    const arquivo = process.env.COFRE_ARQUIVO || path.join(process.cwd(), ".cofre-chave");
    try {
      fs.writeFileSync(arquivo, crypto.randomBytes(32).toString("base64"), { mode: 0o600, flag: "wx" });
    } catch (e) {
      if (e?.code !== "EEXIST") throw e;
    }
    base64 = fs.readFileSync(arquivo, "utf8").trim();
  }
  const chave = Buffer.from(base64, "base64");
  if (chave.length !== 32) throw new Error("A chave do cofre precisa ter 32 bytes (base64).");
  chaveMestra = chave;
  return chave;
}

function cifrar(valor) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", lerChaveMestra(), iv);
  const dados = Buffer.concat([c.update(JSON.stringify(valor), "utf8"), c.final()]);
  return ["v1", iv.toString("base64"), c.getAuthTag().toString("base64"), dados.toString("base64")].join(":");
}

function decifrar(texto) {
  const [versao, iv, tag, dados] = String(texto).split(":");
  if (versao !== "v1" || !iv || !tag || !dados) throw new Error("formato desconhecido");
  const d = crypto.createDecipheriv("aes-256-gcm", lerChaveMestra(), Buffer.from(iv, "base64"));
  d.setAuthTag(Buffer.from(tag, "base64"));
  return JSON.parse(Buffer.concat([d.update(Buffer.from(dados, "base64")), d.final()]).toString("utf8"));
}

/** Guarda (ou troca) um segredo. `valor` é um objeto simples. */
export async function guardarSegredo(nome, valor, atualizadoPor) {
  await Cofre.updateOne({ nome }, { $set: { cifrado: cifrar(valor), atualizadoPor } }, { upsert: true });
}

/** O segredo guardado, ou null (não existe, ou a chave do cofre mudou e ele não abre mais). */
export async function lerSegredo(nome) {
  const doc = await Cofre.findOne({ nome }).lean();
  if (!doc) return null;
  try {
    return decifrar(doc.cifrado);
  } catch {
    console.warn(`[COFRE] O segredo "${nome}" não abre com a chave atual do cofre: cole de novo pelo painel.`);
    return null;
  }
}

/** Testes: esquece a chave do cofre em memória (para trocar COFRE_CHAVE entre testes). */
export function esquecerChaveDoCofre() {
  chaveMestra = null;
}
