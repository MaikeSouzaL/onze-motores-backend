/**
 * Cópia das fotos e PDFs que estão no Google Drive para o armazenamento da API (banco), trocando os endereços
 * nos documentos. As cópias do Drive NÃO são apagadas: ficam como reserva até o dono mandar.
 *
 * Usado por scripts/copiarArquivosDoDrive.js. Cada arquivo copiado fica anotado na coleção "copiasdodrive"
 * (id do Drive -> id no banco, com cada endereço trocado), o que permite:
 *   - retomar de onde parou (o que já foi copiado não é baixado de novo);
 *   - desfazer: os documentos voltam a apontar para o Drive (as cópias no banco ficam).
 * A troca de endereço é feita direto na coleção, sem mudar o updatedAt (não conta como edição do usuário).
 */
import axios from "axios";
import mongoose from "mongoose";
import Arquivo from "../models/Arquivo.js";
import { clienteDrive, detectarMime, guardarNoBanco, infoArquivoGuardado, urlArquivoNoBanco, BALDE_MIDIA } from "./armazenamento.service.js";
import crypto from "node:crypto";

/** Onde os documentos guardam endereços de arquivos. `id`: campo com o id solto do Drive, trocado junto. */
export const CAMPOS_COM_ARQUIVO = [
  { colecao: "motors", campo: "fotoPlacaUrl", finalidade: "motor-placa" },
  { colecao: "motors", campo: "fotosMotorUrls", lista: true, finalidade: "motor-foto" },
  { colecao: "motors", campo: "pdfMotorUrl", id: "pdfMotorId", finalidade: "motor-pdf" },
  { colecao: "savedpdfs", campo: "fileUrl", id: "driveFileId", finalidade: "documento" },
  { colecao: "termoretiradas", campo: "thumbUrl", id: "thumbDriveFileId", finalidade: "termo-miniatura" },
  { colecao: "clients", campo: "fotos", lista: true, finalidade: "cliente-foto" },
  { colecao: "empresas", campo: "logo", finalidade: "logo" },
];

const HOST_DRIVE = /^(drive|docs)\.google\.com$|^drive\.usercontent\.google\.com$|(^|\.)googleusercontent\.com$/i;
const RX_DRIVE = /drive\.google\.com|docs\.google\.com|drive\.usercontent\.google\.com|googleusercontent\.com/i;

