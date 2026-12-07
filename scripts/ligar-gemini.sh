#!/usr/bin/env bash
# Liga a IA grátis do Gemini (Google AI Studio) no servidor, para ler a foto da anotação do motor.
# Pedido do dono em 06/12/2026: "pode usar IA free, os dados que envia não possuem dados de pessoas"
# (no plano grátis o Google pode usar o que é enviado para melhorar os produtos).
#
# A chave fica SÓ no .env do servidor, como as outras: nada no banco, no painel ou no log.
# O dono cola a chave (não aparece na tela; o script mostra só o começo e o fim). O script:
#   1. confere a chave pela lista de modelos (não gasta nada); recusada, explica e pede outra;
#   2. testa os modelos Flash do Gemini (os mais rápidos e estáveis no grátis primeiro) e fica com o primeiro que responder;
#   3. guarda uma cópia do .env em /root/env-antes-gemini-<data> (0600);
#   4. grava GEMINI_API_KEY, GEMINI_MODEL e IA_PROVEDOR=gemini no .env (0600) e reinicia a API.
# Com IA_PROVEDOR=gemini a leitura usa o Gemini primeiro; se ele recusar (limite grátis do dia, chave), tenta o
# opencode.ai, quando ele tiver chave e créditos. Para voltar ao opencode.ai primeiro: rode scripts/ligar-opencode.sh.
#
# Chave: https://aistudio.google.com/apikey  ·  Limites do grátis: https://aistudio.google.com/rate-limit
# Uso (no servidor, como root): bash scripts/ligar-gemini.sh
set -euo pipefail

PASTA="$(cd "$(dirname "$0")/.." && pwd)"
cd "$PASTA"

BASE="https://generativelanguage.googleapis.com/v1beta/openai"
MODELOS="gemini-3.6-flash gemini-3.5-flash gemini-3.5-flash-lite gemini-3.8-flash gemini-3.1-flash-lite"

if [ ! -f .env ]; then
  echo "Não achei o arquivo .env em $PASTA."
  exit 1
fi

mascarar() { printf '%s…%s (%s caracteres)' "${1:0:6}" "${1: -4}" "${#1}"; }
# Tira espaços, quebras de linha, aspas, "Bearer" e "GEMINI_API_KEY=" da colagem.
limpar() { printf '%s' "$1" | tr -d '[:space:]"'"'" | sed -E 's/^[Bb]earer//; s/^GEMINI_API_KEY=//'; }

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
conferir_chave() { pedir "$BASE/models"; }
testar_modelo() {
  pedir -H 'Content-Type: application/json' \
    --data-binary "{\"model\":\"$1\",\"max_tokens\":20,\"messages\":[{\"role\":\"user\",\"content\":\"Responda só: ok\"}]}" \
    "$BASE/chat/completions"
}

