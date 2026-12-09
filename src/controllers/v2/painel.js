/**
 * Painel admin na web (pedido do dono em 05/12/2026): os números do app e o que só o painel faz.
 * O resto do painel usa as rotas que a área admin do app já usa (config, usuários, pedidos, exclusões, Google Play).
 *
 *   GET  /api/v2/admin/painel/resumo            números da visão geral
 *   GET  /api/v2/admin/painel/motores           motores cadastrados de todas as contas, com o dono
 *   GET  /api/v2/admin/painel/motores/:id       um motor como está gravado (para editar no painel)
 *   GET  /api/v2/admin/painel/usuarios/:uid     um usuário com assinatura, motores, pedidos e uso de hoje
 *   GET  /api/v2/admin/admob                    ganho com anúncios (AdMob) e estado da conexão
 *   POST /api/v2/admin/admob/conectar           endereço da autorização na Google
 *   POST /api/v2/admin/admob/desconectar
 *   GET  /api/admob/oauth                       (público) volta da Google, fora do /api com login
 */
import mongoose from "mongoose";
import User from "../../models/User.js";
import Subscription from "../../models/Subscription.js";
import Motor from "../../models/Motor.js";
import AcervoMotor from "../../models/AcervoMotor.js";
import EsquemaPedido from "../../models/EsquemaPedido.js";
import PedidoExclusao from "../../models/PedidoExclusao.js";
import RecompensaAnuncio from "../../models/RecompensaAnuncio.js";
import UsoDiario from "../../models/UsoDiario.js";
import AppConfig from "../../models/AppConfig.js";
import PaymentReceipt from "../../models/PaymentReceipt.js";
import { podeDevolver } from "../../services/stripeCobranca.service.js";
import { diaDeHoje } from "../../constants/recursos.js";
import { regexContem, inteiroLimitado } from "../../utils/seguranca.js";
import { docParaItemAcervo } from "../../utils/acervoNormalizacao.js";
import { miniaturaDoMotor } from "../../utils/motorNormalizacao.js";
import { lerFiltros as lerFiltrosAcervo, montarFiltroAcervo, paginaDoAcervo } from "./acervo.js";
import { distanciaDasMedidas, medidasEscritas, numeroDaMedida, separarMedidas, textoComMedidas } from "../../utils/buscaMedidas.js";
import { admobConfigurado, concluirAutorizacao, desconectarAdmob, lerState, resumoAdmob, urlDeAutorizacao } from "../../services/admob.service.js";
import { acessoDaConta, controleLigado, ehDono } from "../../services/acessoPainel.service.js";

const FUSO = "America/Sao_Paulo";
const DIAS = 30;
const DIA_MS = 24 * 60 * 60 * 1000;
const erro = (res, status, codigo, message) => res.status(status).json({ success: false, codigo, message });

/** Status de pedido de ficha que já têm resposta (o resto aguarda), como o app conta. */
const PEDIDO_RESPONDIDO = ["concluido", "rejeitado", "ready", "unavailable"];

/**
 * Situação da conta em palavras do app, a mesma regra da área admin do app (src/features/admin/util.ts).
 * admin | pago | teste | gratis | atraso | cancelada
 */
export function situacaoDaConta({ admin, status, plan, endDate }, agora = new Date()) {
  if (admin) return "admin";
  const fim = endDate ? new Date(endDate) : null;
  const futuro = !fim || fim > agora;
  switch (status) {
    case "past_due":
      return "atraso";
    case "active":
      if (plan) return futuro ? "pago" : "atraso";
      return fim && futuro ? "teste" : "gratis";
    case "canceled":
      return fim && fim > agora ? "cancelada" : "gratis";
    default:
      return "gratis";
  }
}

/**
 * Quem cobra a assinatura: Google Play, Stripe, ninguém (cortesia dada pelo admin) ou null quando a conta
 * está no plano grátis (registro de assinatura sem plano nem acesso, por exemplo depois de vencer).
 */