/** Id do arquivo numa URL do Drive (uc?id=, open?id=, /file/d/<id>/, lh3.../d/<id>); senão null. */
export function idDoDrive(valor) {
  try {
    const u = new URL(String(valor));
    if (!HOST_DRIVE.test(u.hostname)) return null;
    const id = u.searchParams.get("id") || (u.pathname.match(/\/d\/([\w-]{10,})/) || [])[1];
    return id && /^[\w-]{10,200}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

const copias = () => mongoose.connection.db.collection("copiasdodrive");
const colecao = (nome) => mongoose.connection.db.collection(nome);

/** Acesso ao Drive com as credenciais do servidor; se a API recusar, tenta o link público. */
export function driveDoServidor() {
  const drive = clienteDrive();
  const publico = async (id) => {
    const r = await axios.get("https://drive.usercontent.google.com/download", {
      params: { id, export: "download", confirm: "t" },
      responseType: "arraybuffer",
      timeout: 120_000,
      maxContentLength: 60 * 1024 * 1024,
      maxRedirects: 5,
      validateStatus: (s) => s === 200,
    });
    return Buffer.from(r.data);
  };
  return {
    async metadados(id) {
      const r = await drive.files.get({ fileId: id, fields: "id,name,mimeType,size,trashed", supportsAllDrives: true });
      return { nome: r.data.name, mime: r.data.mimeType, tamanho: Number(r.data.size) || 0, naLixeira: !!r.data.trashed };
    },
    async baixar(id) {
      let nome = null;
      try {
        nome = (await this.metadados(id)).nome;
        const r = await drive.files.get({ fileId: id, alt: "media", supportsAllDrives: true }, { responseType: "arraybuffer" });
        return { buffer: Buffer.from(r.data), nome };
      } catch (e) {
        try {
          return { buffer: await publico(id), nome };
        } catch {
          throw e;
        }
      }
    },
  };
}

/** Todas as citações de arquivos do Drive nos documentos: [{ colecao, campo, docId, uid, valor, driveId, ... }]. */
export async function citacoesDoDrive({ uid } = {}) {
  const lista = [];
  for (const c of CAMPOS_COM_ARQUIVO) {
    const filtro = { [c.campo]: RX_DRIVE, ...(uid ? { uid } : {}) };
    const cursor = colecao(c.colecao).find(filtro, { projection: { uid: 1, [c.campo]: 1, ...(c.id ? { [c.id]: 1 } : {}) } });
    for await (const d of cursor) {
      for (const valor of [d[c.campo]].flat()) {
        const driveId = typeof valor === "string" ? idDoDrive(valor) : null;
        if (driveId) lista.push({ ...c, docId: d._id, uid: d.uid ?? null, valor, driveId, idSolto: c.id ? d[c.id] : undefined });
      }
    }
  }
  return lista;
}

async function emParalelo(itens, n, fn) {
  let i = 0;
  const trabalhador = async () => {
    while (i < itens.length) {
      const atual = itens[i++];
      await fn(atual);
    }
  };
  await Promise.all(Array.from({ length: Math.min(n, itens.length) }, trabalhador));
}

/** Copia um arquivo do Drive (ou reaproveita a cópia anotada). Devolve a anotação. */
async function copiarUm(driveId, citacoes, drive) {
  let anot = await copias().findOne({ _id: driveId });
  if (anot?.novoId && (await infoArquivoGuardado(anot.novoId))) return anot;

  const { buffer, nome } = await drive.baixar(driveId);
  const mime = detectarMime(buffer);
  if (!mime) throw new Error("conteúdo não é JPEG, PNG, WebP nem PDF");
  const novoId = anot?.novoId || crypto.randomBytes(16).toString("hex");
  await copias().updateOne({ _id: driveId }, { $set: { novoId, estado: "copiando", em: new Date() } }, { upsert: true });
  // restos de uma cópia interrompida com o mesmo id
  await colecao(`${BALDE_MIDIA}.chunks`).deleteMany({ files_id: novoId });
  const ext = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" }[mime];
  const nomeFinal = String(nome || `${citacoes[0].finalidade}-${novoId}.${ext}`).slice(0, 200);
  await guardarNoBanco({ buffer, mime, nome: nomeFinal, id: novoId, extra: { origem: "drive", driveId } });
  const dono = citacoes.find((c) => c.uid)?.uid;
  if (dono) {
    await Arquivo.updateOne(
      { driveId: novoId },
      { $setOnInsert: { uid: dono, driveId: novoId, url: urlArquivoNoBanco(novoId), finalidade: citacoes[0].finalidade, mime, tamanho: buffer.length, nome: nomeFinal } },
      { upsert: true },
    );
  }
  anot = { _id: driveId, novoId, estado: "copiado", mime, tamanho: buffer.length, nome: nomeFinal, em: new Date() };
  await copias().updateOne({ _id: driveId }, { $set: anot });
  return anot;
}

/** Troca o endereço numa citação e anota a troca (para desfazer). */
async function trocarEndereco(c, anot) {
  const para = urlArquivoNoBanco(anot.novoId);
  const set = {};
  let filtro;
  let opcoes = {};
  if (c.lista) {
    set[`${c.campo}.$[e]`] = para;
    filtro = { _id: c.docId, [c.campo]: c.valor };
    opcoes = { arrayFilters: [{ e: c.valor }] };
  } else {
    set[c.campo] = para;
    filtro = { _id: c.docId, [c.campo]: c.valor };
  }
  const idTrocado = c.id && c.idSolto === c.driveId;
  if (idTrocado) set[c.id] = anot.novoId;
  const r = await colecao(c.colecao).updateOne(filtro, { $set: set }, opcoes);
  if (r.modifiedCount) {
    await copias().updateOne(
      { _id: c.driveId },
      { $push: { trocas: { colecao: c.colecao, docId: c.docId, campo: c.campo, lista: !!c.lista, de: c.valor, para, campoId: idTrocado ? c.id : null, em: new Date() } } },
    );
  }
  return r.modifiedCount;
}

/**
 * Simula (padrão) ou aplica a cópia. `drive` = { metadados(id), baixar(id) } (troca nos testes).
 * Devolve o resumo; `log` recebe linhas de andamento.
 */
export async function copiarArquivosDoDrive({ aplicar = false, limite = Infinity, uid, drive, log = () => {}, paralelo = 4 } = {}) {
  const citacoes = await citacoesDoDrive({ uid });
  const porId = new Map();
  for (const c of citacoes) porId.set(c.driveId, [...(porId.get(c.driveId) || []), c]);
  const ids = [...porId.keys()].slice(0, limite);
  const resumo = { modo: aplicar ? "aplicar" : "simulacao", citacoes: citacoes.length, arquivos: ids.length, porCampo: {}, bytes: 0, copiados: 0, reaproveitados: 0, enderecosTrocados: 0, falhas: [] };
  for (const c of citacoes) resumo.porCampo[`${c.colecao}.${c.campo}`] = (resumo.porCampo[`${c.colecao}.${c.campo}`] || 0) + 1;
  let feitos = 0;

  await emParalelo(ids, paralelo, async (driveId) => {
    const lista = porId.get(driveId);
    try {
      if (!aplicar) {
        const anot = await copias().findOne({ _id: driveId, estado: "copiado" });
        if (anot && (await infoArquivoGuardado(anot.novoId))) {
          resumo.reaproveitados += 1;
          resumo.bytes += anot.tamanho || 0;
        } else {
          const m = await drive.metadados(driveId);
          resumo.bytes += m.tamanho || 0;
          if (m.naLixeira) resumo.falhas.push({ driveId, onde: `${lista[0].colecao}.${lista[0].campo}`, erro: "está na lixeira do Drive (ainda dá para copiar)" });
        }
      } else {
        const antes = await copias().findOne({ _id: driveId, estado: "copiado" });
        const anot = await copiarUm(driveId, lista, drive);
        if (antes?.novoId === anot.novoId) resumo.reaproveitados += 1;
        else resumo.copiados += 1;
        resumo.bytes += anot.tamanho || 0;
        for (const c of lista) {
          const n = await trocarEndereco(c, anot); // não somar com "+= await": em paralelo perde contagem
          resumo.enderecosTrocados += n;
        }
      }
    } catch (e) {
      resumo.falhas.push({ driveId, onde: `${lista[0].colecao}.${lista[0].campo}`, erro: String(e?.message || e).slice(0, 200) });
    }
    feitos += 1;
    if (feitos % 25 === 0 || feitos === ids.length) log(`${feitos}/${ids.length} arquivos`);
  });
  return resumo;
}

/** Volta os endereços trocados para os do Drive (as cópias no banco ficam). */
export async function desfazerCopiaDoDrive({ log = () => {} } = {}) {
  const resumo = { enderecosVoltados: 0, anotacoes: 0 };
  for await (const anot of copias().find({ "trocas.0": { $exists: true } })) {
    resumo.anotacoes += 1;
    for (const t of [...anot.trocas].reverse()) {
      const set = t.lista ? { [`${t.campo}.$[e]`]: t.de } : { [t.campo]: t.de };
      if (t.campoId) set[t.campoId] = anot._id;
      const r = await colecao(t.colecao).updateOne({ _id: t.docId, [t.campo]: t.para }, { $set: set }, t.lista ? { arrayFilters: [{ e: t.para }] } : {});
      resumo.enderecosVoltados += r.modifiedCount;
    }
    await copias().updateOne({ _id: anot._id }, { $set: { trocas: [], desfeitoEm: new Date() } });
  }
  log(`${resumo.enderecosVoltados} endereços voltaram para o Drive`);
  return resumo;
}
