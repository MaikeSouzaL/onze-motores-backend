/**
 * Leitores dos dados já existentes: o motor salvo no app (texto livre) e o registro do acervo.
 * Ambos devolvem a mesma coisa: a `ficha` numérica para `calcularFicha` (ou `null` se faltar
 * dado), a lista do que `faltando` impede o desenho e as `suposicoes` feitas na leitura.
 *
 * - `lerRegistroAcervo` é fiel ao protótipo (`bancoFicha` + `fichaF`): a `ficha` é a mesma, bit a bit.
 * - `lerMotorSalvo` interpreta os textos do cadastro antigo (docs/DADOS-DOS-MOTORES.md). Onde o
 *   texto é ambíguo ele escolhe uma leitura, registra a suposição e segue; nunca lança exceção.
 */
import {
  fichaTextoParaEntrada,
  FichaTexto,
  listaTensoes,
  RegistroAcervo,
  registroParaFichaTexto,
} from './acervo';
import { areaAwg, AWG_MAX, AWG_MIN } from './awg';
import { lerCapacitor } from './capacitor';
import { calculaSemAuxiliar, comPolosSalientes, FichaEntrada } from './ficha';
import { layoutTri } from './enrolamento';

/** O que impede o desenho. `campo` é o nome do campo salvo, para a tela levar direto a ele. */
export interface Faltante {
  campo: string;
  codigo: string;
  texto: string;
}

/** Valor deduzido na leitura: a tela mostra "valores supostos". */
export interface Suposicao {
  campo: string;
  codigo: string;
  texto: string;
}

export interface LeituraMotor {
  /** Entrada pronta para `calcularFicha`; `null` se `faltando` não estiver vazio. */
  ficha: FichaEntrada | null;
  /** A mesma entrada em texto (chaves do protótipo), útil para depurar. */
  fichaTexto: FichaTexto;
  faltando: Faltante[];
  suposicoes: Suposicao[];
  resumo: {
    tipo: 'mono' | 'tri';
    polos: number;
    ranhuras: number;
    potenciaCv: number;
    gerador: boolean;
    /** Grupos por fase anotados e polos pela rotação da placa, quando há: dizem se o motor pode ter polos consequentes. */
    gruposPorFase?: number;
    polosDaPlaca?: number;
  };
}

/** Campos de texto de um motor salvo (subconjunto de `MotorType` do app). */
export interface MotorSalvo {
  potencia?: unknown;
  rotacao?: unknown;
  voltagem?: unknown;
  frequencia?: unknown;
  amperagem?: unknown;
  fase?: unknown;
  canal?: unknown;
  area?: unknown;
  pacote?: unknown;
  diametro?: unknown;
  passe?: unknown;
  espiras?: unknown;
  bitolaFio?: unknown;
  ligacao?: unknown;
  gruposPorFase?: unknown;
  bobinasPorGrupo?: unknown;
  observacoes?: unknown;
  auxiliar?: { passe?: unknown; espiras?: unknown; fio?: unknown; capacitor?: unknown } | null;
  /** Cadastro novo: subdocumento estruturado, tem prioridade sobre os textos. */
  bobinagem?: Partial<FichaEntrada> | null;
  [chave: string]: unknown;
}

/* ------------------------------------------------------------------ */
/* Faltas                                                             */
/* ------------------------------------------------------------------ */

