/**
 * Armazenamento das fotos e PDFs enviados pelo app e pelo painel. O app não leva nenhuma credencial:
 * manda o arquivo para a API (POST /api/v2/arquivos) e a API guarda.
 *
 * Onde guarda (variável ARMAZENAMENTO):
 *   banco  (padrão) no próprio MongoDB, em GridFS (coleções "midia.files" e "midia.chunks"), como as fotos
 *          do acervo. Servido em público por GET /api/v2/midia/arquivo?id=<id>.
 *   drive  Google Drive com as credenciais do servidor (como era até dez/2026; só se pedirem de volta).
 *   local  disco, SÓ para desenvolvimento e QA.
 * Nos testes o provedor é trocado por um falso via definirProvedorArmazenamento().
 *
 * O id de cada arquivo no banco é aleatório (128 bits): quem não tem o endereço não acha o arquivo, como no
 * "qualquer pessoa com o link" do Drive. O endereço mantém o "?id=" das URLs antigas do Drive, então o app
 * (que tira o id do "?id=" para apagar) e a conferência de dono (rx "[?&]id=") continuam valendo.
 */
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import crypto from "node:crypto";
import path from "node:path";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import mongoose from "mongoose";
import { google } from "googleapis";

/** Endereço público da API (o que o celular enxerga). */
export function urlBaseArmazenamento() {
  return (process.env.ARMAZENAMENTO_URL_BASE || "https://api.onzemotores.com.br").trim().replace(/\/+$/, "");
}

/** Tipo real pelo conteúdo (magic bytes): só estes tipos entram e saem do armazenamento. */
export function detectarMime(buf) {
  if (!buf || buf.length < 3) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (buf.length >= 5 && buf.subarray(0, 5).toString("latin1") === "%PDF-") return "application/pdf";
  if (buf.length >= 12 && buf.subarray(0, 4).toString("latin1") === "RIFF" && buf.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  return null;
}

// ---------------------------------------------------------------- Google Drive (antigo)

function pastaId() {
  return process.env.GOOGLE_DRIVE_FOLDER_ID || process.env.DRIVE_BACKUP_FOLDER_ID || "";
}

function chavePrivada() {
  const raw = process.env.GOOGLE_PRIVATE_KEY || process.env.GOOGLE_DRIVE_PRIVATE_KEY;
  return raw ? raw.replace(/\\n/g, "\n") : undefined;
}

/** Há credenciais do Drive no servidor? (mesmos nomes de env que o resto do backend já usa) */
export function driveConfigurado({ exigirPasta = true } = {}) {
  if (exigirPasta && !pastaId()) return false;
  const sa = (process.env.GOOGLE_CLIENT_EMAIL || process.env.GOOGLE_DRIVE_CLIENT_EMAIL) && chavePrivada();
  const oauth = process.env.DRIVE_CLIENT_ID && process.env.DRIVE_CLIENT_SECRET && process.env.DRIVE_REFRESH_TOKEN;
  return !!(sa || oauth);
}

export function clienteDrive() {
  const email = process.env.GOOGLE_CLIENT_EMAIL || process.env.GOOGLE_DRIVE_CLIENT_EMAIL;
  const key = chavePrivada();
  if (email && key) {
    const auth = new google.auth.JWT({ email, key, scopes: ["https://www.googleapis.com/auth/drive"] });
    return google.drive({ version: "v3", auth });
  }
  const oauth2 = new google.auth.OAuth2(process.env.DRIVE_CLIENT_ID, process.env.DRIVE_CLIENT_SECRET);
  oauth2.setCredentials({ refresh_token: process.env.DRIVE_REFRESH_TOKEN });
  return google.drive({ version: "v3", auth: oauth2 });
}

const provedorDrive = {
  nome: "drive",
  disponivel: () => driveConfigurado(),
  async enviar({ buffer, mime, nome }) {
    const drive = clienteDrive();
    const r = await drive.files.create({
      requestBody: { name: nome, parents: [pastaId()] },
      media: { mimeType: mime, body: Readable.from(buffer) },
      fields: "id",
    });
    const id = r.data.id;
    // Mesmo comportamento do app antigo: link legível por quem tiver a URL (ver DEPLOY.md, D-017)
    await drive.permissions.create({ fileId: id, requestBody: { role: "reader", type: "anyone" } });
    return { id };
  },
  async apagar(id) {
    await clienteDrive().files.delete({ fileId: id });
  },
  async renomear(id, nome) {
    await clienteDrive().files.update({ fileId: id, requestBody: { name: nome }, fields: "id" });
  },
  url: (id) => `https://drive.google.com/uc?export=view&id=${id}`,
};

// ---------------------------------------------------------------- banco (padrão)

export const ID_BANCO = /^[a-f0-9]{32}$/;
export const BALDE_MIDIA = "midia";

function balde() {
  return new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: BALDE_MIDIA });
}

