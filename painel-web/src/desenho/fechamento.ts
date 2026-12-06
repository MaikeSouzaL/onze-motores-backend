/** O fechamento (tri, mono ou gerador) num só formato, como no app (componentes/detalhe/fechamento.ts). */
import { fraseCapacitor, geometria, type ResultadoFicha } from '@/rebobinagem';
import type { Desenho } from '@/rebobinagem/geometria/primitivas';
import type { PlacaMotor } from '@/rebobinagem/geometria/placa';

export type Visao = {
  tipo: 'trifasico' | 'monofasico' | 'gerador';
  titulo: string;
  texto: string;
  dicas: string;
  rotulos: string[];
  selecionada: number;
  ramosPossiveis: number[];
  esquema: Desenho | null;
  legendaEsquema: string;
  metades: { titulo: string; desenho: Desenho } | null;
  placas: PlacaMotor[];
  fraseCapacitor: string;
  linhas: { titulo: string; valor: string }[];
  variante?: string;
};

export function visaoDoFechamento(R: ResultadoFicha, opcao: number, invertido: boolean): Visao {
  const f = geometria.desenharFechamento(R, { opcao, invertido });
  const base: Visao = {
    tipo: f.tipo,
    titulo: '',
    texto: '',
    dicas: '',
    rotulos: [],
    selecionada: 0,
    ramosPossiveis: [],
    esquema: null,
    legendaEsquema: '',
    metades: null,
    placas: [],
    fraseCapacitor: '',
    linhas: [],
  };
  if (f.tipo === 'trifasico') {
    const x = f.fechamento;
    return {
      ...base,
      titulo: x.titulo,
      texto: x.texto,
      dicas: x.dicas,
      rotulos: x.rotulos,
      selecionada: x.selecionada,
      ramosPossiveis: x.ramosPossiveis,
      esquema: x.esquema,
      legendaEsquema: x.legendaEsquema,
      metades: x.metades,
      placas: x.placas,
    };
  }
  if (f.tipo === 'monofasico') {
    const x = f.fechamento;
    return {
      ...base,
      titulo: x.titulo,
      texto: x.texto,
      rotulos: x.opcoes.map((o) => o.rotulo),
      selecionada: x.selecionada,
      esquema: x.esquema,
      metades: x.interno ? { titulo: x.interno.titulo, desenho: x.interno.desenho } : null,
      legendaEsquema: x.interno?.legenda ?? '',
      placas: x.placas,
      fraseCapacitor: fraseCapacitor(R, true),
      variante: x.variante,
    };
  }
  const g = f.fechamento;
  const t = g.tri;
  return {
    ...base,
    titulo: g.titulo,
    texto: g.texto,
    dicas: t?.dicas ?? '',
    rotulos: t?.rotulos ?? [],
    selecionada: t?.selecionada ?? 0,
    ramosPossiveis: t?.ramosPossiveis ?? [],
    esquema: t?.esquema ?? null,
    legendaEsquema: t?.legendaEsquema ?? '',
    metades: t?.metades ?? null,
    placas: t?.placas ?? [],
    linhas: g.linhas,
  };
}
