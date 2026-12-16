/**
 * Sugestões do modelo de motores para a entrada da calculadora: a física sem o acervo calcula primeiro, e o modelo
 * corrige pelo que aprendeu dos motores de verdade. Cada sugestão traz a faixa provável (80 % dos motores de teste
 * ficaram dentro dela) e o erro medido no treino.
 */
import * as calc from './rebobinagem.gerado.js';
import { entradaDoModelo, entradaLimpa, fisica, rotulo } from './exemplos.js';
import { prever as preverArvores } from './reforco.js';
import { linhaDe } from './treinar.js';

const RAMOS_VALIDOS = [1, 2, 3, 4, 6, 8];
export const arred = (x, casas = 0) => {
  const m = 10 ** casas;
  return Math.round(x * m) / m;
};

export function fioDe(area) {
  if (!(area > 0)) return null;
  const w = calc.escolherFio(area);
  return { texto: calc.textoFio(w), fios: w.fios, awg: w.awg, secao: arred(area, 3) };
}

export const espirasDoGrupo = (r, fase) => {
  const g = (r?.grupos || []).find((x) => x.fase === fase);
  return g ? g.bobinas.map((ci) => r.bobinas[ci]?.espiras || 0) : [];
};
const soma = (v) => v.reduce((a, b) => a + b, 0);

/** Número absurdo (de propósito ou de digitação) faria a física rodar à toa: 400 ranhuras e 64 polos já sobram. */
export const foraDaFaixa = (E) => E.ranhuras > 400 || E.polos > 64 || E.diametro > 3000 || E.pacote > 3000 || E.tensao > 20000 || E.frequencia > 1000;

/**
 * A física e o que o modelo diz de cada alvo para esta entrada. Devolve `{ ok: false, ... }` quando falta medida ou
 * quando a física não fecha.
 */
export function avaliacao(modelo, entrada, extra = {}) {
  if (!modelo?.alvos) return { ok: false, codigo: 'sem_modelo', mensagem: 'O modelo ainda não foi treinado.' };
  if (entrada?.maquina && entrada.maquina !== 'motor') {
    return { ok: false, codigo: 'maquina', mensagem: 'O modelo aprendeu com motores. Para gerador e bomba submersa vale o cálculo.' };
  }
  const E = entradaLimpa(entrada);
  if (!(E.ranhuras > 0 && E.polos >= 2 && E.diametro > 0 && E.pacote > 0 && E.tensao > 0)) {
    return { ok: false, codigo: 'faltam_medidas', mensagem: 'Para o modelo sugerir, informe ranhuras, polos, diâmetro, pacote e tensão.' };
  }
  if (foraDaFaixa(E)) return { ok: false, codigo: 'fora_da_faixa', mensagem: 'Medidas fora do que existe em motor: confira ranhuras, polos, diâmetro, pacote e tensão.' };
  const f = fisica(E);
  if (!f) return { ok: false, codigo: 'fisica', mensagem: 'O cálculo não fecha com essas medidas. Confira ranhuras, polos e tensão.' };
  const ent = entradaDoModelo(E, f, {
    cv: Number(extra.cv) || NaN,
    corrente: Number(extra.corrente) || NaN,
    de: Number(extra.diametroExterno) || NaN,
    dr: Number(extra.diametroRotor) || NaN,
  });
  ent.marca = rotulo(extra.marca);
  ent.aplicacao = rotulo(extra.aplicacao);
  const alvos = modelo.alvos[E.tipo] || {};
  const v = (alvo) => {
    const a = alvos[alvo];
    if (!a) return null;
    return { y: preverArvores(a.modelo, linhaDe(ent, a.colunas)), m: a.metricas };
  };
  return { ok: true, E, f, ent, tipo: E.tipo, v };
}

// erroFisica / acertoSemModelo: o mesmo teste feito só com a física (ou o mais comum), para a tela comparar
const medida = (m) => ({ erroTipico: m.erroTipico ?? null, acerto: m.acerto ?? null, amostras: m.amostras, erroFisica: m.base?.erroTipico ?? null, acertoSemModelo: m.base?.acerto ?? null });

