#!/usr/bin/env bash
# Liga o garimpo de motores no YouTube (16/12/2026): a chave grátis da API oficial do YouTube (YouTube Data API v3),
# para o servidor procurar vídeos de rebobinagem. A IA que assiste os vídeos é a do Gemini (scripts/ligar-gemini.sh).
#
# A chave fica SÓ no .env do servidor, como as outras: nada no banco, no painel ou no log.
# O dono cola a chave (não aparece na tela; o script mostra só o começo e o fim). O script:
#   1. confere a chave pedindo um vídeo que não existe (gasta 1 das 10 mil unidades grátis do dia);
#      recusada ou com a API desligada no projeto, explica o que fazer e pede outra;
#   2. guarda uma cópia do .env em /root/env-antes-youtube-<data> (0600);
#   3. grava YOUTUBE_API_KEY no .env (0600) e reinicia a API.
# O garimpo roda sozinho de madrugada (1h às 4h59, Brasília). No painel: Conteúdo > Garimpo do YouTube.
#
# Como criar a chave: console.cloud.google.com > o projeto do Onze Motores > APIs e serviços > Biblioteca >
# "YouTube Data API v3" > Ativar; depois Credenciais > Criar credenciais > Chave de API (de preferência restrita
# só à YouTube Data API v3).
# Uso (no servidor, como root): bash scripts/ligar-youtube.sh
set -euo pipefail

PASTA="$(cd "$(dirname "$0")/.." && pwd)"
cd "$PASTA"

API="https://www.googleapis.com/youtube/v3"

if [ ! -f .env ]; then
  echo "Não achei o arquivo .env em $PASTA."
  exit 1
fi

mascarar() { printf '%s…%s (%s caracteres)' "${1:0:6}" "${1: -4}" "${#1}"; }
# Tira espaços, quebras de linha, aspas e "YOUTUBE_API_KEY=" da colagem.
limpar() { printf '%s' "$1" | tr -d '[:space:]"'"'" | sed -E 's/^YOUTUBE_API_KEY=//'; }

RESPOSTA="$(mktemp)"
chmod 600 "$RESPOSTA"
trap 'rm -f "$RESPOSTA"' EXIT

# Devolve só o código HTTP (000 quando nem respondeu). A chave vai pelo stdin do curl (-H @-), para não aparecer na
# lista de processos nem no endereço.
conferir_chave() {
  local c
  : >"$RESPOSTA"
  c="$(printf 'X-Goog-Api-Key: %s\n' "$CHAVE" | curl -sS -o "$RESPOSTA" -w '%{http_code}' --max-time 30 -H @- "$API/videos?part=id&id=aaaaaaaaaaa" 2>/dev/null)" || true
  c="${c:0:3}"
  echo "${c:-000}"
}

# Lê a chave colada e deixa em CHAVE. Devolve 1 depois de 5 colagens sem chave.
ler_chave() {
  local bruto limpo metade
  CHAVE=""
  for _ in 1 2 3 4 5; do
    echo
    printf 'Cole a chave da API do YouTube (em console.cloud.google.com > Credenciais; costuma começar com AIza) e aperte Enter.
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

echo "Ligar o garimpo de motores no YouTube (Onze Motores)"

ACEITA=""
for _ in 1 2 3; do
  ler_chave || break
  echo "Conferindo a chave no YouTube (gasta 1 unidade da cota grátis)..."
  CODIGO="$(conferir_chave)"
  if [ "$CODIGO" = "200" ]; then
    echo "O YouTube aceitou a chave."
    ACEITA="sim"
    break
  fi
  if [ "$CODIGO" = "403" ] && grep -qiE 'accessNotConfigured|has not been used|is disabled|SERVICE_DISABLED' "$RESPOSTA"; then
    echo
    echo "A chave é válida, mas a \"YouTube Data API v3\" está desligada no projeto dela."
    echo "No console.cloud.google.com, no mesmo projeto da chave: APIs e serviços > Biblioteca > YouTube Data API v3 > Ativar."
    echo "Espere 1 ou 2 minutos e cole a chave de novo."
    CHAVE=""
    continue
  fi
  if [ "$CODIGO" = "403" ] && grep -qiE 'quotaExceeded|dailyLimitExceeded' "$RESPOSTA"; then
    echo "A chave é válida, mas a cota grátis de hoje já acabou. Gravo assim mesmo: o garimpo volta a procurar amanhã."
    ACEITA="sim"
    break
  fi
  if [ "$CODIGO" = "400" ] || [ "$CODIGO" = "401" ] || [ "$CODIGO" = "403" ]; then
    echo
    echo "O YouTube recusou esta chave (resposta $CODIGO)."
    echo "Isso acontece quando a chave foi copiada pela metade ou com algo a mais, quando foi apagada, ou quando ela"
    echo "está restrita a outra API ou a outro endereço. Copie pelo botão de copiar (ou crie uma nova) e cole aqui."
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

COPIA="/root/env-antes-youtube-$(date -u +%Y-%m-%dT%H-%M-%SZ)"
cp -p .env "$COPIA"
chmod 600 "$COPIA"
echo "Cópia do .env guardada em $COPIA"

YOUTUBE_CHAVE_NOVA="$CHAVE" node --input-type=module -e '
import fs from "node:fs";
const chave = (process.env.YOUTUBE_CHAVE_NOVA || "").trim();
if (!chave) process.exit(1);
let env = fs.readFileSync(".env", "utf8");
const linha = `YOUTUBE_API_KEY=${chave}`;
const re = /^YOUTUBE_API_KEY=.*$/m;
env = re.test(env) ? env.replace(re, () => linha) : `${env.replace(/\s*$/, "")}\n${linha}\n`;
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
    echo "Pronto: o garimpo do YouTube está ligado. Ele roda sozinho de madrugada (1h às 4h59, horário de Brasília)."
    echo "No painel, em Conteúdo > Garimpo do YouTube, confira cada ficha antes de aprovar. \"Procurar agora\" dá um passo na hora."
    exit 0
  fi
  sleep 2
done
echo "A API não respondeu depois de reiniciar. Para voltar: cp -p $COPIA $PASTA/.env && pm2 restart onze-motores-api --update-env"
exit 1
