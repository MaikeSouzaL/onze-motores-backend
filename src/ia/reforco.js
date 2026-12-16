/**
 * Árvores de decisão em reforço ("gradient boosting"), em JavaScript puro: sem biblioteca nativa, roda igual no
 * Windows e na VPS. Para tabelas de números como as fichas de motor, é o modelo que mais acerta (rede neural, como a do
 * TensorFlow, precisa de muito mais dado para chegar perto).
 *
 * - `regressao`: erro quadrático (quem chama já passa o alvo em log quando ele é uma razão).
 * - `binario`: perda logística; `prever` devolve a probabilidade.
 * Valor que falta (NaN) segue para o lado que a própria árvore aprendeu ser o melhor.
 *
 * Cada árvore é uma lista de nós `[coluna, corte, faltaVaiParaEsquerda, esquerda, direita, valor]`; folha tem coluna -1.
 * A linha vai para a esquerda quando `valor <= corte`.
 */

export const OPCOES_PADRAO = Object.freeze({
  tipo: 'regressao',
  rodadas: 500,
  taxa: 0.05,
  profundidade: 5,
  minFolha: 12,
  lambda: 1,
  /** Fração das linhas e das colunas sorteadas em cada árvore (deixa o modelo menos preso ao treino). */
  amostra: 0.8,
  colunas: 0.9,
  caixas: 64,
  /** Rodadas sem melhorar na validação antes de parar. */
  paciencia: 50,
  semente: 7,
});

/** Sorteio repetível (mulberry32): o mesmo dado dá sempre o mesmo modelo. */
export function sorteio(semente) {
  let a = semente >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const sigmoide = (x) => 1 / (1 + Math.exp(-x));

/** Até `caixas - 1` cortes por coluna, nos quantis dos valores que aparecem. */
export function cortesDe(coluna, caixas) {
  const v = [];
  for (const x of coluna) if (Number.isFinite(x)) v.push(x);
  if (!v.length) return [];
  v.sort((a, b) => a - b);
  const unicos = [];
  for (const x of v) if (!unicos.length || x !== unicos[unicos.length - 1]) unicos.push(x);
  if (unicos.length <= caixas - 1) {
    const c = [];
    for (let i = 0; i < unicos.length - 1; i++) c.push((unicos[i] + unicos[i + 1]) / 2);
    return c;
  }
  const c = [];
  for (let k = 1; k < caixas - 1; k++) {
    const q = v[Math.min(v.length - 1, Math.floor((k * v.length) / (caixas - 1)))];
    if (q < unicos[unicos.length - 1] && (!c.length || q > c[c.length - 1])) c.push(q);
  }
  return c;
}

/** Caixa de cada valor: 0 = falta; 1..n conforme os cortes (`x <= corte[0]` cai na caixa 1). */
function caixasDe(coluna, cortes) {
  const out = new Uint8Array(coluna.length);
  for (let i = 0; i < coluna.length; i++) {
    const x = coluna[i];
    if (!Number.isFinite(x)) continue;
    let lo = 0;
    let hi = cortes.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (x > cortes[m]) lo = m + 1;
      else hi = m;
    }
    out[i] = lo + 1;
  }
  return out;
}

function folhaDe(arvore, valorDaColuna) {
  let i = 0;
  for (;;) {
    const no = arvore[i];
    if (no[0] < 0) return no[5];
    const x = valorDaColuna(no[0]);
    i = Number.isFinite(x) ? (x <= no[1] ? no[3] : no[4]) : no[2] ? no[3] : no[4];
  }
}

function crescer(caixas, nCaixas, cortes, g, h, linhas, colunasDaArvore, op) {
  const nos = [];
  const { lambda, minFolha, profundidade, taxa } = op;
  const no = (idx, prof) => {
    let G = 0;
    let H = 0;
    for (let k = 0; k < idx.length; k++) {
      G += g[idx[k]];
      H += h[idx[k]];
    }
    const id = nos.length;
    nos.push(null);
    const folha = () => {
      nos[id] = [-1, 0, 0, -1, -1, (-G / (H + lambda)) * taxa];
      return id;
    };
    if (prof >= profundidade || idx.length < 2 * minFolha) return folha();
    const base = (G * G) / (H + lambda);
    let melhor = null;
    for (const f of colunasDaArvore) {
      const nb = nCaixas[f];
      if (nb < 2) continue;
      const hg = new Float64Array(nb + 1);
      const hh = new Float64Array(nb + 1);
      const hc = new Int32Array(nb + 1);
      const col = caixas[f];
      for (let k = 0; k < idx.length; k++) {
        const i = idx[k];
        const b = col[i];
        hg[b] += g[i];
        hh[b] += h[i];
        hc[b]++;
      }
      const gF = hg[0];
      const hF = hh[0];
      const cF = hc[0];
      let gl = 0;
      let hl = 0;
      let cl = 0;
      for (let s = 1; s < nb; s++) {
        gl += hg[s];
        hl += hh[s];
        cl += hc[s];
        // falta vai para a direita (sem falta neste nó no treino, o que faltar depois segue a maioria)
        const cr = idx.length - cl;
        if (cl >= minFolha && cr >= minFolha) {
          const ganho = (gl * gl) / (hl + lambda) + ((G - gl) * (G - gl)) / (H - hl + lambda) - base;
          if (!melhor || ganho > melhor.ganho) melhor = { ganho, f, s, faltaEsq: cF === 0 && cl > cr ? 1 : 0 };
        }
        // falta vai para a esquerda
        if (cF > 0) {
          const gl2 = gl + gF;
          const hl2 = hl + hF;
          const cl2 = cl + cF;
          const cr2 = idx.length - cl2;
          if (cl2 >= minFolha && cr2 >= minFolha) {
            const ganho = (gl2 * gl2) / (hl2 + lambda) + ((G - gl2) * (G - gl2)) / (H - hl2 + lambda) - base;
            if (!melhor || ganho > melhor.ganho) melhor = { ganho, f, s, faltaEsq: 1 };
          }
        }
      }
    }
    if (!melhor || !(melhor.ganho > 1e-12)) return folha();
    const esq = [];
    const dir = [];
    const col = caixas[melhor.f];
    for (let k = 0; k < idx.length; k++) {
      const i = idx[k];
      const b = col[i];
      if (b === 0 ? melhor.faltaEsq : b <= melhor.s) esq.push(i);
      else dir.push(i);
    }
    const e = no(esq, prof + 1);
    const d = no(dir, prof + 1);
    nos[id] = [melhor.f, cortes[melhor.f][melhor.s - 1], melhor.faltaEsq, e, d, 0];
    return id;
  };
  no(linhas, 0);
  return nos;
}

