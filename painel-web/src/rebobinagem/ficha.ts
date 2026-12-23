/**
 * Cálculo pela ficha anotada: o técnico informa passos, espiras e fio; a biblioteca
 * monta o enrolamento, confere e devolve tudo o que os desenhos precisam.
 * Porte de `calcFicha` (HTML:1010-1071) e `calcConv` (HTML:1074-1079).
 */
import { AWG_MAX, AWG_MIN, RESISTIVIDADE, awgMaisProximo, diametroIsolado, escolherFio, fioAwg, rendimentoFp, ranhuraUtil } from './awg';
import { bobinasNaAlta, conferirIrregular, equilibrioFases, fatorEnrolamento, layoutDahlander, layoutMonoSpans, layoutTri, ramosEquilibrados } from './enrolamento';
import {
  Aviso,
  Bobina,
  CamadaFicha,
  Disposicao,
  Distribuicao,
  ErroCalculo,
  Fio,
  Ligacao,
  Partida,
  PartidaTri,
  Rede,
  ResultadoEnrolamento,
  TipoEnrolamento,
  TipoLigacaoEspecial,
} from './tipos';
import { mdc, nf } from './util';

/** Entrada de `calcularFicha`: todos os números já convertidos (veja `fichaParaEntrada`). */
export interface FichaEntrada {
  nome?: string;
  obs?: string;
  /** Texto do capacitor. */
  cap?: string;
  /** Link de vídeo (http/https) opcional. */
  vid?: string;
  tipo: 'mono' | 'tri';
  ranhuras: number;
  polos: number;
  /** Tensão de linha de cálculo (V). */
  tensao: number;
  frequencia: number;
  /** Potência em kW (cv × 0,7355). 0 = não informada. */
  potenciaKW: number;
  /** Corrente de placa (A). 0 = não informada. */
  corrente: number;
  /** Diâmetro interno e pacote (mm); 0 = não informados. */
  diametro: number;
  pacote: number;
  /** Medidas da ranhura (mm): fundo, boca, profundidade. */
  ranhuraFundo: number;
  ranhuraBoca: number;
  ranhuraAltura: number;
  /* monofásico */
  passosPrincipal: number[];
  espirasPrincipal: number[];
  awgPrincipal: number;
  fiosPrincipal: number;
  passosAux: number[];
  espirasAux: number[];
  awgAux: number;
  fiosAux: number;
  partida: Partida;
  bivolt: boolean;
  rede: Rede;
  /** Número de cabos de saída do mono: 6, 4 ou 2. */
  saida: number;
  /** Calcula só o principal (o auxiliar não está na ficha). O polo sombreado já não pede auxiliar. */
  semAuxiliar?: boolean;
  /** Monofásico: polos consequentes (um grupo por par de polos, todos no mesmo sentido). */
  consequente?: boolean;
  /* trifásico */
  /** Passos sem repetição, em ordem decrescente (já convertidos de "1:x" para x-1). */
  passosTri: number[];
  espirasTri: number;
  /**
   * Espiras de cada bobina do grupo, na mesma ordem de `passosTri`, quando não são todas iguais (concêntrico com
   * 1:8 de 30 espiras, 1:10 de 28 e 1:12 de 26, por exemplo). Sem a lista, todas as bobinas têm `espirasTri`.
   */
  espirasTriLista?: number[];
  /** Trifásico: partida (estrela-triângulo, série-paralelo...); sem ela, direta. */
  partidaTri?: PartidaTri;
  /** Duas velocidades, Steinmetz ou polo sombreado. */
  especial?: TipoLigacaoEspecial;
  /** Os polos da outra velocidade (dois enrolamentos e Dahlander). */
  polos2?: number;
  /** Fio de alumínio (no lugar do cobre): conduz menos, a corrente pelo fio e a densidade usual caem para 61 %. */
  aluminio?: boolean;
  awgTri: number;
  fiosTri: number;
  camada: CamadaFicha;
  ramos: number;
  ligacao: Ligacao;
  /** 3, 6, 9, 90 (9 pontas em triângulo) ou 12. */
  pontas: number;
  /** Grupos de cada ramo em paralelo (e de cada metade do bivolt): vizinhos (padrão) ou opostos, de frente. */
  distribuicao?: Distribuicao;
}

export interface ResultadoFicha extends ResultadoEnrolamento {
  origem: 'ficha';
  nome: string;
  obs: string;
  video: string;
  capacitor: string;
}

function falha(codigo: string, erro: string): ErroCalculo {
  return { ok: false, codigo, erro };
}

function mk(n: number, k: number): Fio | null {
  const w = fioAwg(n);
  return w ? { fios: k, awg: n, diametro: w.diametro, area: k * w.area, alternativas: [] } : null;
}

