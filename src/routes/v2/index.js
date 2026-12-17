/**
 * API v2 (app redesenhado). TODAS as rotas, exceto GET /v2/app, exigem token válido
 * nos dois modos de AUTH_MODO. Erros: { success:false, codigo, message }.
 */
import express from "express";
import User from "../../models/User.js";
import { exigirLogin, exigirAdmin } from "../../middleware/auth.js";
import { limiteUpload, limitarTaxa } from "../../middleware/hardening.js";
import { ativarCompraPlay, sincronizarPlayAdmin, verPlayAdmin } from "../../controllers/googlePlay.controller.js";
import { excluirMinhaConta, cancelarMinhaExclusao, listarPedidos, concluirPedido } from "../../controllers/v2/conta.js";
import { criarCartao, criarPagamento, criarPix, conferirPagamento, atualizarAvisoStripe, verStripeAdmin, cancelarAssinatura, devolverPagamentoAdmin } from "../../controllers/v2/stripe.js";
import { obterContexto } from "../../services/plano.service.js";
import { me, appPublico, registrarAceiteTermos } from "../../controllers/v2/me.js";
import {
  listarMotores,
  obterMotor,
  criarMotor,
  atualizarMotor,
  excluirMotor,
} from "../../controllers/v2/motores.js";
import { lerAnotacaoMotor } from "../../controllers/v2/leituraMotor.js";
import { lerVideoDoYoutube, lerVideoDoArquivo, obterLeituraVideo, listarLeiturasVideo, escolherNaLeituraVideo } from "../../controllers/v2/cadastroPorVideo.js";
import { lerPdf, obterLeituraPdf, listarLeiturasPdf } from "../../controllers/v2/cadastroPorPdf.js";
import { listarAcervo, obterAcervo, pacoteAcervo, versaoDoPacote } from "../../controllers/v2/acervo.js";
import { dadosSemCampoPainel, editarAcervoPainel, obterAcervoPainel } from "../../controllers/v2/painelAcervo.js";
import { conferirMotorModelo, preverModelo, treinarModeloAdmin, verModelo, verModeloAdmin } from "../../controllers/v2/modeloMotores.js";
import {
  adicionarCanalGarimpo,
  aprovarVideoGarimpo,
  listarCanaisGarimpo,
  listarVideosGarimpo,
  moverCanalGarimpo,
  pausarCanalGarimpo,
  procurarAgora,
  recusarVideoGarimpo,
  removerCanalGarimpo,
  salvarAjustesGarimpo,
  adicionarMotoresGarimpo,
  verCanalGarimpo,
  verGarimpo,
  verVideoGarimpo,
} from "../../controllers/v2/garimpo.js";
import {
  listarFavoritos,
  adicionarFavorito,
  removerFavoritoPorCaminho,
  removerFavoritoPorQuery,
} from "../../controllers/v2/favoritos.js";
import { enviarArquivo, apagarArquivo } from "../../controllers/v2/arquivos.js";
import { usarRecurso } from "../../controllers/v2/uso.js";
import { recompensaDeTeste } from "../../controllers/anuncioPremiado.controller.js";
import { listarFotosTipo, arquivosFotosTipo, fotoAcervo, arquivoGuardado } from "../../controllers/v2/midia.js";
import {
  resumoPainel,
  listarMotoresPainel,
  obterMotorPainel,
  usuarioPainel,
  verAdmob,
  conectarAdmob,
  desconectarAdmobRota,
} from "../../controllers/v2/painel.js";

const router = express.Router();
const assinc = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// Público: estado do app (manutenção / atualização forçada) antes do login
router.get("/app", assinc(appPublico));

// Público: imagens de conteúdo (fotos por tipo de motor e créditos). O app não embute foto de conteúdo.
router.get("/midia/tipos-motor", listarFotosTipo);
router.use("/midia/tipos-motor", arquivosFotosTipo, (_req, res) =>
  res.status(404).json({ success: false, codigo: "NAO_ENCONTRADO", message: "Imagem não encontrada." }),
);
// Público: foto de cada motor do acervo (grande e miniatura), guardada no banco.
router.get("/midia/acervo/:arquivo", assinc(fotoAcervo));
// Público: fotos e PDFs enviados pelo app e pelo painel, guardados no banco (antes iam para o Google Drive).
router.get("/midia/arquivo", assinc(arquivoGuardado));

