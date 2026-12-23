/**
 * Pinça da vista 3D. Enquanto os dedos mexem, a imagem já pintada só é ampliada e arrastada (escala `s` em
 * torno do centro da caixa e deslocamento `tx`, `ty`), sem desenhar de novo; ao soltar, vira câmera.
 * Na projeção, um ponto do modelo cai em `centro + pan + zoom·a`; ampliar a imagem em `s` e deslocar `t`
 * dá `centro + (s·pan + t) + (s·zoom)·a`: a câmera nova é `zoom·s` e `pan·s + t`, o mesmo desenho.
 */
export type CameraPinca = { zoom: number; panX?: number; panY?: number };
export type Pinca = { s: number; tx: number; ty: number };
export type Ponto = { x: number; y: number };

const limitar = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/**
 * `meio0` e `meio` são o meio dos dois dedos no começo e agora, medidos a partir do canto da caixa (W × H).
 * O ponto que estava sob a pinça continua sob os dedos. O modelo não sai inteiro da caixa (pan até meia caixa × zoom).
 */
export function calcularPinca(ini: CameraPinca, distancia0: number, distancia: number, meio0: Ponto, meio: Ponto, W: number, H: number, zoomMin: number, zoomMax: number): Pinca {
  const zoom = limitar(ini.zoom * (distancia / distancia0), zoomMin, zoomMax);
  const s = zoom / ini.zoom;
  const tx = meio.x - W / 2 - s * (meio0.x - W / 2);
  const ty = meio.y - H / 2 - s * (meio0.y - H / 2);
  const panX = limitar((ini.panX ?? 0) * s + tx, -W * zoom * 0.5, W * zoom * 0.5);
  const panY = limitar((ini.panY ?? 0) * s + ty, -H * zoom * 0.5, H * zoom * 0.5);
  return { s, tx: panX - (ini.panX ?? 0) * s, ty: panY - (ini.panY ?? 0) * s };
}

/** A câmera que desenha o mesmo que a imagem ampliada pela pinça. */
export function cameraDaPinca<C extends CameraPinca>(ini: C, p: Pinca): C {
  return { ...ini, zoom: ini.zoom * p.s, panX: (ini.panX ?? 0) * p.s + p.tx, panY: (ini.panY ?? 0) * p.s + p.ty };
}
