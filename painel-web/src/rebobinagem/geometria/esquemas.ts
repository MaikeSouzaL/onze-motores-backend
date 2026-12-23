/**
 * Esquemas elétricos dos fechamentos: o desenho das pontas e das ligações por dentro do motor.
 * Porte de `triDraw` (HTML:1333-1361), `intDraw` (HTML:1396-1417), `monoInt` (HTML:1456-1472),
 * `fechMonoOld` (HTML:1246-1274, só o desenho), o desenho do reversível e da rede do `fechMono6`
 * (HTML:1297-1306, 1428-1444) e dos dois desenhos de `fechTriOld` (HTML:1193-1207).
 */
import { EnrolamentoDesenho } from '../tipos';
import { conjuntoCapacitores, GrupoCapacitor } from '../capacitor';
import { etiquetaPonta, ligacaoGrupos, semAuxiliar, temEspiraDeSombra } from '../ligacao';
import { Desenho, Folha } from './primitivas';
import { tradutorDe } from './texto-gerador';

/** Uma forma de fechar as pontas do trifásico (`triConn`, HTML:1278-1296). */
export interface OpcaoFechamentoTri {
  /** "Triângulo paralelo", "Estrela série"... */
  titulo: string;
  /** Tensão de linha dessa ligação, V. */
  tensao: number;
  /** 1 = bobinas inteiras (6 pontas); 2 = fases em duas metades (9 ou 12 pontas). */
  metades: 1 | 2;
  /** Fechamento: triângulo ou estrela. */
  modo: 'D' | 'Y';
  /** Metades em paralelo (`P`) ou em série (`S`); só com duas metades. */
  arranjo?: 'P' | 'S';
  /** 9 pontas: os finais 10, 11 e 12 já vêm ligados por dentro. */
  finaisInternos?: boolean;
  /** 3 pontas: o fechamento já é feito por dentro. */
  fechadoPorDentro?: boolean;
  /** Cabos de cada ponta da rede, em texto ("1 e 6"). */
  r: string;
  s: string;
  t: string;
  /** O que unir e isolar ("4 com 7; 5 com 8..."); vazio se nada. */
  unir: string;
  /** Dahlander: a velocidade desta ligação e quantos polos ela dá. */
  velocidade?: 'baixa' | 'alta';
  polos?: number;
}

/** Lado da ligação da rede no fechamento do monofásico de 6 cabos. */
export interface RedeMono6 {
  /** `P` = paralelo (tensão baixa), `S` = série (tensão alta do bivolt). */
  arranjo: 'P' | 'S';
  /** Rede de duas fases (em vez de fase e neutro). */
  duasFases: boolean;
}

