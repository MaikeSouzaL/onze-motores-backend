/**
 * Do formulário de motor do painel para a ficha de cálculo, igual ao cadastro do app
 * (features/motores/cadastro/formulario.ts): o desenho sai do que o admin digitou, sem salvar nada.
 */
import {
  calcularFicha,
  CODIGOS_DE_FALTA,
  conferirFaltas,
  fichaTextoParaEntrada,
  geometria,
  lerMotorSalvo,
  type Faltante,
  type FichaEntrada,
  type FichaTexto,
  type LeituraMotor,
  type MotorSalvo,
  type ResultadoFicha,
  type Suposicao,
  type TipoLigacaoEspecial,
} from '@/rebobinagem';
import { conferirPolos, espirasVariam, extrasDeForm, linhasTri, numeroDe, potenciaEmCv, type FormMotor } from '@/lib/motorForm';

/** Primeiro número de cada grupo separado por barra ("220/380" → [220, 380]). */
function primeiroDeCadaGrupo(v: string): number[] {
  return v
    .split('/')
    .map((g) => numeroDe((g.match(/\d+(?:[.,]\d+)?/) ?? [''])[0]))
    .filter((x) => x > 0);
}

/** O formulário no formato de texto da ficha (o mesmo que o app monta no cadastro). */
export function fichaTextoDeForm(f: FormMotor): FichaTexto {
  const mono = f.fase === 'mono';
  const tensoes = primeiroDeCadaGrupo(f.voltagem);
  // Bivolt calcula pela menor tensão (as metades em paralelo); os outros pela primeira escrita.
  const tensao = tensoes.length ? (mono && f.bivolt && tensoes.length > 1 ? Math.min(...tensoes) : tensoes[0]) : 0;
  const linhasP = f.principal.filter((p) => numeroDe(p.x) > 1);
  const linhasA = f.aux.filter((p) => numeroDe(p.x) > 1);
  const passos = (l: { x: string }[]) => l.map((p) => `1:${Math.round(numeroDe(p.x))}`).join(', ');
  const espiras = (l: { e: string }[]) => l.map((p) => String(Math.round(numeroDe(p.e)))).join(', ');
  const o: FichaTexto = {
    xtipo: f.fase,
    xBivolt: mono && f.bivolt,
    // Grupos opostos (de frente) nos ramos ou nas metades do bivolt: a prévia liga como o app.
    xDist: f.distribuicao === 'opostos' && (mono ? f.bivolt : true) ? 'opostos' : '',
    ...extrasDeForm(f),
    xObs: f.observacoes,
    xCap: f.capacitor,
    xsb: f.sb,
    xst: f.st,
    xsh: f.sh,
    xZ: f.ranhuras,
    xPolos: f.polos,
    xV: tensao ? String(tensao) : '',
    xf: f.frequencia,
    xP: String(potenciaEmCv(f.potencia) || ''),
    xI: String(numeroDe((f.amperagem.match(/\d+(?:[.,]\d+)?/) ?? [''])[0]) || ''),
    xD: f.diametro,
    xL: f.pacote,
  };
  if (mono) {
    Object.assign(o, {
      xMp: passos(linhasP),
      xMe: espiras(linhasP),
      xMawg: f.fioPrincipal.awg,
      xMk: f.fioPrincipal.k || '1',
      xAp: passos(linhasA),
      xAe: espiras(linhasA),
      xAawg: f.fioAux.awg,
      xAk: f.fioAux.k || '1',
      xPartida: f.partida,
      xRede: f.rede,
      xSaida: f.saida,
    });
  } else {
    const linhas = linhasTri(f);
    const ps = linhas.map((l) => `1:${Math.round(numeroDe(l.x))}`);
    Object.assign(o, {
      xTp: ps.join(', '),
      xTe: espirasVariam(linhas) ? linhas.map((l) => l.e).join(', ') : f.espirasTri,
      xTawg: f.fioTri.awg,
      xTk: f.fioTri.k || '1',
      xTcam: f.camada,
      xTa: f.ramos || '1',
      xLig: f.ligacao,
      xPontas: f.pontas || '6',
    });
  }
  return o;
}

export const fichaDeForm = (f: FormMotor): FichaEntrada => fichaTextoParaEntrada(fichaTextoDeForm(f));

const SEM_DESENHO = /dahlander|dupla velocidade|bif[aá]sico|ventilador|exaustor/i;

