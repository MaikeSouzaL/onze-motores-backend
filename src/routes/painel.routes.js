/**
 * Painel admin na web: quem entrou e a lista de acesso (só o dono mexe). Fica fora do /v2 de propósito: lá o
 * primeiro acesso cria a conta, e entrar no painel com uma conta Google qualquer não pode criar usuário.
 *
 * Quem entra sem acesso só vê que o painel é da administração. Com os pedidos ligados (PAINEL_PEDIDOS_DE_ACESSO), quem
 * entra sem acesso, com e-mail confirmado, vira um pedido para o dono aceitar (services/acessoPainel.service.js).
 *
 * POST /api/painel/usuarios/:uid/papel { admin: true | false }: o dono dá ou tira o papel de administrador de uma conta.
 */
import express from "express";
import mongoose from "mongoose";
import User from "../models/User.js";
import { exigirLogin, motivoSemAdmin } from "../middleware/auth.js";
import { limitarTaxa } from "../middleware/hardening.js";
import { apagarAcesso, controleLigado, decidir, donosDoPainel, ehDono, liberarEmail, listarAcessos, marcarAcesso, mudarPapel, normalizarEmail, pedidosLigados, registrarPedido } from "../services/acessoPainel.service.js";

const router = express.Router();
const assinc = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const negar = (res, status, codigo, message) => res.status(status).json({ success: false, codigo, message });

router.get(
  "/eu",
  limitarTaxa({ nome: "paineleu", max: 60 }),
  exigirLogin,
  assinc(async (req, res) => {
    const motivo = motivoSemAdmin(req);
    if (!motivo) {
      const u = await User.findOne({ uid: req.user.uid }).select("uid name email photoUrl").lean();
      marcarAcesso(req.user).catch(() => undefined);
      return res.json({
        success: true,
        data: {
          uid: req.user.uid,
          nome: u?.name ?? req.user.nome ?? null,
          email: u?.email ?? req.user.email ?? null,
          foto: u?.photoUrl ?? req.user.foto ?? null,
          dono: ehDono(req.user),
          controleDeAcesso: controleLigado(),
        },
      });
    }
    if (motivo[1] !== "SEM_PERMISSAO" || !controleLigado()) return negar(res, ...motivo);
    if (!pedidosLigados()) return negar(res, 403, "SEM_PERMISSAO", "Este painel é só para a administração da Onze Motores.");
    if (!req.user.email || !req.user.emailVerificado) {
      return negar(res, 403, "PAINEL_EMAIL_NAO_CONFIRMADO", "Entre com uma conta Google. Esta conta não tem o e-mail confirmado.");
    }
    const estado = await registrarPedido(req.user);
    if (estado === "recusado") return negar(res, 403, "PAINEL_RECUSADO", "O acesso ao painel não foi liberado para esta conta.");
    return negar(res, 403, "PAINEL_AGUARDANDO", "Pedido de acesso enviado. Nós já recebemos o seu pedido; quando ele for aceito, é só entrar de novo.");
  }),
);

/** Só o dono (PAINEL_DONO_EMAIL, com e-mail confirmado) vê e muda quem entra. */
function exigirDono(req, res, next) {
  const motivo = motivoSemAdmin(req);
  if (motivo) return negar(res, ...motivo);
  if (!ehDono(req.user)) return negar(res, 403, "SO_DONO", "Só o administrador principal cuida de quem tem acesso.");
  return next();
}

const idValido = (req, res, next) => (mongoose.isValidObjectId(req.params.id) ? next() : negar(res, 400, "ENTRADA_INVALIDA", "Pedido inválido."));

router.get(
  "/acessos",
  exigirDono,
  assinc(async (_req, res) => {
    res.json({ success: true, data: { donos: donosDoPainel(), pedidos: pedidosLigados(), lista: await listarAcessos() } });
  }),
);

router.post(
  "/acessos",
  exigirDono,
  limitarTaxa({ nome: "painelacesso", max: 60 }),
  assinc(async (req, res) => {
    const email = normalizarEmail(req.body?.email);
    if (!email) return negar(res, 400, "EMAIL_INVALIDO", "Digite um e-mail válido.");
    if (donosDoPainel().includes(email)) return negar(res, 400, "JA_E_DONO", "Este e-mail é do administrador principal e já tem acesso.");
    res.json({ success: true, data: await liberarEmail(email, req.user.email) });
  }),
);

for (const [acao, estado] of [
  ["liberar", "liberado"],
  ["recusar", "recusado"],
]) {
  router.post(
    `/acessos/:id/${acao}`,
    exigirDono,
    idValido,
    assinc(async (req, res) => {
      const doc = await decidir(req.params.id, estado, req.user.email);
      if (!doc) return negar(res, 404, "NAO_ENCONTRADO", "Pedido não encontrado.");
      res.json({ success: true, data: doc });
    }),
  );
}

router.delete(
  "/acessos/:id",
  exigirDono,
  idValido,
  assinc(async (req, res) => {
    if (!(await apagarAcesso(req.params.id))) return negar(res, 404, "NAO_ENCONTRADO", "Pedido não encontrado.");
    res.json({ success: true });
  }),
);

/**
 * Dar ou tirar o papel de administrador de uma conta (página do usuário no painel). Com o controle ligado, só o dono:
 * é ele quem decide quem entra (o mesmo de Acessos). Sem controle (máquina de desenvolvimento), qualquer admin.
 */
function exigirQuemDecideAdmin(req, res, next) {
  const motivo = motivoSemAdmin(req);
  if (motivo) return negar(res, ...motivo);
  if (controleLigado() && !ehDono(req.user)) return negar(res, 403, "SO_DONO", "Só o administrador principal dá ou tira o papel de administrador.");
  return next();
}

router.post(
  "/usuarios/:uid/papel",
  exigirQuemDecideAdmin,
  limitarTaxa({ nome: "painelpapel", max: 30 }),
  assinc(async (req, res) => {
    const uid = String(req.params.uid || "");
    if (!uid || uid.length > 128) return negar(res, 400, "ENTRADA_INVALIDA", "Usuário inválido.");
    if (typeof req.body?.admin !== "boolean") return negar(res, 400, "ENTRADA_INVALIDA", "Diga se a conta vira administrador ou deixa de ser.");
    const r = await mudarPapel({ uid, admin: req.body.admin, por: req.user });
    if (r.erro) return negar(res, ...r.erro);
    res.json({ success: true, data: r.dados });
  }),
);

export default router;