/** Esquema do fechamento das pontas com a rede R, S, T, para 9 ou 12 pontas e também 6 (`triDraw`). */
export function desenharFechamentoTri(o: OpcaoFechamentoTri): Desenho {
  const F = new Folha();
  const X = [84, 182, 280];
  const dois = o.metades === 2;
  const par = o.arranjo === 'P';
  const yT = 48;
  const yb = dois ? 256 : 236;
  const no = (x: number, y: number): void => F.no(x, y, 2.8);
  X.forEach((x, i) => {
    F.fio(`M${x} 22V${yT}`);
    F.texto(x, 15, 'RST'[i], 'nota');
    no(x, yT);
    if (!dois) {
      F.fio(`M${x} ${yT}V84M${x} 196V${yb}`);
      F.mola(x, 84, x, 196, 6, i);
      F.etiqueta(x, 66, i + 1);
      F.etiqueta(x, 214, i + 4);
    } else {
      F.fio(`M${x} ${yT}V76M${x} 124V138M${x} 162V176`);
      F.mola(x, 76, x, 124, 3, i);
      F.mola(x, 176, x, 224, 3, i);
      if (par) F.fio(`M${x} ${yT}H${x - 26}V162H${x}`);
      else F.fio(`M${x} 138V162`);
      F.fio(`M${x} 224V${par && o.modo === 'Y' ? yb + 18 : yb}`, !!o.finaisInternos && o.modo === 'Y');
      if (par) F.fio(`M${x} 138H${x + 26}V${yb}` + (o.modo === 'D' ? `H${x}` : ''));
      F.etiqueta(x, 62, i + 1);
      F.etiqueta(x, 138, i + 4);
      F.etiqueta(x, 162, i + 7);
      if (!o.finaisInternos) F.etiqueta(x, 238, i + 10);
    }
  });
  if (o.modo === 'Y') {
    if (!dois) {
      F.fio(`M${X[0]} ${yb}H${X[2]}`);
      X.forEach((x) => no(x, yb));
    } else if (par) {
      F.fio(`M${X[0] + 26} ${yb}H${X[2] + 26}`);
      X.forEach((x) => no(x + 26, yb));
      F.fio(`M${X[0]} ${yb + 18}H${X[2]}`, !!o.finaisInternos);
      X.forEach((x) => no(x, yb + 18));
    } else {
      F.fio(`M${X[0]} ${yb}H${X[2]}`, !!o.finaisInternos);
      X.forEach((x) => no(x, yb));
    }
    if (o.finaisInternos) F.texto(X[1], (par ? yb + 18 : yb) + 14, 'ponto estrela, por dentro do motor', 'legenda');
  } else {
    X.forEach((x, i) => {
      no(x, yb);
      if (i < 2) F.fio(`M${x} ${yb}H${x + 49}V34H${X[i + 1]}V${yT}`);
      else F.fio(`M${x} ${yb}V${yb + 16}H30V34H${X[0]}V${yT}`);
    });
  }
  return F.desenho(364, yb + 34, 'Esquema do fechamento: ' + o.titulo + '.');
}

/**
 * Ligações por dentro do motor: cada caixinha é um grupo de bobinas, com o número dele na fase;
 * a bolinha marca o começo do grupo. Com `o`, em 6 e 3 pontas, desenha também o fechamento (`intDraw`).
 */
export function desenharLigacaoInterna(R: EnrolamentoDesenho, o: OpcaoFechamentoTri | null): Desenho {
  const F = new Folha();
  const W = ligacaoGrupos(R);
  const X = [66, 182, 298];
  const nm = ['U', 'V', 'W'];
  const six = R.pontas === 6 || R.pontas === 3;
  if (!W[0] || !W[0][0]) return F.desenho(364, 40, 'Esquema elétrico da ligação interna: grupos em série e ramos em paralelo.');
  const a = W[0].length;
  const n = W[0][0].passos.length;
  const bw = six ? Math.min(24, 84 / Math.max(1, a - 1)) : 40;
  const bx = Math.max(5, Math.min(20, bw - 4));
  const bh = Math.max(9, Math.min(18, 190 / n - 4));
  const y0 = six ? 76 : 72;
  const y1 = y0 + n * (bh + 4) - 4;
  W.forEach((brs, ph) => {
    const xc = X[ph];
    const xs = brs.map((_, k) => xc + (k - (a - 1) / 2) * bw);
    brs.forEach((br, k) => {
      const x = xs[k];
      br.passos.forEach((st, j) => {
        const y = y0 + j * (bh + 4);
        F.retangulo(x - bx / 2, y, bx, bh, 'caixa-grupo', { fase: ph, grupo: st.grupo }, 2.5);
        if (bx >= 12 && bh >= 11) F.texto(x, y + bh / 2 + 3, st.num, 'numero-caixa');
        F.circulo(x, st.entra ? y : y + bh, 2.2, 'marca-ponta', { fase: ph });
        if (j < br.passos.length - 1) F.fio(`M${x} ${y + bh}v4`);
      });
      if (six) F.fio(`M${x} ${y0}V${y0 - 10}M${x} ${y1}V${y1 + 10}`);
      else {
        F.fio(`M${x} ${y0}V${y0 - 14}M${x} ${y1}V${y1 + 14}`);
        F.etiqueta(x, y0 - 22, br.inicio);
        F.etiqueta(x, y1 + 22, etiquetaPonta(br.fim));
      }
    });
    if (six) {
      F.fio(
        `M${xs[0]} ${y0 - 10}H${xs[a - 1]}M${xs[0]} ${y1 + 10}H${xs[a - 1]}M${xc} ${y0 - 10}V34M${xc} ${y1 + 10}V${y1 + 42}M${xc} 22V34`,
      );
      F.texto(xc, 15, 'RST'[ph], 'nota');
      F.no(xc, 34);
      F.etiqueta(xc, y0 - 28, brs[0].inicio);
      if (typeof brs[0].fim !== 'string') F.etiqueta(xc, y1 + 26, brs[0].fim);
    } else F.texto(xc, 15, 'Fase ' + nm[ph], 'nota');
  });
  if (six && o) {
    const yb = y1 + 42;
    if (o.modo === 'Y') {
      F.fio(`M${X[0]} ${yb}H${X[2]}`);
      X.forEach((x) => F.no(x, yb));
    } else {
      X.forEach((x, i) => {
        F.no(x, yb);
        if (i < 2) F.fio(`M${x} ${yb}H${x + 58}V34H${X[i + 1]}`);
        else F.fio(`M${x} ${yb}V${yb + 14}H8V34H${X[0]}`);
      });
    }
  }
  return F.desenho(364, y1 + (six ? 66 : 40), 'Esquema elétrico da ligação interna: grupos em série e ramos em paralelo.');
}

