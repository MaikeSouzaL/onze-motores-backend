/**
 * Armazenamento de arquivos enviados pelo app novo (o backend sobe ao Drive com as
 * credenciais DO SERVIDOR; o app não leva nenhuma credencial).
 *
 * Provedor padrão = Google Drive (googleDrive.service.js, credenciais por env).
 * Nos testes o provedor é trocado por um falso via definirProvedorArmazenamento().
 */
import { Readable } from "node:stream";
import crypto from "node:crypto";
import path from "node:path";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { google } from "googleapis";

function pastaId() {
  return process.env.GOOGLE_DRIVE_FOLDER_ID || process.env.DRIVE_BACKUP_FOLDER_ID || "";
}

function chavePrivada() {
  const raw = process.env.GOOGLE_PRIVATE_KEY || process.env.GOOGLE_DRIVE_PRIVATE_KEY;
  return raw ? raw.replace(/\\n/g, "\n") : undefined;
}

/** Há credenciais + pasta configuradas? (mesmos nomes de env que o resto do backend já usa) */
function driveConfigurado() {
  if (!pastaId()) return false;
  const sa =
    (process.env.GOOGLE_CLIENT_EMAIL || process.env.GOOGLE_DRIVE_CLIENT_EMAIL) && chavePrivada();
  const oauth =
    process.env.DRIVE_CLIENT_ID && process.env.DRIVE_CLIENT_SECRET && process.env.DRIVE_REFRESH_TOKEN;
  return !!(sa || oauth);
}

function clienteDrive() {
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
  disponivel: driveConfigurado,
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
};

/**
 * Provedor em disco, SÓ para desenvolvimento e QA (ARMAZENAMENTO=local). Evita gravar fotos de
 * teste no Drive real. Em produção a variável não existe e o padrão continua sendo o Drive.
 *   ARMAZENAMENTO_PASTA     pasta dos arquivos (padrão ./uploads-local)
 *   ARMAZENAMENTO_URL_BASE  endereço que o celular enxerga (ex.: http://192.168.1.8:4882)
 */
const EXT_LOCAL = { "image/jpeg": "jpg", "image/png": "png", "application/pdf": "pdf" };
const MIME_LOCAL = { jpg: "image/jpeg", png: "image/png", pdf: "application/pdf" };
export const ID_LOCAL = /^[a-f0-9]{24}\.(jpg|png|pdf)$/;

export function armazenamentoLocal() {
  return (process.env.ARMAZENAMENTO || "drive").trim().toLowerCase() === "local";
}

function pastaLocal() {
  return path.resolve(process.env.ARMAZENAMENTO_PASTA || "uploads-local");
}

const provedorLocal = {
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
};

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

const provedorPadrao = () => (armazenamentoLocal() ? provedorLocal : provedorDrive);

let provedor = provedorPadrao();
export function definirProvedorArmazenamento(p) {
  provedor = p || provedorPadrao();
}
export function obterProvedorArmazenamento() {
  return provedor;
}

/** URL no mesmo formato que o app antigo grava (no modo local, o mesmo "?id=" aponta para esta API). */
export function urlDoArquivo(id) {
  if (provedor === provedorLocal) {
    const base = (process.env.ARMAZENAMENTO_URL_BASE || "").replace(/\/+$/, "");
    return `${base}/api/arquivos-locais?id=${encodeURIComponent(id)}`;
  }
  return `https://drive.google.com/uc?export=view&id=${id}`;
}
