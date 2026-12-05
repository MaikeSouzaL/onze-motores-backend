/**
 * Ganho com anúncios para o painel admin (pedido do dono em 05/12/2026: "quanto estamos ganhando com anúncios").
 *
 * O dono autoriza uma vez, na conta AdMob dele, a leitura dos relatórios (OAuth, escopo admob.readonly). O servidor
 * guarda o refresh token cifrado na coleção "integracoes" e lê o relatório de rede (networkReport) quando o painel
 * pede, com 10 minutos de cache.
 *
 * Variáveis (ver DEPLOY.md):
 *  - ADMOB_OAUTH_CLIENT_ID e ADMOB_OAUTH_CLIENT_SECRET: cliente OAuth do tipo "Aplicativo da Web" no Google Cloud,
 *    com a AdMob API ativada e o endereço de retorno cadastrado.
 *  - ADMOB_OAUTH_RETORNO (opcional): endereço de retorno; padrão https://api.onzemotores.com.br/api/admob/oauth.
 * Sem as duas primeiras, o painel mostra o que falta configurar e nada é chamado na Google.
 */
import crypto from "node:crypto";
import { google } from "googleapis";
import jwt from "jsonwebtoken";
import { config } from "../config/index.js";
import Integracao from "../models/Integracao.js";

const ESCOPO = "https://www.googleapis.com/auth/admob.readonly";
const RETORNO_PADRAO = "https://api.onzemotores.com.br/api/admob/oauth";
const FUSO = "America/Sao_Paulo";
const CACHE_MS = 10 * 60 * 1000;
const DIAS = 30;

export const retornoOAuth = () => (process.env.ADMOB_OAUTH_RETORNO || "").trim() || RETORNO_PADRAO;
export const admobConfigurado = () => !!((process.env.ADMOB_OAUTH_CLIENT_ID || "").trim() && (process.env.ADMOB_OAUTH_CLIENT_SECRET || "").trim());

function clienteOAuth() {
  return new google.auth.OAuth2(process.env.ADMOB_OAUTH_CLIENT_ID.trim(), process.env.ADMOB_OAUTH_CLIENT_SECRET.trim(), retornoOAuth());
}

// Testes trocam o cliente da Google (sem rede) e a troca do código por tokens.
let fabricaApi = (auth) => google.admob({ version: "v1", auth });
let trocarCodigo = async (oauth, code) => (await oauth.getToken(code)).tokens;
let cache = null;
export function definirClienteAdmob({ api, troca } = {}) {
  if (api) fabricaApi = api;
  if (troca) trocarCodigo = troca;
  cache = null;
}
export const limparCacheAdmob = () => {
  cache = null;
};

/* ---------- segredo cifrado (o backup do banco não leva o token em texto) ---------- */

const chave = () => crypto.createHash("sha256").update(`${config.jwtSecret}:integracoes`).digest();

export function cifrar(texto) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", chave(), iv);
  const dados = Buffer.concat([c.update(String(texto), "utf8"), c.final()]);
  return [iv, c.getAuthTag(), dados].map((b) => b.toString("base64")).join(".");
}

export function decifrar(cifrado) {
  try {
    const [iv, tag, dados] = String(cifrado || "")
      .split(".")
      .map((p) => Buffer.from(p, "base64"));
    const d = crypto.createDecipheriv("aes-256-gcm", chave(), iv);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(dados), d.final()]).toString("utf8");
  } catch {
    return null; // JWT_SECRET trocado ou dado corrompido: vale como desconectado
  }
}

/* ---------- conectar ---------- */

/** Endereço da tela de consentimento da Google. O `state` leva o uid do admin, assinado e válido por 15 min. */
export function urlDeAutorizacao(uid) {
  const state = jwt.sign({ uid, fim: "admob" }, config.jwtSecret, { algorithm: "HS256", expiresIn: "15m" });
  return clienteOAuth().generateAuthUrl({ access_type: "offline", prompt: "consent", scope: [ESCOPO], state, include_granted_scopes: false });
}

/** Confere o `state` devolvido pela Google. Devolve o uid do admin ou null. */
export function lerState(state) {
  try {
    const p = jwt.verify(String(state || ""), config.jwtSecret, { algorithms: ["HS256"] });
    return p?.fim === "admob" && typeof p.uid === "string" && p.uid ? p.uid : null;
  } catch {
    return null;
  }
}