/** Grupos de cada circuito do monofásico, em série e em paralelo (`monoInt`). */
export function desenharInternoMono(R: EnrolamentoDesenho): Desenho {
  const F = new Folha(tradutorDe(R));
  const W = ligacaoGrupos(R);
  const cols: Array<{ t: string; br: typeof W[0]; ph: number }> = [];
  if (R.bivolt) {
    const hh = R.ramos / 2;
    cols.push({ t: 'Principal, 1ª metade', br: W[0].slice(0, hh), ph: 0 }, { t: 'Principal, 2ª metade', br: W[0].slice(hh), ph: 0 });
  } else cols.push({ t: 'Principal (trabalho)', br: W[0], ph: 0 });
  if (W[1].length) cols.push({ t: 'Auxiliar (partida)', br: W[1], ph: 1 });
  const cw = 364 / cols.length;
  const n = Math.max(...cols.map((c) => c.br[0].passos.length));
  const bh = Math.max(9, Math.min(18, 190 / n - 4));
  const y0 = 78;
  let ym = 0;
  cols.forEach((c, ci) => {
    const xc = cw * (ci + 0.5);
    const a = c.br.length;
    const bw = Math.min(26, (cw - 34) / Math.max(1, a - 1));
    const bx = Math.max(6, Math.min(20, bw - 4));
    const xs = c.br.map((_, k) => xc + (k - (a - 1) / 2) * bw);
    const y1 = y0 + c.br[0].passos.length * (bh + 4) - 4;
    ym = Math.max(ym, y1);
    c.br.forEach((br, k) => {
      const x = xs[k];
      br.passos.forEach((st, j) => {
        const y = y0 + j * (bh + 4);
        F.retangulo(x - bx / 2, y, bx, bh, 'caixa-grupo', { fase: c.ph, grupo: st.grupo }, 2.5);
        if (bx >= 12 && bh >= 11) F.texto(x, y + bh / 2 + 3, st.num, 'numero-caixa');
        F.circulo(x, st.entra ? y : y + bh, 2.2, 'marca-ponta', { fase: c.ph });
        if (j < br.passos.length - 1) F.fio(`M${x} ${y + bh}v4`);
      });
      F.fio(`M${x} ${y0}V${y0 - 10}M${x} ${y1}V${y1 + 10}`);
    });
    F.fio(`M${xs[0]} ${y0 - 10}H${xs[a - 1]}M${xs[0]} ${y1 + 10}H${xs[a - 1]}M${xc} ${y0 - 10}V${y0 - 24}M${xc} ${y1 + 10}V${y1 + 24}`);
    F.texto(xc, 15, c.t, 'legenda');
    F.etiqueta(xc, y0 - 30, c.br[0].inicio);
    F.etiqueta(xc, y1 + 30, etiquetaPonta(c.br[0].fim));
  });
  return F.desenho(364, ym + 46, F.frase('Grupos de cada circuito do motor monofásico, em série e em paralelo.'));
}

