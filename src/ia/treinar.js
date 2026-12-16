/**
 * Treino do modelo de motores: um modelo por alvo (espiras, fio, passo...) e por tipo (trifásico, monofásico).
 *
 * Cada alvo é medido antes de valer: validação cruzada em 5 partes separadas por núcleo (o teste é sempre num núcleo
 * que o modelo não viu), comparando com a física sozinha (espiras) ou com o valor mais comum (o resto). O modelo final
 * é treinado com todos os motores, com o número de árvores que a validação escolheu.
 */
import { ALVOS, COLUNAS_FIXAS } from './exemplos.js';
import { compactar, prever, treinar } from './reforco.js';

export const FORMATO = 1;
/** Menos motores que isto num alvo: não treina (o resultado não seria confiável). */
export const MIN_AMOSTRAS = 60;
const MIN_POR_CATEGORIA = 20;
const PARTES = 5;

const mediana = (v) => {
  if (!v.length) return NaN;
  const s = [...v].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const quantil = (v, q) => {
  if (!v.length) return NaN;
  const s = [...v].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.round(q * (s.length - 1))))];
};
const media = (v) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN);

/** Marcas e aplicações que viram coluna: as que aparecem em pelo menos 20 motores. */
export function esquemaDe(exemplos) {
  const conta = (campo) => {
    const n = new Map();
    for (const e of exemplos) if (e.ent[campo]) n.set(e.ent[campo], (n.get(e.ent[campo]) || 0) + 1);
    return [...n.entries()]
      .filter(([, k]) => k >= MIN_POR_CATEGORIA)
      .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
      .slice(0, 20)
      .map(([v]) => v);
  };
  return { marcas: conta('marca'), aplicacoes: conta('aplicacao') };
}

export function colunasDoAlvo(alvo, esquema) {
  const sem = new Set(ALVOS[alvo].sem);
  return [...COLUNAS_FIXAS.filter((c) => !sem.has(c)), ...esquema.marcas.map((m) => 'marca:' + m), ...esquema.aplicacoes.map((a) => 'aplicacao:' + a)];
}

/** A linha de números na ordem das colunas. Marca ou aplicação que não veio conta como "outra" (0). */
export function linhaDe(ent, colunas) {
  return colunas.map((c) => {
    if (c.startsWith('marca:')) return ent.marca === c.slice(6) ? 1 : 0;
    if (c.startsWith('aplicacao:')) return ent.aplicacao === c.slice(10) ? 1 : 0;
    const v = ent[c];
    return Number.isFinite(v) ? v : NaN;
  });
}

function emColunas(linhas, nCol) {
  const cols = Array.from({ length: nCol }, () => new Float64Array(linhas.length));
  linhas.forEach((l, i) => {
    for (let f = 0; f < nCol; f++) cols[f][i] = l[f];
  });
  return cols;
}

const hashTexto = (t) => {
  let h = 2166136261;
  for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619);
  return h >>> 0;
};