interface ItemZip {
  passo: number;
  espiras: number;
}

/** Ordena por passo decrescente, de forma estável. */
function porPassoDecrescente(l: ItemZip[]): ItemZip[] {
  return l
    .map((x, i) => ({ x, i }))
    .sort((u, v) => v.x.passo - u.x.passo || u.i - v.i)
    .map((o) => o.x);
}

function emparelhar(sp: number[], es: number[], nome: string): { lista: ItemZip[] } | ErroCalculo {
  if (!sp.length) return falha('faltam_passos', 'Informe os passos do ' + nome + ', por exemplo 1:9, 1:7, 1:5.');
  if (!es.length) return falha('faltam_espiras', 'Informe as espiras de cada bobina do ' + nome + '.');
  if (es.some((x) => !(x > 0)) || (es.length !== 1 && es.length !== sp.length)) {
    return falha(
      'bobinas_incompletas',
      'Preencha o passo e as espiras de todas as bobinas do ' + nome + '. O passo é o número depois do “1:”, e tem que ser 2 ou mais.',
    );
  }
  return { lista: porPassoDecrescente(sp.map((s, i) => ({ passo: s, espiras: es.length === 1 ? es[0] : es[i] }))) };
}

const passoTexto = (s: number): string => '1:' + (s + 1);

function passosDoPrincipalFase0(bobinas: Bobina[], grupoDe: (b: Bobina) => boolean): number[] {
  const set: number[] = [];
  bobinas.forEach((c) => {
    if (grupoDe(c) && set.indexOf(c.passo) < 0) set.push(c.passo);
  });
  return set.sort((u, v) => v - u);
}

/** Espiras por passo quando a lista acompanha os passos e não é toda igual (senão null: vale `espirasTri`). */
function espirasPorPasso(passos: number[], lista: number[] | undefined): Map<number, number> | null {
  if (!lista || lista.length < 2 || lista.length !== passos.length || lista.some((e) => !(e > 0))) return null;
  if (lista.every((e) => Math.round(e) === Math.round(lista[0]))) return null;
  const m = new Map<number, number>();
  passos.forEach((s, i) => {
    if (!m.has(s)) m.set(s, Math.round(lista[i]));
  });
  return m;
}

/**
 * Passos e espiras do trifásico como a ficha guarda: passos sem repetição em ordem decrescente e, quando cada
 * bobina tem as suas espiras, a lista na mesma ordem. `espirasTri` fica com as da bobina maior.
 * Aceita uma espira só para todas ou uma por passo (na ordem em que os passos foram escritos).
 */
export function paresTri(passos: readonly number[], espiras: readonly number[]): { passosTri: number[]; espirasTri: number; espirasTriLista?: number[] } {
  const ok = espiras.filter((e) => e > 0);
  const pares: [number, number][] = [];
  passos.forEach((s, i) => {
    if (pares.some((x) => x[0] === s)) return;
    pares.push([s, espiras.length === passos.length ? espiras[i] : (ok[0] ?? 0)]);
  });
  pares.sort((x, y) => y[0] - x[0]);
  const lista = pares.map((x) => Math.round(x[1]));
  const espirasTri = lista.find((e) => e > 0) ?? Math.round(ok[0] ?? 0);
  const variam = lista.length > 1 && lista.every((e) => e > 0) && lista.some((e) => e !== lista[0]);
  return { passosTri: pares.map((x) => x[0]), espirasTri, ...(variam ? { espirasTriLista: lista } : {}) };
}

/** Os dois Dahlander (triângulo ou estrela por dentro). */
export function ehDahlander(e: TipoLigacaoEspecial | undefined | null): boolean {
  return e === 'dc' || e === 'dv';
}

/** O motor é calculado sem bobina auxiliar? Polo sombreado sem auxiliar anotado, ou só o principal na ficha. */
export function calculaSemAuxiliar(F: Pick<FichaEntrada, 'tipo' | 'especial' | 'semAuxiliar' | 'passosAux'>): boolean {
  return F.tipo === 'mono' && (!!F.semAuxiliar || (F.especial === 'ps' && !F.passosAux.length));
}

/**
 * Polo sombreado de polos salientes: sem ranhuras e sem passos anotados, é uma bobina em volta de cada polo. As
 * "ranhuras" do desenho são os vãos entre os polos (tantos quantos os polos) e o passo é 1:2. As outras fichas
 * voltam como vieram.
 */
export function comPolosSalientes(F: FichaEntrada): FichaEntrada {
  if (!calculaSemAuxiliar(F) || F.especial !== 'ps' || F.passosPrincipal.length || !(F.polos >= 2)) return F;
  if (F.ranhuras > 0 && F.ranhuras !== F.polos) return F;
  return { ...F, ranhuras: F.polos, passosPrincipal: [1] };
}

