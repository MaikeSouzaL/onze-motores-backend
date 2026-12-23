/**
 * Dahlander: o esquema elétrico de cada velocidade. As duas metades de cada fase aparecem uma embaixo da outra, com o
 * cabo da alta rotação (4, 5 ou 6) saindo do meio. O que é feito por dentro do motor sai tracejado.
 */
import type { EnrolamentoDesenho } from '../tipos';
import { ligacaoGrupos, MEIO_DAHLANDER } from '../ligacao';
import type { OpcaoFechamentoTri } from './esquemas';
import { Desenho, Folha } from './primitivas';
import type { GradePlaca, LigacaoPlaca } from './placa';

/** As duas velocidades, na ordem dos botões: baixa e alta. */
export function opcoesDahlander(R: EnrolamentoDesenho): OpcaoFechamentoTri[] {
  return [
    { titulo: 'Baixa rotação', tensao: R.tensao, metades: 1, modo: R.ligacao === 'Y' ? 'Y' : 'D', r: '1', s: '2', t: '3', unir: '', velocidade: 'baixa', polos: R.polos },
    { titulo: 'Alta rotação', tensao: R.tensao, metades: 2, modo: 'Y', arranjo: 'P', r: '4', s: '5', t: '6', unir: '1, 2 e 3 juntos', velocidade: 'alta', polos: R.polos / 2 },
  ];
}

/** Grade e ligações da placa de bornes de cada velocidade. */
export function placaDahlander(i: number): { grade: GradePlaca; ligacoes: LigacaoPlaca[] } {
  const grade: GradePlaca = [
    [4, 5, 6],
    [1, 2, 3],
  ];
  if (i === 0) {
    return {
      grade,
      ligacoes: [
        [[1], 'L1'],
        [[2], 'L2'],
        [[3], 'L3'],
      ],
    };
  }
  return { grade, ligacoes: [[[4], 'L1'], [[5], 'L2'], [[6], 'L3'], [[1, 2, 3]]] };
}

export function desenharDahlander(R: EnrolamentoDesenho, velocidade: 'baixa' | 'alta'): Desenho {
  const F = new Folha();
  const W = ligacaoGrupos(R);
  const X = [66, 182, 298];
  const alta = velocidade === 'alta';
  const n = Math.max(1, ...W.flatMap((brs) => brs.map((b) => b.passos.length)));
  const bh = Math.max(11, Math.min(18, 96 / n - 4));
  const alto = n * (bh + 4) - 4;
  const yTopo = 34;
  const y0 = 76;
  const yMeio = y0 + alto + 24;
  const y1 = yMeio + 24;
  const yFim = y1 + alto + 26;
  X.forEach((x, ph) => {
    const [cima, baixo] = W[ph];
    const caixas = (passos: typeof cima.passos, topo: number): void => {
      passos.forEach((st, j) => {
        const y = topo + j * (bh + 4);
        F.retangulo(x - 10, y, 20, bh, 'caixa-grupo', { fase: ph, grupo: st.grupo }, 2.5);
        F.texto(x, y + bh / 2 + 3.6, st.num, 'numero-caixa');
        F.circulo(x, st.entra ? y : y + bh, 2.2, 'marca-ponta', { fase: ph });
        if (j < passos.length - 1) F.fio(`M${x} ${y + bh}v4`);
      });
    };
    F.fio(`M${x} ${yTopo}V${y0}M${x} ${y0 + alto}V${y1}M${x} ${y1 + alto}V${yFim}`);
    caixas(cima.passos, y0);
    caixas(baixo.passos, y1);
    F.etiqueta(x, 54, cima.inicio);
    F.no(x, yTopo);
    F.no(x, yFim);
    if (alta) {
      // A rede entra pelo meio de cada fase: R no 4, S no 5 e T no 6.
      const rede = 'RST'[MEIO_DAHLANDER[ph] - 4];
      F.fio(`M${x - 34} ${yMeio}H${x}`);
      F.texto(x - 42, yMeio + 4, rede, 'nota');
      F.no(x, yMeio);
    } else {
      F.fio(`M${x} 22V${yTopo}`);
      F.texto(x, 15, 'RST'[ph], 'nota');
    }
    F.etiqueta(x + (alta ? 14 : 0), yMeio, MEIO_DAHLANDER[ph]);
  });
  if (alta) {
    F.fio(`M${X[0]} ${yTopo}H${X[2]}`);
    F.texto(X[1], 20, '1, 2 e 3 juntos', 'legenda');
  }
  if (R.ligacao === 'Y') {
    F.fio(`M${X[0]} ${yFim}H${X[2]}`, true);
    F.texto(X[1], yFim + 16, 'Tracejado: ponto estrela, feito por dentro do motor', 'legenda');
    return F.desenho(364, yFim + 26, `Esquema elétrico do Dahlander na ${velocidade} rotação.`);
  }
  X.forEach((x, i) => {
    if (i < 2) F.fio(`M${x} ${yFim}H${x + 52}V${yTopo}H${X[i + 1]}`, true);
    else F.fio(`M${x} ${yFim}V${yFim + 12}H8V${yTopo}H${X[0]}`, true);
  });
  F.texto(X[1], yFim + 28, 'Tracejado: ligação feita por dentro do motor', 'legenda');
  return F.desenho(364, yFim + 38, `Esquema elétrico do Dahlander na ${velocidade} rotação.`);
}
