#!/usr/bin/env bash
# Liga o Stripe no servidor (pedido do dono em 06/12/2026: "deixar o Stripe funcionando com pagamentos reais").
#
# As chaves ficam SÓ no .env do servidor (pedido do dono em 06/12/2026: "nada no banco, o mais seguro possível").
# O dono cola a chave secreta e a publicável do Stripe; nenhuma aparece na tela nem vai para log. O script:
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

echo "Ligar o Stripe no Onze Motores ($URL_PUBLICA)"
echo
printf 'Cole a chave secreta do Stripe (começa com sk_live_) e aperte Enter.\nEla não aparece na tela: '
IFS= read -rs CHAVE
echo
CHAVE="$(printf '%s' "$CHAVE" | tr -d '[:space:]')"

case "$CHAVE" in
  sk_live_* | rk_live_*) echo "Chave real: cobra de verdade." ;;
  sk_test_* | rk_test_*) echo "Chave de TESTE: ninguém é cobrado de verdade." ;;
  pk_*)
    echo "Essa é a chave publicável (pk_). Cole a chave SECRETA, que começa com sk_live_."
    exit 1
    ;;
  *)
    echo "Isso não parece uma chave secreta do Stripe. Nada foi mudado."
    exit 1
    ;;
esac

echo
printf 'Agora cole a chave publicável do Stripe (começa com pk_live_) e aperte Enter.
Ela também não aparece na tela: '
IFS= read -rs PUBLICA
echo
PUBLICA="$(printf '%s' "$PUBLICA" | tr -d '[:space:]')"
case "$PUBLICA" in
  pk_live_* | pk_test_*) ;;
  sk_* | rk_*)
    echo "Essa é a chave secreta. Aqui vai a publicável, que começa com pk_live_. Nada foi mudado."
    exit 1
    ;;
  *)
    echo "Isso não parece a chave publicável do Stripe (começa com pk_live_). Nada foi mudado."
    exit 1
    ;;
esac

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
