/** Tema escuro (padrão) ou claro, guardado no navegador. */
const CHAVE = 'painel:tema';
export type Tema = 'escuro' | 'claro';

export function temaGuardado(): Tema {
  try {
    return localStorage.getItem(CHAVE) === 'claro' ? 'claro' : 'escuro';
  } catch {
    return 'escuro';
  }
}

export function aplicarTema(t: Tema) {
  document.documentElement.dataset.tema = t;
  try {
    localStorage.setItem(CHAVE, t);
  } catch {
    /* sem armazenamento */
  }
  window.dispatchEvent(new CustomEvent('painel:tema', { detail: t }));
}

export function temaAtual(): Tema {
  return document.documentElement.dataset.tema === 'claro' ? 'claro' : 'escuro';
}