export interface OpcoesCircuitoMono {
  /** Sentido invertido: o 5 e o 6 trocam de lugar. */
  invertido?: boolean;
  /** Desenha também os fios da rede (`fechMono6`). */
  rede?: RedeMono6;
  /**
   * Cabos emendados por dentro do motor (4 e 2 cabos: 5 com 3 e 6 com 4, ou 5 com 1 e 6 com 2).
   * Saem tracejados, por fora das etiquetas, com a nota no pé. Sem isso os 6 bornes pareciam soltos.
   */
  emendas?: Array<[number, number]>;
}

function alturaCapacitores(c: GrupoCapacitor | null | undefined): number {
  const n = Math.max(1, c ? c.n : 1);
  return c && c.ligacao === 'P' && n > 1 ? (n - 1) * 24 : 0;
}

/** Fileira de capacitores entre x0 e x1 (`capG`). */
function desenharCapacitores(F: Folha, x0: number, x1: number, yy: number, c: GrupoCapacitor | null | undefined): void {
  const cap = (x: number, y: number): void => F.fio(`M${x} ${y - 9}V${y + 9}M${x + 7} ${y - 9}V${y + 9}`);
  const n = Math.max(1, c ? c.n : 1);
  if (c && c.ligacao === 'P' && n > 1) {
    const xm = (x0 + x1) / 2 - 3;
    F.fio(`M${x0} ${yy}H${xm}M${xm + 7} ${yy}H${x1}`);
    for (let k = 0; k < n; k++) {
      const yk = yy + k * 24;
      cap(xm, yk);
      if (k) F.fio(`M${xm - 12} ${yy}V${yk}H${xm}M${xm + 7} ${yk}H${xm + 19}V${yy}`);
    }
    return;
  }
  const gap = 20;
  const tot = n * 7 + (n - 1) * (gap - 7);
  const xs = (x0 + x1) / 2 - tot / 2;
  let xp = x0;
  for (let k = 0; k < n; k++) {
    const xc = xs + k * gap;
    F.fio(`M${xp} ${yy}H${xc}`);
    cap(xc, yy);
    xp = xc + 7;
  }
  F.fio(`M${xp} ${yy}H${x1}`);
}

/**
 * Circuito do monofásico com os cabos numerados, a chave centrífuga e os capacitores (`fechMonoOld`).
 * Com `rede`, acrescenta os fios da rede do fechamento de 6 cabos (`fechMono6`).
 */