class ErroAdmob extends Error {
  constructor(codigo, message) {
    super(message);
    this.codigo = codigo;
  }
}

/** Troca o código pelo refresh token, acha a conta AdMob e guarda tudo. */
export async function concluirAutorizacao({ code, uid }) {
  const oauth = clienteOAuth();
  const tokens = await trocarCodigo(oauth, code);
  if (!tokens?.refresh_token) throw new ErroAdmob("SEM_REFRESH", "A Google não devolveu a autorização permanente. Tente conectar de novo.");
  oauth.setCredentials(tokens);
  const r = await fabricaApi(oauth).accounts.list({ pageSize: 10 });
  const conta = r?.data?.account?.[0];
  if (!conta?.name) throw new ErroAdmob("SEM_CONTA_ADMOB", "Esta conta Google não tem conta no AdMob.");
  await Integracao.findOneAndUpdate(
    { chave: "admob" },
    {
      chave: "admob",
      segredo: cifrar(tokens.refresh_token),
      conta: conta.name,
      publisherId: conta.publisherId || "",
      moeda: conta.currencyCode || "",
      fusoHorario: conta.reportingTimeZone || "",
      conectadoEm: new Date(),
      conectadoPor: uid,
    },
    { upsert: true, new: true },
  );
  cache = null;
  return { publisherId: conta.publisherId || "", moeda: conta.currencyCode || "" };
}

export async function desconectarAdmob() {
  const i = await Integracao.findOne({ chave: "admob" }).select("+segredo").lean();
  const token = i?.segredo ? decifrar(i.segredo) : null;
  if (token && admobConfigurado()) {
    await clienteOAuth()
      .revokeToken(token)
      .catch(() => undefined); // já revogado na conta Google: tudo bem
  }
  await Integracao.deleteOne({ chave: "admob" });
  cache = null;
}

/* ---------- relatório ---------- */

