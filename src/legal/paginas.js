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
<p>Abra o Onze Motores e vá em <strong>Mais, Perfil, Excluir minha conta</strong>. O pedido é confirmado com a sua assinatura e uma verificação do rosto. A conta deixa de aparecer na hora e é apagada de vez depois de 30 dias; até lá, é só entrar de novo no app para voltar atrás. Se você paga o plano no cartão, cancele antes em <strong>Mais, Meu plano</strong>, para não ser cobrado de novo.</p>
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
<p class="aviso">Se você paga o plano no cartão, cancele no app, em Mais, Meu plano, para não ser cobrado de novo.</p>`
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

/**
 * Página "esta página não existe" (pedido do dono em 06/12/2026): qualquer endereço do site fora do painel e das páginas
 * acima. Desenho em SVG embutido (motor com o cabo fora da tomada), sem recursos externos. O botão Voltar só aparece
 * quando há página anterior; o script só roda com o nonce desta resposta.
 */
export function paginaNaoEncontrada({ nonce }) {
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>Página não encontrada - Onze Motores</title>
<style>${CSS}
body{min-height:100vh;display:flex;align-items:center;justify-content:center}
main.vazio{width:100%;max-width:520px;text-align:center;padding:32px 22px 48px}
.desenho{width:100%;max-width:400px;height:auto;margin:0 auto 14px;display:block}
.marca{font-size:.8rem;letter-spacing:.14em;text-transform:uppercase;color:#a8a59d;margin:0 0 6px}
main.vazio h1{font-size:1.75rem;margin:0 0 10px}
main.vazio p{margin:0 auto 8px;max-width:420px}
.botao{display:none;margin-top:22px;background:#D97757;color:#1f1e1d;border:0;border-radius:10px;padding:13px 28px;font:inherit;font-weight:700;cursor:pointer}
.botao:focus-visible{outline:2px solid #e8e6e1;outline-offset:3px}
</style>
</head>
<body>
<main class="vazio">
<svg class="desenho" viewBox="0 0 320 190" role="img" aria-label="Motor elétrico com o cabo fora da tomada">
<ellipse cx="164" cy="104" rx="148" ry="84" fill="#2c2c2a"/>
<ellipse cx="130" cy="168" rx="78" ry="6" fill="#1f1e1d"/>
<line x1="40" y1="166" x2="290" y2="166" stroke="#3d3d3a" stroke-width="2" stroke-linecap="round"/>
<path d="M130 66 C130 24 216 20 228 64 C236 98 236 132 256 132" fill="none" stroke="#a8a59d" stroke-width="4" stroke-linecap="round"/>
<rect x="84" y="150" width="24" height="16" rx="3" fill="#34342f" stroke="#5a5953" stroke-width="2"/>
<rect x="152" y="150" width="24" height="16" rx="3" fill="#34342f" stroke="#5a5953" stroke-width="2"/>
<rect x="58" y="90" width="18" height="54" rx="6" fill="#34342f" stroke="#5a5953" stroke-width="2"/>
<rect x="70" y="80" width="120" height="74" rx="14" fill="#3a3a37" stroke="#5a5953" stroke-width="2"/>
<g stroke="#4a4a46" stroke-width="3" stroke-linecap="round"><line x1="90" y1="90" x2="90" y2="144"/><line x1="105" y1="90" x2="105" y2="144"/><line x1="120" y1="90" x2="120" y2="144"/><line x1="135" y1="90" x2="135" y2="144"/><line x1="150" y1="90" x2="150" y2="144"/><line x1="165" y1="90" x2="165" y2="144"/></g>
<rect x="190" y="110" width="28" height="14" rx="3" fill="#a8a59d"/>
<rect x="112" y="62" width="36" height="20" rx="4" fill="#3a3a37" stroke="#5a5953" stroke-width="2"/>
<rect x="254" y="122" width="22" height="20" rx="5" fill="#e8e6e1"/>
<g stroke="#e8e6e1" stroke-width="3" stroke-linecap="round"><line x1="276" y1="127" x2="285" y2="127"/><line x1="276" y1="137" x2="285" y2="137"/></g>
<g stroke="#D97757" stroke-width="2.5" stroke-linecap="round"><line x1="290" y1="118" x2="293" y2="112"/><line x1="291" y1="132" x2="296" y2="132"/><line x1="290" y1="146" x2="293" y2="152"/></g>
<rect x="298" y="108" width="16" height="48" rx="4" fill="#30302e" stroke="#5a5953" stroke-width="2"/>
<circle cx="306" cy="127" r="2.5" fill="#1f1e1d"/><circle cx="306" cy="137" r="2.5" fill="#1f1e1d"/>
</svg>
<p class="marca">Erro 404 · Onze Motores</p>
<h1>Esta página não existe</h1>
<p>O endereço pode estar errado ou a página saiu do ar.</p>
<p class="aviso">O Onze Motores funciona pelo aplicativo no celular.</p>
<button type="button" class="botao" id="voltar">Voltar</button>
</main>
<script nonce="${esc(nonce)}">if(history.length>1){var b=document.getElementById("voltar");b.style.display="inline-block";b.addEventListener("click",function(){history.back();});}</script>
</body>
</html>
`;
}
