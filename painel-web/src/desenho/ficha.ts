/**
 * Do formulário de motor do painel para a ficha de cálculo, igual ao cadastro do app
 * (features/motores/cadastro/formulario.ts): o desenho sai do que o admin digitou, sem salvar nada.
 */
import {
  calcularComNome,
  comOutraVelocidade,
  comRanhurasProvaveis,
  conferirFaltas,
  fichaTextoParaEntrada,
  leituraCom,
  lerMotorSalvo,
  polosDaRotacao,
  type Analise,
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

/** Tipo de duas velocidades ou de polo sombreado: tem quadro de como ligar mesmo sem os dados do desenho. */
export type TipoDaPlaca = TipoLigacaoEspecial | 'dahlander';

/**
 * O que a tela mostra. A decisão é a mesma do app (`rebobinagem/analise.ts`): motor com os dados sempre tem desenho.
 * `suposicoes`: valores que a leitura do cadastro antigo ou da ficha do acervo completou para desenhar.
 * `soDesenho`: voltagem, espiras ou fio faltam e entraram com um valor qualquer; as espiras de `R` não são as do motor.
 */
export type AnaliseForm =
  | { estado: 'pronto'; R: ResultadoFicha; F: FichaEntrada; suposicoes: Suposicao[]; soDesenho: boolean }
  | { estado: 'faltam'; faltas: Faltante[]; erro: string | null; especial?: TipoDaPlaca }
  | { estado: 'inconsistente'; erro: string; especial?: TipoDaPlaca };

const NAO_FECHA = 'Os dados não fecham. Confira ranhuras, polos e passos.';

/** Do resultado da biblioteca para o que a tela usa. */
export function paraTela(a: Analise): AnaliseForm {
  if (a.R && a.F) return { estado: 'pronto', R: a.R, F: a.F, suposicoes: a.suposicoes, soDesenho: a.soDesenho };
  // Tipo tirado do nome do motor: não dá para saber se é o triângulo ou o estrela por dentro (por fora ligam igual).
  const especial = a.fichaBruta.especial ?? (a.especial === 'dc' ? 'dahlander' : a.especial);
  if (a.estado === 'inconsistente') return { estado: 'inconsistente', erro: a.erro ?? NAO_FECHA, especial };
  return { estado: 'faltam', faltas: a.faltando, erro: a.erro, especial };
}

/** O que dá para desenhar com o formulário como está agora. Nunca lança exceção. */
export function analisarForm(f: FormMotor): AnaliseForm {
  const nome = [f.marca, f.modelo].filter(Boolean).join(' ');
  const analisar = (ranhuras?: number): Analise => {
    const texto = fichaTextoDeForm(ranhuras ? { ...f, ranhuras: String(ranhuras) } : f);
    const F = comOutraVelocidade(fichaTextoParaEntrada(texto), f.rotacao, f.frequencia);
    const faltando = conferirFaltas(F);
    const leitura: LeituraMotor = {
      ficha: faltando.length ? null : F,
      fichaTexto: texto,
      faltando,
      suposicoes: [],
      resumo: { tipo: F.tipo, polos: F.polos, ranhuras: F.ranhuras, potenciaCv: 0, gerador: false, polosDaPlaca: polosDaRotacao(f.rotacao, f.frequencia) || undefined },
    };
    const a = calcularComNome(leitura, F, nome);
    // Polos que não batem com a rotação da placa: é o primeiro aviso da prévia (igual ao app).
    const polos = conferirPolos(f.polos, f.rotacao, f.frequencia, a.especial);
    if (!polos) return a;
    if (a.R) return { ...a, R: { ...a.R, avisos: [{ codigo: 'polos_contra_rotacao', texto: polos.texto }, ...a.R.avisos] } };
    return a.erro ? { ...a, erro: `${a.erro} ${polos.texto}` } : a;
  };
  try {
    return paraTela(comRanhurasProvaveis(analisar(), analisar));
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
  const texto = (v: unknown): string => (typeof v === 'string' || typeof v === 'number' ? String(v) : '');
  const nome = [m.marca, m.modelo, m.fase].map(texto).filter(Boolean).join(' ');
  const analisar = (ranhuras?: number): Analise => {
    const L = lerMotorSalvo({ ...resto, ...(ranhuras ? { canal: String(ranhuras) } : {}), fase: m.fase ?? '' });
    const lida = fichaTextoParaEntrada(L.fichaTexto);
    const F = comOutraVelocidade(lida, texto(m.rotacao), texto(m.frequencia));
    return calcularComNome(F === lida ? L : leituraCom(L, F), F, nome);
  };
  try {
    return paraTela(comRanhurasProvaveis(analisar(), analisar));
  } catch {
    return { estado: 'inconsistente', erro: NAO_FECHA };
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
