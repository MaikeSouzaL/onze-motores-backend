/**
 * Vista 3D do enrolamento, pintada em SVG a partir da projeção do núcleo de cálculo (porte de ui/desenho/Vista3D.tsx do app).
 * Arraste para girar; Ctrl + roda do mouse (ou pinça no touchpad e na tela) aproxima; clique duplo volta ao começo.
 */
import * as React from 'react';
import { criarSaidaProjecao, projetar } from '@/rebobinagem/tres-d';
import type { Camera3D, EstiloPrimitiva, Modelo3D, Primitiva2D, SaidaProjecao } from '@/rebobinagem/tres-d';

export type CameraVista = { giro: number; inclinacao: number; zoom: number };
export type Foco3D = { grupo?: number; fase?: number } | null;

export const CAMERA_PADRAO: CameraVista = { giro: -0.55, inclinacao: 0.42, zoom: 1 };
const ZOOM_MIN = 0.6;
const ZOOM_MAX = 8;
const INCLINACAO_MAX = 1.45;

const limitar = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

type Cores = { texto: string; texto2: string; mudo: string; superficie: string; borda: string; bordaForte: string; faseU: string; faseV: string; faseW: string };

const VARIAVEIS: Record<keyof Cores, string> = {
  texto: '--texto',
  texto2: '--texto2',
  mudo: '--mudo',
  superficie: '--superficie',
  borda: '--borda',
  bordaForte: '--borda-forte',
  faseU: '--fase-u',
  faseV: '--fase-v',
  faseW: '--fase-w',
};

/** O 3D sombreia as faces, então precisa das cores em #RRGGBB: lê as variáveis do tema no próprio elemento. */
function lerCores(el: Element): Cores {
  const css = getComputedStyle(el);
  const out = {} as Cores;
  (Object.keys(VARIAVEIS) as (keyof Cores)[]).forEach((k) => {
    out[k] = css.getPropertyValue(VARIAVEIS[k]).trim() || '#888888';
  });
  return out;
}

/** Clareia ou escurece uma cor #RRGGBB (k=1 mantém). */
function sombrear(hex: string, k: number): string {
  const h = hex.replace('#', '');
  if (h.length !== 6) return hex;
  const c = (i: number) => limitar(Math.round(parseInt(h.slice(i, i + 2), 16) * k), 0, 255);
  return `rgb(${c(0)},${c(2)},${c(4)})`;
}

function corBase(estilo: EstiloPrimitiva, cores: Cores): string {
  switch (estilo) {
    case 'ferro':
      return cores.bordaForte;
    case 'ranhura':
      return cores.mudo;
    case 'ferro-frente':
      return cores.borda;
    case 'fase1':
    case 'principal':
    case 'cobre':
    case 'comutador':
      return cores.faseU;
    case 'fase2':
      return cores.faseV;
    case 'fase3':
    case 'aux':
      return cores.faseW;
    case 'eixo':
    case 'mica':
      return cores.mudo;
    default:
      return cores.texto2;
  }
}

function pontos(s: SaidaProjecao, ini: number, n: number): string {
  let out = '';
  for (let i = ini; i < ini + n; i++) out += `${s.pontos[i * 2].toFixed(1)},${s.pontos[i * 2 + 1].toFixed(1)} `;
  return out;
}

function anelD(s: SaidaProjecao, p: Primitiva2D): string {
  const contorno = (a: number, b: number) => {
    let d = '';
    for (let i = a; i < b; i++) d += `${i === a ? 'M' : 'L'}${s.pontos[i * 2].toFixed(1)} ${s.pontos[i * 2 + 1].toFixed(1)}`;
    return d + 'Z';
  };
  return contorno(p.inicio, p.inicio + p.corte) + contorno(p.inicio + p.corte, p.inicio + p.n);
}

function apagada(p: Primitiva2D, foco: Foco3D | undefined): boolean {
  if (!foco) return false;
  if (foco.grupo !== undefined && p.grupo >= 0) return p.grupo !== foco.grupo && p.grupoB !== foco.grupo;
  if (foco.fase !== undefined && p.fase >= 0) return p.fase !== foco.fase;
  return false;
}

