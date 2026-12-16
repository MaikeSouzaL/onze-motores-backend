/**
 * Empacota o cálculo de rebobinagem (painel-web/src/rebobinagem, cópia fiel da biblioteca do app) num arquivo JavaScript
 * só, para o servidor treinar e usar o modelo de motores sem compilar TypeScript na produção.
 *
 *   npm run ia:rebobinagem     (depois de copiar a biblioteca do app para o painel)
 *
 * O arquivo gerado vai para o git, como o painel pronto: o servidor só faz git pull.
 */
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const doPainel = createRequire(path.join(raiz, 'painel-web', 'package.json'));
const { build } = await import(pathToFileURL(doPainel.resolve('rolldown')).href);

await build({
  input: path.join(raiz, 'scripts', 'ia', 'entradaRebobinagem.ts'),
  platform: 'node',
  output: {
    file: path.join(raiz, 'src', 'ia', 'rebobinagem.gerado.js'),
    format: 'esm',
    banner: '// GERADO por scripts/ia/construirRebobinagem.mjs a partir de painel-web/src/rebobinagem. Não edite: rode npm run ia:rebobinagem.',
  },
});
console.log('[ia] cálculo empacotado em src/ia/rebobinagem.gerado.js');
