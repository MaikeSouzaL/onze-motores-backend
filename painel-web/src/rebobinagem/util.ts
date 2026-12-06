/**
 * Utilitários numéricos e de texto da biblioteca de rebobinagem.
 * Sem dependências de React/RN/DOM. Porte de HTML:720-723 do protótipo.
 */

export const DOIS_PI = Math.PI * 2;
export const GRAU = Math.PI / 180;

/** Máximo divisor comum (HTML:722). */
export function mdc(a: number, b: number): number {
  while (b) {
    const t = a % b;
    a = b;
    b = t;
  }
  return a;
}

/** Cópia do `Math.max.apply` do protótipo sem estourar a pilha em listas grandes. */
export function maximo(lista: ArrayLike<number>, vazio = -Infinity): number {
  let m = vazio;
  for (let i = 0; i < lista.length; i++) if (i === 0 || lista[i] > m) m = lista[i];
  return m;
}

/** Idem para o mínimo. */
export function minimo(lista: ArrayLike<number>, vazio = Infinity): number {
  let m = vazio;
  for (let i = 0; i < lista.length; i++) if (i === 0 || lista[i] < m) m = lista[i];
  return m;
}

/**
 * Formata número no padrão pt-BR, igual ao `nf` do protótipo
 * (`toLocaleString('pt-BR', {minimumFractionDigits:d, maximumFractionDigits:d})`),
 * sem depender de `Intl` (o Hermes do Android pode não ter ICU completo).
 * Arredonda "meio para longe do zero" sobre a representação decimal mais curta
 * do número, que é o que o ICU do navegador faz. Valor não finito vira 0.
 */
export function nf(v: number, casas = 0): string {
  if (!isFinite(v)) v = 0;
  const negativo = v < 0 || (v === 0 && 1 / v < 0);
  const abs = Math.abs(v);
  let s = String(abs);
  if (s.indexOf('e') >= 0) s = abs.toFixed(Math.min(100, casas + 3));
  const ponto = s.indexOf('.');
  let inteiro = ponto < 0 ? s : s.slice(0, ponto);
  let frac = ponto < 0 ? '' : s.slice(ponto + 1);
  while (frac.length < casas + 1) frac += '0';
  const proximo = frac.charCodeAt(casas) - 48;
  frac = frac.slice(0, casas);
  if (proximo >= 5) {
    // incrementa (inteiro + frac) como string decimal
    let dig = (inteiro + frac).split('');
    let i = dig.length - 1;
    while (i >= 0) {
      if (dig[i] === '9') {
        dig[i] = '0';
        i--;
      } else {
        dig[i] = String.fromCharCode(dig[i].charCodeAt(0) + 1);
        break;
      }
    }
    if (i < 0) dig.unshift('1');
    const todo = dig.join('');
    inteiro = todo.slice(0, todo.length - casas);
    frac = todo.slice(todo.length - casas);
  }
  let g = '';
  for (let i = 0; i < inteiro.length; i++) {
    if (i > 0 && (inteiro.length - i) % 3 === 0) g += '.';
    g += inteiro[i];
  }
  return (negativo ? '-' : '') + g + (casas > 0 ? ',' + frac : '');
}

/** Converte texto em número aceitando vírgula decimal; inválido vira 0 (HTML:2141). */
export function numero(x: unknown): number {
  const v = parseFloat(String(x == null ? '' : x).replace(',', '.'));
  return isFinite(v) ? v : 0;
}

/** Remove acentos e põe em minúsculas (`normT`, HTML:1925). */
export function normalizarTexto(t: unknown): string {
  return String(t == null ? '' : t)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/** Módulo sempre positivo. */
export function modulo(a: number, n: number): number {
  return ((a % n) + n) % n;
}

/**
 * Só para mostrar na tela (não muda nenhuma conta nem texto do protótipo): o espaço entre o número
 * e a unidade, e o de "AWG 21", vira espaço que não quebra. Assim a quebra de linha não deixa
 * "71 | % da ranhura" nem "0,72 | mm". Unidade colada numa palavra ("3 Amperes") não muda.
 */
export function unirUnidades(s: string): string {
  if (s.indexOf(' ') < 0) return s;
  return s
    .replace(/(\d) (?=(?:mm²|mm|kVA|kW|cv|Hz|rpm|µF|uF|A|V|T|%|Ω)(?![0-9A-Za-zÀ-ÿ]))/g, '$1 ')
    .replace(/\bAWG (?=\d)/g, 'AWG ');
}