export function desenharCircuitoMono(R: EnrolamentoDesenho, opcoes: OpcoesCircuitoMono = {}): Desenho {
  const F = new Folha(tradutorDe(R));
  const rows: Array<[number, number, string]> = R.bivolt
    ? [
        [1, 2, 'Principal, 1ª metade'],
        [3, 4, 'Principal, 2ª metade'],
      ]
    : [[1, 2, 'Principal (trabalho)']];
  const xL = 30;
  const xR = 334;
  const pt = R.partida;
  let y = 36;
  const inv = !!opcoes.invertido;
  const sw = (x: number, yy: number): void => {
    F.fio(`M${x} ${yy}H${x + 26}`);
    F.no(x, yy);
    F.no(x + 26, yy);
  };
  const st = (x: number, yy: number, t: string): void => F.texto(x, yy, t, 'legenda');
  const cap = (x: number, yy: number): void => F.fio(`M${x} ${yy - 9}V${yy + 9}M${x + 7} ${yy - 9}V${yy + 9}`);
  // Onde ficou a etiqueta de cada cabo, para as emendas internas.
  const pos = new Map<number, [number, number]>();
  rows.forEach((r) => {
    F.fio(`M${xL + 9} ${y}H96M264 ${y}H${xR - 9}`);
    F.mola(96, y, 264, y, 7, 0);
    F.etiqueta(xL, y, r[0]);
    F.etiqueta(xR, y, r[1]);
    pos.set(r[0], [xL, y]);
    pos.set(r[1], [xR, y]);
    F.texto(180, y - 16, r[2], 'nota');
    y += 50;
  });
  if (semAuxiliar(R)) return semCircuitoDePartida(F, R, y - 50, opcoes.rede);
  F.mola(200, y, 290, y, 5, 1);
  F.fio(`M290 ${y}H${xR - 9}`);
  F.etiqueta(xL, y, inv ? 6 : 5);
  F.etiqueta(xR, y, inv ? 5 : 6);
  pos.set(inv ? 6 : 5, [xL, y]);
  pos.set(inv ? 5 : 6, [xR, y]);
  F.texto(245, y - 16, 'Auxiliar (partida)', 'nota');
  const CS = conjuntoCapacitores(R);
  const run = CS ? CS.permanente : null;
  const start = CS ? CS.partida : null;
  const vl = (x: number, yy: number, g: GrupoCapacitor | null | undefined, nome: string): void =>
    st(x, yy, nome + (g && g.rotulo ? ': ' + (g.n > 1 ? g.n + ' × ' : '') + g.rotulo : ''));
  const vb = (x: number, yy: number, g: GrupoCapacitor | null | undefined): void => {
    if (g && g.rotulo) st(x, yy, (g.n > 1 ? g.n + ' × ' : '') + g.rotulo + (g.n > 1 ? (g.ligacao === 'S' ? ', em série' : ', em paralelo') : ''));
  };
  let dh = 0;
  if (pt === 'fd') {
    F.fio(`M${xL + 9} ${y}H90M116 ${y}H200`);
    sw(90, y);
    st(103, y - 9, 'Chave centrífuga');
  } else if (pt === 'psc') {
    dh = alturaCapacitores(run);
    desenharCapacitores(F, xL + 9, 200, y, run);
    st(118, y - 14, 'Capacitor permanente');
    vb(118, y + 20 + dh, run);
    dh += 6;
  } else if (pt === 'c2') {
    F.fio(`M${xL + 9} ${y}H124M131 ${y}H200M56 ${y}V${y + 30}H70M96 ${y + 30}H124M131 ${y + 30}H166V${y}`);
    cap(124, y);
    cap(124, y + 30);
    sw(70, y + 30);
    F.no(56, y);
    F.no(166, y);
    vl(112, y - 14, run, run && run.rotulo ? 'Permanente' : 'Cap. permanente');
    st(83, y + 22, 'Chave centrífuga');
    vl(128, y + 50, start, start && start.rotulo ? 'Partida' : 'Cap. de partida');
  } else {
    dh = alturaCapacitores(start);
    F.fio(`M${xL + 9} ${y}H64`);
    sw(64, y);
    desenharCapacitores(F, 92, 200, y, start);
    st(80, y - 9, 'Chave centrífuga');
    st(146, y - 14, 'Capacitor');
    vb(146, y + 20 + dh, start);
    dh += 6;
  }
  let altura = y + (pt === 'c2' ? 58 : 26) + dh;
  const emendas = (opcoes.emendas ?? []).filter(([a, b]) => {
    const pa = pos.get(a);
    const pb = pos.get(b);
    return !!pa && !!pb && pa[0] === pb[0];
  });
  emendas.forEach(([a, b]) => {
    const [x, ya] = pos.get(a)!;
    const yb = pos.get(b)![1];
    const lado = x === xL ? -1 : 1;
    const xb = x + lado * 9;
    F.fio(`M${xb} ${ya}H${x + lado * 16}V${yb}H${xb}`, true);
  });
  if (emendas.length) {
    F.texto(xL - 16, altura + 4, `Tracejado: ${emendas.map(([a, b]) => `${a} com ${b}`).join(' e ')}, emendados dentro do motor`, 'legenda', undefined, 'inicio');
    altura += 16;
  }
  if (opcoes.rede) {
    const { arranjo: k, duasFases: ff } = opcoes.rede;
    const biv = R.bivolt;
    const y1 = 36;
    const y2 = 86;
    const ya = 36 + 50 * (biv ? 2 : 1);
    const xl = 21;
    const xr = 343;
    const RL = 7;
    const RR = 357;
    if (k === 'P') {
      F.fio(`M${RL} ${y1}V${ya}M${RL} ${y1}H${xl}M${RL} ${ya}H${xl}` + (biv ? `M${RL} ${y2}H${xl}` : ''));
      F.fio(`M${RR} ${y1}V${ya}M${RR} ${y1}H${xr}M${RR} ${ya}H${xr}` + (biv ? `M${RR} ${y2}H${xr}` : ''));
      if (biv) {
        F.no(RL, y2);
        F.no(RR, y2);
      }
    } else {
      F.fio(`M2 ${y1}H${xl}`);
      F.fio(`M${xr} ${y1}H${RR}V${y1 + 21}H${RL}V${ya}H${xl}M${RL} ${y2}H${xl}`);
      F.no(RL, y2);
      F.fio(`M${RR} ${y2}V${ya}M${RR} ${y2}H${xr}M${RR} ${ya}H${xr}`);
    }
    const n1 = k === 'S' ? 'Rede' : ff ? 'Fase 1' : 'Fase';
    const n2 = k === 'S' ? 'Rede' : ff ? 'Fase 2' : 'Neutro';
    F.texto(2, y1 - 13, n1, 'legenda', undefined, 'inicio');
    F.texto(362, ya + 19, n2, 'legenda', undefined, 'fim');
  }
  return F.desenho(364, altura, F.frase('Circuitos do motor monofásico e seus cabos numerados, com chave e capacitores.'));
}

