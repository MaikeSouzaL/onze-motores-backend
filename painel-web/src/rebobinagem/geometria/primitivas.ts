/**
 * Primitivas geométricas dos desenhos 2D da rebobinagem.
 *
 * Os desenhos do protótipo HTML saem como strings SVG com classes de CSS. Aqui eles saem como
 * dados puros: listas de primitivas (linha, caminho, círculo, retângulo, polígono, texto) em
 * coordenadas do desenho (eixo y para baixo), cada uma com um papel semântico (`estilo`) e, quando
 * há, os ids que o protótipo guardava em `data-g`/`data-ph`/`data-s`/`data-j`, para realce interativo.
 *
 * Nada aqui sabe de cor, fonte, tamanho de letra ou espessura de traço: quem desenha (SVG, canvas,
 * React Native Skia...) decide isso a partir do `estilo` e da `fase`.
 */

/**
 * Papel de cada primitiva no desenho. A cor do cobre vem de `fase` (ver {@link IdsGeo.fase}).
 *
 * Estator (planificado e circular):
 * - `ranhura`: círculo de uma ranhura (circular); `ranhura-linha`: traço da ranhura (planificado);
 *   `numero-ranhura`: o número dela.
 * - `bobina`: o contorno de uma bobina (cobre, na cor da fase); `lado-bobina`: lado dela dentro da ranhura (planificado).
 * - `seta`: sentido da corrente na bobina; `rotulo-grupo`: "U1", "P2"...
 * - `ordem-bobina` ("1ª", "2ª") e `elo-bobina` (tracejado entre bobinas do mesmo grupo): só aparecem com o grupo em foco.
 * - `ponte`: ligação entre grupos e traço do cabo de saída; `marca-ponta`: bolinha do começo (cheia) ou fim (`vazado`) do grupo;
 *   `letra-ponta`: o "E"/"S" ao lado dela (só com o grupo em foco).
 * - `etiqueta` + `etiqueta-texto`: caixinha do número do cabo.
 * - `espira-sombra`: o anel de cobre em curto de cada polo do motor de polo sombreado (também no esquema).
 *
 * Esquemas elétricos e placa:
 * - `fio`, `fio-tracejado` (por dentro do motor), `no` (ponto de junção), `nota` (título/letra do esquema),
 *   `legenda` (texto pequeno), `caixa-grupo` + `numero-caixa` (caixinha de um grupo de bobinas),
 *   `borne` + `numero-borne` (círculo do cabo na placa), `barra-placa` (barra que une bornes).
 */
export type EstiloGeo =
  | 'ranhura'
  | 'ranhura-linha'
  | 'numero-ranhura'
  | 'bobina'
  | 'lado-bobina'
  | 'seta'
  | 'rotulo-grupo'
  | 'ordem-bobina'
  | 'elo-bobina'
  | 'ponte'
  | 'marca-ponta'
  | 'letra-ponta'
  | 'etiqueta'
  | 'etiqueta-texto'
  | 'espira-sombra'
  | 'fio'
  | 'fio-tracejado'
  | 'no'
  | 'nota'
  | 'legenda'
  | 'caixa-grupo'
  | 'numero-caixa'
  | 'borne'
  | 'numero-borne'
  | 'barra-placa';

/**
 * Ids para realce interativo (tudo opcional, índices a partir de 0).
 * - `fase`: no trifásico 0=U, 1=V, 2=W; no monofásico 0=principal, 1=auxiliar. Define a cor do cobre.
 * - `grupo`: índice em `R.grupos`; `bobina`: índice em `R.bobinas`; `ranhura`: ranhura (0 a Z-1);
 * - `ponte`: par de grupos [de, para] ligados por uma ponte.
 */
export interface IdsGeo {
  fase?: number;
  grupo?: number;
  bobina?: number;
  ranhura?: number;
  ponte?: [number, number];
}

/** Comando de caminho em coordenadas absolutas. `A` é o arco elíptico do SVG (`grande` = large-arc, `varrer` = sweep). */
export type ComandoCaminho =
  | { c: 'M'; x: number; y: number }
  | { c: 'L'; x: number; y: number }
  | { c: 'A'; rx: number; ry: number; rot: number; grande: 0 | 1; varrer: 0 | 1; x: number; y: number }
  | { c: 'Q'; cx: number; cy: number; x: number; y: number }
  | { c: 'C'; cx1: number; cy1: number; cx2: number; cy2: number; x: number; y: number }
  | { c: 'Z' };

interface Comum extends IdsGeo {
  estilo: EstiloGeo;
}