function perda(tipo, y, p) {
  let s = 0;
  for (let i = 0; i < y.length; i++) {
    if (tipo === 'binario') {
      const q = Math.min(1 - 1e-9, Math.max(1e-9, sigmoide(p[i])));
      s -= y[i] ? Math.log(q) : Math.log(1 - q);
    } else s += (p[i] - y[i]) ** 2;
  }
  return s / Math.max(1, y.length);
}

/**
 * Treina um modelo. `colunas` é uma lista de colunas (cada uma com um número por linha, NaN onde falta) e `y` o alvo
 * (0/1 no binário). Com `validacao` ({ colunas, y }), para quando a validação deixa de melhorar e guarda só as árvores
 * até a melhor rodada.
 */
export function treinar(colunas, y, opcoes = {}, validacao = null) {
  const op = { ...OPCOES_PADRAO, ...opcoes };
  const n = y.length;
  const nCol = colunas.length;
  if (!n) throw new Error('sem linhas para treinar');
  const cortes = colunas.map((c) => cortesDe(c, op.caixas));
  const caixas = colunas.map((c, f) => caixasDe(c, cortes[f]));
  const nCaixas = cortes.map((c) => c.length + 1);
  const media = y.reduce((a, b) => a + b, 0) / n;
  const base = op.tipo === 'binario' ? Math.log(Math.min(0.999, Math.max(0.001, media)) / (1 - Math.min(0.999, Math.max(0.001, media)))) : media;
  const F = new Float64Array(n).fill(base);
  const g = new Float64Array(n);
  const h = new Float64Array(n);
  const rnd = sorteio(op.semente);
  const arvores = [];
  const nv = validacao ? validacao.y.length : 0;
  const Fv = new Float64Array(nv).fill(base);
  let melhorPerda = validacao ? perda(op.tipo, validacao.y, Fv) : Infinity;
  let melhorRodada = 0;
  const todas = Array.from({ length: nCol }, (_, i) => i);
  for (let r = 0; r < op.rodadas; r++) {
    for (let i = 0; i < n; i++) {
      if (op.tipo === 'binario') {
        const p = sigmoide(F[i]);
        g[i] = p - y[i];
        h[i] = Math.max(p * (1 - p), 1e-6);
      } else {
        g[i] = F[i] - y[i];
        h[i] = 1;
      }
    }
    const linhas = [];
    for (let i = 0; i < n; i++) if (op.amostra >= 1 || rnd() < op.amostra) linhas.push(i);
    let usadas = op.colunas >= 1 ? todas : todas.filter(() => rnd() < op.colunas);
    if (!usadas.length) usadas = todas;
    const arv = crescer(caixas, nCaixas, cortes, g, h, linhas, usadas, op);
    arvores.push(arv);
    for (let i = 0; i < n; i++) F[i] += folhaDe(arv, (f) => colunas[f][i]);
    if (validacao) {
      for (let i = 0; i < nv; i++) Fv[i] += folhaDe(arv, (f) => validacao.colunas[f][i]);
      const pv = perda(op.tipo, validacao.y, Fv);
      if (pv < melhorPerda - 1e-12) {
        melhorPerda = pv;
        melhorRodada = r + 1;
      } else if (r + 1 - melhorRodada >= op.paciencia) break;
    }
  }
  if (validacao) arvores.length = melhorRodada;
  return { tipo: op.tipo, base, arvores, rodadas: arvores.length };
}

/** Valor do modelo para uma linha (lista de números na ordem das colunas). Binário: a probabilidade. */
export function prever(modelo, linha) {
  let s = modelo.base;
  const valor = (f) => linha[f];
  for (const a of modelo.arvores) s += folhaDe(a, valor);
  return modelo.tipo === 'binario' ? sigmoide(s) : s;
}

const arredonda = (x) => (Number.isFinite(x) ? Number(x.toPrecision(7)) : x);

/** Versão compacta para guardar (números com 7 algarismos: não muda a previsão de forma que se perceba). */
export function compactar(modelo) {
  return { ...modelo, base: arredonda(modelo.base), arvores: modelo.arvores.map((a) => a.map((no) => [no[0], arredonda(no[1]), no[2], no[3], no[4], arredonda(no[5])])) };
}