router.use(exigirLogin);

/** O que a conta com exclusão marcada ainda pode chamar: ler a conta, os termos e decidir (voltar ou manter). */
const LIVRES_COM_EXCLUSAO = new Set(["GET /me", "POST /me/aceite-termos", "POST /conta/excluir", "POST /conta/excluir/cancelar"]);

/** Garante o registro do usuário (1º acesso com ID token Firebase) e carrega o contexto de plano. */
router.use(
  assinc(async (req, res, next) => {
    let user = await User.findOne({ uid: req.user.uid }).lean();
    if (!user && req.user.via === "firebase" && req.user.email) {
      const porEmail = await User.findOne({ email: req.user.email }).select("_id").lean();
      if (porEmail) {
        return res.status(409).json({
          success: false,
          codigo: "CONTA_DIVERGENTE",
          message: "Este e-mail já está associado a outra conta.",
        });
      }
      user = (await User.create({ uid: req.user.uid, email: req.user.email, provider: "google" })).toObject();
      req.user.role = "user";
    }
    if (!user) {
      return res.status(404).json({ success: false, codigo: "USUARIO_NAO_ENCONTRADO", message: "Usuário não encontrado." });
    }
    req.ctx = await obterContexto(req.user.uid, user);
    // Exclusão pedida e ainda nos 30 dias: a conta fica escondida até a pessoa decidir no "Bem-vindo de volta".
    req.ctx.exclusao = user.exclusaoAgendada?.apagarEm ? { pedidaEm: user.exclusaoAgendada.pedidaEm, apagarEm: user.exclusaoAgendada.apagarEm } : null;
    if (req.ctx.exclusao && !LIVRES_COM_EXCLUSAO.has(`${req.method} ${req.path}`)) {
      return res.status(403).json({
        success: false,
        codigo: "CONTA_EM_EXCLUSAO",
        message: "Sua conta está marcada para ser apagada. Abra o app para voltar atrás.",
        apagarEm: req.ctx.exclusao.apagarEm,
      });
    }
    next();
  })
);

router.get("/me", assinc(me));
router.post("/me/aceite-termos", assinc(registrarAceiteTermos));

router.get("/motores", assinc(listarMotores));
router.post("/motores", assinc(criarMotor));
// Cadastrar motor pela foto da anotação (IA): devolve os campos lidos, não grava.
router.post("/motores/ler-anotacao", limitarTaxa({ nome: "lernota", max: 10 }), assinc(lerAnotacaoMotor));
// Cadastro por vídeo (link do YouTube ou arquivo da galeria): a leitura anda em segundo plano e cadastra o motor sozinha.
router.post("/motores/ler-video", limitarTaxa({ nome: "lervideo", max: 10 }), assinc(lerVideoDoYoutube));
router.post("/motores/ler-video/arquivo", limitarTaxa({ nome: "lervideoarquivo", max: 10 }), assinc(lerVideoDoArquivo));
router.get("/motores/ler-video", assinc(listarLeiturasVideo));
router.get("/motores/ler-video/:id", assinc(obterLeituraVideo));
// A conta já tinha um motor parecido: atualizar o que já tem, cadastrar outro ou deixar como está.
router.post("/motores/ler-video/:id/escolha", limitarTaxa({ nome: "lervideoescolha", max: 30 }), assinc(escolherNaLeituraVideo));
// Cadastro por PDF (09/12/2026): o PDF cru no corpo; a IA cadastra todos os motores dele em segundo plano.
router.post("/motores/ler-pdf", limitarTaxa({ nome: "lerpdf", max: 10 }), assinc(lerPdf));
router.get("/motores/ler-pdf", assinc(listarLeiturasPdf));
router.get("/motores/ler-pdf/:id", assinc(obterLeituraPdf));
router.get("/motores/:id", assinc(obterMotor));
router.put("/motores/:id", assinc(atualizarMotor));
router.delete("/motores/:id", assinc(excluirMotor));

