/**
 * Preços da assinatura na Google Play comandados pelo admin (pedido do dono em 05/12/2026: "tudo que o
 * administrador configurar, valores e preços, o back-end chama a API para atualizar lá na Play").
 *
 * O preço do admin (pricing.monthly / pricing.annual, em reais) vira o preço do plano base no Brasil:
 *   - assinatura que ainda não existe na Play: o servidor cria (com o plano base mensal ou anual) e ativa;
 *   - assinatura sem plano base do período: o servidor acrescenta e ativa;
 *   - preço diferente: o servidor troca. Outras regiões que já existirem no plano base recebem o preço
 *     convertido pela própria Google (convertRegionPrices).
 *
 * Vale para quem assinar dali em diante. Quem já assina continua com o preço de quando assinou: é a regra da
 * Play (mudar o preço de quem já assina passa por aviso da Google e, no aumento, pelo aceite da pessoa).
 *
 * O resultado fica em AppConfig.googlePlay.sync. Sem a credencial da Play no servidor, fica "pendente" e o
 * servidor manda sozinho quando a credencial aparecer (ao iniciar) ou quando o admin pedir.
 */
import AppConfig from "../models/AppConfig.js";
import { ErroLoja, clientePlay, playConfigurado, produtosDoConfig } from "./googlePlay.service.js";

/** Plano base de cada plano do app. O id do plano base é o que a Play Console mostra. */
export const PLANOS_PLAY = {
  monthly: {
    basePlanId: "mensal",
    periodo: "P1M",
    titulo: "Onze Motores Mensal",
    descricao: "Tudo do Onze Motores, renovado todo mês.",
  },
  annual: {
    basePlanId: "anual",
    periodo: "P1Y",
    titulo: "Onze Motores Anual",
    descricao: "Tudo do Onze Motores, renovado todo ano.",
  },
};

// Até 4 benefícios de até 40 letras (regra da Play).
const BENEFICIOS = ["Acervo de fichas sem limite", "PDF de orçamentos, laudos e recibos", "Calculadora e desenhos sem limite", "Sem anúncios"];

/** Reais -> Money da Google ({ currencyCode, units, nanos }), arredondado ao centavo. */
export function paraMoney(reais, moeda = "BRL") {
  const centavos = Math.round(Number(reais) * 100);
  return { currencyCode: moeda, units: String(Math.trunc(centavos / 100)), nanos: (centavos % 100) * 10_000_000 };
}

/** Money da Google -> número (2 casas), ou null. */
export function deMoney(m) {
  if (!m || (m.units === undefined && m.nanos === undefined)) return null;
  return Math.round((Number(m.units || 0) + Number(m.nanos || 0) / 1e9) * 100) / 100;
}

const mesmoValor = (a, b) => a !== null && b !== null && Math.round(a * 100) === Math.round(b * 100);
const precoNoBrasil = (base) => (base?.regionalConfigs || []).find((r) => r.regionCode === "BR")?.price ?? null;
const semEstado = ({ state, ...resto }) => resto; // "state" é só de leitura na API

/** O plano base que corresponde ao plano do app: o do id esperado, senão um ativo do mesmo período. */
export function planoBaseDe(sub, alvo) {
  const doPeriodo = (sub?.basePlans || []).filter((b) => b?.autoRenewingBasePlanType?.billingPeriodDuration === alvo.periodo);
  return doPeriodo.find((b) => b.basePlanId === alvo.basePlanId) || doPeriodo.find((b) => b.state === "ACTIVE") || doPeriodo[0] || null;
}

function novoPlanoBase(alvo, preco, legado) {
  return {
    basePlanId: alvo.basePlanId,
    autoRenewingBasePlanType: {
      billingPeriodDuration: alvo.periodo,
      gracePeriodDuration: "P7D",
      resubscribeState: "RESUBSCRIBE_STATE_ACTIVE",
      legacyCompatible: legado,
    },
    regionalConfigs: [{ regionCode: "BR", newSubscriberAvailability: true, price: preco }],
  };
}

function novaAssinatura(pacote, productId, alvo, preco) {
  return {
    packageName: pacote,
    productId,
    listings: [{ languageCode: "pt-BR", title: alvo.titulo, description: alvo.descricao, benefits: BENEFICIOS }],
    basePlans: [novoPlanoBase(alvo, preco, true)],
  };
}