/** Partes da validação: grupos inteiros em cada parte, as partes com tamanhos parecidos (como o GroupKFold). */
export function partesPorGrupo(grupos, k = PARTES) {
  const tam = new Map();
  for (const g of grupos) tam.set(g, (tam.get(g) || 0) + 1);
  const ordem = [...tam.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  const carga = new Array(k).fill(0);
  const parteDo = new Map();
  for (const [g, n] of ordem) {
    let m = 0;
    for (let i = 1; i < k; i++) if (carga[i] < carga[m]) m = i;
    parteDo.set(g, m);
    carga[m] += n;
  }
  return grupos.map((g) => parteDo.get(g));
}

/** As medidas de um alvo, a partir das previsões feitas sem ver o núcleo. */
function medir(alvo, y, pred, linhasEnt) {
  const def = ALVOS[alvo];
  const r = y.map((v, i) => v - pred[i]);
  const out = { amostras: y.length };
  if (def.binario) {
    const certo = y.filter((v, i) => (pred[i] > 0.5 ? 1 : 0) === v).length;
    const maioria = media(y) >= 0.5 ? 1 : 0;
    out.acerto = certo / y.length;
    out.base = { acerto: y.filter((v) => v === maioria).length / y.length };
    return out;
  }
  if (alvo === 'ramos') {
    const arred = (v) => Math.round(2 ** v);
    out.acerto = y.filter((v, i) => arred(v) === arred(pred[i])).length / y.length;
    const contagem = new Map();
    for (const v of y) contagem.set(arred(v), (contagem.get(arred(v)) || 0) + 1);
    const moda = [...contagem.entries()].sort((a, b) => b[1] - a[1])[0][0];
    out.base = { acerto: y.filter((v) => arred(v) === moda).length / y.length };
  } else if (alvo === 'passo') {
    const zp = linhasEnt.map((e) => e.zp);
    const emRanhuras = r.map((v, i) => Math.abs(v) * zp[i]);
    out.erroRanhuras = mediana(emRanhuras);
    out.acerto = y.filter((v, i) => Math.round(v * zp[i]) === Math.round(pred[i] * zp[i])).length / y.length;
    const m = mediana(y);
    out.base = { erroRanhuras: mediana(y.map((v, i) => Math.abs(v - m) * zp[i])), acerto: y.filter((v, i) => Math.round(v * zp[i]) === Math.round(m * zp[i])).length / y.length };
  } else {
    const ab = r.map(Math.abs);
    out.erroTipico = Math.exp(mediana(ab)) - 1;
    out.ate10 = ab.filter((v) => v <= Math.log(1.1)).length / ab.length;
    const baseAb = alvo === 'espiras' ? y.map(Math.abs) : y.map((v) => Math.abs(v - mediana(y)));
    out.base = { erroTipico: Math.exp(mediana(baseAb)) - 1, ate10: baseAb.filter((v) => v <= Math.log(1.1)).length / baseAb.length };
  }
  out.q05 = quantil(r, 0.05);
  out.q10 = quantil(r, 0.1);
  out.q90 = quantil(r, 0.9);
  out.q95 = quantil(r, 0.95);
  return out;
}

/** Treina um alvo de um tipo. Devolve null quando há poucos motores. */
export function treinarAlvo(alvo, tipo, exemplos, esquema, opcoes = {}) {
  const def = ALVOS[alvo];
  const ex = exemplos.filter((e) => e.tipo === tipo && e.alvos[alvo] !== undefined);
  if (ex.length < MIN_AMOSTRAS) return { alvo, tipo, amostras: ex.length, pulado: 'poucos motores' };
  const colunas = colunasDoAlvo(alvo, esquema);
  const linhas = ex.map((e) => linhaDe(e.ent, colunas));
  const y = ex.map((e) => e.alvos[alvo]);
  const grupos = ex.map((e) => e.grupo);
  const parte = partesPorGrupo(grupos);
  const op = { ...opcoes, tipo: def.binario ? 'binario' : 'regressao' };
  const pred = new Array(ex.length).fill(NaN);
  const rodadas = [];
  for (let k = 0; k < PARTES; k++) {
    const treino = [];
    const valid = [];
    const teste = [];
    ex.forEach((_, i) => {
      if (parte[i] === k) teste.push(i);
      else if (hashTexto(grupos[i]) % 7 === 0) valid.push(i);
      else treino.push(i);
    });
    if (!teste.length || !treino.length) continue;
    const pega = (idx) => ({ colunas: emColunas(idx.map((i) => linhas[i]), colunas.length), y: idx.map((i) => y[i]) });
    const T = pega(treino);
    const V = valid.length ? pega(valid) : null;
    const m = treinar(T.colunas, T.y, op, V);
    rodadas.push(Math.max(20, m.rodadas));
    for (const i of teste) pred[i] = prever(m, linhas[i]);
  }
  const ok = pred.map((p, i) => (Number.isFinite(p) ? i : -1)).filter((i) => i >= 0);
  const metricas = medir(
    alvo,
    ok.map((i) => y[i]),
    ok.map((i) => pred[i]),
    ok.map((i) => ex[i].ent),
  );
  metricas.grupos = new Set(grupos).size;
  metricas.origem = { acervo: ex.filter((e) => e.origem === 'acervo').length, usuario: ex.filter((e) => e.origem === 'usuario').length };
  const nRodadas = Math.round(mediana(rodadas)) || 100;
  const final = treinar(emColunas(linhas, colunas.length), y, { ...op, rodadas: nRodadas });
  return { alvo, tipo, colunas, modelo: compactar(final), metricas };
}

/**
 * Treina tudo. `aoAvancar(texto)` recebe o andamento (para o log). Devolve o modelo pronto para guardar e as medidas.
 */
export function treinarTudo(exemplos, { opcoes = {}, aoAvancar = () => {} } = {}) {
  const esquema = esquemaDe(exemplos);
  const alvos = { tri: {}, mono: {} };
  const metricas = { tri: {}, mono: {} };
  for (const [alvo, def] of Object.entries(ALVOS)) {
    for (const tipo of def.tipos) {
      const t0 = Date.now();
      const r = treinarAlvo(alvo, tipo, exemplos, esquema, opcoes);
      if (r.pulado) {
        metricas[tipo][alvo] = { amostras: r.amostras, pulado: r.pulado };
        aoAvancar(`${tipo}/${alvo}: pulado (${r.amostras} motores)`);
        continue;
      }
      alvos[tipo][alvo] = { colunas: r.colunas, modelo: r.modelo, metricas: r.metricas };
      metricas[tipo][alvo] = r.metricas;
      aoAvancar(`${tipo}/${alvo}: ${r.metricas.amostras} motores em ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    }
  }
  return { modelo: { formato: FORMATO, esquema, alvos }, metricas };
}
