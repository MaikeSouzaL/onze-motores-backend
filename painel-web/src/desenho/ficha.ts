/**
 * Do formulário de motor do painel para a ficha de cálculo, igual ao cadastro do app
 * (features/motores/cadastro/formulario.ts): o desenho sai do que o admin digitou, sem salvar nada.
 */
import { calcularFicha, CODIGOS_DE_FALTA, conferirFaltas, fichaTextoParaEntrada, type Faltante, type FichaEntrada, type FichaTexto, type ResultadoFicha } from '@/rebobinagem';
import { numeroDe, potenciaEmCv, type FormMotor } from '@/lib/motorForm';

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
    const ps = f.passosTri.filter((x) => numeroDe(x) > 1).map((x) => `1:${Math.round(numeroDe(x))}`);
    Object.assign(o, {
      xTp: ps.join(', '),
      xTe: f.espirasTri,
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

export type AnaliseForm =
  | { estado: 'pronto'; R: ResultadoFicha; F: FichaEntrada }
  | { estado: 'faltam'; faltas: Faltante[]; erro: string | null }
  | { estado: 'inconsistente'; erro: string }
  | { estado: 'sem-desenho'; motivo: string };

/** O que dá para desenhar com o formulário como está agora. Nunca lança exceção. */
export function analisarForm(f: FormMotor): AnaliseForm {
  const motivo = motivoSemDesenho([f.marca, f.modelo].filter(Boolean).join(' '));
  if (motivo) return { estado: 'sem-desenho', motivo };
  try {
    const F = fichaDeForm(f);
    const faltas = conferirFaltas(F);
    if (faltas.length) return { estado: 'faltam', faltas, erro: null };
    const R = calcularFicha(F);
    if (R.ok === false) {
      if (CODIGOS_DE_FALTA.includes(R.codigo)) return { estado: 'faltam', faltas: [], erro: R.erro };
      return { estado: 'inconsistente', erro: R.erro };
    }
    return { estado: 'pronto', R, F };
  } catch {
    return { estado: 'inconsistente', erro: 'Os dados não fecham. Confira ranhuras, polos e passos.' };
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