/** Confere a ficha numérica do mesmo jeito que `calcularFicha`, sem calcular. */
export function conferirFaltas(ficha: FichaEntrada): Faltante[] {
  const F = comPolosSalientes(ficha);
  const f: Faltante[] = [];
  const falta = (campo: string, codigo: string, texto: string): void => {
    f.push({ campo, codigo, texto });
  };
  if (!(F.ranhuras > 0)) falta('canal', 'faltam_dados_basicos', 'Informe o número de ranhuras (canal).');
  if (!(F.polos >= 2) || F.polos % 2 !== 0 || Math.floor(F.polos) !== F.polos) falta('rotacao', 'faltam_dados_basicos', 'Informe a rotação (para saber os polos).');
  if (!(F.tensao > 0)) falta('voltagem', 'faltam_dados_basicos', 'Informe a voltagem.');
  const bobinas = (ps: number[], es: number[], campoPasse: string, campoEsp: string, nome: string): void => {
    if (!ps.length) falta(campoPasse, 'faltam_passos', 'Informe os passos do ' + nome + ', por exemplo 4-6-8.');
    else if (!es.length) falta(campoEsp, 'faltam_espiras', 'Informe as espiras de cada bobina do ' + nome + '.');
    else if (es.some((x) => !(x > 0)) || (es.length !== 1 && es.length !== ps.length)) {
      falta(campoEsp, 'bobinas_incompletas', 'Preencha o passo e as espiras de todas as bobinas do ' + nome + '.');
    }
  };
  const bitola = (n: number): boolean => n >= AWG_MIN && n <= AWG_MAX;
  if (F.tipo === 'mono') {
    bobinas(F.passosPrincipal, F.espirasPrincipal, 'passe', 'espiras', 'principal');
    if (!calculaSemAuxiliar(F)) bobinas(F.passosAux, F.espirasAux, 'auxiliar.passe', 'auxiliar.espiras', 'auxiliar');
    if (!bitola(F.awgPrincipal)) falta('bitolaFio', 'falta_bitola', 'Informe a bitola do fio (AWG de ' + AWG_MIN + ' a ' + AWG_MAX + ').');
  } else {
    if (!(F.espirasTri > 0)) falta('espiras', 'faltam_espiras_bobina', 'Informe as espiras por bobina.');
    if (!bitola(F.awgTri)) falta('bitolaFio', 'falta_bitola', 'Informe a bitola do fio (AWG de ' + AWG_MIN + ' a ' + AWG_MAX + ').');
  }
  return f;
}

/** Códigos de erro de `calcularFicha` que significam "falta dado" (os mesmos de `conferirFaltas`). */
export const CODIGOS_DE_FALTA: readonly string[] = [
  'faltam_dados_basicos',
  'faltam_passos',
  'faltam_espiras',
  'bobinas_incompletas',
  'falta_bitola',
  'faltam_espiras_bobina',
];

/* ------------------------------------------------------------------ */
/* Acervo                                                             */
/* ------------------------------------------------------------------ */

/** Lê um registro do acervo. A `ficha` é exatamente a do protótipo (`fichaF(bancoFicha(m))`). */
export function lerRegistroAcervo(r: RegistroAcervo): LeituraMotor {
  const sup: Suposicao[] = [];
  let txt = registroParaFichaTexto(r);
  if (txt.xtipo === 'tri' && +(txt.xZ || 0) > 0 && +(txt.xZ || 0) % 3 !== 0) {
    sup.push({ campo: 'fase', codigo: 'mono_pelas_ranhuras', texto: 'Com ' + txt.xZ + ' ranhuras não existe trifásico (não divide por 3): li como o principal de um monofásico.' });
    txt = registroParaFichaTexto({ ...r, t: 'm' });
  }
  const F = fichaTextoParaEntrada(txt);
  if (!(r.p && r.p > 0)) sup.push({ campo: 'polos', codigo: 'polos_padrao', texto: 'Polos não informados: usei 4.' });
  if (!listaTensoes(r.v).length) sup.push({ campo: 'voltagem', codigo: 'tensao_padrao', texto: 'Voltagem não informada: usei ' + (r.t === 'm' ? '127' : '220') + ' V.' });
  if (!r.hz) sup.push({ campo: 'frequencia', codigo: 'frequencia_padrao', texto: 'Frequência não informada: usei 60 Hz.' });
  if (!(r.z && r.z > 0) && txt.xZ && +txt.xZ > 0) sup.push({ campo: 'canal', codigo: 'ranhuras_estimadas', texto: 'Ranhuras estimadas pelos polos e passos: ' + txt.xZ + '.' });
  const faltando = conferirFaltas(F);
  return {
    ficha: faltando.length ? null : F,
    fichaTexto: txt,
    faltando,
    suposicoes: sup,
    resumo: { tipo: F.tipo, polos: F.polos, ranhuras: F.ranhuras, potenciaCv: r.cv || 0, gerador: /gerador|alternador/i.test(r.a || ''), gruposPorFase: ((r.e || []).find((e) => e.n === 'prin') || (r.e || [])[0])?.gf },
  };
}