export function cobrancaDe(sub, agora = new Date()) {
  if (!sub) return null;
  if (sub.provider === "google_play" || sub.googlePlay?.purchaseToken) return "google_play";
  if (sub.provider === "stripe" || sub.stripeSubscriptionId) return "stripe";
  return situacaoDaConta({ status: sub.status, plan: sub.plan, endDate: sub.endDate }, agora) === "gratis" ? null : "cortesia";
}

const diaBR = (agora, atras = 0) => diaDeHoje(new Date(agora.getTime() - atras * DIA_MS));

/** Série de 30 dias (do mais antigo para hoje), com zero nos dias sem nada. */
function serieDe(contagens, agora) {
  const mapa = new Map(contagens.map((c) => [c._id, c.n]));
  const out = [];
  for (let i = DIAS - 1; i >= 0; i--) {
    const dia = diaBR(agora, i);
    out.push({ dia, n: mapa.get(dia) ?? 0 });
  }
  return out;
}

const porDiaDeCriacao = (Modelo, desde) =>
  Modelo.aggregate([{ $match: { createdAt: { $gte: desde } } }, { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone: FUSO } }, n: { $sum: 1 } } }]);

/** GET /api/v2/admin/painel/resumo */
export async function resumoPainel(req, res) {
  const agora = new Date();
  const desde = new Date(agora.getTime() - (DIAS + 1) * DIA_MS);
  const hoje = diaBR(agora);
  const ha7 = diaBR(agora, 6);
  const ha30 = diaBR(agora, DIAS - 1);

  const [usuarios, subs, cfg, motoresTotal, contasComMotor, motoresAdmin, acervo, pedidos, exclusoes, novosUsuarios, novosMotores, premiados, usos] = await Promise.all([
    User.find().select("uid role createdAt").lean(),
    Subscription.find().select("uid status plan endDate provider stripeSubscriptionId googlePlay.purchaseToken").lean(),
    AppConfig.findOne({ key: "settings" }).select("pricing general ads freeTrial freeTier").lean(),
    Motor.estimatedDocumentCount(),
    Motor.distinct("uid").then((l) => l.length),
    Motor.countDocuments({ uid: req.user.uid }),
    AcervoMotor.estimatedDocumentCount(),
    EsquemaPedido.aggregate([{ $group: { _id: "$status", n: { $sum: 1 } } }]),
    PedidoExclusao.countDocuments({ status: "pendente" }),
    porDiaDeCriacao(User, desde),
    porDiaDeCriacao(Motor, desde),
    RecompensaAnuncio.aggregate([{ $match: { dia: { $gte: ha30 } } }, { $group: { _id: "$dia", n: { $sum: 1 }, pessoas: { $addToSet: "$uid" } } }]),
    UsoDiario.aggregate([
      { $match: { dia: { $gte: ha7 } } },
      { $group: { _id: "$recurso", total: { $sum: "$total" }, pessoas: { $addToSet: "$uid" } } },
      { $project: { total: 1, pessoas: { $size: "$pessoas" } } },
      { $sort: { total: -1 } },
      { $limit: 12 },
    ]),
  ]);

  const subPorUid = new Map(subs.map((s) => [s.uid, s]));
  const contas = { total: usuarios.length, admin: 0, pago: 0, teste: 0, gratis: 0, atraso: 0, cancelada: 0, novos7: 0, novos30: 0 };
  const pagantes = { mensal: 0, anual: 0, googlePlay: 0, stripe: 0, cortesia: 0, mensalCobrado: 0, anualCobrado: 0 };
  const limite7 = agora.getTime() - 7 * DIA_MS;
  const limite30 = agora.getTime() - DIAS * DIA_MS;
  for (const u of usuarios) {
    const sub = subPorUid.get(u.uid);
    const s = situacaoDaConta({ admin: u.role === "admin", status: sub?.status, plan: sub?.plan, endDate: sub?.endDate }, agora);
    contas[s] += 1;
    const criado = u.createdAt ? new Date(u.createdAt).getTime() : 0;
    if (criado >= limite7) contas.novos7 += 1;
    if (criado >= limite30) contas.novos30 += 1;
    if (s === "pago") {
      const anual = sub.plan === "annual";
      pagantes[anual ? "anual" : "mensal"] += 1;
      const quem = cobrancaDe(sub, agora);
      pagantes[quem === "google_play" ? "googlePlay" : quem] += 1;
      if (quem !== "cortesia") pagantes[anual ? "anualCobrado" : "mensalCobrado"] += 1;
    }
  }
  const precoMensal = Number(cfg?.pricing?.monthly) || 0;
  const precoAnual = Number(cfg?.pricing?.annual) || 0;
  // Só quem paga de verdade (Google Play ou Stripe): cortesia do admin não é receita. Preço de hoje.
  const receitaMensal = Math.round((pagantes.mensalCobrado * precoMensal + (pagantes.anualCobrado * precoAnual) / 12) * 100) / 100;

  const pedidosPorStatus = Object.fromEntries(pedidos.map((p) => [p._id ?? "pendente", p.n]));
  const pedidosTotal = pedidos.reduce((a, p) => a + p.n, 0);
  const pedidosRespondidos = PEDIDO_RESPONDIDO.reduce((a, s) => a + (pedidosPorStatus[s] ?? 0), 0);

  const premiadosSerie = serieDe(
    premiados.map((p) => ({ _id: p._id, n: p.n })),
    agora,
  );
  const somaPremiados = (de) => premiados.filter((p) => p._id >= de).reduce((a, p) => a + p.n, 0);
  const pessoasPremiados = new Set(premiados.filter((p) => p._id >= ha7).flatMap((p) => p.pessoas)).size;

  return res.status(200).json({
    success: true,
    data: {
      geradoEm: agora,
      contas,
      pagantes: { ...pagantes, receitaMensal, precoMensal, precoAnual },
      motores: { total: motoresTotal, contasComMotor, daContaAdmin: motoresAdmin, acervo, novos30: novosMotores.reduce((a, c) => a + c.n, 0) },
      pedidosFicha: { total: pedidosTotal, pendentes: pedidosTotal - pedidosRespondidos },
      exclusoesPendentes: exclusoes,
      premiados: { hoje: somaPremiados(hoje), seteDias: somaPremiados(ha7), trintaDias: somaPremiados(ha30), pessoasSeteDias: pessoasPremiados },
      usoGratis: usos.map((u) => ({ recurso: u._id, total: u.total, pessoas: u.pessoas })),
      series: { contasNovas: serieDe(novosUsuarios, agora), motoresNovos: serieDe(novosMotores, agora), premiados: premiadosSerie },
      sistema: {
        manutencao: !!cfg?.general?.maintenanceMode,
        exigirAtualizacao: !!cfg?.general?.forceUpdate,
        versaoMinima: cfg?.general?.minVersion ?? "",
        anuncios: cfg?.ads?.enabled === true,
        premiado: cfg?.ads?.rewardedEnabled === true,
        testeGratis: cfg?.freeTrial?.enabled !== false,
        diasTeste: cfg?.freeTrial?.days ?? null,
        motoresNoGratuito: cfg?.freeTier?.maxMotors ?? null,
      },
    },
  });
}