/** Motores que o app ainda não desenha sozinho (o mesmo critério do app). */
export function motivoSemDesenho(texto: string): string | null {
  const m = texto.match(SEM_DESENHO);
  if (!m) return null;
  const t = m[0].toLowerCase();
  if (t.startsWith('dahl') || t.startsWith('dupla')) return 'Dahlander';
  if (t.startsWith('bif')) return 'Bifásico';
  return 'Motor de ventilador';
}

/** `suposicoes`: valores que a leitura do cadastro antigo ou da ficha do acervo completou para desenhar (como no app). */
export type AnaliseForm =
  | { estado: 'pronto'; R: ResultadoFicha; F: FichaEntrada; suposicoes?: Suposicao[] }
  | { estado: 'faltam'; faltas: Faltante[]; erro: string | null }
  | { estado: 'inconsistente'; erro: string }
  | { estado: 'sem-desenho'; motivo: string; especial?: string };

const NAO_FECHA = 'Os dados não fecham. Confira ranhuras, polos e passos.';

/** O que dá para desenhar com o formulário como está agora. Nunca lança exceção. */
export function analisarForm(f: FormMotor): AnaliseForm {
  // Dahlander e polo sombreado escolhidos no cadastro: sem desenho automático, com a tabela de cada velocidade.
  const especial = extrasDeForm(f).xEspecial;
  const motivo = geometria.especialSemDesenho(especial as TipoLigacaoEspecial) ?? motivoSemDesenho([f.marca, f.modelo].filter(Boolean).join(' '));
  if (motivo) return { estado: 'sem-desenho', motivo, especial };
  try {
    const F = fichaDeForm(f);
    const faltas = conferirFaltas(F);
    if (faltas.length) return { estado: 'faltam', faltas, erro: null };
    const R = calcularFicha(F);
    // Polos que não batem com a rotação da placa: é o primeiro aviso da prévia (igual ao app).
    const polos = conferirPolos(f.polos, f.rotacao, f.frequencia, especial);
    if (R.ok === false) {
      if (CODIGOS_DE_FALTA.includes(R.codigo)) return { estado: 'faltam', faltas: [], erro: R.erro };
      return { estado: 'inconsistente', erro: polos ? `${R.erro} ${polos.texto}` : R.erro };
    }
    if (polos) R.avisos.unshift({ codigo: 'polos_contra_rotacao', texto: polos.texto });
    return { estado: 'pronto', R, F };
  } catch {
    return { estado: 'inconsistente', erro: NAO_FECHA };
  }
}

/** De uma leitura (motor salvo ou ficha do acervo) para o desenho: o mesmo `calcularLeitura` do app. Nunca lança exceção. */
export function analisarLeitura(L: LeituraMotor, motivo: string | null): AnaliseForm {
  if (motivo) return { estado: 'sem-desenho', motivo };
  if (!L.ficha) return { estado: 'faltam', faltas: L.faltando, erro: null };
  try {
    const R = calcularFicha(L.ficha);
    if (R.ok === false) {
      if (CODIGOS_DE_FALTA.includes(R.codigo)) return { estado: 'faltam', faltas: L.faltando, erro: R.erro };
      return { estado: 'inconsistente', erro: R.erro };
    }
    return { estado: 'pronto', R, F: L.ficha, suposicoes: L.suposicoes };
  } catch {
    return { estado: 'inconsistente', erro: NAO_FECHA };
  }
}

/**
 * Motor do app antigo, como está gravado (o enrolamento só em texto: canal, passe "10-12", espiras "60-60", fio "1x20"...).
 * Igual ao `analisarMotor` do app: lê os textos com `lerMotorSalvo`, completa o que der com valores supostos e avisa.
 * Motor com `bobinagem` (cadastro novo) não passa por aqui: o formulário já tem o enrolamento.
 */
export function analisarMotorSalvo(m: MotorSalvo & { marca?: unknown; modelo?: unknown }): AnaliseForm {
  const { bobinagem: _novo, ...resto } = m;
  const motivo = motivoSemDesenho([m.marca, m.modelo, m.fase].filter(Boolean).map(String).join(' '));
  try {
    return analisarLeitura(lerMotorSalvo({ ...resto, fase: m.fase ?? '' }), motivo);
  } catch {
    return motivo ? { estado: 'sem-desenho', motivo } : { estado: 'inconsistente', erro: NAO_FECHA };
  }
}

/** Medidas do ferro para o 3D (sem elas, o 3D usa proporções padrão). */
export function ferroDe(F: FichaEntrada) {
  return {
    diametro: F.diametro || undefined,
    pacote: F.pacote || undefined,
    ranhuraAltura: F.ranhuraAltura || undefined,
    ranhuraBoca: F.ranhuraBoca || undefined,
    ranhuraFundo: F.ranhuraFundo || undefined,
  };
}
