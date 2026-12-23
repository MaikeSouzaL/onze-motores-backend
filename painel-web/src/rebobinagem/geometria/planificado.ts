/**
 * Esquema planificado: o estator "aberto" em linha, ranhuras na vertical e cada bobina como um
 * arco ligando as suas duas ranhuras. Porte de `windSVG` (HTML:1102-1122).
 */
import { EnrolamentoDesenho } from '../tipos';
import { nomesFases } from '../ligacao';
import { maximo } from '../util';
import { Desenho, Folha } from './primitivas';
import { espirasDeSombra } from './sombra';

export interface OpcoesPlanificado {
  /** Largura disponível na tela, px (o protótipo lê a do contêiner; padrão 640). */
  larguraDisponivel?: number;
  /** "Planificado em linhas retas" (`DRAW.reto`): bobinas em triângulo em vez de arco. */
  retas?: boolean;
  /** Comprimento das ranhuras (padrão 54, o do protótipo). Maior só para encher uma folha. */
  alturaRanhura?: number;
}

/** Comprimento padrão das ranhuras no planificado. */
export const ALTURA_RANHURA = 54;

export interface DesenhoPlanificado extends Desenho {
  /** Espessura sugerida do traço das bobinas (variável `--sw` do protótipo), em unidades do desenho. */
  espessuraTraco: number;
  /** Distância entre ranhuras. */
  passoRanhura: number;
  /** Altura do topo e da base das ranhuras. */
  yTopo: number;
  yBase: number;
}

/** Desenha o enrolamento planificado. Bobinas que passam da última ranhura reaparecem do outro lado (volta). */
export function desenharPlanificado(R: EnrolamentoDesenho, opcoes: OpcoesPlanificado = {}): DesenhoPlanificado {
  const Z = R.Z;
  const m = 12;
  const W = Math.max(280, (opcoes.larguraDisponivel || 640) - 38);
  const pt = (W - 2 * m) / Z;
  const mh = maximo(R.bobinas.map((c) => Math.min(78, 10 + c.passo * pt * 0.3)), 0);
  const yT = Math.round(mh + 24);
  const yB = yT + Math.max(ALTURA_RANHURA, opcoes.alturaRanhura ?? ALTURA_RANHURA);
  const H = yB + 22;
  const x = (i: number): number => m + (i + 0.5) * pt;
  const F = new Folha();
  const ocupacao: Record<number, number> = {};
  R.bobinas.forEach((c) => {
    [c.a % Z, c.b % Z].forEach((sn) => {
      ocupacao[sn] = (ocupacao[sn] || 0) + 1;
    });
  });
  const cada = pt >= 13 ? 1 : pt >= 7 ? 2 : pt >= 4.5 ? 3 : 4;
  for (let i = 0; i < Z; i++) {
    F.linha(x(i), yT, x(i), yB, 'ranhura-linha', { ranhura: i });
    if (i % cada === 0) F.texto(x(i), H - 6, i + 1, 'numero-ranhura', { ranhura: i });
  }
  const nomes = nomesFases(R.mono);
  const cont = [0, 0, 0];
  R.grupos.forEach((g, gi) => {
    cont[g.fase]++;
    let topo = yT;
    let meio = 0;
    g.bobinas.forEach((ci) => {
      const c = R.bobinas[ci];
      const dx = ocupacao[c.a % Z] > 1 || ocupacao[c.b % Z] > 1 ? Math.min(2.4, pt * 0.16) : 0;
      const hh = Math.min(78, 10 + c.passo * pt * 0.3);
      const ids = { fase: c.fase, grupo: gi, bobina: ci };
      [0, -Z].forEach((sh) => {
        const xa = x(c.a + sh) - dx;
        const xb = x(c.b + sh) + dx;
        if (xb < 0 || xa > W) return;
        const xm = (xa + xb) / 2;
        F.caminho(
          opcoes.retas
            ? [
                { c: 'M', x: xa, y: yT },
                { c: 'L', x: xm, y: yT - hh },
                { c: 'L', x: xb, y: yT },
              ]
            : [
                { c: 'M', x: xa, y: yT },
                { c: 'Q', cx: xm, cy: yT - 2 * hh, x: xb, y: yT },
              ],
          'bobina',
          ids,
        );
        F.linha(xa, yT, xa, yB, 'lado-bobina', ids);
        F.linha(xb, yT, xb, yB, 'lado-bobina', ids);
      });
      if (yT - hh < topo) {
        topo = yT - hh;
        meio = (x(c.a) + x(c.b)) / 2;
      }
    });
    if (meio > W) meio -= Z * pt;
    if (R.grupos.length <= 36) F.texto(meio, topo - 5, nomes[g.fase] + cont[g.fase], 'rotulo-grupo', { fase: g.fase, grupo: gi });
  });
  espirasDeSombra(R).forEach((e) => {
    [0, -Z].forEach((sh) => {
      const xa = x(e.ini + sh);
      const xb = x(e.fim + sh);
      if (xb < 0 || xa > W) return;
      F.retangulo(xa, yT + 7, Math.max(3, xb - xa), yB - yT - 14, 'espira-sombra', { fase: 1, grupo: e.grupo }, 4);
    });
  });
  const base = F.desenho(W, H, 'Esquema planificado do enrolamento, com ' + Z + ' ranhuras.');
  return { ...base, espessuraTraco: Math.max(1.1, Math.min(2.6, pt * 0.17)), passoRanhura: pt, yTopo: yT, yBase: yB };
}

