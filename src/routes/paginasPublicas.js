/**
 * Páginas públicas na raiz do site (fora de /api): política de privacidade, termos, exclusão de conta
 * e app-ads.txt do AdMob. Não passam por login nem pelo bloqueio de manutenção (que só existe no app).
 */
import express from "express";
import { limitarTaxa } from "../middleware/hardening.js";
import { paginaPrivacidade, paginaTermos, paginaExcluirConta, paginaPedidoRecebido } from "../legal/paginas.js";
import { registrarPedidoExclusao, validarPedidoExclusao } from "../controllers/exclusaoPublica.controller.js";

const router = express.Router();
const assinc = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

/** O CSP global é `default-src 'none'`: estas páginas liberam só o CSS embutido e o envio do formulário. */
function html(res, corpo, status = 200) {
  res.set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'");
  res.set("Content-Type", "text/html; charset=utf-8");
  if (!res.get("Cache-Control")) res.set("Cache-Control", "public, max-age=300"); // respostas de envio já vêm com no-store
  return res.status(status).send(corpo);
}

/** Quem passa do limite no navegador vê a própria página com o aviso, não o JSON da API. */
const limitePedido = limitarTaxa({
  nome: "pedidoexclusao",
  max: 5,
  janelaMs: 60 * 60 * 1000,
  aoExceder: (_req, res, segundos) => {
    const minutos = Math.max(1, Math.ceil(segundos / 60));
    res.set("Cache-Control", "no-store");
    return html(res, paginaExcluirConta({ erro: `Muitos pedidos enviados daqui. Tente de novo em ${minutos} min.` }), 429);
  },
});

router.get("/privacidade", (_req, res) => html(res, paginaPrivacidade()));
router.get("/termos", (_req, res) => html(res, paginaTermos()));
router.get("/excluir-conta", (_req, res) => html(res, paginaExcluirConta()));

router.post(
  "/excluir-conta",
  limitePedido,
  express.urlencoded({ extended: false, limit: "20kb" }),
  assinc(async (req, res) => {
    const { valor, erro } = validarPedidoExclusao(req.body);
    res.set("Cache-Control", "no-store");
    if (erro) {
      return html(res, paginaExcluirConta({ erro, valores: { email: req.body?.email, motivo: req.body?.motivo } }), 400);
    }
    await registrarPedidoExclusao(valor);
    return html(res, paginaPedidoRecebido(), 201);
  })
);

/** app-ads.txt do AdMob: o conteúdo vem da variável ADMOB_APP_ADS_TXT (uma ou mais linhas). */
router.get("/app-ads.txt", (_req, res) => {
  const txt = (process.env.ADMOB_APP_ADS_TXT || "").replace(/\\n/g, "\n").trim();
  if (!txt) return res.status(404).type("text/plain").send("Não encontrado\n");
  res.set("Cache-Control", "public, max-age=300");
  return res.status(200).type("text/plain; charset=utf-8").send(`${txt}\n`);
});

export default router;
