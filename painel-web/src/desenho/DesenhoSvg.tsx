/**
 * Pinta um desenho 2D do núcleo de cálculo (planificado, circular, esquema, placa) em SVG,
 * com as cores do tema por variáveis de CSS: troca de claro para escuro sem redesenhar.
 * Porte de ui/desenho/DesenhoSvg.tsx do app.
 */
import * as React from 'react';
import type { ComandoCaminho, Desenho, EstiloGeo, Primitiva } from '@/rebobinagem/geometria/primitivas';
import { cn } from '@/lib/cn';

/** Grupo ou fase em destaque: o resto do cobre fica apagado. */
export type FocoDesenho = { grupo?: number; fase?: number } | null;

const COR = {
  texto: 'var(--texto)',
  texto2: 'var(--texto2)',
  mudo: 'var(--mudo)',
  superficie: 'var(--superficie)',
  bordaForte: 'var(--borda-forte)',
  faseU: 'var(--fase-u)',
  faseV: 'var(--fase-v)',
  faseW: 'var(--fase-w)',
};

/** Cor do cobre de uma fase. Trifásico IEC: U marrom, V preto (claro no tema escuro), W cinza. Mono: principal U, auxiliar W. */
export function corDaFase(fase: number | undefined, monofasico = false): string {
  if (fase === undefined) return COR.texto;
  if (monofasico) return fase === 0 ? COR.faseU : COR.faseW;
  return [COR.faseU, COR.faseV, COR.faseW][fase % 3];
}

const r = (n: number) => Math.round(n * 100) / 100;

function caminhoD(comandos: ComandoCaminho[]): string {
  let d = '';
  for (const k of comandos) {
    switch (k.c) {
      case 'M':
      case 'L':
        d += `${k.c}${r(k.x)} ${r(k.y)}`;
        break;
      case 'A':
        d += `A${r(k.rx)} ${r(k.ry)} ${r(k.rot)} ${k.grande} ${k.varrer} ${r(k.x)} ${r(k.y)}`;
        break;
      case 'Q':
        d += `Q${r(k.cx)} ${r(k.cy)} ${r(k.x)} ${r(k.y)}`;
        break;
      case 'C':
        d += `C${r(k.cx1)} ${r(k.cy1)} ${r(k.cx2)} ${r(k.cy2)} ${r(k.x)} ${r(k.y)}`;
        break;
      case 'Z':
        d += 'Z';
        break;
    }
  }
  return d;
}

type Estilo = { traco?: string; espessura?: number; preenchimento?: string; tracejado?: string; fonte?: number; negrito?: boolean; pontaRedonda?: boolean };

/** Aparência de cada papel do desenho (a mesma tabela do app). */
function estiloDe(e: EstiloGeo, cobre: string): Estilo {
  switch (e) {
    case 'ranhura':
      return { traco: COR.bordaForte, espessura: 1, preenchimento: COR.superficie };
    case 'ranhura-linha':
      return { traco: COR.bordaForte, espessura: 1 };
    case 'numero-ranhura':
      return { preenchimento: COR.texto2, fonte: 9 };
    case 'bobina':
      return { traco: cobre, espessura: 1.8, pontaRedonda: true };
    case 'lado-bobina':
      return { traco: cobre, espessura: 2.6, pontaRedonda: true };
    case 'espira-sombra':
      return { traco: cobre, espessura: 3.2, pontaRedonda: true };
    case 'seta':
      return { preenchimento: cobre, traco: cobre, espessura: 1 };
    case 'rotulo-grupo':
      return { preenchimento: cobre, fonte: 11, negrito: true };
    case 'ordem-bobina':
      return { preenchimento: COR.texto2, fonte: 9, negrito: true };
    case 'elo-bobina':
      return { traco: cobre, espessura: 1.4, tracejado: '4 3' };
    case 'ponte':
      return { traco: cobre, espessura: 1.6, pontaRedonda: true };
    case 'marca-ponta':
      return { preenchimento: cobre, traco: cobre, espessura: 1.4 };
    case 'letra-ponta':
      return { preenchimento: cobre, fonte: 9, negrito: true };
    case 'etiqueta':
      return { preenchimento: COR.superficie, traco: COR.texto, espessura: 1.2 };
    case 'etiqueta-texto':
      return { preenchimento: COR.texto, fonte: 10, negrito: true };
    case 'fio':
      return { traco: cobre, espessura: 1.6, pontaRedonda: true };
    case 'fio-tracejado':
      return { traco: COR.mudo, espessura: 1.4, tracejado: '4 3' };
    case 'no':
      return { preenchimento: COR.texto };
    case 'nota':
      return { preenchimento: COR.texto, fonte: 12, negrito: true };
    case 'legenda':
      return { preenchimento: COR.texto2, fonte: 10 };
    case 'caixa-grupo':
      return { preenchimento: COR.superficie, traco: cobre, espessura: 1.4 };
    case 'numero-caixa':
      return { preenchimento: COR.texto, fonte: 11, negrito: true };
    case 'borne':
      return { preenchimento: COR.superficie, traco: COR.texto, espessura: 1.4 };
    case 'numero-borne':
      return { preenchimento: COR.texto, fonte: 10, negrito: true };
    case 'barra-placa':
      return { traco: COR.texto2, espessura: 6, pontaRedonda: true };
  }
}

const ANCORA = { inicio: 'start', meio: 'middle', fim: 'end' } as const;