/* ------------------------------------------------------------------ */
/* Motor salvo (texto livre)                                          */
/* ------------------------------------------------------------------ */

const KW_POR_HP = 0.7457;

function numeroPt(t: unknown): number {
  const v = parseFloat(String(t == null ? '' : t).replace(',', '.'));
  return isFinite(v) ? v : 0;
}

/** Números de um texto, aceitando vírgula decimal ("25,2-26,0" → [25.2, 26]). */
function numeros(t: unknown): number[] {
  const m = String(t == null ? '' : t).match(/\d+(?:[.,]\d+)?/g);
  return m ? m.map((x) => parseFloat(x.replace(',', '.'))) : [];
}

/** "1/3 cv", "3/4", "5,0 cv", "15,0 kva", "7.5 hp" → { cv, gerador, unidade }. */
function lerPotencia(t: unknown): { cv: number; kw: number; unidade: string } | null {
  const s = String(t == null ? '' : t).toLowerCase().trim();
  if (!s) return null;
  let v = 0;
  const fr = s.match(/(\d+)\s*\/\s*(\d+)/);
  if (fr && +fr[2] > 0) v = +fr[1] / +fr[2];
  else {
    const n = numeros(s);
    v = n.length ? n[0] : 0;
  }
  if (!(v > 0)) return null;
  const un = /kva/.test(s) ? 'kva' : /kw/.test(s) ? 'kw' : /hp/.test(s) ? 'hp' : /cv/.test(s) ? 'cv' : '';
  const kw = un === 'kva' ? v * 0.8 : un === 'kw' ? v : un === 'hp' ? v * KW_POR_HP : v * 0.7355;
  return { cv: kw / 0.7355, kw, unidade: un || 'cv' };
}

interface ParFio {
  fios: number;
  awg: number;
}

/** "2x17AWG", "3×19 + 3×21 AWG", "26-27", "17" → pares fios × AWG (bitolas soltas viram 1 fio). */
function lerFios(t: unknown): { pares: ParFio[]; alternativas: boolean } {
  const s = String(t == null ? '' : t).toLowerCase();
  const pares: ParFio[] = [];
  const re = /(\d+)\s*[x×*]\s*(\d+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) pares.push({ fios: +m[1], awg: +m[2] });
  if (pares.length) return { pares, alternativas: false };
  const soltos = (s.match(/\d+/g) || []).map(Number).filter((n) => n >= AWG_MIN && n <= AWG_MAX);
  if (soltos.length) return { pares: [{ fios: 1, awg: soltos[0] }], alternativas: soltos.length > 1 };
  return { pares: [], alternativas: false };
}

/** Combina bitolas misturadas em um fio equivalente (mesma seção, bitola dominante). */
function fioEquivalente(p: ParFio[]): { awg: number; fios: number; misto: boolean } {
  if (p.length === 1) return { awg: p[0].awg, fios: p[0].fios, misto: false };
  const dom = p.slice().sort((a, b) => b.fios - a.fios || a.awg - b.awg)[0];
  const total = p.reduce((s, x) => s + x.fios * areaAwg(x.awg), 0);
  return { awg: dom.awg, fios: Math.max(1, Math.round(total / areaAwg(dom.awg))), misto: true };
}

/**
 * Entre ler os números do passe como distância em ranhuras ("passo") ou como "1:x" (passo = x - 1),
 * fica a leitura que fecha com o passo polar: concêntrico termina em `ts - 1` (ou menos, de 2 em 2).
 */