const idValido = (id) => typeof id === "string" && /^[0-9a-fA-F]{24}$/.test(id) && mongoose.isValidObjectId(id);

/** Motores das contas com as medidas do pacote buscadas, do mais perto ao mais longe (no máximo 5000 lidos). */
async function motoresPelasMedidas(filtro, medidas, campos) {
  const docs = await Motor.find(filtro).select(`${campos} pacote diametro observacoes tags`).sort({ updatedAt: -1 }).limit(5000).lean();
  const comDistancia = [];
  for (const d of docs) {
    let dist = distanciaDasMedidas({ comprimento: numeroDaMedida(d.pacote), diametro: numeroDaMedida(d.diametro) }, medidas);
    if (dist === null && medidasEscritas(textoComMedidas([d.modelo, d.observacoes, ...(d.tags || [])].filter(Boolean).join(" ")), medidas)) dist = 3;
    if (dist !== null) comDistancia.push({ d, dist });
  }
  return comDistancia.sort((a, b) => a.dist - b.dist).map((x) => x.d);
}

/**
 * GET /api/v2/admin/painel/motores?origem=todos|contas|acervo&q=&dono=todos|admin&uid=&pagina=&limite=
 *   (só para o acervo: &marca=&fase=&polos=&ranhuras=)
 * Uma lista só: primeiro os motores das contas (mais recentes primeiro), depois as fichas do acervo de fábrica
 * (por marca), paginadas juntas. "Da minha conta" e "de uma pessoa" são só das contas: o acervo fica de fora.
 */