/**
 * Polos da baixa rotação de um Dahlander (múltiplo de 4; a alta tem a metade) ou null quando não dá. A ficha às
 * vezes traz os polos da baixa e às vezes os da alta: valem os dois quando anotados; senão, o passo diz qual é
 * (na baixa a bobina abre perto de um passo polar inteiro).
 */
export function polosDaBaixa(F: Pick<FichaEntrada, 'polos' | 'polos2' | 'ranhuras' | 'passosTri'>): number | null {
  const serve = (n: number): boolean => n >= 4 && n % 4 === 0 && n <= 16;
  if (F.polos2) {
    const m = Math.max(F.polos, F.polos2);
    if (m === 2 * Math.min(F.polos, F.polos2) && serve(m)) return m;
  }
  const c = [F.polos, 2 * F.polos].filter(serve);
  if (c.length < 2 || !F.passosTri.length) return c[0] ?? null;
  const medio = (Math.max(...F.passosTri) + Math.min(...F.passosTri)) / 2;
  return Math.abs(F.ranhuras / c[1] - medio) < Math.abs(F.ranhuras / c[0] - medio) ? c[1] : c[0];
}

/** Monta o Dahlander: camada única quando os passos ou o tipo pedem, senão camada dupla. */
function montarDahlander(F: FichaEntrada, Pb: number, av: (codigo: string, texto: string) => void): { l: Disposicao; y: number; kwAlta: number } | ErroCalculo {
  const Z = F.ranhuras;
  const Pa = Pb / 2;
  if ((Z / mdc(Z, Pa / 2)) % 3 !== 0 || (Z / mdc(Z, Pa)) % 3 !== 0) {
    return falha('tres_fases_impossivel', 'Com ' + Z + ' ranhuras não dá para montar as três fases com ' + Pb + ' e ' + Pa + ' polos. Confira ranhuras e polos.');
  }
  const us = F.passosTri;
  const so = (l: { bobinas: Bobina[] }): number[] => passosDoPrincipalFase0(l.bobinas, (c) => c.fase === 0);
  const qb = Z / (3 * Pb);
  const inteiro = Math.abs(qb - Math.round(qb)) < 1e-9;
  const medio = us.length ? (us[0] + us[us.length - 1]) / 2 : Z / Pb;
  const y = Math.max(1, Math.min(Math.floor((2 * Z) / Pb), Math.round(medio)));
  let t: 'dupla' | 'conc' | 'imbc' = 'dupla';
  if (inteiro) {
    if (F.camada === 'conc' || F.camada === 'polos') t = 'conc';
    else if (F.camada === 'imbc' || F.camada === 'imb') t = 'imbc';
    else if (F.camada === 'auto' && us.length > 1 && so(layoutDahlander(Z, Pb, 'conc', y)).join() === us.join()) t = 'conc';
  }
  const l = layoutDahlander(Z, Pb, t, y);
  const alta = bobinasNaAlta(l);
  const b1 = equilibrioFases(l.bobinas, Z, Pb / 2);
  const b2 = equilibrioFases(alta, Z, Pa / 2);
  if (l.grupos.length !== (3 * Pb) / 2 || l.grupos.some((g) => !g.bobinas.length) || Math.max(b1.desvio, b2.desvio) > 8 || Math.max(b1.dispersao, b2.dispersao) > 0.08) {
    return falha('fases_desiguais', 'Com ' + Z + ' ranhuras, ' + Pb + ' e ' + Pa + ' polos as três fases ficam desiguais nas duas velocidades. Confira a contagem de ranhuras e o número de polos.');
  }
  if (us.length && so(l).join() !== us.join()) {
    av(
      'passos_nao_batem',
      'Os passos da ficha (' + us.map(passoTexto).join(', ') + ') não batem com o Dahlander de ' + Pb + ' e ' + Pa + ' polos, que dá ' + so(l).map(passoTexto).join(', ') +
        '. Confira a anotação ou os polos.',
    );
  }
  return { l, y, kwAlta: fatorEnrolamento(alta, 0, Z, Pa / 2) };
}

