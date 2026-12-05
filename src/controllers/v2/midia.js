/**
 * Imagens de conteúdo do app 2.0, servidas pela API (o app não leva foto de conteúdo embutida).
 *
 * Fotos ilustrativas por tipo de motor: reserva para a ficha do acervo sem foto própria (trifásico, submerso,
 * motobomba...). São fotos de licença livre do Wikimedia Commons, recortadas e reduzidas.
 * GET /api/v2/midia/tipos-motor         → lista com URL e créditos (público)
 * GET /api/v2/midia/tipos-motor/<tipo>.jpg → a imagem (público, cache de 7 dias)
 * GET /api/v2/midia/acervo/<id>.jpg | <id>-mini.jpg → foto de um motor do acervo, do banco (público, cache de 1 ano)
 * GET /api/v2/midia/arquivo?id=<id>   → foto ou PDF enviado pelo app/painel, do banco (público, cache de 1 ano)
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import AcervoFoto from "../../models/AcervoFoto.js";
import { abrirArquivoGuardado, ID_BANCO, infoArquivoGuardado } from "../../services/armazenamento.service.js";

const PASTA_TIPOS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../midia/tipos-motor");

/** Troque o número quando trocar alguma foto: muda a URL e o celular baixa de novo. */
export const VERSAO_FOTOS_TIPO = "1";

export const FOTOS_TIPO_MOTOR = [
  { tipo: "trifasico", arquivo: "trifasico.jpg", autor: "Elecwiki", licenca: "CC BY-SA 3.0", pagina: "https://commons.wikimedia.org/wiki/File:4MTH.JPG" },
  { tipo: "monofasico", arquivo: "monofasico.jpg", autor: "Retired electrician", licenca: "CC0", pagina: "https://commons.wikimedia.org/wiki/File:Yauza_209_(motor)_02_factory_tag.jpg" },
  { tipo: "bomba", arquivo: "bomba.jpg", autor: "Killarnee", licenca: "CC BY-SA 4.0", pagina: "https://commons.wikimedia.org/wiki/File:Water_pump_2.jpg" },
  { tipo: "submerso", arquivo: "submerso.jpg", autor: "Mar11", licenca: "CC BY-SA 4.0", pagina: "https://commons.wikimedia.org/wiki/File:Submersible_pump_0.75HP.jpg" },
  { tipo: "ventilador", arquivo: "ventilador.jpg", autor: "Tha-uzhavan", licenca: "CC BY-SA 3.0", pagina: "https://commons.wikimedia.org/wiki/File:Fan-exhaust-Tamil_Nadu.JPG" },
  { tipo: "gerador", arquivo: "gerador.jpg", autor: "Bsakarya", licenca: "CC BY-SA 3.0", pagina: "https://commons.wikimedia.org/wiki/File:Alternator1.jpg" },
];

/** GET /api/v2/midia/tipos-motor */
export function listarFotosTipo(_req, res) {
  res.setHeader("Cache-Control", "public, max-age=3600");
  res.json({
    success: true,
    data: {
      versao: VERSAO_FOTOS_TIPO,
      fotos: FOTOS_TIPO_MOTOR.map(({ arquivo, ...resto }) => ({ ...resto, url: `/api/v2/midia/tipos-motor/${arquivo}?v=${VERSAO_FOTOS_TIPO}` })),
    },
  });
}

/**
 * GET /api/v2/midia/acervo/<id>.jpg (foto grande) e <id>-mini.jpg (miniatura da lista) — público.
 * As fotos ficam no banco ("acervofotos"). O id vem do conteúdo da foto: a URL nunca muda de imagem,
 * então o celular guarda em cache por um ano.
 */
export async function fotoAcervo(req, res) {
  const m = /^([0-9a-f]{16})(-mini)?\.jpg$/.exec(String(req.params.arquivo || ""));
  if (!m) return res.status(404).json({ success: false, codigo: "NAO_ENCONTRADO", message: "Imagem não encontrada." });
  const [, id, mini] = m;
  const etag = `"${id}${mini ? "-m" : ""}"`;
  const cabecalhos = () => {
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    res.setHeader("ETag", etag);
    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
  };
  const inm = req.headers["if-none-match"];
  if (inm && inm.split(",").map((s) => s.trim().replace(/^W\//, "")).includes(etag)) {
    cabecalhos();
    return res.status(304).end();
  }
  const foto = await AcervoFoto.findById(id).select(mini ? "mini" : "grande").lean();
  const dados = foto?.[mini ? "mini" : "grande"];
  if (!dados) return res.status(404).json({ success: false, codigo: "NAO_ENCONTRADO", message: "Imagem não encontrada." });
  const buf = Buffer.isBuffer(dados) ? dados : Buffer.from(dados.buffer ?? dados);
  cabecalhos();
  res.setHeader("Content-Type", "image/jpeg");
  res.setHeader("Content-Length", String(buf.length));
  return res.status(200).end(buf);
}

/** Só estes tipos são entregues como são; outro tipo (não deveria existir) vai como download. */
const TIPOS_EXIBIVEIS = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);

/**
 * GET /api/v2/midia/arquivo?id=<id> — foto ou PDF guardado no banco (services/armazenamento.service.js). Público
 * como era o link do Drive: o id é aleatório e só quem tem o endereço acha o arquivo. O conteúdo de um id
 * nunca muda, então o celular guarda em cache por um ano.
 */
export async function arquivoGuardado(req, res) {
  const id = typeof req.query.id === "string" ? req.query.id : "";
  const naoAchou = () => res.status(404).json({ success: false, codigo: "NAO_ENCONTRADO", message: "Arquivo não encontrado." });
  if (!ID_BANCO.test(id)) return naoAchou();
  const etag = `"${id}"`;
  const cabecalhos = () => {
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    res.setHeader("ETag", etag);
    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    res.setHeader("X-Content-Type-Options", "nosniff");
  };
  const inm = req.headers["if-none-match"];
  if (inm && inm.split(",").map((s) => s.trim().replace(/^W\//, "")).includes(etag)) {
    cabecalhos();
    return res.status(304).end();
  }
  const info = await infoArquivoGuardado(id);
  if (!info) return naoAchou();
  const exibivel = TIPOS_EXIBIVEIS.has(info.mime);
  cabecalhos();
  res.setHeader("Content-Type", exibivel ? info.mime : "application/octet-stream");
  res.setHeader("Content-Length", String(info.tamanho));
  const nome = String(info.nome || `arquivo-${id}`).replace(/["\\\r\n]/g, "");
  const nomeAscii = nome.replace(/[^\x20-\x7e]/g, "_");
  res.setHeader("Content-Disposition", `${exibivel ? "inline" : "attachment"}; filename="${nomeAscii}"; filename*=UTF-8''${encodeURIComponent(nome)}`);
  if (req.method === "HEAD") return res.status(200).end();
  res.status(200);
  const fluxo = abrirArquivoGuardado(id);
  fluxo.on("error", (e) => {
    console.error("[MIDIA] falha ao ler arquivo guardado:", e?.message);
    res.destroy();
  });
  return fluxo.pipe(res);
}

/** Arquivos da pasta midia/tipos-motor: só os listados acima, sem índice nem arquivos ocultos. */
export const arquivosFotosTipo = express.static(PASTA_TIPOS, {
  index: false,
  dotfiles: "deny",
  fallthrough: true,
  maxAge: "7d",
  setHeaders: (res) => res.setHeader("Cross-Origin-Resource-Policy", "cross-origin"),
});