export interface Linha extends Comum {
  tipo: 'linha';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface Caminho extends Comum {
  tipo: 'caminho';
  comandos: ComandoCaminho[];
}

export interface Circulo extends Comum {
  tipo: 'circulo';
  cx: number;
  cy: number;
  r: number;
  /** Só contorno (bolinha do fim do grupo). */
  vazado?: boolean;
}

export interface Retangulo extends Comum {
  tipo: 'retangulo';
  x: number;
  y: number;
  largura: number;
  altura: number;
  /** Raio dos cantos. */
  raio?: number;
}

export interface Poligono extends Comum {
  tipo: 'poligono';
  pontos: Array<[number, number]>;
}

export type AncoraTexto = 'inicio' | 'meio' | 'fim';

export interface Texto extends Comum {
  tipo: 'texto';
  x: number;
  y: number;
  texto: string;
  /** Alinhamento horizontal em relação a `x` (o padrão do protótipo é `meio`). */
  ancora: AncoraTexto;
}

export type Primitiva = Linha | Caminho | Circulo | Retangulo | Poligono | Texto;

/** Um desenho pronto: o retângulo `0 0 largura altura` e as primitivas, na ordem de pintura. */
export interface Desenho {
  largura: number;
  altura: number;
  primitivas: Primitiva[];
  /** Texto alternativo (o `aria-label` do protótipo). */
  descricao: string;
}

/**
 * Lê o mini-formato de traços do protótipo (`M x y`, `L`, `H`, `V`, `h`, `v`, `Z`) e devolve comandos
 * estruturados. Uso interno para portar os fios dos esquemas sem errar coordenada.
 */
export function tracado(d: string): ComandoCaminho[] {
  const out: ComandoCaminho[] = [];
  const re = /([MLHVmlhvZz])([^MLHVmlhvZz]*)/g;
  let cx = 0;
  let cy = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(d))) {
    const cmd = m[1];
    const n = (m[2].match(/-?\d+(?:\.\d+)?(?:e[-+]?\d+)?/gi) || []).map(Number);
    if (cmd === 'Z' || cmd === 'z') {
      out.push({ c: 'Z' });
    } else if (cmd === 'M' || cmd === 'L') {
      for (let i = 0; i + 1 < n.length; i += 2) {
        cx = n[i];
        cy = n[i + 1];
        out.push({ c: i === 0 && cmd === 'M' ? 'M' : 'L', x: cx, y: cy });
      }
    } else if (cmd === 'H') {
      n.forEach((v) => {
        cx = v;
        out.push({ c: 'L', x: cx, y: cy });
      });
    } else if (cmd === 'V') {
      n.forEach((v) => {
        cy = v;
        out.push({ c: 'L', x: cx, y: cy });
      });
    } else if (cmd === 'h') {
      n.forEach((v) => {
        cx += v;
        out.push({ c: 'L', x: cx, y: cy });
      });
    } else if (cmd === 'v') {
      n.forEach((v) => {
        cy += v;
        out.push({ c: 'L', x: cx, y: cy });
      });
    }
  }
  return out;
}

/** Monta um desenho aos poucos. */
export class Folha {
  readonly primitivas: Primitiva[] = [];

  constructor(private readonly traduz: (t: string) => string = (t) => t) {}

  linha(x1: number, y1: number, x2: number, y2: number, estilo: EstiloGeo, ids?: IdsGeo): void {
    this.primitivas.push({ tipo: 'linha', estilo, x1, y1, x2, y2, ...ids });
  }

  caminho(comandos: ComandoCaminho[], estilo: EstiloGeo, ids?: IdsGeo): void {
    this.primitivas.push({ tipo: 'caminho', estilo, comandos, ...ids });
  }

  /** Fio ou traço escrito no mini-formato de {@link tracado}. */
  fio(d: string, tracejado = false): void {
    this.caminho(tracado(d), tracejado ? 'fio-tracejado' : 'fio');
  }

  circulo(cx: number, cy: number, r: number, estilo: EstiloGeo, ids?: IdsGeo, vazado?: boolean): void {
    const p: Circulo = { tipo: 'circulo', estilo, cx, cy, r, ...ids };
    if (vazado) p.vazado = true;
    this.primitivas.push(p);
  }

  retangulo(x: number, y: number, largura: number, altura: number, estilo: EstiloGeo, ids?: IdsGeo, raio?: number): void {
    const p: Retangulo = { tipo: 'retangulo', estilo, x, y, largura, altura, ...ids };
    if (raio !== undefined) p.raio = raio;
    this.primitivas.push(p);
  }

  poligono(pontos: Array<[number, number]>, estilo: EstiloGeo, ids?: IdsGeo): void {
    this.primitivas.push({ tipo: 'poligono', estilo, pontos, ...ids });
  }

  texto(x: number, y: number, texto: string | number, estilo: EstiloGeo, ids?: IdsGeo, ancora: AncoraTexto = 'meio'): void {
    this.primitivas.push({ tipo: 'texto', estilo, x, y, texto: this.traduz(String(texto)), ancora, ...ids });
  }

  /** Ponto de junção (`nd`). */
  no(x: number, y: number, r = 2.6): void {
    this.circulo(x, y, r, 'no');
  }

  /** Etiqueta do número de um cabo (`tagS`): caixinha de 18x15 com o número no meio. */
  etiqueta(x: number, y: number, n: string | number, ids?: IdsGeo): void {
    this.retangulo(x - 9, y - 7.5, 18, 15, 'etiqueta', ids, 3);
    this.texto(x, y + 3.8, n, 'etiqueta-texto', ids);
  }

  /**
   * Bobina em mola (`coilP`): `n` meias-voltas de (x1,y1) a (x2,y2). Cada volta é um arco de meia
   * circunferência cujo diâmetro é o passo entre as voltas.
   */
  mola(x1: number, y1: number, x2: number, y2: number, n: number, fase: number, ids?: IdsGeo): void {
    const sx = (x2 - x1) / n;
    const sy = (y2 - y1) / n;
    const r = Math.hypot(sx, sy) / 2;
    const cmds: ComandoCaminho[] = [{ c: 'M', x: x1, y: y1 }];
    for (let i = 1; i <= n; i++) cmds.push({ c: 'A', rx: r, ry: r, rot: 0, grande: 0, varrer: 1, x: x1 + sx * i, y: y1 + sy * i });
    this.caminho(cmds, 'bobina', { fase, ...ids });
  }

  /** Aplica a mesma tradução de texto aos parágrafos, para ficarem iguais aos rótulos do desenho. */
  frase(t: string): string {
    return this.traduz(t);
  }

  desenho(largura: number, altura: number, descricao: string): Desenho {
    return { largura, altura, primitivas: this.primitivas, descricao };
  }
}