function escolherLeituraPasse(nums: number[], ts: number): { passos: number[]; comoIntervalo: boolean; certo: boolean } {
  const max = Math.max.apply(null, nums);
  const cabe = (m: number): boolean => ts > 0 && m <= ts - 1 + 1e-9 && m >= 1 && (ts - 1 - m) % 2 === 0;
  if (cabe(max)) return { passos: nums.slice(), comoIntervalo: false, certo: true };
  if (cabe(max - 1)) return { passos: nums.map((x) => x - 1), comoIntervalo: true, certo: true };
  // Nenhuma das duas fecha certinho, mas só a "1:x" cabe no polo (bobina de passo inteiro): é ela.
  if (ts > 0 && max > ts + 1e-9 && max - 1 <= ts + 1e-9 && Math.min(...nums) > 1) return { passos: nums.map((x) => x - 1), comoIntervalo: true, certo: false };
  return { passos: nums.slice(), comoIntervalo: false, certo: false };
}

const dec = (a: number, b: number): number => b - a;

/**
 * Os números do passe. "2 × 6-8-10 + 2 × 6-8" são dois tipos de grupo: o "2 ×" é a quantidade de grupos, não um passo, e
 * vale o grupo com mais bobinas (`outros` avisa que há mais de um tipo). "6-810" é "6-8-10" com um traço esquecido.
 */
function listaPasse(t: unknown, Z = 0): { nums: number[]; dupla: boolean; outros: boolean; grudado: boolean } {
  const s = String(t == null ? '' : t);
  let grudado = false;
  const separar = (n: number): number[] => {
    if (!(Z > 0) || n <= Z) return [n];
    const d = String(n);
    for (let i = 1; i < d.length; i++) {
      const [a, b] = [Number(d.slice(0, i)), Number(d.slice(i))];
      if (a >= 1 && b - a === 2 && b <= Z) {
        grudado = true;
        return [a, b];
      }
    }
    return [n];
  };
  const listas = (/\d\s*[x×*]\s*\d/i.test(s) ? s.replace(/\d+\s*[x×*]\s*(?=\d)/gi, '').split('+') : [s])
    .map((p) => (p.match(/\d+/g) || []).map(Number).filter((x) => x >= 1).flatMap(separar))
    .filter((l) => l.length);
  const nums = listas.reduce<number[]>((m, l) => (l.length > m.length ? l : m), []);
  return { nums, dupla: /\d\s*d\b/i.test(s) || /dupla/i.test(s), outros: listas.some((l) => l.join() !== nums.join()), grudado };
}

/** Trifásico: a leitura do passe ("1:x" ou distância) que dá exatamente os passos de um enrolamento de camada única. */
function leituraQueFechaTri(nums: number[], Z: number, polos: number): number[] | null {
  const q = Z / (3 * polos);
  if (!(q >= 1) || Math.abs(q - Math.round(q)) > 1e-9) return null;
  const unicos = (l: number[]): string =>
    l
      .slice()
      .sort(dec)
      .filter((x, i, a) => a.indexOf(x) === i)
      .join();
  const formatos = q === 1 ? (['conc'] as const) : q % 2 === 0 ? (['conc', 'polos', 'imb', 'imbc'] as const) : (['conc', 'polos', 'imbc'] as const);
  const passosDosFormatos = formatos.map((t) => unicos(layoutTri(Z, polos / 2, t, Math.floor(Z / polos), false).bobinas.filter((c) => c.fase === 0).map((c) => c.passo)));
  return [nums.map((x) => x - 1), nums].find((l) => passosDosFormatos.includes(unicos(l))) ?? null;
}

