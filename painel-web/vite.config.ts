/**
 * Build do painel admin. Sai em pronto/ (vai no repositório: o servidor não compila, só serve os arquivos).
 * Tudo empacotado aqui, nada de CDN. No dev, a API vem do backend local na porta 4883.
 */
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';

const API = process.env.PAINEL_API ?? 'http://localhost:4883';

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  build: {
    outDir: 'pronto',
    emptyOutDir: true,
    assetsDir: 'assets',
    sourcemap: false,
    chunkSizeWarningLimit: 900,
  },
  server: {
    port: 5183,
    proxy: {
      '/api': API,
      '/config.json': { target: API, rewrite: () => '/painel-admin-novo/config.json' },
    },
  },
  test: { include: ['testes/**/*.test.ts'] },
});