export async function listarMotoresPainel(req, res) {
  const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 80) : "";
  const soAdmin = req.query.dono === "admin";
  const doUid = typeof req.query.uid === "string" && req.query.uid.length <= 128 ? req.query.uid : "";
  const origem = ["contas", "acervo"].includes(req.query.origem) ? req.query.origem : "todos";
  const pagina = inteiroLimitado(req.query.pagina, 1, 1, 100000);
  const limite = inteiroLimitado(req.query.limite, 50, 1, 200);
  const comContas = origem !== "acervo";
  const comAcervo = origem === "acervo" || (origem === "todos" && !soAdmin && !doUid);
  const filtro = {};
  if (soAdmin) filtro.uid = req.user.uid;
  else if (doUid) filtro.uid = doUid;
  // "90x70" na busca: medidas do pacote (comprimento × diâmetro), como no app (utils/buscaMedidas.js).
  const { resto, medidas } = separarMedidas(q);
  if (resto) {
    const re = regexContem(resto);
    filtro.$or = [{ marca: re }, { modelo: re }, { potencia: re }, { voltagem: re }, { rotacao: re }, { observacoes: re }, { tags: re }];
  }
  const filtrosAcervo = { ...lerFiltrosAcervo(req.query), q };
  const filtroAcervo = montarFiltroAcervo(filtrosAcervo);
  const CAMPOS = "uid marca modelo potencia rotacao voltagem fase frequencia totalFotos fotoPlacaUrl fotosMotorUrls miniaturaUrl fotosSemMotor bobinagem.fases bobinagem.polos bobinagem.ranhuras createdAt updatedAt";
  // Pacote e diâmetro dos motores das contas são texto ("130mm"): com medidas, a conta é feita aqui, a mais perto primeiro.
  const porMedida = comContas && medidas ? await motoresPelasMedidas(filtro, medidas, CAMPOS) : null;
  const [totalContas, totalAcervo] = await Promise.all([
    comContas ? (porMedida ? porMedida.length : Motor.countDocuments(filtro)) : 0,
    comAcervo ? AcervoMotor.countDocuments(filtroAcervo) : 0,
  ]);
  const pular = (pagina - 1) * limite;
  const docs = !comContas || pular >= totalContas ? [] : porMedida ? porMedida.slice(pular, pular + limite) : await Motor.find(filtro).select(CAMPOS).sort({ updatedAt: -1 }).skip(pular).limit(limite).lean();
  // O resto da página vem do acervo, logo depois do último motor das contas.
  const falta = limite - docs.length;
  const fichas = comAcervo && falta > 0 ? await paginaDoAcervo(filtroAcervo, { filtros: filtrosAcervo, ordemEscolhida: null, ordem: "marca", pular: Math.max(0, pular - totalContas), limite: falta }) : [];
  const total = totalContas + totalAcervo;
  const donos = await User.find({ uid: { $in: [...new Set(docs.map((d) => d.uid))] } })
    .select("uid name email role")
    .lean();
  const porUid = new Map(donos.map((d) => [d.uid, d]));
  const itens = docs.map((d) => {
    const dono = porUid.get(d.uid);
    return {
      id: String(d._id),
      origem: "conta",
      marca: d.marca ?? "",
      modelo: d.modelo ?? "",
      potencia: d.potencia ?? "",
      rotacao: d.rotacao ?? "",
      voltagem: d.voltagem ?? "",
      fase: d.bobinagem?.fases ?? (/^1|mono/i.test(d.fase ?? "") ? 1 : /^3|tri/i.test(d.fase ?? "") ? 3 : null),
      polos: d.bobinagem?.polos ?? null,
      ranhuras: d.bobinagem?.ranhuras ?? null,
      fotos: d.totalFotos ?? 0,
      // Miniatura da lista: a foto do motor em si, nunca a do selo (pedido do dono em 09/12/2026).
      foto: miniaturaDoMotor(d),
      criadoEm: d.createdAt,
      atualizadoEm: d.updatedAt,
      dono: { uid: d.uid, nome: dono?.name ?? null, email: dono?.email ?? null, admin: dono?.role === "admin", eu: d.uid === req.user.uid },
    };
  });
  for (const d of fichas) itens.push({ ...docParaItemAcervo(d), origem: "acervo", editadoNoPainel: d.editadoNoPainel === true, atualizadoEm: d.editadoEm ?? null });
  return res.status(200).json({ success: true, data: { total, totalContas, totalAcervo, pagina, limite, itens } });
}