export const Vista3D = React.memo(function Vista3D({
  modelo,
  altura,
  camera,
  cameraInicial = CAMERA_PADRAO,
  aoMudarCamera,
  foco,
  descricao,
}: {
  modelo: Modelo3D;
  altura: number;
  camera: CameraVista;
  /** Para onde o clique duplo volta. */
  cameraInicial?: CameraVista;
  aoMudarCamera: (c: CameraVista) => void;
  foco?: Foco3D;
  descricao: string;
}) {
  const caixa = React.useRef<HTMLDivElement>(null);
  const [largura, setLargura] = React.useState(0);
  const [cores, setCores] = React.useState<Cores | null>(null);
  const saida = React.useMemo(() => criarSaidaProjecao(modelo), [modelo]);
  const cameraRef = React.useRef(camera);
  cameraRef.current = camera;
  const mudarRef = React.useRef(aoMudarCamera);
  mudarRef.current = aoMudarCamera;

  // Largura da caixa e cores do tema (lidas de novo quando o tema muda).
  React.useLayoutEffect(() => {
    const el = caixa.current;
    if (!el) return;
    setCores(lerCores(el));
    setLargura(el.clientWidth);
    const ro = new ResizeObserver(() => setLargura(el.clientWidth));
    ro.observe(el);
    const aoTrocarTema = () => setCores(lerCores(el));
    window.addEventListener('painel:tema', aoTrocarTema);
    return () => {
      ro.disconnect();
      window.removeEventListener('painel:tema', aoTrocarTema);
    };
  }, []);

  // Roda do mouse só aproxima com Ctrl (ou na pinça do touchpad, que já chega com Ctrl): sem isso a página não rolaria por cima do desenho.
  React.useEffect(() => {
    const el = caixa.current;
    if (!el) return;
    const roda = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const c = cameraRef.current;
      mudarRef.current({ ...c, zoom: limitar(c.zoom * Math.exp(-e.deltaY * 0.002), ZOOM_MIN, ZOOM_MAX) });
    };
    el.addEventListener('wheel', roda, { passive: false });
    return () => el.removeEventListener('wheel', roda);
  }, []);

  // Arraste com um dedo (ou o mouse) gira; dois dedos aproximam.
  const toques = React.useRef(new Map<number, { x: number; y: number }>());
  const gesto = React.useRef({ inicio: CAMERA_PADRAO, x: 0, y: 0, distancia0: 0 });
  const distancia = () => {
    const p = [...toques.current.values()];
    return p.length < 2 ? 0 : Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
  };
  const recomecar = (x: number, y: number) => {
    gesto.current = { inicio: cameraRef.current, x, y, distancia0: distancia() };
  };
  const aoApertar = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    toques.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    recomecar(e.clientX, e.clientY);
  };
  const aoMover = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!toques.current.has(e.pointerId)) return;
    toques.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const ini = gesto.current.inicio;
    const d = distancia();
    if (d > 0 && gesto.current.distancia0 > 0) {
      mudarRef.current({ ...cameraRef.current, zoom: limitar(ini.zoom * (d / gesto.current.distancia0), ZOOM_MIN, ZOOM_MAX) });
      return;
    }
    if (toques.current.size > 1) return;
    const dx = e.clientX - gesto.current.x;
    const dy = e.clientY - gesto.current.y;
    mudarRef.current({ ...cameraRef.current, giro: ini.giro + dx * 0.01, inclinacao: limitar(ini.inclinacao + dy * 0.01, -INCLINACAO_MAX, INCLINACAO_MAX) });
  };
  const aoSoltar = (e: React.PointerEvent<HTMLDivElement>) => {
    toques.current.delete(e.pointerId);
    const resta = [...toques.current.values()][0];
    if (resta) recomecar(resta.x, resta.y);
  };

  const desenho = React.useMemo(() => {
    if (largura <= 0 || !cores) return null;
    const cam: Camera3D = { ...camera, largura, altura };
    const s = projetar(modelo, cam, saida);
    const pecas: React.ReactNode[] = [];
    for (let i = 0; i < s.primitivas.length; i++) {
      const p = s.primitivas[i];
      const base = corBase(p.estilo, cores);
      const opacity = apagada(p, foco) ? 0.14 : 1;
      const chave = `${p.indice}-${p.trecho}`;
      if (p.tipo === 'face' || p.tipo === 'anel') {
        const cor = sombrear(base, (0.62 + 0.38 * p.luz) * (p.intensidade || 1));
        pecas.push(
          p.tipo === 'face' ? (
            <polygon key={chave} points={pontos(s, p.inicio, p.n)} fill={cor} stroke={cor} strokeWidth={0.5} opacity={opacity} />
          ) : (
            <path key={chave} d={anelD(s, p)} fill={cor} fillRule="evenodd" opacity={opacity} />
          ),
        );
      } else if (p.tipo === 'linha') {
        pecas.push(
          <polyline
            key={chave}
            points={pontos(s, p.inicio, p.n)}
            fill="none"
            stroke={base}
            strokeWidth={Math.max(0.6, p.larguraPx * (p.fator || 1))}
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity={opacity}
          />,
        );
      } else {
        pecas.push(<circle key={chave} cx={s.pontos[p.inicio * 2]} cy={s.pontos[p.inicio * 2 + 1]} r={Math.max(1.5, p.larguraPx)} fill={base} opacity={opacity} />);
      }
    }
    // Etiquetas ficam dentro do desenho e não se cobrem: a de baixo desce até caber.
    const ALTURA_ETIQUETA = 18;
    const etiquetas = s.rotulos
      .map((r) => {
        const w = Math.min(Math.max(18, r.texto.length * 7 + 6), largura - 4);
        return { r, w, cx: Math.min(Math.max(r.x, w / 2 + 2), largura - w / 2 - 2), cy: Math.min(Math.max(r.y, 10), altura - 10) };
      })
      .sort((a, b) => a.cy - b.cy);
    for (let i = 1; i < etiquetas.length; i++) {
      const e = etiquetas[i];
      for (let j = 0; j < i; j++) {
        const o = etiquetas[j];
        if (Math.abs(e.cx - o.cx) < (e.w + o.w) / 2 + 2 && Math.abs(e.cy - o.cy) < ALTURA_ETIQUETA) e.cy = o.cy + ALTURA_ETIQUETA;
      }
      e.cy = Math.min(e.cy, altura - 10);
    }
    for (const { r, w, cx, cy } of etiquetas) {
      pecas.push(
        <g key={`r${r.indice}`}>
          <rect x={cx - w / 2} y={cy - 8} width={w} height={16} rx={3} fill={cores.superficie} stroke={cores.texto} strokeWidth={1} />
          <text x={cx} y={cy + 4} fontSize={11} fontWeight={700} fill={cores.texto} textAnchor="middle">
            {r.texto}
          </text>
        </g>,
      );
    }
    return pecas;
  }, [modelo, saida, camera, largura, altura, cores, foco]);

  return (
    <div
      ref={caixa}
      role="img"
      aria-label={descricao}
      className="relative w-full cursor-grab touch-none overflow-hidden rounded-lg bg-superficie2 select-none active:cursor-grabbing"
      style={{ height: altura }}
      onPointerDown={aoApertar}
      onPointerMove={aoMover}
      onPointerUp={aoSoltar}
      onPointerCancel={aoSoltar}
      onDoubleClick={() => mudarRef.current(cameraInicial)}
    >
      {desenho ? (
        <svg width={largura} height={altura} aria-hidden>
          {desenho}
        </svg>
      ) : (
        <div className="flex h-full items-center justify-center text-[13px] text-mudo">Montando o desenho 3D…</div>
      )}
    </div>
  );
});