router.get("/acervo", assinc(listarAcervo));
router.get("/acervo/pacote/versao", assinc(versaoDoPacote));
router.get("/acervo/pacote", assinc(pacoteAcervo));
router.get("/acervo/:id", assinc(obterAcervo));
// Modelo de motores (aprende com o acervo e os cadastros): sugestões para a calculadora e conferência do cadastro.
router.get("/modelo-motores", assinc(verModelo));
router.post("/modelo-motores/prever", limitarTaxa({ nome: "modeloprever", max: 120 }), assinc(preverModelo));
router.post("/modelo-motores/conferir", limitarTaxa({ nome: "modeloconferir", max: 60 }), assinc(conferirMotorModelo));

router.get("/favoritos", assinc(listarFavoritos));
router.post("/favoritos", assinc(adicionarFavorito));
router.delete("/favoritos/:tipo/:id", assinc(removerFavoritoPorCaminho));
router.delete("/favoritos", assinc(removerFavoritoPorQuery));

router.post("/uso/:recurso", assinc(usarRecurso));
// Só em desenvolvimento (anúncio premiado de teste não manda o aviso assinado do AdMob); em produção é 404.
router.post("/anuncios/recompensa-teste", assinc(recompensaDeTeste));

// Assinatura pela Google Play: o uid vem do token de login, nunca do corpo.
router.post("/assinatura/google-play", limitarTaxa({ nome: "playcompra", max: 20 }), assinc(ativarCompraPlay));
// Assinatura pelo Stripe (cartão ou Pix), quando o admin escolhe o Stripe no painel. O uid vem do token.
router.post("/assinatura/stripe/pagamento", limitarTaxa({ nome: "stripepagamento", max: 20 }), assinc(criarPagamento));
// Pagamento dentro do app, sem a página do Stripe: cartão no campo seguro do Stripe e Pix com QR Code na tela do app.
router.post("/assinatura/stripe/cartao", limitarTaxa({ nome: "stripecartao", max: 20 }), assinc(criarCartao));
router.post("/assinatura/stripe/pix", limitarTaxa({ nome: "stripepix", max: 20 }), assinc(criarPix));
router.post("/assinatura/stripe/conferir", limitarTaxa({ nome: "stripeconferir", max: 60 }), assinc(conferirPagamento));
// Cancelar no app (cartão ou Pix): o plano vale até o fim do que foi pago e depois volta ao gratuito.
router.post("/assinatura/cancelar", limitarTaxa({ nome: "cancelarassinatura", max: 10 }), assinc(cancelarAssinatura));

// Exclusão da própria conta (exigência da Google Play)
router.post("/conta/excluir", limitarTaxa({ nome: "excluirconta", max: 5 }), assinc(excluirMinhaConta));
router.post("/conta/excluir/cancelar", limitarTaxa({ nome: "cancelarexclusao", max: 10 }), assinc(cancelarMinhaExclusao));

// Pedidos de exclusão feitos pela página pública (só admin)
router.get("/admin/pedidos-exclusao", exigirAdmin, assinc(listarPedidos));
// Preços da assinatura na Google Play (o servidor manda os preços do admin para a Play)
router.get("/admin/google-play", exigirAdmin, assinc(verPlayAdmin));
router.post("/admin/google-play/sincronizar", exigirAdmin, limitarTaxa({ nome: "playsync", max: 20 }), assinc(sincronizarPlayAdmin));
router.post("/admin/pedidos-exclusao/:id/concluir", exigirAdmin, assinc(concluirPedido));
// Situação do Stripe no servidor (teste ou real, avisos ligados), sem mostrar a chave
router.get("/admin/stripe", exigirAdmin, assinc(verStripeAdmin));
router.post("/admin/stripe/aviso", exigirAdmin, limitarTaxa({ nome: "stripeaviso", max: 10 }), assinc(atualizarAvisoStripe));