/** "AAAA-MM-DD" no fuso de Brasília, `dias` antes de `agora`. */
export function diaBR(agora = new Date(), dias = 0) {
  const d = new Date(agora.getTime() - dias * 86400000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: FUSO, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

const paraSpec = (dia) => {
  const [year, month, day] = dia.split("-").map(Number);
  return { year, month, day };
};

const reais = (m) => Number(m?.microsValue ?? 0) / 1e6;
const inteiro = (m) => Number(m?.integerValue ?? 0);

/**
 * Lê a resposta do networkReport.generate. A API devolve uma lista de pedaços ({header}, {row}..., {footer});
 * aceita também um pedaço solto. Devolve [{ chave, ganho, impressoes, cliques, pedidos }].
 */
export function lerRelatorio(resposta, dimensao) {
  const pedacos = Array.isArray(resposta) ? resposta : resposta ? [resposta] : [];
  const linhas = [];
  for (const p of pedacos) {
    const row = p?.row;
    if (!row) continue;
    const v = row.dimensionValues?.[dimensao]?.value ?? "";
    const m = row.metricValues ?? {};
    const chave = dimensao === "DATE" && /^\d{8}$/.test(v) ? `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}` : v;
    linhas.push({ chave, ganho: reais(m.ESTIMATED_EARNINGS), impressoes: inteiro(m.IMPRESSIONS), cliques: inteiro(m.CLICKS), pedidos: inteiro(m.AD_REQUESTS) });
  }
  return linhas;
}

const soma = (linhas) => linhas.reduce((a, l) => ({ ganho: a.ganho + l.ganho, impressoes: a.impressoes + l.impressoes, cliques: a.cliques + l.cliques }), { ganho: 0, impressoes: 0, cliques: 0 });
const arred = (t) => ({ ...t, ganho: Math.round(t.ganho * 100) / 100 });

/** Junta as linhas por dia nos totais que o painel mostra (hoje, ontem, 7 dias, mês, 30 dias) e a série de 30 dias. */
export function montarResumo(porDia, porFormato, agora = new Date()) {
  const hoje = diaBR(agora);
  const ontem = diaBR(agora, 1);
  const seteDias = diaBR(agora, 6);
  const trintaDias = diaBR(agora, DIAS - 1);
  const inicioMes = `${hoje.slice(0, 8)}01`;
  const mapa = new Map(porDia.map((l) => [l.chave, l]));
  const serie = [];
  for (let i = DIAS - 1; i >= 0; i--) {
    const dia = diaBR(agora, i);
    const l = mapa.get(dia);
    serie.push({ dia, ganho: Math.round((l?.ganho ?? 0) * 100) / 100, impressoes: l?.impressoes ?? 0, cliques: l?.cliques ?? 0 });
  }
  const entre = (de, ate) => porDia.filter((l) => l.chave >= de && l.chave <= ate);
  return {
    hoje: arred(soma(entre(hoje, hoje))),
    ontem: arred(soma(entre(ontem, ontem))),
    seteDias: arred(soma(entre(seteDias, hoje))),
    mes: arred(soma(entre(inicioMes, hoje))),
    trintaDias: arred(soma(entre(trintaDias, hoje))),
    porDia: serie,
    porFormato: porFormato.map((l) => ({ formato: l.chave || "OUTRO", ganho: Math.round(l.ganho * 100) / 100, impressoes: l.impressoes, cliques: l.cliques })).sort((a, b) => b.ganho - a.ganho),
  };
}

function mensagemDoErro(e) {
  const txt = String(e?.response?.data?.error?.message || e?.message || "");
  if (/invalid_grant/i.test(txt)) return { revogado: true, mensagem: "A autorização do AdMob foi retirada ou expirou. Conecte de novo." };
  if (/has not been used|is disabled|SERVICE_DISABLED/i.test(txt)) return { mensagem: "A AdMob API está desligada no projeto do Google Cloud. Ative a AdMob API e tente de novo." };
  if (/PERMISSION_DENIED|insufficient/i.test(txt)) return { mensagem: "A conta conectada não tem permissão para ler os relatórios do AdMob." };
  return { mensagem: "Não foi possível ler o AdMob agora. Tente de novo em alguns minutos." };
}

/**
 * Estado da conexão e os ganhos. Nunca lança: o erro vem em `erro`, para o painel mostrar.
 * { configurado, conectado, publisherId?, moeda?, conectadoEm?, atualizadoEm?, ganhos?, erro? }
 */
export async function resumoAdmob({ agora = new Date(), forcar = false } = {}) {
  if (!admobConfigurado()) return { configurado: false, conectado: false, retorno: retornoOAuth() };
  const i = await Integracao.findOne({ chave: "admob" }).select("+segredo").lean();
  const token = i?.segredo ? decifrar(i.segredo) : null;
  if (!token) return { configurado: true, conectado: false, retorno: retornoOAuth() };
  const base = { configurado: true, conectado: true, publisherId: i.publisherId, moeda: "BRL", conectadoEm: i.conectadoEm };
  if (!forcar && cache && cache.ate > Date.now() && cache.conta === i.conta) return { ...base, ...cache.dados };
  try {
    const oauth = clienteOAuth();
    oauth.setCredentials({ refresh_token: token });
    const api = fabricaApi(oauth);
    const hoje = diaBR(agora);
    const inicio = [diaBR(agora, DIAS - 1), `${hoje.slice(0, 8)}01`].sort()[0];
    const pedir = (dimensao) =>
      api.accounts.networkReport.generate({
        parent: i.conta,
        requestBody: {
          reportSpec: {
            dateRange: { startDate: paraSpec(inicio), endDate: paraSpec(hoje) },
            dimensions: [dimensao],
            metrics: ["ESTIMATED_EARNINGS", "IMPRESSIONS", "CLICKS", "AD_REQUESTS"],
            localizationSettings: { currencyCode: "BRL", languageCode: "pt-BR" },
            timeZone: FUSO,
          },
        },
      });
    const [rDia, rFormato] = await Promise.all([pedir("DATE"), pedir("FORMAT")]);
    const dados = { atualizadoEm: new Date(), ganhos: montarResumo(lerRelatorio(rDia?.data, "DATE"), lerRelatorio(rFormato?.data, "FORMAT"), agora) };
    cache = { ate: Date.now() + CACHE_MS, conta: i.conta, dados };
    return { ...base, ...dados };
  } catch (e) {
    const { revogado, mensagem } = mensagemDoErro(e);
    console.error("[ADMOB] leitura do relatório falhou:", e?.response?.data?.error?.status || e?.code || e?.message);
    return { ...base, conectado: !revogado, erro: mensagem };
  }
}
