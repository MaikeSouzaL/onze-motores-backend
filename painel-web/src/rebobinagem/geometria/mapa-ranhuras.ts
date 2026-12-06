/**
 * Mapa de ranhuras: o que entra em cada ranhura. Porte de `slotMap` (HTML:1449-1455).
 * No protótipo é uma grade HTML; aqui são dados (uma lista de ranhuras, cada uma com seus itens).
 */
import { EnrolamentoDesenho } from '../tipos';
import { nomesFases } from '../ligacao';

export interface ItemRanhura {
  /** Índice em `R.grupos` e nome dele ("U1"). */
  grupo: number;
  nomeGrupo: string;
  fase: number;
  /** Índice em `R.bobinas`. */
  bobina: number;
  /** A corrente entra (⊗) ou sai (⊙) nesta ranhura. */
  entra: boolean;
  simbolo: '⊗' | '⊙';
  espiras: number;
}

export interface RanhuraMapa {
  /** Ranhura de 0 a Z-1; `numero` é o que se mostra (1 a Z). */
  indice: number;
  numero: number;
  /** Vazio: a ranhura não recebe nenhuma bobina (o protótipo escreve "vazia"). */
  vazia: boolean;
  itens: ItemRanhura[];
}

export interface MapaRanhuras {
  titulo: string;
  descricao: string;
  ranhuras: RanhuraMapa[];
}

export const TEXTO_MAPA_RANHURAS =
  'O que entra em cada ranhura: o grupo, o sentido da corrente (⊗ entra, ⊙ sai) e as espiras. Ranhuras vizinhas do mesmo enrolamento com o mesmo sinal formam um polo.';

export function desenharMapaRanhuras(R: EnrolamentoDesenho): MapaRanhuras {
  const Z = R.Z;
  const nm = nomesFases(R.mono);
  const cont = [0, 0, 0];
  const nomes: string[] = [];
  R.grupos.forEach((g, gi) => {
    cont[g.fase]++;
    nomes[gi] = nm[g.fase] + cont[g.fase];
  });
  const celulas: ItemRanhura[][] = [];
  for (let i = 0; i < Z; i++) celulas.push([]);
  const item = (ci: number, entra: boolean): ItemRanhura => {
    const c = R.bobinas[ci];
    return {
      grupo: c.grupo,
      nomeGrupo: nomes[c.grupo],
      fase: c.fase,
      bobina: ci,
      entra,
      simbolo: entra ? '⊗' : '⊙',
      espiras: c.espiras ?? 0,
    };
  };
  R.bobinas.forEach((c, ci) => {
    celulas[c.a % Z].push(item(ci, c.sinal > 0));
    celulas[c.b % Z].push(item(ci, c.sinal < 0));
  });
  return {
    titulo: 'Mapa de ranhuras',
    descricao: TEXTO_MAPA_RANHURAS,
    ranhuras: celulas.map((itens, i) => ({ indice: i, numero: i + 1, vazia: itens.length === 0, itens })),
  };
}