/** Texto curto do motivo de uma falha do Google, para o admin entender o que fazer. */
export function motivoDaFalha(e) {
  if (e instanceof ErroLoja) return e.message;
  const status = Number(e?.response?.status || e?.status || e?.code) || 0;
  const doGoogle = String(e?.response?.data?.error?.message || e?.errors?.[0]?.message || e?.message || "").slice(0, 300);
  // O pedido de acesso (token) foi recusado: a conta de serviço foi apagada, a chave revogada ou o arquivo é de outra conta.
  const erroDoToken = String(e?.response?.data?.error || "");
  if (/^(invalid_grant|invalid_client|unauthorized_client)$/.test(erroDoToken) || /^(invalid_grant|invalid_client|unauthorized_client)\b/.test(String(e?.message || ""))) {
    return "A Google não aceitou a credencial do servidor: a conta de serviço não existe mais ou a chave foi revogada. Gere uma chave nova no Google Cloud e troque no servidor.";
  }
  if (status === 401 || status === 403) {
    return `A conta de serviço não tem permissão na Play Console para mexer nas assinaturas. ${doGoogle}`.trim();
  }
  if (status === 404) return `O app ou a assinatura não existe na Play Console. ${doGoogle}`.trim();
  return doGoogle ? `A Google Play recusou: ${doGoogle}` : "A Google Play não respondeu. Tente de novo.";
}

/**
 * Deixa um plano (mensal ou anual) da Play com o preço do admin. Retorna o que fez:
 * { acao: "criado" | "atualizado" | "ativado" | "igual", basePlanId, preco, anterior, estado }.
 */
async function sincronizarUm(cliente, pacote, productId, alvo, reais) {
  const preco = paraMoney(reais);
  const sub = await cliente.lerProduto(productId);
  if (!sub) {
    await cliente.criarProduto(productId, novaAssinatura(pacote, productId, alvo, preco));
    await cliente.ativarPlanoBase(productId, alvo.basePlanId);
    return { acao: "criado", basePlanId: alvo.basePlanId, preco: reais, anterior: null, estado: "ACTIVE" };
  }

  const planos = sub.basePlans || [];
  const base = planoBaseDe(sub, alvo);
  if (!base) {
    if (planos.some((b) => b.basePlanId === alvo.basePlanId)) {
      throw new ErroLoja(409, "PLANO_BASE_EM_USO", `A assinatura ${productId} já tem um plano base "${alvo.basePlanId}" com outro período. Corrija na Play Console.`);
    }
    const legado = !planos.some((b) => b?.autoRenewingBasePlanType?.legacyCompatible);
    await cliente.atualizarProduto(productId, { ...sub, basePlans: [...planos.map(semEstado), novoPlanoBase(alvo, preco, legado)] });
    await cliente.ativarPlanoBase(productId, alvo.basePlanId);
    return { acao: "criado", basePlanId: alvo.basePlanId, preco: reais, anterior: null, estado: "ACTIVE" };
  }

  const anterior = deMoney(precoNoBrasil(base));
  const mudar = !mesmoValor(anterior, reais);
  if (mudar) {
    const outras = (base.regionalConfigs || []).some((r) => r.regionCode !== "BR");
    const conv = outras || base.otherRegionsConfig ? await cliente.converterPreco(preco) : null;
    const regionalConfigs = (base.regionalConfigs || []).map((r) =>
      r.regionCode === "BR" ? { ...r, price: preco } : { ...r, price: conv?.convertedRegionPrices?.[r.regionCode]?.price ?? r.price }
    );
    if (!regionalConfigs.some((r) => r.regionCode === "BR")) regionalConfigs.push({ regionCode: "BR", newSubscriberAvailability: true, price: preco });
    const outrasRegioes = conv?.convertedOtherRegionsPrice;
    const novo = {
      ...semEstado(base),
      regionalConfigs,
      ...(base.otherRegionsConfig && outrasRegioes
        ? {
            otherRegionsConfig: {
              ...base.otherRegionsConfig,
              usdPrice: outrasRegioes.usdPrice ?? base.otherRegionsConfig.usdPrice,
              eurPrice: outrasRegioes.eurPrice ?? base.otherRegionsConfig.eurPrice,
            },
          }
        : {}),
    };
    await cliente.atualizarProduto(productId, { ...sub, basePlans: planos.map((b) => (b.basePlanId === base.basePlanId ? novo : semEstado(b))) });
  }
  const ativar = base.state !== "ACTIVE";
  if (ativar) await cliente.ativarPlanoBase(productId, base.basePlanId);
  return { acao: mudar ? "atualizado" : ativar ? "ativado" : "igual", basePlanId: base.basePlanId, preco: reais, anterior, estado: "ACTIVE" };
}

