#!/usr/bin/env bash
# Liga a IA do DeepSeek no servidor (pedido do dono em 06/12/2026: cadastrar motor pela foto da anotação do caderno).
#
# A chave fica SÓ no .env do servidor, como as do Stripe: nada no banco, no painel ou no log.
# O dono cola a chave (não aparece na tela; o script mostra só o começo e o fim). O script:
#   1. guarda uma cópia do .env em /root/env-antes-deepseek-<data> (0600);
#   2. confere a chave no DeepSeek (lista os modelos; não gasta saldo);
#   3. grava DEEPSEEK_API_KEY no .env (0600);
#   4. reinicia a API e confere /api/health.
#
# Uso (no servidor, como root): bash scripts/ligar-deepseek.sh
set -euo pipefail

PASTA="$(cd "$(dirname "$0")/.." && pwd)"
cd "$PASTA"

if [ ! -f .env ]; then
  echo "Não achei o arquivo .env em $PASTA."
  exit 1
fi

extrair() { printf '%s' "$1" | tr -d '[:space:]' | grep -oE "$2" | head -n1 || true; }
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

echo "Ligar a IA do DeepSeek no Onze Motores"

CHAVE=""
for _ in 1 2 3 4 5; do
  echo
  printf 'Cole a chave da API do DeepSeek (começa com sk-) e aperte Enter.
Por segurança ela não aparece enquanto você cola; depois eu mostro o começo e o fim: '
  IFS= read -rs BRUTO
  echo
  CHAVE="$(extrair "$BRUTO" 'sk-[A-Za-z0-9]+')"
  if [ -n "$CHAVE" ]; then
    echo "Recebi a chave: $(mascarar "$CHAVE")"
    break
  fi
  echo "Isso não é uma chave do DeepSeek. $(descrever "$BRUTO") Tente de novo."
done
unset BRUTO
[ -n "$CHAVE" ] || { echo "Nada foi mudado."; exit 1; }

# Confere a chave sem gastar saldo: a lista de modelos só responde com chave válida.
# A chave vai pelo stdin do curl (-H @-), para não aparecer na lista de processos.
CODIGO="$(printf 'Authorization: Bearer %s\n' "$CHAVE" | curl -sS -o /dev/null -w '%{http_code}' -H @- https://api.deepseek.com/models || echo 000)"
if [ "$CODIGO" != "200" ]; then
  echo "O DeepSeek não aceitou a chave (resposta $CODIGO). Confira se copiou a chave inteira. Nada foi mudado."
  unset CHAVE
  exit 1
fi
echo "O DeepSeek aceitou a chave."

COPIA="/root/env-antes-deepseek-$(date -u +%Y-%m-%dT%H-%M-%SZ)"
cp -p .env "$COPIA"
chmod 600 "$COPIA"
echo "Cópia do .env guardada em $COPIA"

DEEPSEEK_CHAVE_NOVA="$CHAVE" node --input-type=module -e '
import fs from "node:fs";
const chave = (process.env.DEEPSEEK_CHAVE_NOVA || "").trim();
if (!chave) process.exit(1);
let env = fs.readFileSync(".env", "utf8");
const linha = `DEEPSEEK_API_KEY=${chave}`;
const re = /^DEEPSEEK_API_KEY=.*$/m;
env = re.test(env) ? env.replace(re, () => linha) : `${env.replace(/\s*$/, "")}\n${linha}\n`;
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
    echo "Pronto: a IA do DeepSeek está ligada no servidor."
    echo "No painel, em Funções do plano pago, escolha quem pode usar \"Cadastrar motor por foto\" e quantas vezes por dia."
    exit 0
  fi
  sleep 2
done
echo "A API não respondeu depois de reiniciar. Para voltar: cp -p $COPIA $PASTA/.env && pm2 restart onze-motores-api --update-env"
exit 1
