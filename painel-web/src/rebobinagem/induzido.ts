/**
 * Induzido (armadura) de motor com escovas: universal e corrente contínua.
 * Porte de `indModel` (HTML:3013-3043) do protótipo, como função pura.
 *
 * Vocabulário (protótipo -> biblioteca):
 * - K lâminas do coletor -> `laminas`; Z canais (ranhuras) do platinado -> `ranhuras`;
 * - P polos -> `polos`; `S.iw` -> `tipo`; `iP` -> `passo`; `iA` -> `avanco`; `S.iord` -> `ordem`;
 * - bobina {q,pos,i,a,b,act,s,e} -> {@link BobinaInduzido} {q,posicao,indice,a,b,ativa,laminaInicio,laminaFim}.
 *
 * Convenções de índice (iguais às do protótipo): canais, lâminas e bobinas contam a partir de 0
 * dentro do cálculo; a tela mostra +1. O passo informado pelo usuário (`passo`) é o canal de
 * ENTRADA (1-based, "a bobina sai do canal 1 e entra no canal `passo`"); internamente `passo - 1`
 * vira `y` (o span em canais).
 *
 * Não lança exceção por dado ruim: devolve {@link ErroCalculo} com a mesma mensagem do protótipo.
 */
import { ErroCalculo } from './tipos';
import { modulo } from './util';

/** Tipo do enrolamento do induzido. */
export type TipoInduzido = 'lap' | 'lapr' | 'lap2' | 'wave' | 'wave2';

/** Ordem de enrolar: fio contínuo pelo coletor, canal por canal, ou equilibrada. */
export type OrdemInduzido = 'fio' | 'ran' | 'eq';

/** Nomes por extenso (HTML:3009). */
export const NOMES_TIPO_INDUZIDO: Record<TipoInduzido, string> = {
  lap: 'Imbricado simples',
  lapr: 'Imbricado retrógrado',
  lap2: 'Imbricado duplo',
  wave: 'Ondulado simples',
  wave2: 'Ondulado duplo',
};

/** Entrada do cálculo do induzido. Campo ausente ou NaN conta como "não informado". */
export interface EntradaInduzido {
  /** Lâminas (barras) do coletor, K. Inteiro entre `ranhuras` e 6 × `ranhuras`. */
  laminas: number;
  /** Canais (ranhuras) do platinado, Z. Inteiro de 3 a 72. */
  ranhuras: number;
  /** Polos; 0/ausente vale 2 (como `+S.ipo||2`). */
  polos?: number;
  /** Tipo de enrolamento; desconhecido vale 'lap'. */
  tipo?: TipoInduzido | string;
  /** Canal onde a bobina ENTRA (1-based). Ausente: usa o sugerido. */
  passo?: number;
  /** Canal com o qual a lâmina 1 fica alinhada (admite meio canal). Ausente: o meio da bobina. */
  avanco?: number;
  /** Ordem de enrolar; qualquer outro valor vale 'fio'. */
  ordem?: OrdemInduzido | string;
}

/** Uma bobina do induzido. */
export interface BobinaInduzido {
  /** Número da bobina (0-based). */
  q: number;
  /** Par de canais (0..Z-1) onde a bobina começa. */
  posicao: number;
  /** Ordem entre as bobinas do mesmo par de canais. */
  indice: number;
  /** Canal de saída e canal de entrada (0-based; `b` já em módulo Z). */
  a: number;
  b: number;
  /** false = bobina morta (sem ligação ao coletor). */
  ativa: boolean;
  /** Lâmina onde começa e onde termina (0-based); -1 na bobina morta. */
  laminaInicio: number;
  laminaFim: number;
}

/** Lado de uma bobina dentro de um canal: 0 = sai (a), 1 = volta (b). */
export type LadoBobina = 0 | 1;

/** Um feixe dentro do canal, do fundo para a boca. */
export interface FeixeCanal {
  /** Bobina dona do feixe. */
  q: number;
  lado: LadoBobina;
}

