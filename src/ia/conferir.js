/**
 * Conferência do cadastro pelo modelo de motores: compara o que foi digitado (ou lido da foto, do vídeo ou do PDF)
 * com o que motores parecidos têm, e sugere o que falta.
 *
 * Só avisa quando o número sai da faixa de 90 % dos motores de teste (5 % abaixo e 5 % acima ficam de fora): o
 * aviso é para conferir, não quer dizer que está errado. Motor diferente do comum existe.
 */
import * as calc from './rebobinagem.gerado.js';
import { alvosDe, entradaDaFisica, primeiroNumero } from './exemplos.js';
import { arred, avaliacao, espirasDoGrupo, fioDe, foraDaFaixa, preverMotor } from './prever.js';

const pct = (x) => Math.round(x * 100);

/** A ficha do que foi digitado, mesmo incompleta (o que falta vem 0 ou vazio). */
function fichaDoMotor(motor) {
  let leitura;
  try {
    leitura = calc.lerMotorSalvo(motor);
  } catch {
    return null;
  }
  let F = leitura?.ficha;
  if (!F) {
    try {
      F = calc.fichaTextoParaEntrada(leitura.fichaTexto);
    } catch {
      return null;
    }
  }
  return { F, leitura };
}

function entradaDaFicha(F) {
  return {
    tipo: F.tipo,
    ranhuras: F.ranhuras,
    polos: F.polos,
    diametro: F.diametro,
    pacote: F.pacote,
    tensao: F.tensao,
    frequencia: F.frequencia || 60,
    ligacao: F.ligacao,
    ramos: F.tipo === 'tri' ? F.ramos : 0,
    camada: F.camada,
    ramosMono: F.tipo === 'mono' ? F.ramos || undefined : undefined,
    bivolt: F.bivolt,
    partida: F.partida,
    saida: F.saida,
    rede: F.rede,
    potenciaKW: F.potenciaKW,
    corrente: F.corrente,
  };
}

/**
 * `motor` no formato do cadastro (o mesmo que o app salva). Devolve os avisos (campo, texto e o que seria o normal),
 * as sugestões para o que falta e quais campos passaram.
 */