/** GET /api/v2/admin/painel/motores/:id  (sem o desenho antigo, que o painel não edita) */
export async function obterMotorPainel(req, res) {
  const { id } = req.params;
  if (!idValido(id)) return erro(res, 400, "ID_INVALIDO", "ID inválido.");
  const motor = await Motor.findById(id).select("-esquemaLigacao -servicoImagem -__v").lean();
  if (!motor) return erro(res, 404, "NAO_ENCONTRADO", "Motor não encontrado.");
  const temDesenhoAntigo = !!(await Motor.exists({ _id: id, $or: [{ temEsquema: true }, { "esquemaLigacao.paths.0": { $exists: true } }] }));
  const dono = await User.findOne({ uid: motor.uid }).select("uid name email role").lean();
  const { _id, ...resto } = motor;
  return res.status(200).json({
    success: true,
    data: {
      motor: { ...resto, id: String(_id) },
      temDesenhoAntigo,
      dono: { uid: motor.uid, nome: dono?.name ?? null, email: dono?.email ?? null, admin: dono?.role === "admin", eu: motor.uid === req.user.uid },
    },
  });
}

/** GET /api/v2/admin/painel/usuarios/:uid */
export async function usuarioPainel(req, res) {
  const uid = String(req.params.uid || "");
  if (!uid || uid.length > 128) return erro(res, 400, "ENTRADA_INVALIDA", "Usuário inválido.");
  const user = await User.findOne({ uid }).select("uid name email photoUrl role active createdAt aceiteTermos papelMudanca").lean();
  if (!user) return erro(res, 404, "USUARIO_NAO_ENCONTRADO", "Usuário não encontrado.");
  const hoje = diaDeHoje();
  const [sub, motores, pedidos, usos, premiados, recibos, acessoPainel] = await Promise.all([
    Subscription.findOne({ uid }).lean(),
    Motor.countDocuments({ uid }),
    EsquemaPedido.find({ uid }).sort({ createdAt: -1 }).limit(100).lean(),
    UsoDiario.find({ uid, dia: hoje }).select("recurso total").lean(),
    RecompensaAnuncio.countDocuments({ uid, dia: hoje }),
    PaymentReceipt.find({ uid }).sort({ paymentDate: -1 }).limit(24).lean(),
    acessoDaConta(user.email),
  ]);
  const admin = user.role === "admin";
  return res.status(200).json({
    success: true,
    data: {
      usuario: {
        uid: user.uid,
        name: user.name ?? null,
        email: user.email ?? null,
        photoUrl: user.photoUrl ?? null,
        isAdmin: admin,
        active: user.active !== false,
        createdAt: user.createdAt,
        aceiteTermos: user.aceiteTermos ?? null,
        papelMudanca: user.papelMudanca?.em ? { para: user.papelMudanca.para, por: user.papelMudanca.por ?? null, em: user.papelMudanca.em } : null,
      },
      // Papel de administrador: como a conta está no painel e se quem está vendo pode dar ou tirar (só o dono, com o
      // controle ligado; ninguém tira o próprio papel).
      acessoPainel,
      papel: { podeMudar: !controleLigado() || ehDono(req.user), eu: uid === req.user?.uid },
      assinatura: sub
        ? {
            status: sub.status,
            plan: sub.plan ?? null,
            startDate: sub.startDate ?? null,
            endDate: sub.endDate ?? null,
            cobranca: cobrancaDe(sub),
            stripe: !!(sub.stripeSubscriptionId || sub.stripeCustomerId),
            googlePlay: sub.googlePlay?.purchaseToken ? { productId: sub.googlePlay.productId ?? null, autoRenewing: sub.googlePlay.autoRenewing ?? null, estado: sub.googlePlay.state ?? null } : null,
            trial: { isTrial: !!sub.trial?.isTrial, trialEndDate: sub.trial?.trialEndDate ?? null, trialUsed: !!sub.trial?.trialUsed },
            cancelamento: sub.cancelamento?.em
              ? { em: sub.cancelamento.em, por: sub.cancelamento.por ?? null, motivo: sub.cancelamento.motivo ?? null, detalhe: sub.cancelamento.detalhe ?? null, devolucao: !!sub.cancelamento.devolucao }
              : null,
          }
        : null,
      situacao: situacaoDaConta({ admin, status: sub?.status, plan: sub?.plan, endDate: sub?.endDate }),
      motores,
      pedidos,
      usoHoje: usos.map((u) => ({ recurso: u.recurso, total: u.total })).sort((a, b) => b.total - a.total),
      premiadosHoje: premiados,
      // Pagamentos (recibos), do mais novo para o mais antigo. Os do Stripe ainda não devolvidos podem ser devolvidos.
      pagamentos: recibos.map((r) => ({
        id: String(r._id),
        data: r.paymentDate,
        valor: r.amountFormatted,
        plano: r.planName,
        forma: r.provider === "google_play" ? "google_play" : r.paymentMethod === "pix" ? "pix" : r.paymentMethod === "card" ? "cartao" : null,
        devolucao: r.devolucao?.em ? { em: r.devolucao.em, status: r.devolucao.status ?? null } : null,
        podeDevolver: podeDevolver(r),
      })),
    },
  });
}

