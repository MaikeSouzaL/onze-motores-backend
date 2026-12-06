/**
 * Páginas públicas em HTML (política de privacidade, termos e exclusão de conta), exigidas pela Google Play.
 * Sem recursos externos e sem JavaScript: CSS embutido, legível no celular. Todo texto é escapado.
 */
import { readFileSync } from "node:fs";

const textos = JSON.parse(readFileSync(new URL("./textosLegais.json", import.meta.url), "utf8"));

export function versaoDosTextos() {
  return textos.versao;
}

export function esc(valor) {
  return String(valor ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Cinza quente escuro; laranja só no botão (e no foco do campo). Nada de marrom.
const CSS = `
:root{color-scheme:dark}
*{box-sizing:border-box}
body{margin:0;background:#262624;color:#e8e6e1;font:16px/1.6 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
main{max-width:720px;margin:0 auto;padding:24px 18px 56px}
h1{font-size:1.6rem;line-height:1.25;margin:8px 0 18px}
h2{font-size:1.15rem;margin:28px 0 8px}
p,li{color:#d4d1ca}
a{color:#e8e6e1}
nav{font-size:.9rem;color:#a8a59d;margin-bottom:8px}
nav a{margin-right:14px}
.cartao{background:#30302e;border:1px solid #3d3d3a;border-radius:12px;padding:16px 18px;margin:16px 0}
label{display:block;margin:14px 0 6px;font-weight:600}
input,textarea{width:100%;background:#1f1e1d;color:#e8e6e1;border:1px solid #4a4a46;border-radius:8px;padding:12px;font:inherit}
input:focus,textarea:focus{outline:2px solid #D97757;outline-offset:1px}
textarea{min-height:110px;resize:vertical}
button{margin-top:18px;background:#D97757;color:#1f1e1d;border:0;border-radius:8px;padding:13px 22px;font:inherit;font-weight:700;cursor:pointer}
.aviso{color:#a8a59d;font-size:.9rem}
`;

function pagina(titulo, corpo) {
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="index,follow">
<title>${esc(titulo)} - Onze Motores</title>
<style>${CSS}</style>
</head>
<body>
<main>
<nav><a href="/privacidade">Privacidade</a><a href="/termos">Termos</a><a href="/excluir-conta">Excluir conta</a></nav>
${corpo}
</main>
</body>
</html>
`;
}

function paginaDeTexto(bloco) {
  const itens = (bloco.paragrafos || []).map((p) => `<p>${esc(p)}</p>`).join("\n");
  return pagina(bloco.titulo, `<h1>${esc(bloco.titulo)}</h1>\n${itens}\n<p class="aviso">Versão ${esc(textos.versao)}</p>`);
}

export const paginaPrivacidade = () => paginaDeTexto(textos.privacidade);
export const paginaTermos = () => paginaDeTexto(textos.termos);

/** Página de exclusão de conta. `valores` repõe o que a pessoa digitou quando o envio falha. */
export function paginaExcluirConta({ erro = "", valores = {} } = {}) {
  const aviso = erro ? `<div class="cartao" role="alert"><p>${esc(erro)}</p></div>` : "";
  return pagina(
    "Excluir conta",
    `<h1>Excluir minha conta</h1>
<h2>Pelo aplicativo (mais rápido)</h2>
<p>Abra o Onze Motores e vá em <strong>Mais, Perfil, Excluir minha conta</strong>. Seus dados são apagados na hora. Se você assina pela Google Play, cancele a assinatura na Play antes, para não ser cobrado de novo.</p>
<h2>Sem acesso ao aplicativo</h2>
<p>Envie o pedido abaixo com o e-mail da sua conta. Atendemos em até 30 dias.</p>
${aviso}
<form method="post" action="/excluir-conta" class="cartao">
<label for="email">E-mail da conta</label>
<input id="email" name="email" type="email" required maxlength="200" autocomplete="email" value="${esc(valores.email)}">
<label for="motivo">Motivo (opcional)</label>
<textarea id="motivo" name="motivo" maxlength="1000">${esc(valores.motivo)}</textarea>
<button type="submit">Pedir exclusão da conta</button>
</form>
<h2>O que é apagado</h2>
<p>Conta, dados da oficina, clientes, motores, orçamentos, fotos, documentos e preferências.</p>
<h2>O que fica guardado por lei</h2>
<p>Registros de pagamento (recibos, sem ligação com o seu nome) e registros de acesso, pelo prazo que a legislação exige.</p>`
  );
}

export function paginaPedidoRecebido() {
  return pagina(
    "Pedido recebido",
    `<h1>Pedido recebido</h1>
<p>Recebemos o seu pedido de exclusão. Vamos apagar a conta e os dados em até 30 dias. Registros de pagamento e de acesso ficam guardados pelo prazo exigido em lei.</p>
<p class="aviso">Se você assina pela Google Play, cancele a assinatura na Play para não ser cobrado de novo.</p>`
  );
}

/**
 * Volta do pagamento no Stripe: abre o app (onzemotores://) e mostra o botão para quando o navegador não abre sozinho.
 * Não indexa. O script só roda com o nonce desta resposta (o CSP do site bloqueia o resto).
 */
export function paginaVoltaPagamento({ concluido, destino, nonce }) {
  const titulo = concluido ? "Pagamento enviado" : "Pagamento não concluído";
  const texto = concluido
    ? "Pronto. Volte para o Onze Motores: o plano é liberado assim que o pagamento cair. No Pix isso leva alguns segundos depois de pagar no banco."
    : "O pagamento foi cancelado e nada foi cobrado. Volte para o Onze Motores para tentar de novo quando quiser.";
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>${esc(titulo)} - Onze Motores</title>
<style>${CSS}.botao{display:inline-block;margin-top:18px;background:#D97757;color:#1f1e1d;border-radius:8px;padding:13px 22px;font-weight:700;text-decoration:none}</style>
</head>
<body>
<main>
<h1>${esc(titulo)}</h1>
<p>${esc(texto)}</p>
<a class="botao" href="${esc(destino)}">Voltar para o app</a>
<p class="aviso">Se o app não abrir, feche esta página e abra o Onze Motores.</p>
</main>
<script nonce="${esc(nonce)}">location.replace(${JSON.stringify(destino).replace(/</g, "\u003c")});</script>
</body>
</html>
`;
}