export function conferirMotor(modelo, motor) {
  const lido = fichaDoMotor(motor);
  if (!lido) return { ok: false, codigo: 'leitura', mensagem: 'Não deu para ler o cadastro.' };
  const { F, leitura } = lido;
  if (foraDaFaixa({ ranhuras: F.ranhuras || 0, polos: F.polos || 0, diametro: F.diametro || 0, pacote: F.pacote || 0, tensao: F.tensao || 0, frequencia: F.frequencia || 0 })) {
    return { ok: false, codigo: 'fora_da_faixa', mensagem: 'Medidas fora do que existe em motor: confira ranhuras, polos, diâmetro e pacote.' };
  }
  const cv = leitura?.resumo?.potenciaCv > 0 ? leitura.resumo.potenciaCv : NaN;
  const corrente = primeiroNumero(motor?.amperagem);
  const extra = { marca: motor?.marca, cv, corrente };

  // Ficha completa: a física roda com a mesma ligação e camada do motor, como no treino
  let R = null;
  if (!(leitura?.faltando || []).length) {
    try {
      const r = calc.calcularFicha(F);
      if (r?.ok && r.N > 0 && r.kw > 0 && r.Vf > 0) R = r;
    } catch {
      R = null;
    }
  }
  const entrada = R ? entradaDaFisica(F, R) : entradaDaFicha(F);
  const av = avaliacao(modelo, entrada, extra);
  if (!av.ok) return av;
  const sugestao = preverMotor(modelo, entrada, extra);
  const s = sugestao.ok ? sugestao.sugestoes : {};
  const avisos = [];
  const conferidos = [];
  const tipo = av.tipo;

  if (R) {
    const reais = alvosDe(R, av.f, F, { cv, corrente, capacitor: motor?.auxiliar?.capacitor }, { semFiltro: true });
    const fora = (alvo) => {
      const p = av.v(alvo);
      if (!p || reais[alvo] === undefined || !Number.isFinite(p.m.q05)) return null;
      const r = reais[alvo] - p.y;
      if (r < p.m.q05) return { lado: 'baixo', r, p };
      if (r > p.m.q95) return { lado: 'alto', r, p };
      conferidos.push(alvo);
      return null;
    };

    const e = fora('espiras');
    if (e) {
      const reaisEsp = tipo === 'tri' ? [R.espirasBobina] : espirasDoGrupo(R, 0);
      const de = reaisEsp.map((x) => Math.max(1, Math.round(x * Math.exp(e.p.m.q05 - e.r))));
      const ate = reaisEsp.map((x) => Math.max(1, Math.round(x * Math.exp(e.p.m.q95 - e.r))));
      avisos.push({
        campo: 'espiras',
        codigo: 'espiras_' + e.lado,
        texto: `As espiras parecem ${e.lado === 'alto' ? 'altas' : 'baixas'} para esse núcleo e essa tensão: em motores parecidos ficam entre ${de.join('-')} e ${ate.join('-')}${tipo === 'tri' ? ' por bobina' : ''}. Confira se não trocou um número.`,
        esperado: { de, ate },
      });
    }
    // Com as espiras fora, o cobre na ranhura também sai fora: o aviso do fio só confundiria
    const c = e ? null : fora('cobre');
    if (c && R.fio?.area > 0) {
      const normal = R.fio.area * Math.exp(-c.r);
      const fio = fioDe(normal);
      avisos.push({
        campo: 'bitolaFio',
        codigo: 'fio_' + (c.lado === 'alto' ? 'grosso' : 'fino'),
        texto: `O fio parece ${c.lado === 'alto' ? 'grosso' : 'fino'} para essa ranhura com essas espiras: o comum seria perto de ${fio?.texto || arred(normal, 2) + ' mm²'}. Confira a bitola e os fios em mão.`,
        esperado: fio,
      });
    }
    if (tipo === 'tri') {
      const p = fora('passo');
      if (p) {
        const zp = F.ranhuras / F.polos;
        const comum = Math.max(1, Math.round((reais.passo - p.r) * zp));
        avisos.push({
          campo: 'passe',
          codigo: 'passo_fora',
          texto: `O passo ${R.passoY} é diferente do comum para ${F.ranhuras} ranhuras e ${F.polos} polos (o mais comum é 1:${comum}). Confira os passos.`,
          esperado: { passo: comum },
        });
      }
      const r = av.v('ramos');
      if (r && reais.ramos !== undefined) {
        if (Math.abs(reais.ramos - r.y) > 1.2) {
          avisos.push({
            campo: 'ligacao',
            codigo: 'ramos_fora',
            texto: `${R.ramos} ramos em paralelo é pouco comum para esse motor nessa tensão (o comum é ${Math.round(2 ** r.y)}). Confira a ligação dos grupos.`,
            esperado: { ramos: Math.round(2 ** r.y) },
          });
        } else conferidos.push('ramos');
      }
    } else {
      const a = fora('auxEspiras');
      if (a) {
        avisos.push({
          campo: 'auxiliar.espiras',
          codigo: 'aux_espiras_' + a.lado,
          texto: `As espiras do auxiliar parecem ${a.lado === 'alto' ? 'altas' : 'baixas'} perto das do principal. Em motores parecidos o auxiliar tem uns ${pct(Math.exp(reais.auxEspiras - a.r))} % das espiras do principal.`,
        });
      }
      const af = fora('auxFio');
      if (af) avisos.push({ campo: 'auxiliar.fio', codigo: 'aux_fio_fora', texto: `O fio do auxiliar parece ${af.lado === 'alto' ? 'grosso' : 'fino'} perto do principal. Confira a bitola do auxiliar.` });
      const cp = fora('capacitor');
      if (cp) {
        const uf = Math.round(Math.exp(reais.capacitor - cp.r));
        avisos.push({ campo: 'auxiliar.capacitor', codigo: 'capacitor_fora', texto: `O capacitor parece ${cp.lado === 'alto' ? 'grande' : 'pequeno'} para esse motor (o comum é perto de ${uf} µF). Confira o valor.`, esperado: { microfarads: uf } });
      }
    }
  }

  // Placa contra o núcleo: serve mesmo com o enrolamento incompleto
  const pt = av.v('potencia');
  if (pt && cv > 0) {
    const r = Math.log(cv) - pt.y;
    if (r < pt.m.q05 || r > pt.m.q95) {
      avisos.push({
        campo: 'potencia',
        codigo: 'potencia_fora',
        texto: `A potência da placa (${arred(cv, 2)} cv) foge do que esse núcleo costuma ter (perto de ${arred(Math.exp(pt.y), 2)} cv). Confira a placa ou o diâmetro e o pacote.`,
        esperado: { cv: arred(Math.exp(pt.y), 2) },
      });
    } else conferidos.push('potencia');
  }
  const co = av.v('corrente');
  if (co && corrente > 0) {
    const r = Math.log(corrente) - co.y;
    if (r < co.m.q05 || r > co.m.q95) {
      avisos.push({ campo: 'amperagem', codigo: 'corrente_fora', texto: `A corrente (${corrente} A) foge do comum para essa potência e tensão (perto de ${arred(Math.exp(co.y), 1)} A). Confira a placa.`, esperado: { amperes: arred(Math.exp(co.y), 1) } });
    } else conferidos.push('corrente');
  }

  // O que falta: sugestões do modelo
  const sugestoes = {};
  const temEspiras = tipo === 'tri' ? F.espirasTri > 0 : (F.espirasPrincipal || []).some((x) => x > 0);
  if (!temEspiras && s.espiras) sugestoes.espiras = s.espiras;
  const temFio = tipo === 'tri' ? F.awgTri > 0 : F.awgPrincipal > 0;
  if (!temFio && s.fio) sugestoes.fio = s.fio;
  if (tipo === 'tri' && !(F.passosTri || []).length && s.passo) sugestoes.passo = s.passo;
  if (tipo === 'mono') {
    if (!(F.espirasAux || []).some((x) => x > 0) && s.auxiliar) sugestoes.auxiliar = s.auxiliar;
    if (!(F.awgAux > 0) && s.fioAuxiliar) sugestoes.fioAuxiliar = s.fioAuxiliar;
    if (!motor?.auxiliar?.capacitor && s.capacitor) sugestoes.capacitor = s.capacitor;
  }
  if (!(cv > 0) && s.potencia) sugestoes.potencia = s.potencia;
  if (!(corrente > 0) && s.corrente) sugestoes.corrente = s.corrente;

  return { ok: true, tipo, avisos, sugestoes, conferidos, completo: !!R };
}
