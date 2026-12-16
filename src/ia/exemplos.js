/**
 * Do motor (ficha do acervo ou motor cadastrado por um usuário) para a linha de treino do modelo de motores, e da
 * entrada da calculadora para a linha de previsão. As duas passam pelo mesmo caminho: a física da calculadora
 * (`calcularNucleo`, sem copiar do acervo) com a mesma ligação, ramos e camada; o modelo aprende o que a física erra.
 *
 * Pedido do dono em 16/12/2026: treinar com tudo o que temos (acervo e motores cadastrados) e treinar de novo sempre
 * que entrar dado novo.
 */
import * as calc from './rebobinagem.gerado.js';

const ln = (x) => (Number.isFinite(x) && x > 0 ? Math.log(x) : NaN);
const num = (x) => (Number.isFinite(x) ? x : NaN);

/** Primeiro número de um texto ("12,5 A" -> 12.5). */
export function primeiroNumero(t) {
  if (typeof t === 'number') return Number.isFinite(t) ? t : NaN;
  const m = String(t ?? '').replace(',', '.').match(/\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : NaN;
}

export const PARTIDAS = ['cp', 'fd', 'psc', 'c2', 'rev'];
export const CAMADAS = ['conc', 'polos', 'imb', 'imbc', 'dupla'];

/** Colunas fixas (as de marca e de aplicação são acrescentadas pelo esquema, com as que mais aparecem nos dados). */
export const COLUNAS_FIXAS = [
  'z', 'p', 'zp', 'ld', 'll', 'lvol', 'hz', 'lv', 'lvf', 'ramos', 'Y', 'pontas', 'p9d', 'bivolt', 'imbricado',
  'lcv', 'lin', 'lde', 'ldr', 'dde', 'lfis', 'lbg', 'kw', 'passoRel', 'redeFF',
  ...PARTIDAS.map((p) => 'partida_' + p),
  ...CAMADAS.map((c) => 'camada_' + c),
];

/** Nome curto da marca ou da aplicação, para as colunas (sem acento, minúsculo). */
export function rotulo(t) {
  return String(t ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/�/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * O que o modelo prevê. `tipos`: para quais motores; `log`: o alvo é guardado em log (erro em %); `sem`: colunas que
 * não podem entrar (dariam a resposta de presente); `binario`: sim ou não.
 */
export const ALVOS = {
  espiras: { tipos: ['tri', 'mono'], log: true, sem: [], nome: 'Espiras (correção da física)' },
  inducao: { tipos: ['tri', 'mono'], log: true, sem: [], nome: 'Indução no entreferro' },
  cobre: { tipos: ['tri', 'mono'], log: true, sem: [], nome: 'Cobre por ranhura (fio)' },
  passo: { tipos: ['tri'], log: false, sem: ['passoRel', 'kw'], nome: 'Passo' },
  dupla: { tipos: ['tri'], binario: true, sem: ['kw', 'passoRel', ...CAMADAS.map((c) => 'camada_' + c)], nome: 'Camada dupla' },
  ramos: { tipos: ['tri'], log: false, sem: ['ramos'], nome: 'Ramos em paralelo' },
  auxEspiras: { tipos: ['mono'], log: true, sem: [], nome: 'Espiras do auxiliar' },
  auxFio: { tipos: ['mono'], log: true, sem: [], nome: 'Fio do auxiliar' },
  capacitor: { tipos: ['mono'], log: true, sem: [], nome: 'Capacitor' },
  potencia: { tipos: ['tri', 'mono'], log: true, sem: ['lcv', 'lin', 'lfis', 'lbg'], nome: 'Potência' },
  corrente: { tipos: ['tri', 'mono'], log: true, sem: ['lin'], nome: 'Corrente de placa' },
};

/** Grupo da validação: motores do mesmo núcleo ficam juntos (o teste é sempre num núcleo que o modelo não viu). */
export const grupoDoNucleo = (tipo, z, p, d, l) => [tipo, z, p, Math.round(d), Math.round(l)].join('|');

/** A entrada da física com a mesma ligação, ramos, camada e partida do motor de verdade. */
export function entradaDaFisica(F, R) {
  const mono = !!R.mono;
  return {
    tipo: mono ? 'mono' : 'tri',
    ranhuras: F.ranhuras,
    polos: F.polos,
    diametro: F.diametro,
    pacote: F.pacote,
    tensao: R.tensao || F.tensao,
    frequencia: R.frequencia || F.frequencia || 60,
    ligacao: R.ligacao || undefined,
    ramos: mono ? 0 : R.ramos,
    pontas: R.pontas,
    p9d: R.p9d,
    camada: mono ? 'auto' : CAMADAS.includes(R.tipo) ? R.tipo : 'auto',
    ramosMono: mono ? R.ramos : undefined,
    bivolt: R.bivolt,
    partida: R.partida,
    saida: R.saida,
    rede: R.rede,
    imbricado: R.imbricado,
    potenciaKW: F.potenciaKW > 0 ? F.potenciaKW : 0,
    corrente: F.corrente > 0 ? F.corrente : 0,
  };
}

/** Só o que a física e o modelo usam da entrada da calculadora (sem indução à mão, ajuste nem espiras originais). */
export function entradaLimpa(E) {
  const tipo = E?.tipo === 'mono' ? 'mono' : 'tri';
  const n = (x) => (Number.isFinite(Number(x)) ? Number(x) : 0);
  return {
    tipo,
    ranhuras: n(E?.ranhuras),
    polos: n(E?.polos),
    diametro: n(E?.diametro),
    pacote: n(E?.pacote),
    tensao: n(E?.tensao),
    frequencia: n(E?.frequencia) || 60,
    ligacao: E?.ligacao === 'Y' ? 'Y' : E?.ligacao === 'D' ? 'D' : undefined,
    ramos: tipo === 'tri' ? n(E?.ramos) : 0,
    pontas: n(E?.pontas) || undefined,
    p9d: !!E?.p9d,
    camada: CAMADAS.includes(E?.camada) ? E.camada : 'auto',
    ramosMono: tipo === 'mono' ? n(E?.ramosMono) || undefined : undefined,
    bivolt: !!E?.bivolt,
    partida: PARTIDAS.includes(E?.partida) ? E.partida : undefined,
    saida: n(E?.saida) || undefined,
    rede: E?.rede === 'ff' ? 'ff' : E?.rede === 'fn' ? 'fn' : undefined,
    imbricado: !!E?.imbricado,
    potenciaKW: n(E?.potenciaKW),
    corrente: n(E?.corrente),
  };
}

/** A física sem o acervo, como a calculadora faz quando não acha ficha parecida. null se não der para calcular. */
export function fisica(E) {
  let f;
  try {
    f = calc.calcularNucleo(E);
  } catch {
    return null;
  }
  return f && f.ok && f.N > 0 && f.kw > 0 && f.Vf > 0 ? f : null;
}

/** Os números que o modelo lê, pelo nome da coluna. */
export function entradaDoModelo(E, f, extra = {}) {
  const z = E.ranhuras;
  const p = E.polos;
  const D = E.diametro;
  const L = E.pacote;
  const cv = extra.cv > 0 ? extra.cv : E.potenciaKW > 0 ? E.potenciaKW / 0.7355 : NaN;
  const I = extra.corrente > 0 ? extra.corrente : E.corrente > 0 ? E.corrente : NaN;
  const o = {
    z,
    p,
    zp: z / p,
    ld: ln(D),
    ll: ln(L),
    lvol: ln((D * D * L) / p),
    hz: E.frequencia || 60,
    lv: ln(E.tensao),
    lvf: ln(f.Vf),
    ramos: f.ramos || NaN,
    Y: f.ligacao === 'Y' ? 1 : f.ligacao === 'D' ? 0 : NaN,
    pontas: num(f.pontas),
    p9d: f.p9d ? 1 : 0,
    bivolt: f.bivolt ? 1 : 0,
    imbricado: f.imbricado ? 1 : 0,
    lcv: ln(cv),
    lin: ln(I),
    lde: ln(extra.de),
    ldr: ln(extra.dr),
    dde: extra.de > 0 && D > 0 ? D / extra.de : NaN,
    lfis: ln((f.N * f.kw) / f.Vf),
    lbg: ln(f.Bg),
    kw: f.kw,
    passoRel: f.passoY > 0 ? f.passoY / (z / p) : NaN,
    redeFF: f.rede === 'ff' ? 1 : 0,
  };
  for (const x of PARTIDAS) o['partida_' + x] = f.mono ? (f.partida === x ? 1 : 0) : NaN;
  for (const x of CAMADAS) o['camada_' + x] = f.mono ? NaN : f.tipo === x ? 1 : 0;
  o.marca = rotulo(extra.marca);
  o.aplicacao = rotulo(extra.aplicacao);
  return o;
}

/** µF do capacitor: o maior valor escrito (o de partida, quando há dois). */
export function microfarads(texto, V) {
  let c;
  try {
    c = calc.lerCapacitor(texto, V || 220);
  } catch {
    return NaN;
  }
  if (!c || !c.itens?.length) return NaN;
  return Math.max(...c.itens.map((i) => (i.uf2 > 0 ? (i.uf + i.uf2) / 2 : i.uf)));
}

const somaEspiras = (bs) => (Array.isArray(bs) ? bs.reduce((s, b) => s + (b.espiras > 0 ? b.espiras : 0), 0) : 0);

/** Os alvos de um motor de verdade (só os que fazem sentido e passam na conferência). */
export function alvosDe(R, f, F, extra, { semFiltro = false } = {}) {
  // semFiltro: na conferência do cadastro o número fora do comum é justamente o que se quer apontar
  const ok = (cond) => semFiltro || cond;
  const a = {};
  const z = F.ranhuras;
  const p = F.polos;
  const nReal = (R.N * R.kw) / R.Vf;
  const nFis = (f.N * f.kw) / f.Vf;
  const e = Math.log(nReal / nFis);
  if (Number.isFinite(e) && ok(Math.abs(e) <= Math.log(3))) a.espiras = e;
  if (R.Bg > 0 && ok(R.Bg > 0.2 && R.Bg < 1.5)) a.inducao = Math.log(R.Bg);
  if (R.fio?.area > 0 && R.condRanhura > 0 && !R.aluminio) a.cobre = Math.log(R.condRanhura * R.fio.area);
  if (!R.mono) {
    const rel = R.passoY / (z / p);
    if (rel > 0 && ok(rel > 0.2 && rel < 1.6)) a.passo = rel;
    a.dupla = R.tipo === 'dupla' ? 1 : 0;
    if (R.ramos >= 1 && ok(R.ramos <= 16)) a.ramos = Math.log2(R.ramos);
  } else {
    const sp = somaEspiras(R.principal);
    const sa = somaEspiras(R.auxiliar);
    if (sp > 0 && sa > 0 && ok(sa / sp > 0.1 && sa / sp < 10)) a.auxEspiras = Math.log(sa / sp);
    if (R.fio?.area > 0 && R.fioAux?.area > 0 && ok(R.fioAux.area / R.fio.area > 0.05 && R.fioAux.area / R.fio.area < 20)) a.auxFio = Math.log(R.fioAux.area / R.fio.area);
    const uf = microfarads(extra.capacitor || R.capacitor, R.tensao);
    if (uf > 0 && ok(uf >= 1 && uf <= 2000)) a.capacitor = Math.log(uf);
  }
  if (extra.cv > 0 && ok(extra.cv > 0.01 && extra.cv < 2000)) a.potencia = Math.log(extra.cv);
  if (extra.corrente > 0 && ok(extra.corrente > 0.05 && extra.corrente < 5000)) a.corrente = Math.log(extra.corrente);
  return a;
}

/** Linha de treino a partir da ficha lida. null quando não dá para usar (falta dado, máquina especial, cálculo recusa). */
function exemploDaLeitura(leitura, extra, origem) {
  const F = leitura?.ficha;
  if (!F || !(F.diametro > 0 && F.pacote > 0 && F.ranhuras > 0 && F.polos >= 2)) return null;
  if (F.especial || F.aluminio) return null;
  let R;
  try {
    R = calc.calcularFicha(F);
  } catch {
    return null;
  }
  if (!R || !R.ok || !(R.N > 0 && R.kw > 0 && R.Vf > 0)) return null;
  const E = entradaDaFisica(F, R);
  const f = fisica(E);
  if (!f) return null;
  const ext = { ...extra, cv: extra.cv > 0 ? extra.cv : F.potenciaKW > 0 ? F.potenciaKW / 0.7355 : NaN, corrente: extra.corrente > 0 ? extra.corrente : F.corrente > 0 ? F.corrente : NaN };
  const tipo = R.mono ? 'mono' : 'tri';
  const alvos = alvosDe(R, f, F, ext);
  if (!Object.keys(alvos).length) return null;
  return {
    tipo,
    origem,
    grupo: grupoDoNucleo(tipo, F.ranhuras, F.polos, F.diametro, F.pacote),
    // mesma ficha vinda de dois lugares (motor copiado do acervo, ficha repetida) entra uma vez só
    chave: [tipo, F.ranhuras, F.polos, F.diametro, F.pacote, R.tensao, R.ramos, R.ligacao, R.N, R.fio?.area?.toFixed?.(4)].join('|'),
    ent: entradaDoModelo(E, f, ext),
    alvos,
  };
}

/** Ficha do acervo como está no banco (nomes longos) para o formato do cálculo (nomes curtos). */
export function registroDoBanco(d) {
  const r = {
    m: d.marca, t: d.tipo, a: d.aplicacao, cv: d.potenciaCv, cvt: d.potenciaCvTexto, kw: d.potenciaKw, p: d.polos, v: d.tensao, hz: d.frequencia,
    c: d.carcaca, z: d.ranhuras, di: d.diametroInterno, de: d.diametroExterno, dr: d.diametroRotor, l: d.comprimento, cap: d.capacitor, cod: d.codigo,
    esq: d.esquemaCodigo, in: d.correnteNominal, io: d.correnteVazio, rpm: d.rpm, cab: d.cabos, cf: d.confiabilidade, nom: d.estimados, av: d.avisos,
    e: d.enrolamentos,
  };
  for (const k of Object.keys(r)) if (r[k] === undefined || r[k] === null) delete r[k];
  return r;
}

/** Ficha do acervo (formato curto) para linha de treino. */
export function exemploDoAcervo(r) {
  if (!r || (r.t !== 'm' && r.t !== 't') || calc.ehGerador(r) || calc.ehVentilador(r)) return null;
  // Ficha com o diâmetro ou o pacote estimado (não medido): o modelo aprenderia com um palpite
  if ((r.nom || []).some((x) => x === 'pacote_mm' || x === 'diametro_interno_mm')) return null;
  let leitura;
  try {
    leitura = calc.lerRegistroAcervo(r);
  } catch {
    return null;
  }
  return exemploDaLeitura(leitura, { marca: r.m, aplicacao: r.a, cv: r.cv, corrente: r.in, de: r.de, dr: r.dr, capacitor: r.cap }, 'acervo');
}

/** Motor cadastrado por um usuário (documento do banco) para linha de treino. Cópia do acervo não entra de novo. */
export function exemploDoMotor(m) {
  if (!m || m.bobinagem?.origem === 'acervo') return null;
  let leitura;
  try {
    leitura = calc.lerMotorSalvo(m);
  } catch {
    return null;
  }
  if (leitura?.resumo?.gerador) return null;
  return exemploDaLeitura(leitura, { marca: m.marca, cv: leitura?.resumo?.potenciaCv, corrente: primeiroNumero(m.amperagem), capacitor: m.auxiliar?.capacitor }, 'usuario');
}

/**
 * Todas as linhas de treino, sem repetir a mesma ficha. `acervo` no formato curto (arquivo ou `registroDoBanco`) e
 * `motores` como documentos do banco.
 */
export function montarExemplos(acervo, motores) {
  const vistos = new Set();
  const lista = [];
  const conta = { acervo: 0, usuario: 0, repetidos: 0, semUso: 0 };
  const por = (ex) => {
    if (!ex) {
      conta.semUso++;
      return;
    }
    if (vistos.has(ex.chave)) {
      conta.repetidos++;
      return;
    }
    vistos.add(ex.chave);
    conta[ex.origem]++;
    lista.push(ex);
  };
  for (const r of acervo || []) por(exemploDoAcervo(r));
  for (const m of motores || []) por(exemploDoMotor(m));
  return { exemplos: lista, conta };
}