/** GET /api/v2/admin/admob?atualizar=1 */
export async function verAdmob(req, res) {
  return res.status(200).json({ success: true, data: await resumoAdmob({ forcar: req.query.atualizar === "1" }) });
}

/** POST /api/v2/admin/admob/conectar */
export async function conectarAdmob(req, res) {
  if (!admobConfigurado()) {
    return erro(res, 409, "ADMOB_NAO_CONFIGURADO", "O servidor ainda não tem o cliente OAuth do AdMob (ADMOB_OAUTH_CLIENT_ID e ADMOB_OAUTH_CLIENT_SECRET).");
  }
  return res.status(200).json({ success: true, data: { url: urlDeAutorizacao(req.user.uid) } });
}

/** POST /api/v2/admin/admob/desconectar */
export async function desconectarAdmobRota(req, res) {
  await desconectarAdmob();
  return res.status(200).json({ success: true });
}

/**
 * GET /api/admob/oauth?code=&state=  (público: a Google manda o navegador do admin para cá)
 * Volta sempre para o painel, com o resultado em ?admob= (ok, cancelado, expirou, negado, sem-conta, erro).
 */
export async function retornoOauthAdmob(req, res) {
  const volta = (r) => res.redirect(302, `/painel-admin/#/receita?admob=${r}`);
  res.set("Cache-Control", "no-store");
  const { code, state } = req.query;
  if (req.query.error) return volta("cancelado");
  if (typeof code !== "string" || !code || typeof state !== "string") return volta("erro");
  const uid = lerState(state);
  if (!uid) return volta("expirou");
  const user = await User.findOne({ uid }).select("role").lean();
  if (user?.role !== "admin") return volta("negado");
  if (!admobConfigurado()) return volta("nao-configurado");
  try {
    await concluirAutorizacao({ code: code.slice(0, 2000), uid });
    return volta("ok");
  } catch (e) {
    console.error("[ADMOB] conexão falhou:", e?.codigo || e?.response?.data?.error || e?.message);
    return volta(e?.codigo === "SEM_CONTA_ADMOB" ? "sem-conta" : e?.codigo === "SEM_REFRESH" ? "sem-refresh" : "erro");
  }
}
