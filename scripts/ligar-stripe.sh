#!/usr/bin/env bash
# Liga o Stripe no servidor (pedido do dono em 06/12/2026: "deixar o Stripe funcionando com pagamentos reais").
#
# As chaves ficam SÓ no .env do servidor (pedido do dono em 06/12/2026: "nada no banco, o mais seguro possível").
# O dono cola a chave secreta (não aparece na tela; o script mostra só o começo e o fim) e a publicável (pública,
# aparece). Nenhuma vai para log. Colagem errada ou vazia: o script diz o que chegou e pede de novo. O script:
#   1. guarda uma cópia do .env em /root/env-antes-stripe-<data> (0600);
#   2. confere a chave secreta no Stripe (mostra só o nome e o país da conta) e se a publicável é da mesma conta;
#   3. cria o aviso do Stripe (webhook) para <endereço>/api/stripe/webhook e apaga avisos antigos do mesmo endereço;
#   4. grava STRIPE_SECRET_KEY, STRIPE_PUBLISHABLE_KEY e STRIPE_WEBHOOK_SECRET no .env (0600);
#   5. reinicia a API e confere /api/health.
#
# Uso (no servidor, como root): bash scripts/ligar-stripe.sh [https://api.onzemotores.com.br]
set -euo pipefail

PASTA="$(cd "$(dirname "$0")/.." && pwd)"
cd "$PASTA"
URL_PUBLICA="${1:-https://api.onzemotores.com.br}"

if [ ! -f .env ]; then
  echo "Não achei o arquivo .env em $PASTA."
  exit 1
fi

# Tira a chave do que foi colado (ignora espaços, quebras de linha, aspas e caracteres invisíveis).
extrair() { printf '%s' "$1" | tr -d '[:space:]' | grep -oE "$2" | head -n1 || true; }
# Mostra só o começo e o fim da chave secreta: ela não fica inteira na tela, num print ou numa conversa.
mascarar() { printf '%s…%s (%s caracteres)' "${1:0:8}" "${1: -4}" "${#1}"; }
# O que chegou quando não é a chave certa: quantos caracteres e como começa.
descrever() {
  local limpo
  limpo="$(printf '%s' "$1" | tr -d '[:space:]')"
  if [ -z "$limpo" ]; then
    echo "Não chegou nada: a colagem não pegou. Clique com o botão direito dentro da janela para colar e depois aperte Enter."
  else
    echo "Chegaram ${#limpo} caracteres começando com \"${limpo:0:8}\"."
  fi
}

echo "Ligar o Stripe no Onze Motores ($URL_PUBLICA)"

CHAVE=""
for _ in 1 2 3 4 5; do
  echo
  printf 'Cole a chave SECRETA do Stripe (começa com sk_live_) e aperte Enter.
Por segurança ela não aparece enquanto você cola; depois eu mostro o começo e o fim: '
  IFS= read -rs BRUTO
  echo
  CHAVE="$(extrair "$BRUTO" '(sk|rk)_(live|test)_[A-Za-z0-9]+')"
  if [ -n "$CHAVE" ]; then
    echo "Recebi a chave secreta: $(mascarar "$CHAVE")"
    break
  fi
  if [ -n "$(extrair "$BRUTO" 'pk_(live|test)_[A-Za-z0-9]+')" ]; then
    echo "Essa é a chave PUBLICÁVEL (pk_). Aqui vai a SECRETA, que começa com sk_live_. Tente de novo."
  else
    echo "Isso não é a chave secreta. $(descrever "$BRUTO") Tente de novo."
  fi
done
unset BRUTO
[ -n "$CHAVE" ] || { echo "Nada foi mudado."; exit 1; }
case "$CHAVE" in
  *_live_*) echo "Chave real: cobra de verdade." ;;
  *) echo "Chave de TESTE: ninguém é cobrado de verdade." ;;
esac

PUBLICA=""
for _ in 1 2 3 4 5; do
  echo
  printf 'Agora cole a chave PUBLICÁVEL do Stripe (começa com pk_live_) e aperte Enter.
Ela é pública e aparece na tela: '
  IFS= read -r BRUTO
  PUBLICA="$(extrair "$BRUTO" 'pk_(live|test)_[A-Za-z0-9]+')"
  if [ -n "$PUBLICA" ]; then
    echo "Recebi a chave publicável: $PUBLICA (${#PUBLICA} caracteres)"
    break
  fi
  if [ -n "$(extrair "$BRUTO" '(sk|rk)_(live|test)_[A-Za-z0-9]+')" ]; then
    echo "Essa é a chave SECRETA: ela não vai aqui. A publicável começa com pk_live_. Tente de novo."
  else
    echo "Isso não é a chave publicável. $(descrever "$BRUTO") Tente de novo."
  fi
done
unset BRUTO
[ -n "$PUBLICA" ] || { echo "Nada foi mudado."; exit 1; }

COPIA="/root/env-antes-stripe-$(date -u +%Y-%m-%dT%H-%M-%SZ)"
cp -p .env "$COPIA"
chmod 600 "$COPIA"
echo "Cópia do .env guardada em $COPIA"

STRIPE_CHAVE_NOVA="$CHAVE" STRIPE_PUBLICAVEL_NOVA="$PUBLICA" URL_PUBLICA="$URL_PUBLICA" node scripts/ligar-stripe.mjs
unset CHAVE PUBLICA
chmod 600 .env

pm2 restart onze-motores-api --update-env >/dev/null
echo "API reiniciada. Conferindo..."
for _ in 1 2 3 4 5 6 7 8 9 10; do
  if curl -fsS "http://127.0.0.1:4882/api/health" >/dev/null 2>&1; then
    echo "Pronto: o Stripe está ligado no servidor."
    echo "Agora escolha o Stripe no painel (Planos > Meio de cobrança) e ligue o Pix lá, se o Stripe já liberou."
    exit 0
  fi
  sleep 2
done
echo "A API não respondeu depois de reiniciar. Para voltar: cp -p $COPIA $PASTA/.env && pm2 restart onze-motores-api --update-env"
exit 1
