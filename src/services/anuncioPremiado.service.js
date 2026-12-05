/**
 * Anúncio premiado (AdMob): quem não paga e travou numa função (limite do dia acabou, ou função só do plano
 * pago) assiste a N anúncios até o fim e ganha 1 uso daquela função. Pedido do dono em 05/12/2026.
 *
 * Quem conta um anúncio é o aviso do AdMob ao servidor (verificação no servidor): a Google assina a URL com a
 * chave dela e o servidor confere a assinatura. O app nunca diz sozinho que assistiu, para ninguém liberar
 * função fingindo. Só em desenvolvimento (RECOMPENSA_SEM_VERIFICACAO=1 fora de produção) o app de teste pode
 * avisar direto, porque os anúncios de teste da Google não mandam esse aviso.
 */
import crypto from "node:crypto";

const URL_CHAVES = "https://www.gstatic.com/admob/reward/verifier-keys.json";
const CHAVES_VALEM_MS = 24 * 60 * 60 * 1000;
const BUSCA_EXTRA_MS = 10 * 60 * 1000; // chave nova desconhecida: busca de novo no máximo a cada 10 min

export const BLOCO_ADMOB = /^ca-app-pub-\d+\/\d+$/;

/** Configuração do anúncio premiado como o servidor aplica (com os padrões). */
export function configPremiado(cfg) {
  const a = cfg?.ads || {};
  const inteiro = (v, min, max, padrao) => (Number.isInteger(v) && v >= min && v <= max ? v : padrao);
  const unitId = typeof a.rewardedUnitId === "string" && BLOCO_ADMOB.test(a.rewardedUnitId.trim()) ? a.rewardedUnitId.trim() : null;
  return {
    ativo: a.rewardedEnabled === true,
    unitId,
    porLiberacao: inteiro(a.rewardedAdsPerUnlock, 1, 10, 3),
    maxPorDia: inteiro(a.rewardedMaxPerDay, 1, 20, 3),
    funcoesPagas: a.rewardedPaidFunctions !== false,
  };
}

/** Desenvolvimento: aceita o aviso do próprio app (anúncio de teste da Google não manda o aviso assinado). */
export function semVerificacaoPermitida() {
  return process.env.RECOMPENSA_SEM_VERIFICACAO === "1" && process.env.NODE_ENV !== "production";
}

/**
 * A partir dos anúncios assistidos hoje (em ordem), quantos usos cada função ganhou.
 * A cada `porLiberacao` anúncios da mesma função, 1 uso; no máximo `maxPorDia` usos no dia, somando todas.
 * `permitido(recurso)` diz se a função pode ser liberada por anúncio (as livres não precisam).
 * Devolve { creditos: { recurso: usos }, progresso: { recurso: anúncios a caminho do próximo uso }, liberadas }.
 */
export function calcularLiberacoes(eventos, { porLiberacao, maxPorDia }, permitido = () => true) {
  const ordenados = [...eventos].sort((a, b) => new Date(a.em) - new Date(b.em));
  const creditos = {};
  const progresso = {};
  let liberadas = 0;
  for (const ev of ordenados) {
    if (liberadas >= maxPorDia) break;
    if (!permitido(ev.recurso)) continue;
    const n = (progresso[ev.recurso] ?? 0) + 1;
    if (n >= porLiberacao) {
      creditos[ev.recurso] = (creditos[ev.recurso] ?? 0) + 1;
      delete progresso[ev.recurso];
      liberadas += 1;
    } else {
      progresso[ev.recurso] = n;
    }
  }
  return { creditos, progresso, liberadas };
}

// ---------------------------------------------------------------- verificação da assinatura do AdMob

async function buscarChavesDoGoogle() {
  const r = await fetch(URL_CHAVES, { signal: AbortSignal.timeout(5000) });
  if (!r.ok) throw new Error(`chaves do AdMob: HTTP ${r.status}`);
  const j = await r.json();
  return (Array.isArray(j?.keys) ? j.keys : []).filter((k) => k?.pem && k?.keyId !== undefined).map((k) => ({ id: String(k.keyId), pem: k.pem }));
}

let fonteChaves = buscarChavesDoGoogle;
let chaves = null;
let chavesEm = 0;
let ultimaBusca = 0;

/** Testes: troca de onde vêm as chaves públicas (sem argumento, volta para a da Google). */
export function definirFonteChavesSsv(fonte) {
  fonteChaves = fonte || buscarChavesDoGoogle;
  chaves = null;
  chavesEm = 0;
  ultimaBusca = 0;
}

async function chavePublica(id) {
  const agora = Date.now();
  if (!chaves || agora - chavesEm > CHAVES_VALEM_MS) {
    chaves = await fonteChaves();
    chavesEm = ultimaBusca = agora;
  }
  let k = chaves.find((c) => c.id === id);
  if (!k && agora - ultimaBusca > BUSCA_EXTRA_MS) {
    chaves = await fonteChaves();
    chavesEm = ultimaBusca = agora;
    k = chaves.find((c) => c.id === id);
  }
  return k ?? null;
}

/**
 * Confere a URL que o AdMob chamou. `query` é o texto cru depois do "?". A assinatura cobre tudo o que vem
 * antes de "&signature=" (signature e key_id são sempre os dois últimos). Devolve os parâmetros, ou null se a
 * assinatura não vale. Falha ao buscar as chaves da Google sobe como erro.
 */
export async function verificarAvisoAdmob(query) {
  const i = typeof query === "string" ? query.indexOf("&signature=") : -1;
  if (i <= 0) return null;
  const params = new URLSearchParams(query);
  const assinatura = params.get("signature");
  const keyId = params.get("key_id");
  if (!assinatura || !keyId) return null;
  const k = await chavePublica(keyId);
  if (!k) return null;
  const sig = Buffer.from(assinatura.replace(/-/g, "+").replace(/_/g, "/"), "base64");
  let ok = false;
  try {
    ok = crypto.verify("sha256", Buffer.from(query.slice(0, i)), { key: k.pem, dsaEncoding: "der" }, sig);
  } catch {
    ok = false;
  }
  return ok ? Object.fromEntries(params) : null;
}
