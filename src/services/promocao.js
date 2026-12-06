/**
 * Promoção do painel (pedido do dono em 06/12/2026): preço menor por plano, com prazo opcional.
 *
 * Vale só com a cobrança pelo Stripe (na Google Play, quem manda é o preço da loja):
 *   - cartão: só na 1ª cobrança; a renovação é pelo preço normal (escolha do dono);
 *   - Pix: o preço daquele pagamento.
 * Quem ainda tem dias pagos e guarda o cartão para depois paga o preço normal quando os dias acabam.
 * Promoção com preço igual ou maior que o normal, ou com o prazo vencido, não vale.
 */
const PLANOS = ["monthly", "annual"];
const PRECO_MAXIMO = 100000;

const precoValido = (n) => typeof n === "number" && Number.isFinite(n) && n > 0 && n <= PRECO_MAXIMO && Math.abs(Math.round(n * 100) - n * 100) <= 1e-6;

/** A promoção do plano agora: { preco, normal, ate } ou null. */
export function promocaoDoPlano(cfg, plano, agora = new Date()) {
  const p = cfg?.promotion;
  if (!p?.enabled || !PLANOS.includes(plano)) return null;
  const normal = Number(cfg?.pricing?.[plano]);
  const preco = p[plano] == null ? NaN : Number(p[plano]);
  if (!(normal > 0) || !(preco > 0) || Math.round(preco * 100) >= Math.round(normal * 100)) return null;
  const ate = p.endsAt ? new Date(p.endsAt) : null;
  const ateValida = ate && !Number.isNaN(ate.getTime()) ? ate : null;
  if (ateValida && ateValida.getTime() < agora.getTime()) return null;
  return { preco, normal, ate: ateValida };
}

/**
 * Valida o bloco `promotion` que o painel manda (POST /api/config). `precos` são os preços que valem depois de salvar
 * (os novos, se vieram junto). Devolve { salvar } com os campos para o $set, ou { erro }.
 */
export function validarPromocao(entrada, precos, atual) {
  if (!entrada || typeof entrada !== "object" || Array.isArray(entrada)) return { erro: "promotion inválido." };
  const salvar = {};
  const final = { enabled: !!atual?.enabled, monthly: atual?.monthly ?? null, annual: atual?.annual ?? null };
  if (entrada.enabled !== undefined) {
    if (typeof entrada.enabled !== "boolean") return { erro: "promotion.enabled deve ser verdadeiro ou falso." };
    salvar["promotion.enabled"] = final.enabled = entrada.enabled;
  }
  for (const plano of PLANOS) {
    const v = entrada[plano];
    if (v === undefined) continue;
    if (v !== null && !precoValido(v)) return { erro: `promotion.${plano}: use um valor em reais maior que zero, com até 2 casas decimais, ou deixe vazio.` };
    salvar[`promotion.${plano}`] = final[plano] = v;
  }
  if (entrada.endsAt !== undefined) {
    if (entrada.endsAt === null) salvar["promotion.endsAt"] = null;
    else {
      const d = typeof entrada.endsAt === "string" ? new Date(entrada.endsAt) : null;
      if (!d || Number.isNaN(d.getTime())) return { erro: "promotion.endsAt: use uma data válida ou deixe vazio." };
      salvar["promotion.endsAt"] = d;
    }
  }
  if (final.enabled) {
    if (final.monthly == null && final.annual == null) return { erro: "Ponha o preço da promoção em pelo menos um plano, ou desligue a promoção." };
    for (const plano of PLANOS) {
      const normal = Number(precos?.[plano]);
      if (final[plano] != null && normal > 0 && Math.round(final[plano] * 100) >= Math.round(normal * 100)) {
        return { erro: `O preço da promoção do plano ${plano === "annual" ? "anual" : "mensal"} tem de ser menor que o preço normal.` };
      }
    }
  }
  return { salvar };
}
