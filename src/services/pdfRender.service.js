/**
 * Renderização HTML -> PDF segura (D-005 / D-011 / D-018).
 *
 *  - Usa o Chromium (puppeteer) diretamente, com argumentos FIXOS (nada vindo do cliente).
 *  - JavaScript desligado e toda requisição de rede bloqueada, exceto data: / about:blank.
 *  - Opções do cliente passam por lista branca (format, landscape, margin, printBackground).
 *  - Concorrência limitada e timeout.
 *  - Imagens remotas de hosts do Google (logos antigas no Drive) e as guardadas no banco desta API
 *    são embutidas (data:) ANTES de renderizar, com limite de tamanho, para os PDFs continuarem com logo.
 */

import axios from "axios";
import { idDaUrlGuardada, lerArquivoGuardado } from "./armazenamento.service.js";

const MAX_CONCORRENTES = Number(process.env.PDF_MAX_CONCORRENTES) || 2;
const TIMEOUT_MS = Number(process.env.PDF_TIMEOUT_MS) || 45_000;
const MAX_IMG_BYTES = 5 * 1024 * 1024;
const MAX_IMGS = 12;

const HOSTS_PERMITIDOS = [
  /^drive\.google\.com$/i,
  /^docs\.google\.com$/i,
  /^drive\.usercontent\.google\.com$/i,
  /(^|\.)googleusercontent\.com$/i,
  /^(firebasestorage|storage)\.googleapis\.com$/i,
];

/** Só https e apenas hosts do Google, ou arquivo guardado no banco desta API (evita SSRF para rede interna/metadados). */
export function urlPermitida(valor) {
  if (idDaUrlGuardada(valor)) return true;
  try {
    const u = new URL(valor);
    return u.protocol === "https:" && !u.username && !u.password && HOSTS_PERMITIDOS.some((re) => re.test(u.hostname));
  } catch {
    return false;
  }
}

/** Download com SSRF mitigado: https + hosts permitidos (inclusive nos redirects) + limite de tamanho. */
export async function baixarSeguro(url, { maxBytes = 15 * 1024 * 1024, timeout = 30_000 } = {}) {
  // Arquivo guardado no banco desta API: lê direto, sem ir à rede. Mesmo formato de resposta do axios.
  const idGuardado = idDaUrlGuardada(url);
  if (idGuardado) {
    const arq = await lerArquivoGuardado(idGuardado, { maxBytes });
    if (!arq) {
      const e = new Error("Arquivo não encontrado ou acima do limite");
      e.codigo = "ARQUIVO_NAO_ENCONTRADO";
      throw e;
    }
    return { data: arq.buffer, headers: { "content-type": arq.mime }, status: 200 };
  }
  if (!urlPermitida(url)) {
    const e = new Error("URL não permitida");
    e.codigo = "URL_NAO_PERMITIDA";
    throw e;
  }
  return axios.get(url, {
    responseType: "arraybuffer",
    timeout,
    maxContentLength: maxBytes,
    maxBodyLength: maxBytes,
    maxRedirects: 3,
    beforeRedirect: (opcoes) => {
      if (!urlPermitida(`${opcoes.protocol}//${opcoes.hostname}${opcoes.path || ""}`)) {
        throw new Error("Redirecionamento para host não permitido");
      }
    },
    validateStatus: (s) => s >= 200 && s < 300,
    headers: { "User-Agent": "Mozilla/5.0 (OnzeMotoresPDF/1.0)" },
  });
}

/** Troca <img src="https://drive..."> por data: URI (somente hosts permitidos). */
export async function embutirImagensRemotas(html) {
  const re = /(<img\b[^>]*?\bsrc=)(["'])(https:\/\/[^"']+)\2/gi;
  const urls = new Set();
  let m;
  while ((m = re.exec(html)) && urls.size < MAX_IMGS) urls.add(m[3]);

  const mapa = new Map();
  await Promise.all(
    [...urls].map(async (u) => {
      if (!urlPermitida(u)) return;
      try {
        const r = await baixarSeguro(u, { maxBytes: MAX_IMG_BYTES, timeout: 8000 });
        const tipo = String(r.headers["content-type"] || "").split(";")[0];
        if (!/^image\/(jpeg|png|gif|webp)$/i.test(tipo)) return;
        mapa.set(u, `data:${tipo};base64,${Buffer.from(r.data).toString("base64")}`);
      } catch {
        /* imagem some do PDF; o restante é gerado */
      }
    })
  );
  return html.replace(re, (todo, pre, aspas, u) => (mapa.has(u) ? `${pre}${aspas}${mapa.get(u)}${aspas}` : todo));
}

// --- semáforo simples ---
let ativos = 0;
const fila = [];
function adquirir() {
  if (ativos < MAX_CONCORRENTES) {
    ativos += 1;
    return Promise.resolve();
  }
  return new Promise((ok) => fila.push(ok));
}
function liberar() {
  const prox = fila.shift();
  if (prox) prox();
  else ativos -= 1;
}

/** Lista branca das opções aceitas do cliente. */
export function opcoesSeguras(opcoes) {
  const o = opcoes && typeof opcoes === "object" ? opcoes : {};
  const out = { format: "A4", printBackground: true };
  if (["A4", "A3", "A5", "Letter", "Legal"].includes(o.format)) out.format = o.format;
  if (typeof o.landscape === "boolean") out.landscape = o.landscape;
  if (typeof o.printBackground === "boolean") out.printBackground = o.printBackground;
  if (o.margin && typeof o.margin === "object") {
    const m = {};
    for (const lado of ["top", "right", "bottom", "left"]) {
      if (typeof o.margin[lado] === "string" && /^\d{1,3}(\.\d+)?(px|mm|cm|in)$/.test(o.margin[lado])) {
        m[lado] = o.margin[lado];
      }
    }
    if (Object.keys(m).length) out.margin = m;
  }
  return out;
}

/** Ponto de injeção para testes (sem Chromium). */
let motorDeRender = null;
export function definirMotorDeRender(fn) {
  motorDeRender = fn;
}

async function renderComChromium(html, opcoes) {
  const { default: puppeteer } = await import("puppeteer");
  const browser = await puppeteer.launch({
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"],
  });
  try {
    const page = await browser.newPage();
    await page.setJavaScriptEnabled(false);
    await page.setRequestInterception(true);
    page.on("request", (req) => {
      const url = req.url();
      if (url.startsWith("data:") || url === "about:blank") req.continue();
      else req.abort("blockedbyclient");
    });
    await page.setContent(html, { waitUntil: "load", timeout: TIMEOUT_MS });
    const pdf = await page.pdf(opcoes);
    return Buffer.from(pdf);
  } finally {
    await browser.close().catch(() => {});
  }
}

/**
 * @param {string} html
 * @param {object} [opcoesCliente]  passa pela lista branca
 * @returns {Promise<Buffer>}
 */
export async function renderizarHtmlParaPdf(html, opcoesCliente) {
  const opcoes = opcoesSeguras(opcoesCliente);
  const final = await embutirImagensRemotas(html);
  await adquirir();
  try {
    const exec = motorDeRender || renderComChromium;
    return await Promise.race([
      exec(final, opcoes),
      new Promise((_, rej) => setTimeout(() => rej(new Error("Tempo esgotado ao gerar PDF")), TIMEOUT_MS + 5000)),
    ]);
  } finally {
    liberar();
  }
}