/** Calcula o enrolamento a partir da ficha anotada. Nunca lança exceção. */
export function calcularFicha(ficha: FichaEntrada): ResultadoFicha | ErroCalculo {
  const dahlander = ficha.tipo === 'tri' && ehDahlander(ficha.especial);
  const baixa = dahlander ? polosDaBaixa(ficha) : null;
  if (dahlander && !baixa && ficha.polos >= 2) {
    return falha('dahlander_polos', 'O Dahlander tem duas rotações, uma o dobro da outra: 2 e 4, 4 e 8 ou 6 e 12 polos. Com ' + ficha.polos + ' polos não fecha. Confira os polos.');
  }
  const F = baixa ? { ...ficha, polos: baixa } : comPolosSalientes(ficha);
  const semAux = calculaSemAuxiliar(F);
  const mono = F.tipo === 'mono';
  const p2 = F.polos;
  const p = p2 / 2;
  const Z = F.ranhuras;
  const avisos: Aviso[] = [];
  const av = (codigo: string, texto: string): void => {
    avisos.push({ codigo, texto });
  };
  if (!(Z > 0 && F.tensao > 0)) return falha('faltam_dados_basicos', 'Preencha pelo menos ranhuras, polos e tensão.');
  // Guardas que o formulário do protótipo garantia pela interface:
  if (!(p2 >= 2) || p2 % 2 !== 0 || Math.floor(p2) !== p2 || Math.floor(Z) !== Z || !(F.frequencia > 0)) {
    return falha('faltam_dados_basicos', 'Preencha pelo menos ranhuras, polos e tensão.');
  }

  let lay: { bobinas: Bobina[]; grupos: { fase: number; sinal: 1 | -1; bobinas: number[] }[] };
  let tipo: TipoEnrolamento = 'mono';
  let a: number;
  let y = 0;
  let lig: Ligacao | null = null;
  let pontas = 6;
  let p9d = false;
  let N: number;
  let condRanhura: number;
  let nc = 0;
  let espirasLista: number[] | undefined;
  let nm = 0;
  let na = 0;
  let ts = 0;
  let desl = 0;
  let graus = 0;
  let imb = false;
  let kwAlta: number | undefined;

  if (mono) {
    const m = emparelhar(F.passosPrincipal, F.espirasPrincipal, 'principal');
    if ('ok' in m) return m;
    const au = semAux ? { lista: [] as ItemZip[] } : emparelhar(F.passosAux, F.espirasAux, 'auxiliar');
    if ('ok' in au) return au;
    const l = layoutMonoSpans(
      Z,
      p2,
      m.lista.map((c) => c.passo),
      au.lista.map((c) => c.passo),
      semAux && F.especial === 'ps',
      F.consequente,
    );
    if ('erro' in l) return l;
    l.grupos.forEach((g) =>
      g.bobinas.forEach((ci, j) => {
        const c = l.bobinas[ci];
        const t = (g.fase ? au : m).lista[j].espiras;
        c.espiras = t;
        c.peso = t;
      }),
    );
    lay = l;
    nm = l.nm;
    na = l.na;
    ts = l.ts;
    desl = l.deslocamento;
    graus = l.graus;
    imb = !!l.imbricadoPrincipal;
    a = F.bivolt && (semAux || F.partida !== 'rev') && F.saida !== 2 ? 2 : 1;
    const gruposDoPrincipal = l.grupos.filter((g) => g.fase === 0).length;
    if (F.consequente) {
      av(
        'polos_consequentes',
        `Os passos são maiores que um polo: desenhei com polos consequentes, ${gruposDoPrincipal} grupos para ${p2} polos, todos no mesmo sentido (fim de um com começo do outro). Confira no motor.`,
      );
      if (a > gruposDoPrincipal || gruposDoPrincipal % a) {
        a = 1;
        av('bivolt_nao_divide', `Com ${gruposDoPrincipal} grupos o principal não se divide em duas metades: desenhei numa tensão só. Se o motor for bivolt, cada grupo tem as duas metades enroladas juntas.`);
      }
    }
    N = (m.lista.reduce((x, c) => x + c.espiras, 0) * gruposDoPrincipal) / a;
    condRanhura = m.lista[0].espiras;
    if (F.especial === 'ps' && !semAux) {
      av('sombreado_com_auxiliar', 'Este motor está marcado como polo sombreado, mas a ficha tem bobina auxiliar, e o polo sombreado não tem. Desenhei com o auxiliar. Se a marca estiver errada, desligue “Polo sombreado” na ficha.');
    }
    if (semAux && F.especial !== 'ps') {
      av(
        'falta_auxiliar',
        `O desenho mostra só o principal: ${F.passosAux.length ? 'faltam as espiras do auxiliar' : 'faltam os passos e as espiras do auxiliar'} na ficha. Complete para ver o auxiliar e a partida.`,
      );
    }
    if (F.ranhuras === p2 && F.especial === 'ps' && semAux) {
      av('polos_salientes', 'Polos salientes: desenhei uma bobina em volta de cada polo. Os números são os vãos entre os polos. Se o estator tiver ranhuras, anote quantas são e os passos.');
    }
    if (!semAux && Math.abs(l.graus - 90) > 1) {
      av(
        'aux_fora_90',
        'Com esses passos o auxiliar fica a ' + nf(l.graus) + '° elétricos do principal, não a 90°. ' + (F.consequente ? 'É o mais perto que as ranhuras deixam.' : 'É normal quando o número de ranhuras por polo é ímpar e os passos são iguais.'),
      );
    }
  } else if (baixa) {
    if (Z % 3 !== 0) return falha('z_nao_div_3', 'O número de ranhuras de um trifásico tem que dividir por 3. Confira a contagem.');
    if (!(F.espirasTri > 0)) return falha('faltam_espiras_bobina', 'Informe as espiras por bobina.');
    const d = montarDahlander(F, baixa, av);
    if ('erro' in d) return d;
    if (!(ficha.polos2 && Math.max(ficha.polos, ficha.polos2) === baixa)) {
      av('dahlander_polos', 'Dahlander: desenhei com ' + baixa + ' polos na baixa rotação e ' + baixa / 2 + ' na alta. Se for outra combinação, corrija os polos no cadastro.');
    }
    const l = d.l;
    lay = l;
    tipo = l.tipo;
    y = d.y;
    kwAlta = d.kwAlta;
    nc = F.espirasTri;
    const porPasso = espirasPorPasso(F.passosTri, F.espirasTriLista);
    const passosDoDesenho = passosDoPrincipalFase0(l.bobinas, (c) => c.fase === 0);
    const variam = !!porPasso && passosDoDesenho.every((s) => porPasso.has(s));
    if (porPasso && !variam) av('espiras_sem_passo', 'As espiras de cada bobina não batem com os passos do desenho. Usei ' + nf(nc) + ' espiras em todas as bobinas.');
    l.bobinas.forEach((c) => {
      c.espiras = variam ? (porPasso.get(c.passo) ?? nc) : nc;
      if (variam) c.peso *= c.espiras;
    });
    if (variam) espirasLista = passosDoDesenho.map((s) => porPasso.get(s) ?? nc);
    // Seis cabos (três da baixa e três da alta) e um ramo só: o paralelo da alta é a dupla estrela.
    lig = F.especial === 'dc' ? 'D' : 'Y';
    a = 1;
    const fase0 = l.bobinas.filter((c) => c.fase === 0);
    N = fase0.reduce((s, c) => s + (c.espiras ?? nc), 0);
    const maior = Math.max(...fase0.map((c) => c.espiras ?? nc));
    condRanhura = tipo === 'dupla' ? 2 * maior : maior;
  } else {
    if (Z % 3 !== 0) return falha('z_nao_div_3', 'O número de ranhuras de um trifásico tem que dividir por 3. Confira a contagem.');
    const q = Z / (6 * p);
    const qi = Math.abs(q - Math.round(q)) < 1e-9;
    const qr = Math.round(q);
    const irr = (Z / mdc(Z, p)) % 3 !== 0 && Math.abs(Z / (2 * p) - Math.round(Z / (2 * p))) < 1e-9;
    if ((Z / mdc(Z, p)) % 3 !== 0 && !irr) {
      return falha('tres_fases_impossivel', 'Com ' + Z + ' ranhuras e ' + p2 + ' polos não dá para montar três fases iguais. Confira ranhuras e polos.');
    }
    if (!(F.espirasTri > 0)) return falha('faltam_espiras_bobina', 'Informe as espiras por bobina.');
    const us = F.passosTri;
    const tsl = Z / p2;
    const auto: TipoEnrolamento = qi ? (qr % 2 === 0 ? 'polos' : 'conc') : 'dupla';
    const so = (l: { bobinas: Bobina[] }): number[] => passosDoPrincipalFase0(l.bobinas, (c) => c.fase === 0);
    y = us.length ? us[0] : Math.max(1, Math.round((tsl * 5) / 6));
    if (y > Math.floor(tsl)) y = Math.max(1, Math.floor(tsl));
    let t: TipoEnrolamento | CamadaFicha = F.camada;
    if (t === 'auto') {
      t = auto;
      if (t !== 'dupla' && us.length === 1 && so(layoutTri(Z, p, t, y, irr)).join() !== us.join()) {
        t =
          qi && so(layoutTri(Z, p, 'imb', y, irr)).join() === us.join()
            ? 'imb'
            : qi && so(layoutTri(Z, p, 'imbc', y, irr)).join() === us.join()
              ? 'imbc'
              : 'dupla';
      } else if (t !== 'dupla' && us.length > 1 && so(layoutTri(Z, p, t, y, irr)).join() !== us.join()) {
        // Vários passos anotados: vale o tipo que dá exatamente esses passos.
        const outro = t === 'polos' ? 'conc' : 'polos';
        if (so(layoutTri(Z, p, outro, y, irr)).join() === us.join()) t = outro;
      }
    }
    // Por polos com q ímpar só quando a ficha traz esses passos ("8-10 + 8": grupos de duas e de uma bobina).
    const porPolosImpar = t === 'polos' && qi && qr % 2 === 1 && qr >= 3 && so(layoutTri(Z, p, 'polos', y, irr)).join() === us.join();
    if (t === 'polos' && !(qi && qr % 2 === 0) && !porPolosImpar) {
      av('camada_unica_polos', 'Camada única por polos não fecha com essa combinação. Usei outro tipo.');
      t = qi ? 'conc' : 'dupla';
    }
    if (t === 'conc' && !qi) {
      av('conc_fracionario', 'Com ranhuras por polo e fase fracionárias só dá camada dupla.');
      t = 'dupla';
    }
    const l = layoutTri(Z, p, t, y, irr);
    tipo = l.tipo || (t as TipoEnrolamento);
    lay = l;
    const cnt = [0, 1, 2].map((h) => l.bobinas.filter((c) => c.fase === h).length);
    if (cnt[0] !== cnt[1] || cnt[1] !== cnt[2]) return falha('fases_nao_fecham', 'A distribuição das fases não fecha por igual com essa combinação de ranhuras e polos.');
    if (us.length && tipo !== 'dupla' && so(l).join() !== us.join()) {
      av(
        'passos_nao_batem',
        'Os passos da ficha (' + us.map(passoTexto).join(', ') + ') não batem com esse tipo de enrolamento, que dá ' + so(l).map(passoTexto).join(', ') +
          '. Desenhei com os passos do tipo; confira a anotação ou troque o tipo de enrolamento.',
      );
    }
    if (irr) {
      const im = conferirIrregular(l, Z, p, p2);
      if ('erro' in im) return im.erro;
      av('irregular', im.aviso);
    }
    nc = F.espirasTri;
    // Cada bobina do grupo com as espiras do seu passo (o concêntrico às vezes tem menos espiras na bobina maior).
    const porPasso = espirasPorPasso(us, F.espirasTriLista);
    const variam = !!porPasso && so(l).every((s) => porPasso.has(s));
    if (porPasso && !variam) av('espiras_sem_passo', 'As espiras de cada bobina não batem com os passos do desenho. Usei ' + nf(nc) + ' espiras em todas as bobinas.');
    l.bobinas.forEach((c) => {
      c.espiras = variam ? (porPasso.get(c.passo) ?? nc) : nc;
      if (variam) c.peso *= c.espiras;
    });
    if (variam) espirasLista = so(l).map((s) => porPasso.get(s) ?? nc);
    const gp = l.grupos.filter((g) => g.fase === 0).length;
    pontas = F.pontas;
    if (pontas === 90) {
      pontas = 9;
      p9d = true;
    }
    lig = pontas === 12 || p9d ? 'D' : pontas === 9 ? 'Y' : F.ligacao;
    a = pontas > 6 ? 2 : F.ramos;
    if (gp % a !== 0) {
      av('ramos_nao_dividem', 'Com ' + gp + ' grupos por fase não dá para dividir em ' + a + ' ramos iguais. Desenhei com 1 ramo e 6 pontas.');
      a = 1;
      pontas = 6;
      p9d = false;
      lig = F.ligacao;
    } else if (a > 1 && !ramosEquilibrados(l, a, Z, p, F.distribuicao)) {
      av(
        'ramos_desequilibrados',
        'Com esse enrolamento, ' + a + ' ramos em paralelo ficariam com tensões diferentes e haveria corrente circulando entre eles. Desenhei com 1 ramo' +
          (pontas > 6 ? ' e 6 pontas' : '') + '; confira a anotação.',
      );
      a = 1;
      if (pontas > 6) pontas = 6;
      p9d = false;
      lig = F.ligacao;
    }
    const fase0 = l.bobinas.filter((c) => c.fase === 0);
    N = fase0.reduce((s, c) => s + (c.espiras ?? nc), 0) / a;
    const maior = Math.max(...fase0.map((c) => c.espiras ?? nc));
    condRanhura = tipo === 'dupla' ? 2 * maior : maior;
  }

  const kw = fatorEnrolamento(lay.bobinas, 0, Z, p);
  if (!(kw > 0.2) || (kwAlta !== undefined && !(kwAlta > 0.2))) return falha('kw_baixo', 'Não consegui fechar o enrolamento com esses passos. Confira ranhuras, polos e passos.');
  const Vf = mono ? F.tensao : lig === 'Y' ? F.tensao / Math.sqrt(3) : F.tensao;
  const phi = (Vf * (mono ? 0.9 : 0.96)) / (4.44 * F.frequencia * kw * N);
  const Bg = F.diametro > 0 && F.pacote > 0 ? (phi * p) / ((F.diametro / 1000) * (F.pacote / 1000)) : null;
  const fio = mono ? mk(F.awgPrincipal, F.fiosPrincipal) : mk(F.awgTri, F.fiosTri);
  if (!fio) {
    return falha('falta_bitola', 'Informe a bitola do fio (AWG, de ' + AWG_MIN + ' a ' + AWG_MAX + ') anotada na ficha.');
  }
  const fioAux = mono ? mk(F.awgAux, F.fiosAux) : undefined;

  const k3 = mono ? 1 : Math.sqrt(3);
  // O alumínio conduz 61 % do que o cobre conduz: com o mesmo fio, aguenta 61 % da corrente.
  const kAl = F.aluminio ? RESISTIVIDADE.cobre / RESISTIVIDADE.aluminio : 1;
  const paraLinha = (x: number): number => (mono ? x : lig === 'D' ? x * Math.sqrt(3) : x);
  const paraFase = (x: number): number => (mono ? x : lig === 'D' ? x / Math.sqrt(3) : x);
  // O polo sombreado aproveita pouco: uns 30 % da potência que puxa (o resto vira calor na espira de sombra).
  const rendimento = (k: number): { eta: number; pf: number } | null => (semAux && F.especial === 'ps' ? { eta: 0.3, pf: 0.6 } : k > 0 ? rendimentoFp(k, mono) : null);
  const estimar = (I: number): number => {
    let e = rendimento(0) ?? { eta: 0.75, pf: 0.75 };
    let k = 0;
    for (let i = 0; i < 3; i++) {
      k = (k3 * F.tensao * I * e.eta * e.pf) / 1000;
      e = rendimento(k) ?? e;
    }
    return k;
  };
  let IL: number;
  let kW: number;
  let base: 'placa' | 'potencia' | 'fio';
  if (F.corrente > 0) {
    IL = F.corrente;
    base = 'placa';
    kW = F.potenciaKW > 0 ? F.potenciaKW : estimar(IL);
  } else if (F.potenciaKW > 0) {
    kW = F.potenciaKW;
    const e = rendimento(kW) ?? { eta: 0.75, pf: 0.75 };
    IL = (kW * 1000) / (k3 * F.tensao * e.eta * e.pf);
    base = 'potencia';
  } else {
    IL = paraLinha(5.5 * kAl * fio.area * a);
    kW = estimar(IL);
    base = 'fio';
  }
  const If = paraFase(IL);
  const Ip = If / a;
  const J = Ip / fio.area;
  if (base !== 'fio' && J > 7.5 * kAl) {
    av(
      'densidade_alta',
      'Com essa corrente o fio anotado trabalha a ' +
        nf(J, 1) +
        ' A/mm², acima do usual (' +
        (F.aluminio ? '2,5 a 4,5 no alumínio' : '4 a 7') +
        '). Confira a bitola, o número de fios em mão e a potência.',
    );
  }
  if (Bg != null && (Bg > 1.0 || Bg < 0.35)) {
    av('inducao_fora', 'A indução no entreferro deu ' + nf(Bg, 2) + ' T, fora do usual (0,5 a 0,9 T). Confira espiras, ligação, diâmetro e pacote.');
  }
  let areaRanhura = 0;
  let ranhuraUtilR: ResultadoFicha['ranhuraUtil'] = undefined;
  let ocupacao: number | undefined;
  if (F.ranhuraFundo > 0 && F.ranhuraBoca > 0 && F.ranhuraAltura > 0) {
    const As = ((F.ranhuraFundo + F.ranhuraBoca) / 2) * F.ranhuraAltura;
    const Su = ranhuraUtil({ sb: F.ranhuraFundo, st: F.ranhuraBoca, sh: F.ranhuraAltura, tiso: 0 }, As);
    const sq = (w: Fio | null | undefined): number => (w ? w.fios * diametroIsolado(w.diametro) * diametroIsolado(w.diametro) : 0);
    let occ: number;
    const util = (Su as NonNullable<typeof Su>).util;
    if (mono) {
      const mT = new Array<number>(Z).fill(0);
      const aT = new Array<number>(Z).fill(0);
      lay.bobinas.forEach((c) => {
        const t = c.fase ? aT : mT;
        t[c.a % Z] += c.espiras as number;
        t[c.b % Z] += c.espiras as number;
      });
      let mx = 0;
      for (let s = 0; s < Z; s++) mx = Math.max(mx, mT[s] * sq(fio) + aT[s] * sq(fioAux));
      occ = mx / util;
    } else occ = (condRanhura * sq(fio)) / util;
    areaRanhura = As;
    ranhuraUtilR = Su;
    ocupacao = occ;
    if (occ > 0.8) {
      av('canal_nao_cabe', 'Com esse fio e essas espiras o canal fica ' + nf(occ * 100) + ' % ocupado: não cabe. Use fio mais fino (com mais fios em mão, para manter o cobre) ou confira as medidas do canal.');
    } else if (occ > 0.78) {
      av('canal_apertado', 'Canal apertado: ' + nf(occ * 100) + ' % ocupado. Entra com capricho e isolante fino; bem justo, o motor ventila pior e esquenta mais.');
    }
  }
  const video = /^https?:\/\/[^\s<>"']+$/i.test(F.vid || '') && (F.vid as string).length <= 300 ? (F.vid as string) : '';

  const R: ResultadoFicha = {
    ok: true,
    mono,
    tipo,
    ramos: a,
    Z,
    polos: p2,
    avisos,
    origem: 'ficha',
    kw,
    bobinas: lay.bobinas,
    grupos: lay.grupos,
    passoY: y,
    Vf,
    tensao: F.tensao,
    ligacao: lig,
    // Só faz diferença com mais de um ramo (ou as duas metades do bivolt e das 9/12 pontas).
    distribuicao: a > 1 && F.distribuicao === 'opostos' ? 'opostos' : 'vizinhos',
    frequencia: F.frequencia,
    bivolt: mono && a === 2,
    // O polo sombreado parte sozinho: sem capacitor, sem chave, sem auxiliar.
    ...(semAux && F.especial === 'ps' ? {} : { partida: F.partida }),
    ...(!mono && !baixa && F.partidaTri && F.partidaTri !== 'dir' ? { partidaTri: F.partidaTri } : {}),
    ...(F.especial ? { especial: F.especial } : {}),
    ...(F.especial === '2e' && F.polos2 ? { polos2: F.polos2 } : baixa ? { polos2: baixa / 2 } : {}),
    ...(kwAlta !== undefined ? { kwAlta } : {}),
    ...(F.aluminio ? { aluminio: true } : {}),
    pontas,
    p9d,
    rede: F.rede,
    saida: F.saida,
    N,
    condRanhura,
    Bg,
    fluxo: phi,
    Bt: null,
    By: null,
    areaRanhura,
    enchimento: null,
    nome: F.nome || '',
    obs: F.obs || '',
    espirasBobina: nc,
    ...(espirasLista ? { espirasLista } : {}),
    fio,
    IL,
    If,
    Ip,
    kW,
    base,
    J,
    video,
    capacitor: F.cap || '',
  };
  if (ranhuraUtilR) {
    R.ranhuraUtil = ranhuraUtilR;
    R.ocupacao = ocupacao;
  }
  if (mono) {
    R.fioAux = fioAux;
    R.principal = lay.grupos[0].bobinas.map((i) => lay.bobinas[i]);
    R.auxiliar = (lay.grupos.find((g) => g.fase === 1)?.bobinas ?? []).map((i) => lay.bobinas[i]);
    R.nm = nm;
    R.na = na;
    R.modoAux = 'ficha';
    R.imbricado = imb;
    R.iguais = false;
    R.ts = ts;
    R.deslocamento = desl;
    R.graus = graus;
    if (!semAux) R.kwAux = fatorEnrolamento(lay.bobinas, 1, Z, p);
  }
  return R;
}

/* ---------- conversão de tensão ---------- */

export interface EntradaConversao {
  /** Espiras (por bobina ou por fase, a razão é a mesma), diâmetro do cobre (mm) e fios em mão do enrolamento atual. */
  N1: number;
  d1: number;
  k1: number;
  V1: number;
  f1: number;
  a1: number;
  l1: Ligacao;
  V2: number;
  f2: number;
  a2: number;
  l2: Ligacao;
}

export interface ResultadoConversao {
  ok: true;
  /** Razão de espiras novas / atuais. */
  r: number;
  N2: number;
  A1: number;
  A2: number;
  fio: Fio;
  /** AWG mais próximo do fio atual. */
  awgAtual: number;
}

/** Troca a tensão de um enrolamento existente (HTML:1074-1079). */
export function calcularConversao(C: EntradaConversao): ResultadoConversao | ErroCalculo {
  if (!(C.N1 > 0 && C.d1 > 0 && C.V1 > 0 && C.V2 > 0 && C.f1 > 0 && C.f2 > 0 && C.a1 > 0 && C.a2 > 0 && C.k1 > 0)) {
    return falha('faltam_dados_conversao', 'Preencha espiras, diâmetro do fio e as duas tensões.');
  }
  const vf = (V: number, l: Ligacao): number => (l === 'Y' ? V / Math.sqrt(3) : V);
  const r = (vf(C.V2, C.l2) / vf(C.V1, C.l1)) * (C.f1 / C.f2) * (C.a2 / C.a1);
  const A1 = (C.k1 * Math.PI * C.d1 * C.d1) / 4;
  const A2 = A1 / r;
  return { ok: true, r, N2: C.N1 * r, A1, A2, fio: escolherFio(A2), awgAtual: awgMaisProximo(C.d1).awg };
}