/** Distância entre ranhuras a partir da qual o planificado numera todas (abaixo disso, pula números). */
export const PASSO_TODOS_OS_NUMEROS = 13;

/**
 * Planificado para ocupar o máximo de uma caixa (ex.: a folha do PDF deitada), em pontos.
 * O desenho é comprido, e a largura de cálculo muda a proporção (ranhuras mais juntas deixam as cabeças
 * das bobinas mais altas em relação à largura). Testa várias larguras e prefere a que numera todas as
 * ranhuras; entre essas, a que mais ocupa a caixa, sem ampliar mais que `escalaMaxima` (letra e traço grossos demais).
 * Se ainda sobrar altura, alonga as ranhuras (até `alongarAte` vezes o padrão) para o desenho encher a caixa.
 */
export function desenharPlanificadoNaCaixa(
  R: EnrolamentoDesenho,
  largura: number,
  altura: number,
  opcoes: { retas?: boolean; escalaMaxima?: number; alongarAte?: number } = {},
): DesenhoPlanificado {
  const limite = opcoes.escalaMaxima ?? 1.7;
  let melhor: { d: DesenhoPlanificado; lw: number; nota: number } | null = null;
  for (let lw = 1200; lw >= 320; lw -= 40) {
    const d = desenharPlanificado(R, { retas: opcoes.retas, larguraDisponivel: lw });
    const escala = Math.min(largura / d.largura, altura / d.altura);
    if (escala > limite) break;
    const nota = (d.passoRanhura >= PASSO_TODOS_OS_NUMEROS ? 1e9 : 0) + d.largura * escala * d.altura * escala;
    if (!melhor || nota > melhor.nota) melhor = { d, lw, nota };
  }
  if (!melhor) return desenharPlanificado(R, { retas: opcoes.retas, larguraDisponivel: 1200 });
  // A largura manda na escala: a altura que sobra na caixa vira ranhura mais comprida.
  const { d, lw } = melhor;
  const escala = Math.min(largura / d.largura, altura / d.altura);
  const sobra = altura / escala - d.altura;
  if (sobra < 4) return d;
  const alturaRanhura = Math.min(ALTURA_RANHURA * (opcoes.alongarAte ?? 2.5), ALTURA_RANHURA + Math.floor(sobra));
  return desenharPlanificado(R, { retas: opcoes.retas, larguraDisponivel: lw, alturaRanhura });
}