function apagada(p: Primitiva, foco: FocoDesenho | undefined): boolean {
  if (!foco) return false;
  if (foco.grupo !== undefined && p.grupo !== undefined) return p.grupo !== foco.grupo;
  if (foco.fase !== undefined && p.fase !== undefined) return p.fase !== foco.fase;
  return false;
}

function Peca({ p, monofasico, foco }: { p: Primitiva; monofasico: boolean; foco?: FocoDesenho }) {
  const cobre = p.estilo === 'fio' && p.fase === undefined ? COR.texto : corDaFase(p.fase, monofasico);
  const s = estiloDe(p.estilo, cobre);
  const opacity = apagada(p, foco) ? 0.16 : 1;
  const comum = {
    stroke: s.traco ?? 'none',
    strokeWidth: s.espessura ?? 0,
    strokeDasharray: s.tracejado,
    strokeLinecap: s.pontaRedonda ? ('round' as const) : ('butt' as const),
    strokeLinejoin: 'round' as const,
    opacity,
  };
  switch (p.tipo) {
    case 'linha':
      return <line x1={p.x1} y1={p.y1} x2={p.x2} y2={p.y2} {...comum} />;
    case 'caminho':
      return <path d={caminhoD(p.comandos)} fill={p.estilo === 'seta' ? s.preenchimento : 'none'} {...comum} />;
    case 'circulo':
      return (
        <circle
          cx={p.cx}
          cy={p.cy}
          r={p.r}
          fill={p.vazado ? COR.superficie : (s.preenchimento ?? 'none')}
          {...comum}
          stroke={s.traco ?? (p.vazado ? cobre : 'none')}
          strokeWidth={s.espessura ?? (p.vazado ? 1.4 : 0)}
        />
      );
    case 'retangulo':
      return <rect x={p.x} y={p.y} width={p.largura} height={p.altura} rx={p.raio} ry={p.raio} fill={s.preenchimento ?? 'none'} {...comum} />;
    case 'poligono':
      return <polygon points={p.pontos.map(([x, y]) => `${r(x)},${r(y)}`).join(' ')} fill={s.preenchimento ?? cobre} {...comum} />;
    case 'texto':
      return (
        <text x={p.x} y={p.y} fill={s.preenchimento ?? COR.texto} fontSize={s.fonte ?? 10} fontWeight={s.negrito ? 700 : 400} textAnchor={ANCORA[p.ancora]} opacity={opacity}>
          {p.texto}
        </text>
      );
  }
}

/**
 * O desenho ocupa a largura do pai (ou `largura`, em px) e calcula a altura pela proporção.
 * `aoClicar` recebe o ponto em coordenadas do desenho.
 */
export const DesenhoSvg = React.memo(function DesenhoSvg({
  desenho,
  foco,
  monofasico = false,
  largura,
  className,
  aoClicar,
}: {
  desenho: Desenho;
  foco?: FocoDesenho;
  monofasico?: boolean;
  largura?: number;
  className?: string;
  aoClicar?: (x: number, y: number) => void;
}) {
  const pecas = React.useMemo(() => desenho.primitivas.map((p, i) => <Peca key={i} p={p} monofasico={monofasico} foco={foco} />), [desenho, monofasico, foco]);
  const clicar = aoClicar
    ? (e: React.MouseEvent<SVGSVGElement>) => {
        const caixa = e.currentTarget.getBoundingClientRect();
        if (!caixa.width) return;
        const k = desenho.largura / caixa.width;
        aoClicar((e.clientX - caixa.left) * k, (e.clientY - caixa.top) * k);
      }
    : undefined;
  return (
    <svg
      role="img"
      aria-label={desenho.descricao}
      viewBox={`0 0 ${desenho.largura} ${desenho.altura}`}
      width={largura}
      className={cn('block h-auto select-none', largura ? null : 'w-full', aoClicar ? 'cursor-pointer' : null, className)}
      style={largura ? { minWidth: largura } : undefined}
      onClick={clicar}
    >
      <title>{desenho.descricao}</title>
      {pecas}
    </svg>
  );
});

/** O que acompanha o principal no monofásico: o auxiliar, a espira de sombra (polo sombreado) ou nada. */
export type SegundoDoMono = 'auxiliar' | 'sombra' | 'nada';

export function legendaDasFases(monofasico: boolean, segundo: SegundoDoMono = 'auxiliar'): Array<{ fase: number; nome: string }> {
  return monofasico
    ? [
        { fase: 0, nome: 'Principal' },
        ...(segundo === 'nada' ? [] : [{ fase: 1, nome: segundo === 'sombra' ? 'Espira de sombra' : 'Auxiliar' }]),
      ]
    : [
        { fase: 0, nome: 'Fase U' },
        { fase: 1, nome: 'Fase V' },
        { fase: 2, nome: 'Fase W' },
      ];
}

/** Traço curto na cor da fase e o nome ao lado. */
export function LegendaFases({ monofasico = false, segundo, className }: { monofasico?: boolean; segundo?: SegundoDoMono; className?: string }) {
  return (
    <ul className={cn('m-0 flex list-none flex-wrap gap-x-5 gap-y-1 p-0', className)} aria-label="Cores das fases">
      {legendaDasFases(monofasico, segundo).map((item) => (
        <li key={item.fase} className="flex items-center gap-2 text-[13px] text-texto2">
          <span aria-hidden className="h-[3px] w-[18px] rounded-full" style={{ background: corDaFase(item.fase, monofasico) }} />
          {item.nome}
        </li>
      ))}
    </ul>
  );
}
