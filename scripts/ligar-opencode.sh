#!/usr/bin/env bash
# Liga a IA do opencode.ai no servidor (pedido do dono em 06/12/2026: o backend usa o opencode.ai como IA para
# cadastrar motor pela foto da anotação, no app e no painel).
#
# A chave fica SÓ no .env do servidor, como as do Stripe e do DeepSeek: nada no banco, no painel ou no log.
# O dono cola a chave (não aparece na tela; o script mostra só o começo e o fim). O script:
#   1. confere a chave no opencode.ai com um pedido mínimo ao modelo pago (custa uma fração de centavo);
#   2. sem créditos na conta, explica e oferece o modelo grátis (que pode usar as fotos para treinar a IA);
#   3. guarda uma cópia do .env em /root/env-antes-opencode-<data> (0600);
#   4. grava OPENCODE_API_KEY, OPENCODE_MODEL e IA_PROVEDOR=opencode no .env (0600);
#   5. reinicia a API e confere /api/health.
#
# Uso (no servidor, como root): bash scripts/ligar-opencode.sh
# Para trocar do modelo grátis para o pago depois de colocar créditos: rode de novo.
set -euo pipefail

PASTA="$(cd "$(dirname "$0")/.." && pwd)"
cd "$PASTA"

BASE="https://opencode.ai/inference/openai/v1"
MODELO_PAGO="deepseek-v4.1-flash"
MODELO_GRATIS="deepseek-v4.1-flash-free"

if [ ! -f .env ]; then
  echo "Não achei o arquivo .env em $PASTA."
  exit 1
fi

mascarar() { printf '%s…%s (%s caracteres)' "${1:0:5}" "${1: -4}" "${#1}"; }
descrever() {
  local limpo
  limpo="$(printf '%s' "$1" | tr -d '[:space:]')"
  if [ -z "$limpo" ]; then
    echo "Não chegou nada: a colagem não pegou. Clique com o botão direito dentro da janela para colar e depois aperte Enter."
  else
    echo "Chegaram ${#limpo} caracteres começando com \"${limpo:0:3}\"."
  fi
}
# Tira espaços, aspas, "Bearer" e "OPENCODE_API_KEY=" da colagem e fica com o primeiro pedaço com cara de chave.
extrair() {
  printf '%s' "$1" | tr -d '[:space:]"'"'" | sed -E 's/^[Bb]earer//; s/^OPENCODE_API_KEY=//' | grep -oE '[A-Za-z0-9_-]{20,}' | head -n1 || true
}

RESPOSTA="$(mktemp)"
chmod 600 "$RESPOSTA"
trap 'rm -f "$RESPOSTA"' EXIT

# Pedido mínimo ao modelo: devolve o código HTTP (000 quando nem respondeu).
# A chave vai pelo stdin do curl (-H @-), para não aparecer na lista de processos.
testar() {
  local c
  : >"$RESPOSTA"
  c="$(printf 'Authorization: Bearer %s\n' "$CHAVE" | curl -sS -o "$RESPOSTA" -w '%{http_code}' --max-time 90 \
    -H @- -H 'Content-Type: application/json' \
    --data-binary "{\"model\":\"$1\",\"max_tokens\":1,\"messages\":[{\"role\":\"user\",\"content\":\"oi\"}]}" \
    "$BASE/chat/completions" 2>/dev/null)" || true
  c="${c:0:3}"
  echo "${c:-000}"
}
sem_credito() { [ "$1" = "402" ] || grep -qiE 'credit|balance|insufficient|billing|payment' "$RESPOSTA"; }

echo "Ligar a IA do opencode.ai no Onze Motores"

CHAVE=""
for _ in 1 2 3 4 5; do
  echo
  printf 'Cole a chave da API do opencode.ai (em opencode.ai, na conta "Onze motores", API Keys) e aperte Enter.
Por segurança ela não aparece enquanto você cola; depois eu mostro o começo e o fim: '
  IFS= read -rs BRUTO
  echo
  CHAVE="$(extrair "$BRUTO")"
  if [ -n "$CHAVE" ]; then
    echo "Recebi a chave: $(mascarar "$CHAVE")"
    break
  fi
  echo "Isso não parece uma chave. $(descrever "$BRUTO") Tente de novo."
done
unset BRUTO
[ -n "$CHAVE" ] || { echo "Nada foi mudado."; exit 1; }

