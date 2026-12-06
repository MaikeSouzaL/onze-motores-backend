#!/usr/bin/env bash
# Liga a IA do opencode.ai no servidor (pedido do dono em 06/12/2026: o backend usa o opencode.ai como IA para
# cadastrar motor pela foto da anotação, no app e no painel).
#
# A chave fica SÓ no .env do servidor, como as do Stripe e do DeepSeek: nada no banco, no painel ou no log.
# O dono cola a chave (não aparece na tela; o script mostra só o começo e o fim). O script:
#   1. confere o formato (oc_sk_...) e avisa se a chave foi colada mais de uma vez;
#   2. confere a chave no opencode.ai pela lista de modelos (não gasta nada); recusada, explica e pede outra;
#   3. faz um pedido mínimo ao modelo pago deepseek-v4.1-flash (custa uma fração de centavo): sem créditos ou sem
#      permissão, explica e pergunta se grava assim mesmo;
#   4. guarda uma cópia do .env em /root/env-antes-opencode-<data> (0600);
#   5. grava OPENCODE_API_KEY e IA_PROVEDOR=opencode no .env (0600) e reinicia a API.
#
# Os modelos grátis do opencode.ai só funcionam dentro do programa OpenCode (para os outros dão 403): o servidor usa o
# modelo pago. Documentação: https://opencode.ai/docs/console/api/inference/ e https://opencode.ai/docs/console/billing/
#
# Uso (no servidor, como root): bash scripts/ligar-opencode.sh
set -euo pipefail

PASTA="$(cd "$(dirname "$0")/.." && pwd)"
cd "$PASTA"

BASE_MODELOS="https://opencode.ai/inference/v1"
BASE="https://opencode.ai/inference/openai/v1"
MODELO="deepseek-v4.1-flash"

if [ ! -f .env ]; then
  echo "Não achei o arquivo .env em $PASTA."
  exit 1
fi

mascarar() { printf '%s…%s (%s caracteres)' "${1:0:9}" "${1: -4}" "${#1}"; }
# Tira espaços, quebras de linha, aspas, "Bearer" e "OPENCODE_API_KEY=" da colagem.
limpar() { printf '%s' "$1" | tr -d '[:space:]"'"'" | sed -E 's/^[Bb]earer//; s/^OPENCODE_API_KEY=//'; }

RESPOSTA="$(mktemp)"
chmod 600 "$RESPOSTA"
trap 'rm -f "$RESPOSTA"' EXIT

# Devolve só o código HTTP (000 quando nem respondeu). A chave vai pelo stdin do curl (-H @-), para não aparecer na
# lista de processos.
pedir() {
  local c
  : >"$RESPOSTA"
  c="$(printf 'Authorization: Bearer %s\n' "$CHAVE" | curl -sS -o "$RESPOSTA" -w '%{http_code}' --max-time 90 -H @- "$@" 2>/dev/null)" || true
  c="${c:0:3}"
  echo "${c:-000}"
}
# Lista de modelos com a chave: 200 aceita, 401 recusada. Não gasta nada.
conferir_chave() { pedir "$BASE_MODELOS/models"; }
# Pedido mínimo ao modelo pago: mostra se a conta tem créditos (402) e se a chave pode usar o modelo (403).
testar_modelo() {
  pedir -H 'Content-Type: application/json' \
    --data-binary "{\"model\":\"$MODELO\",\"max_tokens\":1,\"messages\":[{\"role\":\"user\",\"content\":\"oi\"}]}" \
    "$BASE/chat/completions"
}

# Lê a chave colada e deixa em CHAVE. Devolve 1 depois de 5 colagens sem chave.
ler_chave() {
  local bruto limpo n pedacos
  CHAVE=""
  for _ in 1 2 3 4 5; do
    echo
    printf 'Cole a chave da API do opencode.ai (começa com oc_sk_) e aperte Enter.
Cole uma vez só (botão direito do mouse ou Ctrl+V). Por segurança ela não aparece; depois eu mostro o começo e o fim: '
    IFS= read -rs bruto || true
    echo
    limpo="$(limpar "$bruto")"
    bruto=""
    n="$(printf '%s' "$limpo" | grep -o 'oc_sk_' | wc -l | tr -d ' ')" || n=0
    if [ -z "$limpo" ]; then
      echo "Não chegou nada: a colagem não pegou. Clique com o botão direito dentro da janela para colar e depois aperte Enter."
    elif [ "$n" = "0" ]; then
      echo "Isso não é uma chave do opencode.ai: chegaram ${#limpo} caracteres começando com \"${limpo:0:3}\" (a chave começa com oc_sk_)."
    elif [ "$n" = "1" ]; then
      CHAVE="oc_sk_${limpo#*oc_sk_}"
    else
      # Colada mais de uma vez: as cópias ficam grudadas (sem espaço) e viram uma chave errada.
      pedacos="$(printf '%s' "$limpo" | sed 's/oc_sk_/\noc_sk_/g' | grep '^oc_sk_' | sort -u)" || pedacos=""
      if [ "$(printf '%s\n' "$pedacos" | wc -l | tr -d ' ')" = "1" ]; then
        CHAVE="$pedacos"
        echo "A chave chegou $n vezes grudada (colou mais de uma vez). Usei uma só."
      else
        echo "Chegaram $n chaves diferentes grudadas. Cole uma só."
      fi
    fi
    limpo=""
    if [ -n "$CHAVE" ]; then
      echo "Recebi a chave: $(mascarar "$CHAVE")"
      return 0
    fi
  done
  return 1
}