/** Resultado do cálculo do induzido. */
export interface ResultadoInduzido {
  ok: true;
  laminas: number;
  ranhuras: number;
  polos: number;
  /** Pares de polos (polos / 2). */
  pares: number;
  tipo: TipoInduzido;
  /** 2 nos tipos duplos, senão 1. */
  multiplicidade: number;
  ondulado: boolean;
  /** Passo no coletor: a bobina que começa na lâmina k termina na k + passoColetor (módulo K). */
  passoColetor: number;
  /** Ondulado que fecha de dois jeitos: o outro passo; senão null. */
  passoColetorAlt: number | null;
  /** Bobinas por par de canais, u = ceil(K / Z). */
  bobinasPorCanal: number;
  /** Bobinas no platinado, nc = u × Z (inclui mortas). */
  bobinas: number;
  /** Bobinas mortas (nc - K). */
  mortas: number;
  /** Passo no canal (span): a bobina vai do canal c ao canal c + passo. */
  passo: number;
  /** Passo sugerido (span). */
  passoSugerido: number;
  /** Avanço efetivo (em canais, 1-based como a tela) e o do meio da bobina. */
  avanco: number;
  avancoMeio: number;
  /** Distância entre lâminas em canais (Z / K). */
  passoLamina: number;
  lista: BobinaInduzido[];
  /** Enrolamentos fechados: cada cadeia é a lista de lâminas na ordem do fio. */
  cadeias: number[][];
  /** Para cada bobina ativa, a cadeia a que pertence; -1 nas mortas. */
  cadeiaDe: number[];
  /** Ordem de enrolar: ordem[r] = número da bobina na posição r. */
  ordem: number[];
  /** Inverso de `ordem`: posto[q] = posição da bobina q. */
  posto: number[];
  ordemEscolhida: OrdemInduzido;
  /** O que vai em cada canal, do fundo para a boca. */
  enchimento: FeixeCanal[][];
  /** Posição do feixe no canal: `posicaoNoCanal[2*q + lado]` (0 = fundo). */
  posicaoNoCanal: Int32Array;
  /** Caminhos em paralelo. */
  caminhos: number;
  /** Avanço das escovas em canais em relação à linha dos polos: (A - 1) - y / 2. */
  desvio: number;
}

/** Posição (em canais, fracionária) da lâmina k: (A - 1) + k × (Z / K) — `barPos` do protótipo. */
export function posicaoLamina(r: Pick<ResultadoInduzido, 'avanco' | 'passoLamina'>, k: number): number {
  return r.avanco - 1 + k * r.passoLamina;
}

const falha = (codigo: string, erro: string): ErroCalculo => ({ ok: false, codigo, erro });

/**
 * Calcula o enrolamento do induzido (porte de `indModel`).
 * Mensagens de erro e ordem das validações iguais às do protótipo.
 */