/** Dados do arquivo no banco (sem o conteúdo), ou null. */
export async function infoArquivoGuardado(id) {
  if (!ID_BANCO.test(String(id)) || mongoose.connection.readyState !== 1) return null;
  const f = await mongoose.connection.db.collection(`${BALDE_MIDIA}.files`).findOne({ _id: String(id) });
  if (!f) return null;
  return { id: f._id, nome: f.filename, mime: f.metadata?.mime || "application/octet-stream", tamanho: f.length, criadoEm: f.uploadDate };
}

/** Fluxo de leitura do conteúdo (chame infoArquivoGuardado antes para saber se existe). */
export function abrirArquivoGuardado(id) {
  return balde().openDownloadStream(String(id));
}

/** Guarda no banco com um id escolhido (a cópia do Drive usa para retomar sem duplicar). */
export async function guardarNoBanco({ buffer, mime, nome, id = crypto.randomBytes(16).toString("hex"), extra = {} }) {
  if (!ID_BANCO.test(id)) throw new Error("id inválido para o armazenamento");
  const real = detectarMime(buffer);
  if (!real) throw new Error("tipo de arquivo não suportado");
  await pipeline(Readable.from([buffer]), balde().openUploadStreamWithId(id, String(nome || `arquivo-${id}`).slice(0, 200), { metadata: { mime: real, ...extra } }));
  return { id, mime: real, tamanho: buffer.length };
}

const provedorBanco = {
  nome: "banco",
  disponivel: () => mongoose.connection.readyState === 1,
  async enviar({ buffer, mime, nome }) {
    const { id } = await guardarNoBanco({ buffer, mime, nome });
    return { id };
  },
  /** Id antigo do Drive é ignorado: a cópia no Drive fica guardada como reserva até o dono mandar apagar. */
  async apagar(id) {
    if (!ID_BANCO.test(String(id))) return;
    try {
      await balde().delete(String(id));
    } catch (e) {
      if (!/not found/i.test(String(e?.message))) throw e;
    }
  },
  async renomear(id, nome) {
    if (!ID_BANCO.test(String(id)) || !nome) return;
    try {
      await balde().rename(String(id), String(nome).slice(0, 200));
    } catch (e) {
      if (!/not found/i.test(String(e?.message))) throw e;
    }
  },
  url: (id) => `${urlBaseArmazenamento()}/api/v2/midia/arquivo?id=${id}`,
};

/** URL pública de um arquivo guardado no banco (vale qualquer que seja o provedor em uso). */
export const urlArquivoNoBanco = (id) => provedorBanco.url(id);

// ---------------------------------------------------------------- disco (só desenvolvimento)

/**
 * Provedor em disco, SÓ para desenvolvimento e QA (ARMAZENAMENTO=local).
 *   ARMAZENAMENTO_PASTA     pasta dos arquivos (padrão ./uploads-local)
 *   ARMAZENAMENTO_URL_BASE  endereço que o celular enxerga (ex.: http://192.168.1.8:4882)
 */