# Lê a chave colada e deixa em CHAVE. Devolve 1 depois de 5 colagens sem chave.
ler_chave() {
  local bruto limpo metade
  CHAVE=""
  for _ in 1 2 3 4 5; do
    echo
    printf 'Cole a chave da API do Gemini (em aistudio.google.com/apikey; costuma começar com AIza) e aperte Enter.
Cole uma vez só (botão direito do mouse ou Ctrl+V). Por segurança ela não aparece; depois eu mostro o começo e o fim: '
    IFS= read -rs bruto || true
    echo
    limpo="$(limpar "$bruto")"
    bruto=""
    if [ -z "$limpo" ]; then
      echo "Não chegou nada: a colagem não pegou. Clique com o botão direito dentro da janela para colar e depois aperte Enter."
      continue
    fi
    # Colada duas vezes: as cópias ficam grudadas (sem espaço) e viram uma chave errada.
    metade=$((${#limpo} / 2))
    if [ $((${#limpo} % 2)) -eq 0 ] && [ "${limpo:0:$metade}" = "${limpo:$metade}" ]; then
      limpo="${limpo:0:$metade}"
      echo "A chave chegou 2 vezes grudada (colou duas vezes). Usei uma só."
    fi
    if [[ "$limpo" =~ ^[A-Za-z0-9._-]{20,}$ ]]; then
      CHAVE="$limpo"
      limpo=""
      echo "Recebi a chave: $(mascarar "$CHAVE")"
      return 0
    fi
    echo "Isso não parece uma chave: chegaram ${#limpo} caracteres começando com \"${limpo:0:4}\". Tente de novo."
    limpo=""
  done
  return 1
}

echo "Ligar a IA grátis do Gemini (Google) no Onze Motores"

ACEITA=""
for _ in 1 2 3; do
  ler_chave || break
  echo "Conferindo a chave no Google (não gasta nada)..."
  CODIGO="$(conferir_chave)"
  if [ "$CODIGO" = "200" ]; then
    echo "O Google aceitou a chave."
    ACEITA="sim"
    break
  fi
  if [ "$CODIGO" = "400" ] || [ "$CODIGO" = "401" ] || [ "$CODIGO" = "403" ]; then
    echo
    echo "O Google recusou esta chave (resposta $CODIGO)."
    echo "Isso acontece quando a chave foi copiada pela metade ou com algo a mais, ou quando ela foi apagada."
    echo "Em aistudio.google.com/apikey, copie a chave pelo botão de copiar (ou crie uma nova) e cole aqui."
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

echo "Procurando o modelo do Gemini que responde com esta chave (pedidos mínimos, grátis)..."
MODELO=""
LIMITE=""
for m in $MODELOS; do
  CODIGO="$(testar_modelo "$m")"
  case "$CODIGO" in
    200)
      echo "  $m: respondeu."
      MODELO="$m"
      break
      ;;
    404) echo "  $m: não existe para esta chave." ;;
    429)
      echo "  $m: limite grátis atingido agora."
      LIMITE="sim"
      ;;
    *) echo "  $m: não respondeu (resposta $CODIGO)." ;;
  esac
done

if [ -z "$MODELO" ]; then
  echo
  if [ -n "$LIMITE" ]; then
    echo "O limite grátis do Gemini está esgotado agora (por minuto ou por dia; o do dia volta à meia-noite do horário do Pacífico)."
  else
    echo "Nenhum modelo do Gemini respondeu agora."
  fi
  printf 'Gravar a chave assim mesmo (com o modelo %s)? Digite s para gravar ou n para cancelar e aperte Enter: ' "${MODELOS%% *}"
  read -r OPCAO || true
  case "$OPCAO" in
    s | S | sim | Sim | SIM) MODELO="${MODELOS%% *}" ;;
    *)
      CHAVE=""
      echo "Cancelado. Nada foi mudado."
      exit 0
      ;;
  esac
fi

COPIA="/root/env-antes-gemini-$(date -u +%Y-%m-%dT%H-%M-%SZ)"
cp -p .env "$COPIA"
chmod 600 "$COPIA"
echo "Cópia do .env guardada em $COPIA"

GEMINI_CHAVE_NOVA="$CHAVE" GEMINI_MODELO_NOVO="$MODELO" node --input-type=module -e '
import fs from "node:fs";
const chave = (process.env.GEMINI_CHAVE_NOVA || "").trim();
if (!chave) process.exit(1);
let env = fs.readFileSync(".env", "utf8");
const gravar = (nome, valor) => {
  const linha = `${nome}=${valor}`;
  const re = new RegExp(`^${nome}=.*$`, "m");
  env = re.test(env) ? env.replace(re, () => linha) : `${env.replace(/\s*$/, "")}\n${linha}\n`;
};
gravar("GEMINI_API_KEY", chave);
gravar("GEMINI_MODEL", (process.env.GEMINI_MODELO_NOVO || "").trim());
gravar("IA_PROVEDOR", "gemini");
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
    echo "Pronto: a IA grátis do Gemini está ligada no servidor (modelo $MODELO)."
    echo "No painel, em Funções do plano pago, escolha quem pode usar \"Cadastrar motor por foto\" e quantas vezes por dia."
    exit 0
  fi
  sleep 2
done
echo "A API não respondeu depois de reiniciar. Para voltar: cp -p $COPIA $PASTA/.env && pm2 restart onze-motores-api --update-env"
exit 1