/**
 * O resto do circuito quando não há bobina auxiliar: a rede só no principal e, no polo sombreado, os anéis de cobre em
 * curto (um por polo). `yFim` é a linha da última metade do principal.
 */
function semCircuitoDePartida(F: Folha, R: EnrolamentoDesenho, yFim: number, rede?: RedeMono6): Desenho {
  const y1 = 36;
  const [xl, xr, RL, RR] = [21, 343, 7, 357];
  if (rede) {
    if (rede.arranjo === 'P') {
      F.fio(`M2 ${y1}H${xl}M${xr} ${y1}H362`);
      if (yFim > y1) {
        F.fio(`M${RL} ${y1}V${yFim}H${xl}M${RR} ${y1}V${yFim}H${xr}`);
        F.no(RL, y1);
        F.no(RR, y1);
      }
    } else F.fio(`M2 ${y1}H${xl}M${xr} ${y1}H${RR}V${y1 + 21}H${RL}V${yFim}H${xl}M${xr} ${yFim}H362`);
    const serie = rede.arranjo === 'S';
    F.texto(2, y1 - 13, serie ? 'Rede' : rede.duasFases ? 'Fase 1' : 'Fase', 'legenda', undefined, 'inicio');
    F.texto(362, serie ? yFim + 19 : y1 - 13, serie ? 'Rede' : rede.duasFases ? 'Fase 2' : 'Neutro', 'legenda', undefined, 'fim');
  }
  let y = yFim + 36;
  if (temEspiraDeSombra(R)) {
    const n = Math.min(12, R.polos);
    const passo = 25;
    for (let k = 0; k < n; k++) F.retangulo(180 + (k - (n - 1) / 2) * passo - 8.5, y - 7, 17, 14, 'espira-sombra', { fase: 1 }, 5);
    F.texto(180, y + 24, 'Espira de sombra: um anel de cobre em curto em cada polo, sem cabo nenhum', 'legenda');
    y += 36;
  } else {
    F.texto(180, y, 'O auxiliar (cabos 5 e 6) não está na ficha', 'legenda');
    y += 14;
  }
  return F.desenho(364, y, F.frase('Circuito do motor monofásico com os cabos numerados, sem bobina auxiliar.'));
}