/** Lê um motor salvo no app. Nunca lança exceção; veja `LeituraMotor`. */
export function lerMotorSalvo(m: MotorSalvo): LeituraMotor {
  const sup: Suposicao[] = [];
  const supor = (campo: string, codigo: string, texto: string): void => {
    sup.push({ campo, codigo, texto });
  };
  const novo = m.bobinagem && typeof m.bobinagem === 'object' ? m.bobinagem : null;
  const auxiliar = m.auxiliar || null;

  // frequência
  let f = numeroPt(m.frequencia);
  if (!(f > 0)) {
    f = 60;
    supor('frequencia', 'frequencia_padrao', 'Frequência não informada: usei 60 Hz.');
  }
  // polos pela rotação
  const rpm = numeros(m.rotacao)[0] || 0;
  let polos = 0;
  if (rpm > 0) {
    polos = Math.max(2, 2 * Math.floor((60 * f) / rpm));
    supor('rotacao', 'polos_da_rotacao', 'Polos deduzidos da rotação (' + rpm + ' rpm a ' + f + ' Hz): ' + polos + '.');
  }
  // fase
  const faseTxt = String(m.fase == null ? '' : m.fase).trim();
  const auxPasse = listaPasse(auxiliar && auxiliar.passe).nums;
  let tipo: 'mono' | 'tri';
  // "Bifásico" é o monofásico ligado em duas fases (220 V entre fases).
  const bifasico = /^2|bif[aá]s/i.test(faseTxt);
  if (bifasico || /^1|mono/i.test(faseTxt)) tipo = 'mono';
  else if (/^3|tri/i.test(faseTxt)) tipo = 'tri';
  else {
    tipo = auxPasse.length || (auxiliar && String(auxiliar.espiras || '').trim()) ? 'mono' : 'tri';
    supor('fase', 'fase_deduzida', 'Fase não informada: considerei ' + (tipo === 'mono' ? 'monofásico (tem auxiliar)' : 'trifásico') + '.');
  }
  // potência
  const pot = lerPotencia(m.potencia);
  if (pot && pot.unidade === 'kva') supor('potencia', 'kva_para_kw', 'Potência em kVA: converti para kW com fator de potência 0,8 (gerador).');
  else if (pot && !/cv|hp|kw|kva/i.test(String(m.potencia))) supor('potencia', 'potencia_em_cv', 'Potência sem unidade: considerei cv.');
  // tensão
  const grupos = String(m.voltagem == null ? '' : m.voltagem).split('/').map((g) => numeros(g)[0]).filter((x) => x > 0);
  let tensao = grupos.length ? grupos[0] : 0;
  let bivolt = false;
  if (grupos.length > 1) {
    if (tipo === 'mono' && Math.abs(Math.max.apply(null, grupos) / Math.min.apply(null, grupos) - 2) < 0.3) {
      bivolt = true;
      tensao = Math.min.apply(null, grupos);
      supor('voltagem', 'bivolt', 'Motor bivolt (' + grupos.join('/') + ' V): calculei na menor tensão, com dois ramos.');
    } else supor('voltagem', 'tensao_primeira', 'Voltagem com várias tensões (' + grupos.join('/') + ' V): usei a primeira, ' + tensao + ' V.');
  }
  // corrente de placa: primeiro número
  const corrente = numeros(m.amperagem)[0] || 0;
  // medidas
  let D = numeros(m.diametro)[0] || 0;
  let L = numeros(m.pacote)[0] || 0;
  if (D > 1000) {
    supor('diametro', 'diametro_absurdo', 'Diâmetro ' + D + ' mm parece erro de digitação: ignorei.');
    D = 0;
  }
  if (L > 2000) {
    supor('pacote', 'pacote_absurdo', 'Pacote ' + L + ' mm parece erro de digitação: ignorei.');
    L = 0;
  }
  // ranhuras
  let Z = Math.round(numeros(m.canal)[0] || 0);
  if (!(Z > 0)) {
    const c = String(m.area == null ? '' : m.area).match(/canal\w*\s*(\d+)/i);
    if (c) {
      Z = +c[1];
      supor('canal', 'ranhuras_do_texto', 'Ranhuras tiradas do campo área: ' + Z + '.');
    }
  }
  // enrolamento principal / trifásico
  const pp = listaPasse(m.passe, Z);
  if (pp.grudado) supor('passe', 'passe_grudado', 'No passe anotado (' + String(m.passe) + ') faltava um traço: li ' + pp.nums.join('-') + '.');
  const esp = numeros(m.espiras).map(Math.round);
  const fio = lerFios(m.bitolaFio);
  if (fio.alternativas) supor('bitolaFio', 'bitola_alternativa', 'Bitola com mais de um valor: usei o primeiro.');
  const eq = fio.pares.length ? fioEquivalente(fio.pares) : null;
  if (eq && eq.misto) supor('bitolaFio', 'bitola_mista', 'Bitolas misturadas: usei ' + eq.fios + ' × AWG ' + eq.awg + ', de mesma seção de cobre.');
  if (!(Z > 0) && tipo === 'mono' && polos > 0 && pp.nums.length) {
    Z = polos * Math.max.apply(null, pp.nums);
    supor('canal', 'ranhuras_estimadas', 'Ranhuras estimadas pelos polos e passos: ' + Z + '.');
  }
  const ts = Z > 0 && polos > 0 ? Z / polos : 0;
  const txt: FichaTexto = {
    xtipo: tipo,
    xBivolt: bivolt,
    xNome: '',
    xObs: String(m.observacoes || ''),
    xZ: Z > 0 ? String(Z) : '',
    xPolos: polos > 0 ? String(polos) : '',
    xV: tensao > 0 ? String(tensao) : '',
    xf: String(f),
    xP: pot ? String(pot.cv) : '',
    xI: corrente > 0 ? String(corrente) : '',
    xD: D > 0 ? String(D) : '',
    xL: L > 0 ? String(L) : '',
    // "3x20 alumínio" no texto antigo do fio: motor enrolado em alumínio.
    ...(/alum/i.test(String(m.bitolaFio ?? '')) ? { xAl: '1' } : {}),
  };
  const passosTxt = (spans: number[]): string => spans.map((s) => '1:' + (s + 1)).join(', ');
  if (tipo === 'mono') {
    if (bifasico) txt.xRede = 'ff';
    if (pp.nums.length) {
      const l = escolherLeituraPasse(pp.nums, ts);
      txt.xMp = passosTxt(l.passos);
      supor('passe', 'passe_como_' + (l.comoIntervalo ? 'um_dois_pontos' : 'distancia'), l.comoIntervalo
        ? 'Passe lido como "1:x" (passo = x − 1).'
        : 'Passe lido como distância em ranhuras entre os lados da bobina.');
    }
    const ex = esp.length ? esp : [];
    txt.xMe = ex.join(', ');
    if (eq) {
      txt.xMawg = String(eq.awg);
      txt.xMk = String(eq.fios);
    }
    const la = listaPasse(auxiliar && auxiliar.passe, Z);
    const ap = la.nums;
    if (pp.outros || la.outros) {
      supor('passe', 'grupos_diferentes', 'A ficha tem grupos diferentes no ' + (pp.outros ? 'principal' : 'auxiliar') + ' (' + String(pp.outros ? m.passe : auxiliar?.passe).trim() + '): desenhei todos iguais ao maior, ' + (pp.outros ? pp.nums : ap).join('-') + '.');
    }
    if (ap.length) {
      const l = escolherLeituraPasse(ap, ts);
      txt.xAp = passosTxt(l.passos);
    }
    txt.xAe = numeros(auxiliar && auxiliar.espiras).map(Math.round).join(', ');
    const fa = lerFios(auxiliar && auxiliar.fio);
    if (fa.pares.length) {
      const e2 = fioEquivalente(fa.pares);
      txt.xAawg = String(e2.awg);
      txt.xAk = String(e2.fios);
    }
    const cap = String((auxiliar && auxiliar.capacitor) || '').trim();
    txt.xCap = cap;
    // O cadastro antigo não guarda o tipo de partida. Mesma regra do acervo (acervo.ts, registroParaFichaTexto):
    // "sem capacitor" é fase dividida; dois valores bem diferentes ("40 µF + 378-454 µF") são partida + permanente.
    if (/^sem/i.test(cap)) {
      txt.xPartida = 'fd';
      supor('partida', 'partida_suposta_fd', 'Tipo de partida não informado: a ficha diz que não tem capacitor, então considerei fase dividida com chave centrífuga.');
    } else if (lerCapacitor(cap, 0)?.dois) {
      txt.xPartida = 'c2';
      supor('partida', 'partida_suposta_c2', 'Tipo de partida não informado: a ficha traz dois capacitores bem diferentes, então considerei capacitor de partida e permanente, com chave centrífuga.');
    } else {
      txt.xPartida = 'cp';
      supor('partida', 'partida_suposta', 'Tipo de partida não informado: considerei capacitor de partida com chave centrífuga.');
    }
  } else {
    let spans: number[] = [];
    if (pp.nums.length) {
      const l = escolherLeituraPasse(pp.nums.slice().sort(dec), ts);
      spans = l.passos;
      const exata = l.certo ? null : leituraQueFechaTri(pp.nums, Z, polos);
      if (exata) spans = exata;
      else if (!l.certo) {
        // tenta a outra leitura contra o desenho real antes de desistir
        const tentativas = [pp.nums, pp.nums.map((x) => x - 1)];
        const p = polos / 2;
        for (let i = 0; i < tentativas.length; i++) {
          const y = tentativas[i].slice().sort(dec)[0];
          if (y >= 1 && Z > 0 && Z % 3 === 0 && p >= 1) {
            const lay = layoutTri(Z, p, 'dupla', Math.min(y, Math.floor(ts)), false);
            if (lay && lay.bobinas.length) {
              spans = tentativas[i];
              break;
            }
          }
        }
      }
      txt.xTp = passosTxt(spans.slice().sort(dec).filter((x, i, a) => a.indexOf(x) === i));
      supor('passe', 'passe_tri', 'Passe do trifásico lido como passo(s) de bobina: ' + spans.join('-') + '.');
    }
    if (pp.dupla) txt.xTcam = 'dupla';
    if (pp.dupla) supor('passe', 'camada_dupla', 'O "d" no passe indica camada dupla.');
    if (esp.length) {
      const mt = esp.reduce((s, x) => s + x, 0) / esp.length;
      const igual = esp.every((x) => x === esp[0]);
      txt.xTe = String(igual ? esp[0] : Math.round(mt));
      if (!igual) supor('espiras', 'espiras_diferentes', 'Espiras diferentes por bobina: usei a média, ' + Math.round(mt) + '.');
    }
    if (eq) {
      txt.xTawg = String(eq.awg);
      txt.xTk = String(eq.fios);
    }
    const lg = String(m.ligacao == null ? '' : m.ligacao).toLowerCase();
    txt.xTa = /paral/.test(lg) ? '2' : '1';
    if (/paral/.test(lg)) supor('ligacao', 'ramos_paralelo', 'Ligação em paralelo: calculei com 2 ramos.');
    txt.xLig = 'D';
    txt.xPontas = '6';
  }
  // cadastro novo sobrepõe
  let F = fichaTextoParaEntrada(txt);
  if (novo) F = { ...F, ...(novo as Partial<FichaEntrada>) } as FichaEntrada;
  // monofásico sem 'passe' ilegível não tem o que desenhar
  const faltando = conferirFaltas(F);
  return {
    ficha: faltando.length ? null : F,
    fichaTexto: txt,
    faltando,
    suposicoes: sup,
    resumo: { tipo, polos, ranhuras: Z, potenciaCv: pot ? pot.cv : 0, gerador: !!pot && pot.unidade === 'kva', gruposPorFase: numeros(m.gruposPorFase)[0], polosDaPlaca: polos || undefined },
  };
}
