#!/usr/bin/env bash
# Liga os ganhos do AdMob no painel: grava o cliente OAuth do Google Cloud (ID e chave secreta) no .env do servidor.
#
# Os dois valores chegam pela entrada padrão, uma linha cada, e nunca aparecem na tela nem no histórico.
# Quem manda é o arquivo ligar-admob-onze-motores.ps1 da Área de Trabalho do dono (ou: bash scripts/ligar-admob.sh e colar).
#   1. confere o formato (o ID termina em .apps.googleusercontent.com; a chave secreta começa com GOCSPX-);
#   2. guarda uma cópia do .env em /root/env-antes-admob-<data> (0600);
#   3. troca ADMOB_OAUTH_CLIENT_ID e ADMOB_OAUTH_CLIENT_SECRET no .env (0600), sem mexer no resto;
#   4. reinicia a API e confere se ela voltou.
# Depois, no painel: Início > Ganhos com anúncios > Conectar o AdMob.
set -euo pipefail

PASTA="$(cd "$(dirname "$0")/.." && pwd)"
cd "$PASTA"

if [ ! -f .env ]; then
  echo "Não achei o arquivo .env em $PASTA."
  exit 1
fi

extrair() { printf '%s' "$1" | tr -d '[:space:]' | grep -oE "$2" | head -n1 || true; }
mascarar() { printf '%s…%s (%s caracteres)' "${1:0:7}" "${1: -4}" "${#1}"; }

[ -t 0 ] && echo "Cole o ID do cliente e aperte Enter:"
IFS= read -r BRUTO_ID || true
[ -t 0 ] && echo "Cole a chave secreta do cliente e aperte Enter (ela não aparece):"
IFS= read -rs BRUTO_SEGREDO || true
ID="$(extrair "$BRUTO_ID" '^[0-9]+-[0-9a-z]+\.apps\.googleusercontent\.com$')"
SEGREDO="$(extrair "$BRUTO_SEGREDO" '^GOCSPX-[A-Za-z0-9_-]+$')"
unset BRUTO_ID BRUTO_SEGREDO

if [ -z "$ID" ]; then
  echo "O ID do cliente não veio certo: ele termina em .apps.googleusercontent.com. Nada foi mudado."
  exit 1
fi
if [ -z "$SEGREDO" ]; then
  echo "A chave secreta do cliente não veio certa: ela começa com GOCSPX-. Nada foi mudado."
  exit 1
fi
echo "ID do cliente: $(mascarar "$ID")"
echo "Chave secreta: $(mascarar "$SEGREDO")"

COPIA="/root/env-antes-admob-$(date -u +%Y-%m-%dT%H-%M-%SZ)"
cp -p .env "$COPIA"
chmod 600 "$COPIA"
echo "Cópia do .env guardada em $COPIA"

NOVO="$(mktemp "$PASTA/.env.admob.XXXXXX")"
trap 'rm -f "$NOVO"' EXIT
chmod 600 "$NOVO"
grep -vE '^(ADMOB_OAUTH_CLIENT_ID|ADMOB_OAUTH_CLIENT_SECRET)=' .env >"$NOVO" || true
# O .env pode não terminar em quebra de linha: sem ela, a primeira linha nova grudaria na última.
if [ -s "$NOVO" ] && [ -n "$(tail -c1 "$NOVO")" ]; then echo >>"$NOVO"; fi
printf 'ADMOB_OAUTH_CLIENT_ID=%s\nADMOB_OAUTH_CLIENT_SECRET=%s\n' "$ID" "$SEGREDO" >>"$NOVO"
unset ID SEGREDO
mv "$NOVO" .env
chmod 600 .env

pm2 restart onze-motores-api --update-env >/dev/null
echo "API reiniciada. Conferindo..."
for _ in 1 2 3 4 5 6 7 8 9 10; do
  if curl -fsS "http://127.0.0.1:4882/api/health" >/dev/null 2>&1; then
    echo "Pronto: o cliente do AdMob está no servidor."
    echo "Agora, no painel: Início > Ganhos com anúncios > Conectar o AdMob, e autorize com a conta Google do AdMob."
    exit 0
  fi
  sleep 2
done
echo "A API não respondeu depois de reiniciar. Para voltar: cp -p $COPIA $PASTA/.env && pm2 restart onze-motores-api --update-env"
exit 1