echo "Conferindo a chave no opencode.ai (pedido mínimo ao modelo $MODELO_PAGO)..."
MODELO=""
CODIGO="$(testar "$MODELO_PAGO")"
if [ "$CODIGO" = "200" ]; then
  echo "O opencode.ai aceitou a chave e a conta tem créditos."
  MODELO="$MODELO_PAGO"
elif [ "$CODIGO" != "000" ] && sem_credito "$CODIGO"; then
  echo
  echo "A chave está certa, mas a conta do opencode.ai está sem créditos (resposta $CODIGO)."
  echo "Para usar o modelo pago ($MODELO_PAGO), coloque créditos em opencode.ai (Billing) e rode este script de novo."
  CODIGO_GRATIS="$(testar "$MODELO_GRATIS")"
  echo
  echo "O que fazer agora?"
  if [ "$CODIGO_GRATIS" = "200" ]; then
    echo "  1) Usar já o modelo grátis ($MODELO_GRATIS)."
    echo "     Atenção: nos modelos grátis o opencode.ai pode usar o que é enviado (as fotos das anotações) para treinar a IA."
  else
    echo "  1) (o modelo grátis também não respondeu agora: resposta $CODIGO_GRATIS)"
  fi
  echo "  2) Gravar a chave com o modelo pago. A leitura por foto só funciona depois que a conta tiver créditos;"
  echo "     até lá, quem tentar vê \"A conta da IA está sem saldo\"."
  echo "  3) Cancelar (nada muda)."
  printf 'Digite 1, 2 ou 3 e aperte Enter: '
  read -r OPCAO
  case "$OPCAO" in
    1)
      if [ "$CODIGO_GRATIS" != "200" ]; then echo "O modelo grátis não respondeu. Nada foi mudado."; exit 1; fi
      MODELO="$MODELO_GRATIS"
      ;;
    2) MODELO="$MODELO_PAGO" ;;
    *) echo "Cancelado. Nada foi mudado."; exit 0 ;;
  esac
elif [ "$CODIGO" = "401" ] || [ "$CODIGO" = "403" ]; then
  echo "O opencode.ai não aceitou a chave (resposta $CODIGO). Confira se copiou a chave inteira. Nada foi mudado."
  exit 1
else
  echo "Não deu para conferir a chave agora (resposta $CODIGO). Tente de novo em alguns minutos. Nada foi mudado."
  exit 1
fi

COPIA="/root/env-antes-opencode-$(date -u +%Y-%m-%dT%H-%M-%SZ)"
cp -p .env "$COPIA"
chmod 600 "$COPIA"
echo "Cópia do .env guardada em $COPIA"

# O modelo pago é o padrão do servidor: com ele, OPENCODE_MODEL fica vazio.
[ "$MODELO" = "$MODELO_PAGO" ] && MODELO_NO_ENV="" || MODELO_NO_ENV="$MODELO"
OPENCODE_CHAVE_NOVA="$CHAVE" OPENCODE_MODELO_NOVO="$MODELO_NO_ENV" node --input-type=module -e '
import fs from "node:fs";
const chave = (process.env.OPENCODE_CHAVE_NOVA || "").trim();
if (!chave) process.exit(1);
let env = fs.readFileSync(".env", "utf8");
const gravar = (nome, valor) => {
  const linha = `${nome}=${valor}`;
  const re = new RegExp(`^${nome}=.*$`, "m");
  env = re.test(env) ? env.replace(re, () => linha) : `${env.replace(/\s*$/, "")}\n${linha}\n`;
};
gravar("OPENCODE_API_KEY", chave);
gravar("OPENCODE_MODEL", (process.env.OPENCODE_MODELO_NOVO || "").trim());
gravar("IA_PROVEDOR", "opencode");
fs.writeFileSync(".env", env, { mode: 0o600 });
fs.chmodSync(".env", 0o600);
console.log("Chave gravada só no .env (não aparece aqui).");
'
unset CHAVE
chmod 600 .env

pm2 restart onze-motores-api --update-env >/dev/null
echo "API reiniciada. Conferindo..."
for _ in 1 2 3 4 5 6 7 8 9 10; do
  if curl -fsS "http://127.0.0.1:4882/api/health" >/dev/null 2>&1; then
    echo "Pronto: a IA do opencode.ai está ligada no servidor (modelo $MODELO)."
    echo "No painel, em Funções do plano pago, escolha quem pode usar \"Cadastrar motor por foto\" e quantas vezes por dia."
    exit 0
  fi
  sleep 2
done
echo "A API não respondeu depois de reiniciar. Para voltar: cp -p $COPIA $PASTA/.env && pm2 restart onze-motores-api --update-env"
exit 1