export function calcularInduzido(E: EntradaInduzido): ResultadoInduzido | ErroCalculo {
  const K = E.laminas;
  const Z = E.ranhuras;
  const P = +(E.polos as number) || 2;
  const pp = P / 2;
  const w: TipoInduzido = (NOMES_TIPO_INDUZIDO as Record<string, string>)[E.tipo as string] ? (E.tipo as TipoInduzido) : 'lap';
  if (!(Number.isInteger(Z) && Z >= 3 && Z <= 72)) return falha('canais_invalidos', 'Informe os canais (ranhuras) do platinado: número inteiro entre 3 e 72.');
  if (!(Number.isInteger(K) && K >= Z && K <= 6 * Z))
    return falha('laminas_invalidas', 'Informe as lâminas do coletor: número inteiro, igual ou maior que os canais (até 6 vezes).');
  const u = Math.ceil(K / Z);
  const nc = u * Z;
  const dead = nc - K;
  if (dead > Math.max(1, Math.floor(Z / 6)))
    return falha(
      'laminas_nao_fecham',
      K + ' lâminas não fecham com ' + Z + ' canais. O normal é o coletor ter 1, 2, 3 ou 4 vezes o número de canais (às vezes 1 lâmina a menos, com bobina morta). Conte de novo as barras do coletor e os canais do platinado.',
    );
  const m = w === 'lap2' || w === 'wave2' ? 2 : 1;
  const wave = w === 'wave' || w === 'wave2';
  let yc: number;
  let alt: number | null = null;
  if (wave) {
    if (P < 4) return falha('ondulado_poucos_polos', 'O ondulado só existe com 4 polos ou mais. Com 2 polos ele vira imbricado: escolha Imbricado simples ou marque 4 polos.');
    const a1 = (K + m) / pp;
    const a2 = (K - m) / pp;
    if (Number.isInteger(a1)) {
      yc = a1;
      if (Number.isInteger(a2)) alt = a2;
    } else if (Number.isInteger(a2)) yc = a2;
    else
      return falha(
        'ondulado_nao_fecha',
        'Com ' + K + ' lâminas e ' + P + ' polos o ' + NOMES_TIPO_INDUZIDO[w].toLowerCase() + ' não fecha: (lâminas ' + (m > 1 ? '± 2' : '± 1') + ') ÷ ' + pp +
          ' tem que dar número inteiro. Confira a contagem. Se estiver certa, o enrolamento é imbricado ou tem bobina morta (1 lâmina a menos que as bobinas).',
      );
  } else yc = (w === 'lapr' ? -1 : 1) * m;
  const ySug = Math.max(1, Math.floor(Z / P) - (Z % P === 0 ? 1 : 0));
  const yIn = E.passo === undefined ? NaN : E.passo;
  const y = Number.isInteger(yIn) ? yIn - 1 : ySug;
  if (y < 1 || y >= Z) return falha('passo_invalido', 'Passo no canal: a bobina sai do canal 1 e entra num canal entre 2 e ' + Z + '.');
  const Ameio = 1 + y / 2;
  const aIn = E.avanco === undefined ? NaN : E.avanco;
  const A = isFinite(aIn) ? aIn : Ameio;
  const bs = Z / K;
  const lista: BobinaInduzido[] = [];
  for (let q = 0; q < nc; q++) {
    const pos = Math.floor(q / u);
    const act = q < K;
    lista.push({ q, posicao: pos, indice: q % u, a: pos, b: (pos + y) % Z, ativa: act, laminaInicio: act ? q : -1, laminaFim: act ? modulo(q + yc, K) : -1 });
  }
  const vis: number[] = new Array(K).fill(0);
  const cadeias: number[][] = [];
  const cadeiaDe: number[] = new Array(nc).fill(-1);
  for (let s0 = 0; s0 < K; s0++) {
    if (vis[s0]) continue;
    const ch: number[] = [];
    let b = s0;
    while (!vis[b]) {
      vis[b] = 1;
      ch.push(b);
      cadeiaDe[b] = cadeias.length;
      b = modulo(b + yc, K);
    }
    cadeias.push(ch);
  }
  const ordemEscolhida: OrdemInduzido = E.ordem === 'ran' || E.ordem === 'eq' ? E.ordem : 'fio';
  const ordem: number[] = [];
  if (ordemEscolhida === 'ran') {
    for (let q = 0; q < nc; q++) ordem.push(q);
  } else if (ordemEscolhida === 'eq') {
    const h = Math.ceil(Z / 2);
    const ps: number[] = [];
    for (let k = 0; k < h; k++) {
      ps.push(k);
      if (k + h < Z) ps.push(k + h);
    }
    ps.forEach((p) => {
      for (let i = 0; i < u; i++) ordem.push(p * u + i);
    });
  } else {
    cadeias.forEach((ch) => ch.forEach((q) => ordem.push(q)));
    for (let q = K; q < nc; q++) ordem.push(q);
  }
  const posto: number[] = new Array(nc);
  ordem.forEach((q, r) => {
    posto[q] = r;
  });
  // como o canal enche: quem é enrolada primeiro fica no fundo
  const enchimento: FeixeCanal[][] = Array.from({ length: Z }, () => []);
  lista.forEach((c) => {
    enchimento[c.a].push({ q: c.q, lado: 0 });
    enchimento[c.b].push({ q: c.q, lado: 1 });
  });
  const posicaoNoCanal = new Int32Array(2 * nc);
  enchimento.forEach((L) => {
    L.sort((x, z) => posto[x.q] - posto[z.q] || x.lado - z.lado);
    L.forEach((x, k) => {
      posicaoNoCanal[x.q * 2 + x.lado] = k;
    });
  });
  return {
    ok: true,
    laminas: K,
    ranhuras: Z,
    polos: P,
    pares: pp,
    tipo: w,
    multiplicidade: m,
    ondulado: wave,
    passoColetor: yc,
    passoColetorAlt: alt,
    bobinasPorCanal: u,
    bobinas: nc,
    mortas: dead,
    passo: y,
    passoSugerido: ySug,
    avanco: A,
    avancoMeio: Ameio,
    passoLamina: bs,
    lista,
    cadeias,
    cadeiaDe,
    ordem,
    posto,
    ordemEscolhida,
    enchimento,
    posicaoNoCanal,
    caminhos: wave ? 2 * m : m * P,
    desvio: A - 1 - y / 2,
  };
}
