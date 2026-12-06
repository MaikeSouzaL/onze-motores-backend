/**
 * Construtor de modelos 3D: acumula vértices e primitivas e devolve um `Modelo3D` com buffers
 * planos. Uso interno dos construtores do estator, do enrolamento e do induzido (e de quem quiser
 * montar um modelo próprio).
 */
import { EstiloPrimitiva, Modelo3D, PapelPrimitiva, PrimitivaModelo, RotuloModelo, TipoPrimitiva, Vec3, Enquadramento } from './tipos';

/** Opções comuns de uma primitiva (os padrões são "neutros"). */
export interface OpcoesPrimitiva {
  camada?: number;
  intensidade?: number;
  fase?: number;
  grupo?: number;
  grupoB?: number;
  bobina?: number;
  rotor?: boolean;
  trecho?: number;
  largura?: number;
  larguraMin?: number;
  larguraMax?: number;
  larguraZoom?: boolean;
  larguraFator?: number;
  viesZ?: number;
  /** Ponto de referência (descarte/ordenação). Padrão: centroide dos vértices. */
  referencia?: Vec3;
}

export class ConstrutorModelo {
  private readonly v: number[] = [];
  private readonly nrm: number[] = [];
  private readonly ref: number[] = [];
  private readonly prims: PrimitivaModelo[] = [];
  private readonly rots: RotuloModelo[] = [];

  /** Quantidade de primitivas já criadas (o índice da próxima). */
  get quantidade(): number {
    return this.prims.length;
  }

  private nova(
    tipo: TipoPrimitiva,
    estilo: EstiloPrimitiva,
    papel: PapelPrimitiva,
    pts: ReadonlyArray<ArrayLike<number>>,
    normal: Vec3,
    o: OpcoesPrimitiva,
    corte: number,
  ): number {
    const inicio = this.v.length / 3;
    let mx = 0;
    let my = 0;
    let mz = 0;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      this.v.push(p[0], p[1], p[2]);
      mx += p[0];
      my += p[1];
      mz += p[2];
    }
    const n = pts.length || 1;
    const r = o.referencia;
    this.ref.push(r ? r[0] : mx / n, r ? r[1] : my / n, r ? r[2] : mz / n);
    this.nrm.push(normal[0], normal[1], normal[2]);
    this.prims.push({
      tipo,
      estilo,
      papel,
      inicio,
      n: pts.length,
      corte,
      camada: o.camada ?? 0,
      intensidade: o.intensidade ?? 1,
      fase: o.fase ?? -1,
      grupo: o.grupo ?? -1,
      grupoB: o.grupoB ?? -1,
      bobina: o.bobina ?? -1,
      rotor: !!o.rotor,
      trecho: o.trecho ?? 0,
      largura: o.largura ?? 0,
      larguraMin: o.larguraMin ?? 0,
      larguraMax: o.larguraMax ?? 0,
      larguraZoom: !!o.larguraZoom,
      larguraFator: o.larguraFator ?? 1,
      viesZ: o.viesZ ?? 0,
    });
    return this.prims.length - 1;
  }

  /** Polígono preenchido com normal (descartado quando voltado para trás). */
  face(estilo: EstiloPrimitiva, papel: PapelPrimitiva, pts: ReadonlyArray<ArrayLike<number>>, normal: Vec3, o: OpcoesPrimitiva = {}): number {
    return this.nova('face', estilo, papel, pts, normal, o, 0);
  }

  /** Dois contornos com regra par-ímpar (o segundo é o furo). */
  anel(estilo: EstiloPrimitiva, papel: PapelPrimitiva, externo: ReadonlyArray<ArrayLike<number>>, interno: ReadonlyArray<ArrayLike<number>>, normal: Vec3, o: OpcoesPrimitiva = {}): number {
    return this.nova('anel', estilo, papel, externo.concat(interno), normal, o, externo.length);
  }

  /** Polilinha. */
  linha(estilo: EstiloPrimitiva, papel: PapelPrimitiva, pts: ReadonlyArray<ArrayLike<number>>, o: OpcoesPrimitiva = {}): number {
    return this.nova('linha', estilo, papel, pts, [0, 0, 0], o, 0);
  }

  /** Ponto (raio em px em `larguraMin`). */
  ponto(estilo: EstiloPrimitiva, papel: PapelPrimitiva, p: ArrayLike<number>, o: OpcoesPrimitiva = {}): number {
    return this.nova('ponto', estilo, papel, [p], [0, 0, 0], o, 0);
  }

  rotulo(r: Omit<RotuloModelo, 'rotor'> & { rotor?: boolean }): void {
    this.rots.push({ ...r, rotor: !!r.rotor });
  }

  /** Fecha o modelo. */
  construir(cfg: {
    limite: number;
    centro?: Vec3;
    luzDirecao: Vec3;
    distanciaPadrao: number;
    enquadramento: Enquadramento;
    meta?: Record<string, number>;
  }): Modelo3D {
    return {
      vertices: Float64Array.from(this.v),
      normais: Float64Array.from(this.nrm),
      referencias: Float64Array.from(this.ref),
      primitivas: this.prims,
      rotulos: this.rots,
      limite: cfg.limite,
      centro: cfg.centro || [0, 0, 0],
      luzDirecao: cfg.luzDirecao,
      distanciaPadrao: cfg.distanciaPadrao,
      enquadramento: cfg.enquadramento,
      meta: cfg.meta || {},
    };
  }
}

/** Ponto em coordenadas polares no plano da chapa: (r cos t, r sin t, z) — `pol` do protótipo. */
export function polar(r: number, t: number, z: number): [number, number, number] {
  return [r * Math.cos(t), r * Math.sin(t), z];
}