echo "Ligar a IA do opencode.ai no Onze Motores"

ACEITA=""
for _ in 1 2 3; do
  ler_chave || break
  echo "Conferindo a chave no opencode.ai (não gasta nada)..."
  CODIGO="$(conferir_chave)"
  if [ "$CODIGO" = "200" ]; then
    echo "O opencode.ai aceitou a chave."
    ACEITA="sim"
    break
  fi
  if [ "$CODIGO" = "401" ]; then
    echo
    echo "O opencode.ai recusou esta chave (resposta 401: \"chave inválida\")."
    echo "Isso acontece quando a chave foi copiada pela metade ou com algo a mais, ou quando ela foi apagada (revogada)."
    echo "O opencode.ai mostra a chave inteira só uma vez, na hora em que ela é criada. Se você não tem mais a chave inteira,"
    echo "crie uma nova em opencode.ai > conta \"Onze motores\" > API Keys, copie pelo botão de copiar e cole aqui."
    CHAVE=""
    continue
  fi
  echo "Não deu para conferir a chave agora (resposta $CODIGO). Tente de novo em alguns minutos. Nada foi mudado."
  exit 1
done
if [ -z "$ACEITA" ]; then
  CHAVE=""
  echo "Nada foi mudado."
  exit 1
fi

echo "Testando um pedido ao modelo $MODELO (custa uma fração de centavo)..."
CODIGO="$(testar_modelo)"
if [ "$CODIGO" = "200" ]; then
  echo "Tudo certo: a chave pode usar o modelo e a conta tem créditos."
else
  echo
  if [ "$CODIGO" = "402" ] || grep -qiE 'insufficient|balance|funds|out of credits' "$RESPOSTA"; then
    echo "A chave está certa, mas a conta do opencode.ai está sem créditos (resposta $CODIGO)."
    echo "Coloque créditos em opencode.ai > Billing. A leitura por foto só funciona depois disso."
  elif [ "$CODIGO" = "403" ]; then
    echo "A chave está certa, mas não pode usar o modelo $MODELO (resposta 403: sem permissão)."
    echo "Em opencode.ai > conta \"Onze motores\", dê à conta de serviço a permissão de usar modelos ou crie a chave com ela."
  else
    echo "O teste do modelo não deu certo agora (resposta $CODIGO)."
  fi
  echo
  echo "Gravar a chave assim mesmo? A leitura por foto passa a funcionar sozinha quando isso for resolvido;"
  echo "até lá, quem tentar vê um aviso de que a IA não está disponível."
  printf 'Digite s para gravar ou n para cancelar e aperte Enter: '
  read -r OPCAO || true
  case "$OPCAO" in
    s | S | sim | Sim | SIM) ;;
    *)
      CHAVE=""
      echo "Cancelado. Nada foi mudado."
      exit 0
      ;;
  esac
fi

COPIA="/root/env-antes-opencode-$(date -u +%Y-%m-%dT%H-%M-%SZ)"
cp -p .env "$COPIA"
chmod 600 "$COPIA"
echo "Cópia do .env guardada em $COPIA"

# O modelo pago é o padrão do servidor: OPENCODE_MODEL fica vazio.
OPENCODE_CHAVE_NOVA="$CHAVE" node --input-type=module -e '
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
gravar("OPENCODE_MODEL", "");
gravar("IA_PROVEDOR", "opencode");
fs.writeFileSync(".env", env, { mode: 0o600 });
fs.chmodSync(".env", 0o600);
console.log("Chave gravada só no .env (não aparece aqui).");
'
CHAVE=""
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