const EXT_LOCAL = { "image/jpeg": "jpg", "image/png": "png", "application/pdf": "pdf" };
const MIME_LOCAL = { jpg: "image/jpeg", png: "image/png", pdf: "application/pdf" };
export const ID_LOCAL = /^[a-f0-9]{24}\.(jpg|png|pdf)$/;

function modo() {
  const m = (process.env.ARMAZENAMENTO || "banco").trim().toLowerCase();
  return ["local", "drive"].includes(m) ? m : "banco";
}

export function armazenamentoLocal() {
  return modo() === "local";
}

function pastaLocal() {
  return path.resolve(process.env.ARMAZENAMENTO_PASTA || "uploads-local");
}

const provedorLocal = {
  nome: "local",
  disponivel: () => true,
  async enviar({ buffer, mime }) {
    const ext = EXT_LOCAL[mime];
    if (!ext) throw new Error("tipo não suportado no armazenamento local");
    const id = `${crypto.randomBytes(12).toString("hex")}.${ext}`;
    await mkdir(pastaLocal(), { recursive: true });
    await writeFile(path.join(pastaLocal(), id), buffer);
    return { id };
  },
  async apagar(id) {
    if (!ID_LOCAL.test(id)) return;
    await unlink(path.join(pastaLocal(), id)).catch(() => undefined);
  },
  /** O arquivo em disco não tem nome próprio; o nome novo fica só no banco. */
  async renomear() {},
  url: (id) => `${urlBaseLocal()}/api/arquivos-locais?id=${encodeURIComponent(id)}`,
};

function urlBaseLocal() {
  return (process.env.ARMAZENAMENTO_URL_BASE || "").replace(/\/+$/, "");
}

/** Lê um arquivo do armazenamento local (null se o modo local está desligado ou o id é inválido). */
export async function lerArquivoLocal(id) {
  if (!armazenamentoLocal() || !ID_LOCAL.test(String(id))) return null;
  try {
    const buffer = await readFile(path.join(pastaLocal(), id));
    return { buffer, mime: MIME_LOCAL[id.split(".").pop()] };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- escolha do provedor

const provedorPadrao = () => ({ local: provedorLocal, drive: provedorDrive, banco: provedorBanco })[modo()];

let provedor = provedorPadrao();
export function definirProvedorArmazenamento(p) {
  provedor = p || provedorPadrao();
}
export function obterProvedorArmazenamento() {
  return provedor;
}
/** Os envios ainda vão para o Google Drive? (só com ARMAZENAMENTO=drive) */
export function armazenamentoNoDrive() {
  return provedor === provedorDrive;
}

/** URL pública do arquivo (no banco: https://api.../api/v2/midia/arquivo?id=<id>). */
export function urlDoArquivo(id) {
  return (provedor.url || provedorBanco.url)(id);
}

/** Id do arquivo se a URL é de um arquivo guardado no banco por esta API; senão null. */
export function idDaUrlGuardada(valor) {
  try {
    const u = new URL(String(valor));
    if (u.pathname !== "/api/v2/midia/arquivo" || u.username || u.password) return null;
    const base = new URL(urlBaseArmazenamento());
    if (u.host !== base.host || !["https:", base.protocol].includes(u.protocol)) return null;
    const id = u.searchParams.get("id");
    return ID_BANCO.test(id || "") ? id : null;
  } catch {
    return null;
  }
}

/** Lê inteiro um arquivo guardado no banco (para anexar a PDFs). null se não existe ou passa do limite. */
export async function lerArquivoGuardado(id, { maxBytes = 30 * 1024 * 1024 } = {}) {
  const info = await infoArquivoGuardado(id);
  if (!info || info.tamanho > maxBytes) return null;
  const partes = [];
  for await (const parte of abrirArquivoGuardado(id)) partes.push(parte);
  return { ...info, buffer: Buffer.concat(partes) };
}
