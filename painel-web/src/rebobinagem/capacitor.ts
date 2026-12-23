/**
 * Capacitores do monofásico: o que está escrito na placa/ficha.
 * Porte de HTML:1208-1244 do protótipo.
 */
import { semAuxiliar } from './ligacao';
import { EnrolamentoDesenho } from './tipos';
import { nf } from './util';

export interface ItemCapacitor {
  /** Quantidade de capacitores iguais (1 a 4). */
  n: number;
  uf: number;
  /** Segundo valor de uma faixa ("60-72 µF"); 0 se não houver. */
  uf2: number;
  /** Tensão de isolação, V; 0 se não houver. */
  v: number;
}

export interface CapacitorLido {
  itens: ItemCapacitor[];
  /** Total de capacitores. */
  n: number;
  /** 'P' paralelo, 'S' série, '' sem ligação a informar. */
  ligacao: '' | 'P' | 'S';
  /** Dois valores bem diferentes: partida + permanente. */
  dois: boolean;
}

/** Lê "250 µF 110V", "2x(100uF) em série", "60 + 20 uF"... Devolve null se nada for reconhecido. */
export function lerCapacitor(t: unknown, V: number): CapacitorLido | null {
  const txt = String(t || '').trim();
  if (!txt) return null;
  const itens: ItemCapacitor[] = [];
  txt.split(/\+|\s+e\s+/).forEach((x) => {
    const mu = x.match(/(\d+(?:[.,]\d+)?)(?:\s*(?:-|–|a)\s*(\d+(?:[.,]\d+)?))?\s*\(?\s*(?:µ|μ|u|m)\s*f/i);
    if (!mu) return;
    const nn = x.match(/(\d)\s*[x×X]\s*\(?\s*\d/);
    const mv = x.slice((mu.index || 0) + mu[0].length).match(/(\d{2,3})\s*v/i);
    itens.push({
      n: nn ? Math.max(1, Math.min(4, +nn[1])) : 1,
      uf: +mu[1].replace(',', '.'),
      uf2: mu[2] ? +mu[2].replace(',', '.') : 0,
      v: mv ? +mv[1] : 0,
    });
  });
  if (!itens.length) return null;
  const n = itens.reduce((a, x) => a + x.n, 0);
  const ufs = itens.map((x) => x.uf);
  const dois = itens.length > 1 && Math.max(...ufs) > 2 * Math.min(...ufs);
  let ligacao: '' | 'P' | 'S' = '';
  if (itens.length === 1 && itens[0].n > 1) {
    ligacao = /paral/i.test(txt) ? 'P' : /s[ée]rie/i.test(txt) ? 'S' : itens[0].v > 0 && V > 0 && itens[0].v * 1.5 < V ? 'S' : 'P';
  }
  return { itens, n, ligacao, dois };
}

/** "60-72 µF 250 V" (HTML:1219). */
export function textoCapacitor(x: ItemCapacitor): string {
  return nf(x.uf, x.uf % 1 ? 1 : 0) + (x.uf2 ? '-' + nf(x.uf2, x.uf2 % 1 ? 1 : 0) : '') + ' µF' + (x.v ? ' ' + x.v + ' V' : '');
}

export interface GrupoCapacitor {
  n: number;
  ligacao: '' | 'P' | 'S';
  rotulo: string;
}

export interface ConjuntoCapacitores {
  partida: GrupoCapacitor | null;
  permanente: GrupoCapacitor | null;
  /** Um item por lata a desenhar: 'p' partida, 'r' permanente. */
  latas: Array<{ k: 'p' | 'r' }>;
  lido: CapacitorLido | null;
}

type EntradaCap = Pick<EnrolamentoDesenho, 'mono' | 'partida' | 'tensao' | 'capacitor' | 'maquina'> & Partial<Pick<EnrolamentoDesenho, 'grupos'>>;

/** Sem bobina auxiliar no desenho não há capacitor nem chave de partida para mostrar. */
const semPartida = (R: EntradaCap): boolean => !!R.grupos && semAuxiliar({ mono: R.mono, grupos: R.grupos });

/** O que o desenho mostra: capacitores de partida e permanentes (HTML:1221-1230). */
export function conjuntoCapacitores(R: EntradaCap | null | undefined): ConjuntoCapacitores | null {
  if (!R || !R.mono || R.maquina === 'ger' || R.partida === 'fd' || semPartida(R)) return null;
  const P = lerCapacitor(R.capacitor, R.tensao);
  const pt = R.partida;
  const grp = (x: ItemCapacitor | null, lig: '' | 'P' | 'S'): GrupoCapacitor => ({
    n: x ? x.n : 1,
    ligacao: x && x.n > 1 ? lig || 'P' : '',
    rotulo: x ? textoCapacitor(x) : '',
  });
  let partida: GrupoCapacitor | null = null;
  let permanente: GrupoCapacitor | null = null;
  if (pt === 'c2') {
    const it = P ? P.itens.slice().sort((a, b) => b.uf - a.uf) : [];
    partida = grp(it[0] || null, '');
    permanente = grp(it.length > 1 ? it[1] : null, '');
  } else if (pt === 'psc' || pt === 'rev') {
    permanente = grp(P && P.itens.length === 1 ? P.itens[0] : null, P ? P.ligacao : '');
  } else {
    partida = grp(P && P.itens.length === 1 ? P.itens[0] : null, P ? P.ligacao : '');
  }
  const latas: Array<{ k: 'p' | 'r' }> = [];
  if (partida) for (let k = 0; k < partida.n; k++) latas.push({ k: 'p' });
  if (permanente) for (let k = 0; k < permanente.n; k++) latas.push({ k: 'r' });
  return { partida, permanente, latas, lido: P };
}

/**
 * Frase explicativa sobre capacitor e chave centrífuga (HTML:1231-1244), em texto puro.
 * `revisada`: o protótipo pede "Informe o valor do capacitor" sempre que o valor não encaixa no tipo
 * de partida, mesmo com a ficha já trazendo os capacitores. A versão revisada (a que o app mostra) só
 * pede o valor quando não há nenhum e, quando há, diz que é o tipo de partida que não bate. Sem a
 * opção a frase continua igual à do protótipo (teste de ouro em geometria.test.ts).
 */
export function fraseCapacitor(R: EntradaCap | null | undefined, revisada = false): string {
  if (!R || !R.mono || R.maquina === 'ger' || semPartida(R)) return '';
  const c = conjuntoCapacitores(R);
  const pt = R.partida;
  const fm = (v: number): string => nf(v, v % 1 ? 1 : 0);
  const eq = (g: GrupoCapacitor | null, nome: string): string => {
    if (!g) return '';
    const x = c && c.lido && c.lido.itens.find((y) => textoCapacitor(y) === g.rotulo);
    let t = nome + (g.rotulo ? ': ' + (g.n > 1 ? g.n + ' × ' : '') + g.rotulo : '');
    if (g.n > 1 && x) {
      t +=
        g.ligacao === 'S'
          ? ', ligados em série (somados: ' + fm(x.uf / g.n) + (x.uf2 ? '-' + fm(x.uf2 / g.n) : '') + ' µF' + (x.v ? ' em ' + x.v * g.n + ' V' : '') + ')'
          : ', ligados em paralelo (somados: ' + fm(x.uf * g.n) + (x.uf2 ? '-' + fm(x.uf2 * g.n) : '') + ' µF)';
    }
    return t + '.';
  };
  const t = c ? [eq(c.partida, 'Capacitor de partida'), eq(c.permanente, 'Capacitor permanente')].filter(Boolean).join(' ') : '';
  const chaves: Record<string, string> = {
    cp: 'A chave centrífuga abre quando o motor chega a uns 70 a 80 % da rotação e tira do circuito o capacitor de partida e o auxiliar.',
    c2: 'A chave centrífuga abre quando o motor chega a uns 70 a 80 % da rotação e tira só o capacitor de partida; o permanente e o auxiliar continuam ligados.',
    fd: 'A chave centrífuga abre quando o motor chega a uns 70 a 80 % da rotação e tira o auxiliar do circuito.',
    psc: 'Não tem chave centrífuga: o capacitor e o auxiliar ficam ligados o tempo todo.',
  };
  const sw = (pt && chaves[pt]) || '';
  const sw2 =
    pt === 'cp' || pt === 'c2' || pt === 'fd'
      ? ' Ela fica dentro do motor, no centro: os contrapesos giram no eixo do rotor e o contato fixo fica preso na tampa. Se a chave não abrir, o auxiliar' +
        (pt === 'fd' ? ' esquenta e queima' : ' e o capacitor esquentam e queimam') +
        '; se não fechar com o motor parado, ele não parte.'
      : '';
  if (!t && !sw) return '';
  const falta = c && ((c.partida && !c.partida.rotulo) || (c.permanente && !c.permanente.rotulo));
  let aviso = '';
  if (falta && c) {
    const itens = c.lido && revisada ? c.lido.itens : [];
    if (!itens.length) aviso = ' Informe o valor do capacitor no campo “Capacitor” para ele aparecer no desenho.';
    else if (itens.length === 1) aviso = ' A ficha traz um capacitor só (' + textoCapacitor(itens[0]) + ') e este tipo de partida usa dois: informe o outro no campo “Capacitor”.';
    else aviso = ' A ficha traz ' + itens.length + ' capacitores (' + itens.map(textoCapacitor).join(' e ') + '), que não batem com este tipo de partida: confira o tipo de partida no cadastro.';
  }
  return (t ? t + ' ' : '') + sw + sw2 + aviso;
}