// Painel admin na web: números, motores de todas as contas, um usuário e o ganho com anúncios (AdMob)
router.get("/admin/painel/resumo", exigirAdmin, assinc(resumoPainel));
router.get("/admin/painel/motores", exigirAdmin, assinc(listarMotoresPainel));
router.get("/admin/painel/motores/:id", exigirAdmin, assinc(obterMotorPainel));
// Fichas do acervo no painel: abrir e corrigir (só admin, sem as regras de plano do app).
router.get("/admin/painel/acervo/:id", exigirAdmin, assinc(obterAcervoPainel));
router.get("/admin/painel/dados-sem-campo", exigirAdmin, assinc(dadosSemCampoPainel));
router.get("/admin/modelo-motores", exigirAdmin, assinc(verModeloAdmin));
router.post("/admin/modelo-motores/treinar", exigirAdmin, limitarTaxa({ nome: "modelotreinar", max: 6 }), assinc(treinarModeloAdmin));
// Garimpo de motores no YouTube: o estado, a fila "conferir" e aprovar ou recusar cada ficha (só admin).
router.get("/admin/garimpo", exigirAdmin, assinc(verGarimpo));
router.put("/admin/garimpo/ajustes", exigirAdmin, assinc(salvarAjustesGarimpo));
router.post("/admin/garimpo/adicionar-motores", exigirAdmin, limitarTaxa({ nome: "garimpomotores", max: 10 }), assinc(adicionarMotoresGarimpo));
router.get("/admin/garimpo/videos", exigirAdmin, assinc(listarVideosGarimpo));
router.get("/admin/garimpo/videos/:id", exigirAdmin, assinc(verVideoGarimpo));
router.post("/admin/garimpo/procurar", exigirAdmin, limitarTaxa({ nome: "garimpoprocurar", max: 20 }), assinc(procurarAgora));
router.post("/admin/garimpo/videos/:id/aprovar", exigirAdmin, assinc(aprovarVideoGarimpo));
router.post("/admin/garimpo/videos/:id/recusar", exigirAdmin, assinc(recusarVideoGarimpo));
router.get("/admin/garimpo/canais", exigirAdmin, assinc(listarCanaisGarimpo));
router.post("/admin/garimpo/canais", exigirAdmin, limitarTaxa({ nome: "garimpocanal", max: 30 }), assinc(adicionarCanalGarimpo));
router.post("/admin/garimpo/canais/:id/mover", exigirAdmin, assinc(moverCanalGarimpo));
router.post("/admin/garimpo/canais/:id/pausar", exigirAdmin, assinc(pausarCanalGarimpo));
router.post("/admin/garimpo/canais/:id/ver", exigirAdmin, limitarTaxa({ nome: "garimpovercanal", max: 30 }), assinc(verCanalGarimpo));
router.delete("/admin/garimpo/canais/:id", exigirAdmin, assinc(removerCanalGarimpo));
router.put("/admin/painel/acervo/:id", exigirAdmin, assinc(editarAcervoPainel));
router.get("/admin/painel/usuarios/:uid", exigirAdmin, assinc(usuarioPainel));
// Devolver um pagamento do Stripe pelo painel: o dinheiro volta e a conta volta ao gratuito na hora.
router.post("/admin/painel/usuarios/:uid/devolver", exigirAdmin, limitarTaxa({ nome: "devolver", max: 20 }), assinc(devolverPagamentoAdmin));
router.get("/admin/admob", exigirAdmin, assinc(verAdmob));
router.post("/admin/admob/conectar", exigirAdmin, limitarTaxa({ nome: "admobconectar", max: 10 }), assinc(conectarAdmob));
router.post("/admin/admob/desconectar", exigirAdmin, assinc(desconectarAdmobRota));

router.post("/arquivos", limiteUpload, assinc(enviarArquivo));
router.delete("/arquivos/:id", assinc(apagarArquivo));

export default router;