/** Motor reversível de 3 fios: dois enrolamentos iguais com um ponto comum e o capacitor permanente entre as pontas. */
export function desenharCircuitoReversivel(R: EnrolamentoDesenho): Desenho {
  const F = new Folha(tradutorDe(R));
  F.fio('M39 75H60M60 40V110M60 40H96M264 40H325M60 110H96M264 110H325M300 40V68M300 76V110M290 68H310M290 76H310');
  F.mola(96, 40, 264, 40, 7, 0);
  F.mola(96, 110, 264, 110, 7, 1);
  F.no(60, 75);
  F.no(300, 40);
  F.no(300, 110);
  F.etiqueta(30, 75, 'C');
  F.etiqueta(334, 40, 'A');
  F.etiqueta(334, 110, 'F');
  F.texto(180, 24, 'Enrolamento 1', 'nota');
  F.texto(180, 94, 'Enrolamento 2', 'nota');
  const CS = conjuntoCapacitores(R);
  const run = CS ? CS.permanente : null;
  F.texto(262, 76, run && run.rotulo ? 'Capacitor ' + run.rotulo : 'Capacitor', 'legenda');
  return F.desenho(
    364,
    150,
    F.frase('Motor reversível de 3 fios: dois enrolamentos iguais com um ponto comum e capacitor permanente entre as outras duas pontas.'),
  );
}

/** Um dos dois desenhos do `fechTriOld`: triângulo ou estrela fechados fora do motor, com as pontas 1 a 6. */
export function desenharFechamentoTriSimples(modo: 'D' | 'Y'): Desenho {
  const F = new Folha();
  const A: [number, number] = [125, 34];
  const B: [number, number] = [214, 172];
  const Cc: [number, number] = [36, 172];
  const N: [number, number] = [125, 118];
  const seg = (a: [number, number], b: [number, number], ph: number, n1: number, n2: number, te: number, c2: number): void => {
    const L = (t: number): [number, number] => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const p1 = L(0.3);
    const p2 = L(c2);
    const t1 = L(0.16);
    const t2 = L(te);
    F.caminho(
      [
        { c: 'M', x: a[0], y: a[1] },
        { c: 'L', x: p1[0], y: p1[1] },
        { c: 'M', x: p2[0], y: p2[1] },
        { c: 'L', x: b[0], y: b[1] },
      ],
      'bobina',
      { fase: ph },
    );
    F.mola(p1[0], p1[1], p2[0], p2[1], 5, ph);
    F.etiqueta(t1[0], t1[1], n1);
    F.etiqueta(t2[0], t2[1], n2);
  };
  if (modo === 'D') {
    seg(A, B, 0, 1, 4, 0.84, 0.7);
    seg(B, Cc, 1, 2, 5, 0.84, 0.7);
    seg(Cc, A, 2, 3, 6, 0.84, 0.7);
  } else {
    seg(A, N, 0, 1, 4, 0.73, 0.62);
    seg(B, N, 1, 2, 5, 0.73, 0.62);
    seg(Cc, N, 2, 3, 6, 0.73, 0.62);
  }
  F.texto(125, 22, 'R', 'nota');
  F.texto(234, 180, 'S', 'nota');
  F.texto(16, 180, 'T', 'nota');
  return F.desenho(250, 196, modo === 'D' ? 'Fechamento em triângulo' : 'Fechamento em estrela');
}