let fila = Promise.resolve();

/**
 * Manda os preços do admin para a Play (um de cada vez: dois salvamentos seguidos não se atropelam) e grava
 * o resultado em AppConfig.googlePlay.sync. Nunca lança: o resultado diz o que deu certo e o que faltou.
 */
export function sincronizarPrecosPlay({ agora = () => new Date() } = {}) {
  const vez = fila.then(async () => {
    const cfg = await AppConfig.findOne({ key: "settings" }).lean();
    const produtos = produtosDoConfig(cfg);
    const resultado = { em: agora(), ok: false, pendente: true, planos: {} };
    if (!playConfigurado()) {
      resultado.codigo = "GOOGLE_PLAY_NAO_CONFIGURADO";
      resultado.mensagem = "O servidor ainda não tem a credencial da Google Play. Os preços foram guardados e vão para a Play quando ela for configurada.";
    } else {
      const { cliente, pacote } = clientePlay();
      for (const plano of ["monthly", "annual"]) {
        const productId = plano === "monthly" ? produtos.mensal : produtos.anual;
        const reais = Number(cfg?.pricing?.[plano]);
        try {
          if (!(reais > 0)) throw new ErroLoja(400, "PRECO_INVALIDO", "Preço do plano inválido.");
          resultado.planos[plano] = { productId, ...(await sincronizarUm(cliente, pacote, productId, PLANOS_PLAY[plano], reais)) };
        } catch (e) {
          console.error(`[GOOGLE_PLAY] preço do plano ${plano} não foi para a Play:`, e?.message || e);
          resultado.planos[plano] = { productId, erro: motivoDaFalha(e) };
        }
      }
      resultado.ok = Object.values(resultado.planos).every((p) => !p.erro);
      resultado.pendente = !resultado.ok;
      if (!resultado.ok) resultado.mensagem = "Algum preço não foi para a Google Play. Veja o motivo em cada plano e tente de novo.";
    }
    await AppConfig.updateOne({ key: "settings" }, { $set: { "googlePlay.sync": resultado } });
    return resultado;
  });
  fila = vez.catch(() => {});
  return vez;
}

/** Como estão os planos na Play agora (só leitura). */
export async function lerPrecosPlay() {
  const cfg = await AppConfig.findOne({ key: "settings" }).lean();
  const produtos = produtosDoConfig(cfg);
  if (!playConfigurado()) return { configurado: false, planos: {} };
  const { cliente } = clientePlay();
  const planos = {};
  for (const plano of ["monthly", "annual"]) {
    const productId = plano === "monthly" ? produtos.mensal : produtos.anual;
    try {
      const sub = await cliente.lerProduto(productId);
      if (!sub) {
        planos[plano] = { productId, existe: false };
        continue;
      }
      const base = planoBaseDe(sub, PLANOS_PLAY[plano]);
      planos[plano] = { productId, existe: true, basePlanId: base?.basePlanId ?? null, estado: base?.state ?? null, preco: deMoney(precoNoBrasil(base)) };
    } catch (e) {
      planos[plano] = { productId, erro: motivoDaFalha(e) };
    }
  }
  return { configurado: true, planos };
}

/**
 * Ao iniciar o servidor: se há preço do admin que ainda não foi para a Play (ou nunca foi) e a credencial existe,
 * manda agora. Só chamar do server.js (nunca nos testes).
 */
export async function enviarPrecosPendentes() {
  if (!playConfigurado()) return;
  const cfg = await AppConfig.findOne({ key: "settings" }).select("googlePlay.sync").lean();
  const sync = cfg?.googlePlay?.sync;
  if (sync && sync.ok && !sync.pendente) return;
  const r = await sincronizarPrecosPlay();
  console.log(`[GOOGLE_PLAY] preços pendentes enviados à Play: ${r.ok ? "ok" : r.mensagem}`);
}