/** `entrada` é a EntradaNucleo da calculadora; `extra`: marca, aplicação, diâmetro externo e do rotor. */
export function preverMotor(modelo, entrada, extra = {}) {
  const av = avaliacao(modelo, entrada, extra);
  if (!av.ok) return av;
  const { E, f, v, tipo } = av;
  const s = {};

  // Espiras: a física corrigida
  const e = v('espiras');
  const k = e ? Math.exp(e.y) : 1;
  const fis = (f.estimativa || []).filter((x) => x > 0);
  if (e && fis.length) {
    s.espiras = {
      fator: arred(k, 3),
      faixa: [arred(k * Math.exp(e.m.q10), 3), arred(k * Math.exp(e.m.q90), 3)],
      fisica: fis,
      modelo: fis.map((x) => Math.max(1, Math.round(x * k))),
      faixaEspiras: [fis.map((x) => Math.max(1, Math.round(x * k * Math.exp(e.m.q10)))), fis.map((x) => Math.max(1, Math.round(x * k * Math.exp(e.m.q90))))],
      ...medida(e.m),
    };
  }

  const i = v('inducao');
  if (i) s.inducao = { tesla: arred(Math.exp(i.y), 3), fisica: f.Bg ? arred(f.Bg, 3) : null, ...medida(i.m) };

  // Fio: o cobre que cabe na ranhura dividido pelos condutores (com as espiras do modelo)
  const c = v('cobre');
  let secaoPrincipal = null;
  if (c && f.condRanhura > 0) {
    secaoPrincipal = Math.exp(c.y) / (f.condRanhura * k);
    s.fio = {
      cobreRanhura: arred(Math.exp(c.y), 2),
      ...fioDe(secaoPrincipal),
      faixaSecao: [arred(secaoPrincipal * Math.exp(c.m.q10), 3), arred(secaoPrincipal * Math.exp(c.m.q90), 3)],
      fisica: f.fio ? calc.textoFio(f.fio) : null,
      ...medida(c.m),
    };
  }

  if (tipo === 'tri') {
    const p = v('passo');
    if (p) {
      const zp = E.ranhuras / E.polos;
      const y = Math.max(1, Math.min(Math.floor(zp), Math.round(p.y * zp)));
      s.passo = { passo: y, texto: '1:' + y, fisica: f.passoY || null, erroRanhuras: p.m.erroRanhuras ?? null, ...medida(p.m) };
    }
    const d = v('dupla');
    if (d) s.camadaDupla = { probabilidade: arred(d.y, 3), ...medida(d.m) };
    const r = v('ramos');
    if (r) {
      const alvo = 2 ** r.y;
      const validos = RAMOS_VALIDOS.filter((a) => E.polos % a === 0);
      const ramos = validos.reduce((m, a) => (Math.abs(Math.log(a / alvo)) < Math.abs(Math.log(m / alvo)) ? a : m), validos[0] || 1);
      s.ramos = { ramos, fisica: f.ramos || null, ...medida(r.m) };
    }
  } else {
    const ae = v('auxEspiras');
    const princ = espirasDoGrupo(f, 0);
    const aux = espirasDoGrupo(f, 1);
    if (ae && princ.length && aux.length && soma(aux) > 0) {
      const razao = Math.exp(ae.y);
      const escala = (razao * soma(princ) * k) / soma(aux);
      s.auxiliar = { razao: arred(razao, 3), fisica: aux, modelo: aux.map((x) => Math.max(1, Math.round(x * escala))), ...medida(ae.m) };
    }
    const af = v('auxFio');
    if (af && secaoPrincipal) s.fioAuxiliar = { razao: arred(Math.exp(af.y), 3), ...fioDe(secaoPrincipal * Math.exp(af.y)), ...medida(af.m) };
    const cp = v('capacitor');
    if (cp) s.capacitor = { microfarads: Math.round(Math.exp(cp.y)), faixa: [Math.round(Math.exp(cp.y + cp.m.q10)), Math.round(Math.exp(cp.y + cp.m.q90))], ...medida(cp.m) };
  }

  const pt = v('potencia');
  if (pt) s.potencia = { cv: arred(Math.exp(pt.y), 2), faixa: [arred(Math.exp(pt.y + pt.m.q10), 2), arred(Math.exp(pt.y + pt.m.q90), 2)], ...medida(pt.m) };
  const co = v('corrente');
  if (co) s.corrente = { amperes: arred(Math.exp(co.y), 1), faixa: [arred(Math.exp(co.y + co.m.q10), 1), arred(Math.exp(co.y + co.m.q90), 1)], ...medida(co.m) };

  return { ok: true, tipo, sugestoes: s };
}
