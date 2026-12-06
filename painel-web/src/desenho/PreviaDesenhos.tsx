/**
 * Prévia ao vivo dos desenhos no cadastro e na edição de motor: planificado, circular, esquema elétrico,
 * placa e 3D, feitos com o que o admin digitou (a mesma conta do app). Nada aqui é salvo.
 */
import * as React from 'react';
import { CircleDashed, ListOrdered, Minus, Plus, RotateCcw } from 'lucide-react';
import { geometria, ligacaoGrupos, sequenciaLigacao, tresD, type ResultadoFicha } from '@/rebobinagem';
import type { FormMotor } from '@/lib/motorForm';
import { cn } from '@/lib/cn';
import { Bloco } from '@/components/ui/cartao';
import { Aviso, FalhaAoCarregar } from '@/components/ui/diversos';
import { abrirDialogo } from '@/components/dialogos';
import { lerDesenhoAntigo } from '@/lib/api';
import { mensagemDeErro } from '@/lib/util';
import { Botao } from '@/components/ui/botao';
import { Filtros, Segmentado } from '@/components/ui/segmentado';
import { analisarForm, analisarMotorSalvo, fichaTextoDeForm, ferroDe, type AnaliseForm } from './ficha';
import { visaoDoFechamento, type Visao } from './fechamento';
import { DesenhoSvg, LegendaFases, type FocoDesenho } from './DesenhoSvg';
import { CAMERA_PADRAO, Vista3D, type CameraVista } from './Vista3D';

type VistaDesenho = 'planificado' | 'circular' | 'esquema' | 'placa' | '3d';
const VISTAS: { valor: VistaDesenho; texto: string }[] = [
  { valor: 'planificado', texto: 'Planificado' },
  { valor: 'circular', texto: 'Circular' },
  { valor: 'esquema', texto: 'Esquema elétrico' },
  { valor: 'placa', texto: 'Placa' },
  { valor: '3d', texto: '3D' },
];

type Lado = 'lado' | 'ligacoes' | 'tras';
const CAMERAS: Record<Lado, CameraVista> = {
  lado: CAMERA_PADRAO,
  ligacoes: { giro: 0.2, inclinacao: 0.12, zoom: 1 },
  tras: { giro: Math.PI + 0.2, inclinacao: 0.12, zoom: 1 },
};

/** Só refaz a conta quando muda algo que entra no desenho (digitar nas observações ou nas etiquetas não refaz). */
function useAnalise(f: FormMotor): AnaliseForm {
  const chave = React.useMemo(() => JSON.stringify([fichaTextoDeForm({ ...f, observacoes: '' }), f.marca, f.modelo]), [f]);
  const fRef = React.useRef(f);
  fRef.current = f;
  const atrasada = React.useDeferredValue(chave);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return React.useMemo(() => analisarForm(fRef.current), [atrasada]);
}

/** Largura do elemento, acompanhando a janela. */
function useLargura<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = React.useRef<T>(null);
  const [w, setW] = React.useState(0);
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setW(el.clientWidth);
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

export function PreviaDesenhos({ form }: { form: FormMotor }) {
  const a = useAnalise(form);
  const ferro = React.useMemo(() => (a.estado === 'pronto' ? ferroDe(a.F) : null), [a]);
  return (
    <Bloco titulo="Desenho do enrolamento" sub="Feito com o que está digitado, como no app. Muda sozinho enquanto você preenche; nada aqui é salvo.">
      <PainelDesenhos a={a} ferro={ferro} onde="form" />
    </Bloco>
  );
}

/**
 * Motor do app antigo: os desenhos saem do enrolamento escrito em texto, como o app faz
 * (com os valores que faltavam supostos e avisados). Só para ver.
 */
export function DesenhosDoMotorSalvo({ motor }: { motor: Record<string, unknown> }) {
  const a = React.useMemo(() => analisarMotorSalvo(motor), [motor]);
  const ferro = React.useMemo(() => (a.estado === 'pronto' ? ferroDe(a.F) : null), [a]);
  return (
    <Bloco titulo="Desenho do enrolamento" sub="Feito com o enrolamento escrito no cadastro antigo, como o app faz. Só para ver.">
      <PainelDesenhos a={a} ferro={ferro} onde="salvo" />
    </Bloco>
  );
}

type Onde = 'form' | 'salvo' | 'acervo';
type Ferro = ReturnType<typeof ferroDe>;

/** Os desenhos de uma análise já feita (formulário, motor antigo ou ficha do acervo), ou o motivo de não haver desenho. */
export function PainelDesenhos({ a, ferro, onde }: { a: AnaliseForm; ferro: Ferro | null; onde: Onde }) {
  if (a.estado !== 'pronto' || !ferro) return a.estado !== 'pronto' ? <SemDesenho a={a} onde={onde} /> : null;
  return (
    <div className="grid gap-4">
      {a.suposicoes?.length ? <AvisoSupostos lista={a.suposicoes} /> : null}
      <Desenhos R={a.R} ferro={ferro} />
    </div>
  );
}

/** "N valores foram supostos para desenhar", com a lista ao abrir (o mesmo texto do app). */
function AvisoSupostos({ lista }: { lista: NonNullable<Extract<AnaliseForm, { estado: 'pronto' }>['suposicoes']> }) {
  return (
    <Aviso>
      <p className="m-0">{lista.length === 1 ? '1 valor foi suposto' : `${lista.length} valores foram supostos`} para desenhar. Confira no motor.</p>
      <details className="mt-1.5">
        <summary className="cursor-pointer text-[13px] font-medium text-texto select-none">Ver quais</summary>
        <ul className="m-0 mt-2 grid list-disc gap-1 pl-5 text-[13px] leading-5 text-texto2">
          {lista.map((x) => (
            <li key={`${x.campo}${x.codigo}`}>{x.texto}</li>
          ))}
        </ul>
      </details>
    </Aviso>
  );
}

const TEXTO_FALTAM: Record<Onde, [string, string]> = {
  form: ['Faltam dados para desenhar', 'Complete o que está na lista e o desenho aparece sozinho.'],
  salvo: ['Faltam dados para desenhar', 'O cadastro antigo não tem tudo o que o desenho precisa. Para completar, abra o motor no app e toque em Editar.'],
  acervo: ['Esta ficha está incompleta', 'A ficha não tem tudo o que o desenho precisa.'],
};

function SemDesenho({ a, onde }: { a: Exclude<AnaliseForm, { estado: 'pronto' }>; onde: Onde }) {
  if (a.estado === 'sem-desenho') {
    return (
      <div>
        <Aviso>{a.motivo}: o app ainda não faz o desenho automático deste tipo de motor. Os dados da ficha continuam valendo.</Aviso>
      </div>
    );
  }
  if (a.estado === 'inconsistente') {
    return (
      <div>
        <Aviso tipo="erro">{onde === 'acervo' ? `Os dados desta ficha não fecham um enrolamento: ${a.erro}` : a.erro || 'Os dados não fecham. Confira ranhuras, polos e passos.'}</Aviso>
      </div>
    );
  }
  const [titulo, sub] = TEXTO_FALTAM[onde];
  return (
    <div>
      <p className="m-0 text-sm font-medium text-texto">{titulo}</p>
      <p className="m-0 mt-0.5 text-[13px] text-texto2">{sub}</p>
      {a.faltas.length ? (
        <ul className="m-0 mt-3 grid list-none gap-2 p-0">
          {a.faltas.map((x) => (
            <li key={`${x.campo}${x.codigo}`} className="flex items-start gap-2 text-sm text-texto2">
              <CircleDashed className="mt-0.5 size-4 shrink-0 text-mudo" aria-hidden />
              {x.texto}
            </li>
          ))}
        </ul>
      ) : a.erro ? (
        <p className="m-0 mt-3 flex items-start gap-2 text-sm text-texto2">
          <CircleDashed className="mt-0.5 size-4 shrink-0 text-mudo" aria-hidden />
          {a.erro}
        </p>
      ) : null}
    </div>
  );
}

/**
 * O desenho de ligação feito à mão no app antigo (o mesmo SVG do PDF), em fundo branco como no papel.
 * Fica numa imagem: o que estiver escrito nele nunca roda como código.
 */
export function DesenhoAMao({ id }: { id: string }) {
  const [svg, setSvg] = React.useState<string | null | undefined>(undefined);
  const [erro, setErro] = React.useState<string | null>(null);
  const [recarga, setRecarga] = React.useState(0);
  React.useEffect(() => {
    let vivo = true;
    setErro(null);
    lerDesenhoAntigo(id)
      .then((r) => vivo && setSvg(r?.svg ?? null))
      .catch((e) => vivo && setErro(mensagemDeErro(e, 'Não foi possível abrir o desenho agora.')));
    return () => {
      vivo = false;
    };
  }, [id, recarga]);
  const url = React.useMemo(() => (svg ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` : null), [svg]);
  const alt = 'Desenho de ligação feito à mão no app antigo';
  const ampliar = () =>
    url &&
    abrirDialogo({
      titulo: 'Desenho feito à mão',
      largo: true,
      corpo: (
        <div className="overflow-auto rounded-lg border border-borda bg-white p-2">
          <img src={url} alt={alt} className="mx-auto block h-auto w-full min-w-[560px]" />
        </div>
      ),
    });
  return (
    <Bloco titulo="Desenho feito à mão" sub="Desenhado no app antigo. Só para ver: o painel não muda este desenho.">
      {erro ? (
        <FalhaAoCarregar mensagem={erro} tentar={() => setRecarga((n) => n + 1)} />
      ) : svg === undefined ? (
        <div className="h-48 animate-pulse rounded-lg bg-superficie2" aria-label="Carregando o desenho" />
      ) : url ? (
        <button
          type="button"
          onClick={ampliar}
          aria-label="Ampliar o desenho feito à mão"
          className="block w-full cursor-zoom-in rounded-lg border border-borda bg-white p-2 transition-[border-color] hover:border-borda-forte"
        >
          <img src={url} alt={alt} className="mx-auto block h-auto max-h-[460px] w-full object-contain" />
        </button>
      ) : (
        <p className="m-0 text-sm text-texto2">O motor está marcado com desenho, mas o desenho guardado está vazio.</p>
      )}
    </Bloco>
  );
}

function Desenhos({ R, ferro }: { R: ResultadoFicha; ferro: Ferro }) {
  const [vista, setVista] = React.useState<VistaDesenho>('circular');
  const [fase, setFase] = React.useState<number | null>(null);
  const [grupo, setGrupo] = React.useState<number | null>(null);
  const [mola, setMola] = React.useState(true);
  const [opcao, setOpcao] = React.useState(0);
  const [invertido, setInvertido] = React.useState(false);
  const [lado, setLado] = React.useState<Lado>('lado');
  const [camera, setCamera] = React.useState<CameraVista>(CAMERAS.lado);
  const [caixa, largura] = useLargura<HTMLDivElement>();

  // Se o motor mudou de forma (outro número de grupos ou de fases), o destaque antigo não vale mais.
  const forma = `${R.mono}-${R.Z}-${R.polos}-${R.grupos.length}`;
  React.useEffect(() => {
    setGrupo(null);
    setFase(null);
  }, [forma]);

  const foco: FocoDesenho = React.useMemo(() => (grupo !== null ? { grupo } : fase !== null ? { fase } : null), [grupo, fase]);
  const ramos = React.useMemo(() => ligacaoGrupos(R), [R]);
  const planificado = React.useMemo(() => (vista === 'planificado' ? geometria.desenharPlanificado(R, { retas: !mola, larguraDisponivel: 660 }) : null), [R, vista, mola]);
  const circ = React.useMemo(() => (vista === 'circular' ? geometria.desenharCircular(R, ramos, { mola }) : null), [R, ramos, vista, mola]);
  const infoFoco = React.useMemo(() => (circ ? geometria.focoCircular(R, ramos, circ.grupos) : null), [R, ramos, circ]);
  const visao = React.useMemo(() => (vista === 'esquema' || vista === 'placa' ? visaoDoFechamento(R, opcao, invertido) : null), [R, vista, opcao, invertido]);
  const modelo = React.useMemo(() => (vista === '3d' ? tresD.construirEnrolamento3D(R, ferro) : null), [R, ferro, vista]);
  const grupoAtivo = infoFoco && grupo !== null ? (infoFoco.grupos.find((g) => g.grupo === grupo) ?? null) : null;

  const nomesFase = R.mono ? ['Principal', 'Auxiliar'] : ['U', 'V', 'W'];
  // Com um grupo em destaque, nenhum chip de fase fica marcado.
  const valorFase = grupo !== null ? '' : fase !== null ? String(fase) : 'tudo';
  const chipsFase = (
    <Filtros
      rotulo="Mostrar no desenho"
      opcoes={[{ valor: 'tudo', texto: 'Tudo' }, ...nomesFase.map((n, i) => ({ valor: String(i), texto: n }))]}
      valor={valorFase}
      aoMudar={(v) => {
        setGrupo(null);
        setFase(v === 'tudo' || v === valorFase ? null : Number(v));
      }}
    />
  );
  const formaBobinas = (
    <Segmentado<'mola' | 'retas'>
      rotulo="Forma das bobinas"
      opcoes={[
        { valor: 'mola', texto: 'Bobinas em mola' },
        { valor: 'retas', texto: 'Linhas retas' },
      ]}
      valor={mola ? 'mola' : 'retas'}
      aoMudar={(v) => setMola(v === 'mola')}
    />
  );

  // Clique no circular: acha o grupo pelo ângulo (a ranhura i fica em -90 + (i + 0,5)·360/Z graus), como no app.
  const clicarCircular = (x: number, y: number) => {
    if (!infoFoco || !circ) return;
    const dx = x - circ.centro;
    const dy = y - circ.centro;
    if (Math.hypot(dx, dy) < 150) return;
    const ang = ((Math.atan2(dy, dx) * 180) / Math.PI + 90 + 360) % 360;
    const i = Math.floor(ang / (360 / R.Z)) % R.Z;
    const g = infoFoco.grupos.find((x2) => x2.ranhuras.includes(i));
    setFase(null);
    setGrupo(g && g.grupo !== grupo ? g.grupo : null);
  };

  return (
    <div ref={caixa} className="grid min-w-0 gap-4">
      <Filtros rotulo="Desenho" opcoes={VISTAS} valor={vista} aoMudar={setVista} />
      {R.avisos.length ? <Aviso tipo="alerta">{R.avisos[0].texto}</Aviso> : null}

      {vista === 'planificado' && planificado ? (
        <>
          <div className="flex flex-wrap items-center gap-3">
            {chipsFase}
            {formaBobinas}
          </div>
          <div className="overflow-x-auto rounded-lg border border-borda bg-superficie p-2">
            <DesenhoSvg desenho={planificado} foco={foco} monofasico={R.mono} className="min-w-[640px]" />
          </div>
          <LegendaFases monofasico={R.mono} />
          {largura && largura < 680 ? <p className="m-0 text-xs text-mudo">Role para o lado para ver o desenho todo.</p> : null}
        </>
      ) : null}

      {vista === 'circular' && circ ? (
        <>
          <div className="flex flex-wrap items-center gap-3">
            {chipsFase}
            {formaBobinas}
          </div>
          <div className="mx-auto w-full max-w-[560px]">
            <DesenhoSvg desenho={circ} foco={foco} monofasico={R.mono} aoClicar={clicarCircular} />
          </div>
          <LegendaFases monofasico={R.mono} />
          {grupoAtivo ? (
            <div className="rounded-lg border border-borda bg-superficie2/60 px-4 py-3">
              <p className="m-0 text-sm font-medium text-texto">{grupoAtivo.rotulo}</p>
              {grupoAtivo.linhas.map((l, i) => (
                <p key={i} className="m-0 mt-0.5 text-[13px] text-texto2">
                  {l}
                </p>
              ))}
            </div>
          ) : (
            <p className="m-0 text-xs text-mudo">Clique num grupo do desenho, ou escolha abaixo, para ver só ele.</p>
          )}
          {infoFoco?.grupos.length ? (
            <div role="group" aria-label="Grupos" className="flex flex-wrap gap-1.5">
              {infoFoco.grupos.map((g) => (
                <button
                  key={g.chave}
                  type="button"
                  aria-pressed={grupo === g.grupo}
                  onClick={() => {
                    setFase(null);
                    setGrupo(grupo === g.grupo ? null : g.grupo);
                  }}
                  className={cn(
                    'h-7 cursor-pointer rounded-md border px-2.5 text-xs whitespace-nowrap transition-colors',
                    grupo === g.grupo ? 'border-texto bg-texto font-medium text-fundo' : 'border-borda bg-superficie text-texto2 hover:border-borda-forte hover:text-texto',
                  )}
                >
                  {g.nome}
                </button>
              ))}
            </div>
          ) : null}
        </>
      ) : null}

      {vista === 'esquema' && visao ? <Esquema visao={visao} mono={R.mono} opcao={opcao} aoMudarOpcao={setOpcao} invertido={invertido} aoInverter={setInvertido} /> : null}
      {vista === 'placa' && visao ? <Placas visao={visao} mono={R.mono} /> : null}

      {vista === '3d' && modelo ? (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <Segmentado<Lado>
              rotulo="Vista"
              opcoes={[
                { valor: 'lado', texto: 'De lado' },
                { valor: 'ligacoes', texto: 'Ligações' },
                { valor: 'tras', texto: 'Por trás' },
              ]}
              valor={lado}
              aoMudar={(v) => {
                setLado(v);
                setCamera(CAMERAS[v]);
              }}
            />
            {chipsFase}
          </div>
          <Vista3D
            modelo={modelo}
            altura={Math.round(Math.min(largura || 480, 480) * 0.85)}
            camera={camera}
            cameraInicial={CAMERAS[lado]}
            aoMudarCamera={setCamera}
            foco={foco}
            descricao={`Enrolamento em 3D com ${R.Z} ranhuras e ${R.polos} polos. Arraste para girar.`}
          />
          <div className="flex flex-wrap items-center gap-2">
            <Botao tipo="secundario" tamanho="icone-pequeno" icone={<Minus />} aria-label="Afastar" onClick={() => setCamera((c) => ({ ...c, zoom: Math.max(0.6, c.zoom / 1.25) }))} />
            <Botao tipo="secundario" tamanho="icone-pequeno" icone={<Plus />} aria-label="Aproximar" onClick={() => setCamera((c) => ({ ...c, zoom: Math.min(8, c.zoom * 1.25) }))} />
            <Botao tipo="texto" tamanho="pequeno" icone={<RotateCcw />} onClick={() => setCamera(CAMERAS[lado])}>
              Voltar ao começo
            </Botao>
            <span className="text-xs text-mudo">Arraste para girar. Ctrl + roda do mouse aproxima.</span>
          </div>
          <LegendaFases monofasico={R.mono} />
          <Sequencia
            R={R}
            ramos={ramos}
            aoEscolher={(f) => {
              setGrupo(null);
              setFase(f);
            }}
          />
        </>
      ) : null}
    </div>
  );
}

/** Escolha da tensão (tri) ou da ligação (mono), quando há mais de uma. */
function Opcoes({ visao, mono, opcao, aoMudarOpcao }: { visao: Visao; mono: boolean; opcao: number; aoMudarOpcao: (n: number) => void }) {
  if (visao.rotulos.length < 2) return null;
  return (
    <div className="grid gap-1.5">
      <span className="text-xs font-medium tracking-wide text-mudo uppercase">{mono ? 'Ligação' : 'Tensão da rede'}</span>
      <Segmentado
        rotulo={mono ? 'Ligação' : 'Tensão da rede'}
        opcoes={visao.rotulos.map((t, i) => ({ valor: String(i), texto: t }))}
        valor={String(visao.selecionada ?? opcao)}
        aoMudar={(v) => aoMudarOpcao(Number(v))}
      />
    </div>
  );
}

function Esquema({
  visao,
  mono,
  opcao,
  aoMudarOpcao,
  invertido,
  aoInverter,
}: {
  visao: Visao;
  mono: boolean;
  opcao: number;
  aoMudarOpcao: (n: number) => void;
  invertido: boolean;
  aoInverter: (v: boolean) => void;
}) {
  return (
    <>
      <div className="flex flex-wrap items-end gap-4">
        <Opcoes visao={visao} mono={mono} opcao={opcao} aoMudarOpcao={aoMudarOpcao} />
        {mono && visao.variante === 'seis-cabos' ? (
          <div className="grid gap-1.5">
            <span className="text-xs font-medium tracking-wide text-mudo uppercase">Sentido de rotação</span>
            <Segmentado<'normal' | 'invertido'>
              rotulo="Sentido de rotação"
              opcoes={[
                { valor: 'normal', texto: 'Normal' },
                { valor: 'invertido', texto: 'Invertido' },
              ]}
              valor={invertido ? 'invertido' : 'normal'}
              aoMudar={(v) => aoInverter(v === 'invertido')}
            />
          </div>
        ) : null}
      </div>
      {visao.titulo ? <p className="m-0 text-sm font-medium text-texto">{visao.titulo}</p> : null}
      {visao.esquema ? (
        <div className="mx-auto w-full max-w-[640px] rounded-lg border border-borda bg-superficie p-2">
          <DesenhoSvg desenho={visao.esquema} monofasico={mono} />
        </div>
      ) : null}
      {visao.legendaEsquema && !visao.metades ? <p className="m-0 text-xs text-mudo">{visao.legendaEsquema}</p> : null}
      {visao.texto ? <p className="m-0 text-sm text-texto2">{visao.texto}</p> : null}
      {visao.fraseCapacitor ? <p className="m-0 text-sm text-texto2">{visao.fraseCapacitor}</p> : null}
      {visao.dicas ? <p className="m-0 text-[13px] text-texto2">{visao.dicas}</p> : null}
      {visao.linhas.length ? (
        <dl className="m-0 grid gap-2">
          {visao.linhas.map((l, i) => (
            <div key={i} className="grid gap-0.5 sm:grid-cols-[minmax(0,14rem)_1fr] sm:gap-3">
              <dt className="text-[13px] text-mudo">{l.titulo}</dt>
              <dd className="m-0 text-sm text-texto">{l.valor}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {visao.metades ? (
        <>
          <p className="m-0 text-sm font-medium text-texto">{visao.metades.titulo}</p>
          <div className="mx-auto w-full max-w-[640px] rounded-lg border border-borda bg-superficie p-2">
            <DesenhoSvg desenho={visao.metades.desenho} monofasico={mono} />
          </div>
          {visao.legendaEsquema ? <p className="m-0 text-xs text-mudo">{visao.legendaEsquema}</p> : null}
        </>
      ) : null}
    </>
  );
}

function Placas({ visao, mono }: { visao: Visao; mono: boolean }) {
  if (!visao.placas.length) return <p className="m-0 text-sm text-texto2">Este motor não tem placa de bornes desenhada.</p>;
  return (
    <>
      <p className="m-0 text-sm text-texto2">Como as pontes ficam na caixa de ligação, para cada tensão.</p>
      <div className="grid grid-cols-2 gap-3">
        {visao.placas.map((p, i) => (
          <figure key={i} className="m-0 grid content-start gap-1.5">
            <figcaption className="text-[13px] text-texto2">{p.titulo}</figcaption>
            <div className="rounded-lg border border-borda bg-superficie p-2">
              <DesenhoSvg desenho={p.desenho} monofasico={mono} />
            </div>
          </figure>
        ))}
      </div>
    </>
  );
}

/** A ordem de ligar os grupos, ramo por ramo (a "Sequência de ligação" do app). Clicar numa linha destaca a fase. */
function Sequencia({ R, ramos, aoEscolher }: { R: ResultadoFicha; ramos: ReturnType<typeof ligacaoGrupos>; aoEscolher: (fase: number) => void }) {
  const itens = React.useMemo(() => {
    const linhas = sequenciaLigacao(R, ramos);
    const fases: number[] = [];
    ramos.forEach((ramosDaFase, f) => ramosDaFase.forEach(() => fases.push(f)));
    const vistos = new Map<string, number>();
    const total = new Map<string, number>();
    linhas.forEach((l) => total.set(l.rotulo, (total.get(l.rotulo) ?? 0) + 1));
    return linhas.map((l, i) => {
      const n = (vistos.get(l.rotulo) ?? 0) + 1;
      vistos.set(l.rotulo, n);
      return { ...l, rotulo: (total.get(l.rotulo) ?? 0) > 1 ? `${l.rotulo}, ramo ${n}` : l.rotulo, fase: fases[i] ?? 0 };
    });
  }, [R, ramos]);
  return (
    <details className="group rounded-lg border border-borda">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm font-medium text-texto select-none">
        <ListOrdered className="size-4 text-mudo" aria-hidden />
        Sequência de ligação
        <span className="ml-auto text-xs font-normal text-mudo group-open:hidden">Mostrar</span>
        <span className="ml-auto hidden text-xs font-normal text-mudo group-open:inline">Esconder</span>
      </summary>
      <div className="border-t border-borda px-4 py-3">
        {itens.length ? (
          <>
            <p className="m-0 mb-2 text-[13px] text-texto2">Ligue os grupos nesta ordem. Cada linha é um ramo da fase: de onde o fio entra, por onde passa e onde sai.</p>
            <ol className="m-0 grid list-none gap-1 p-0">
              {itens.map((p, i) => (
                <li key={i}>
                  <button type="button" onClick={() => aoEscolher(p.fase)} className="w-full cursor-pointer rounded-md px-2 py-1.5 text-left transition-colors hover:bg-superficie2">
                    <span className="block text-sm font-medium text-texto">{p.rotulo}</span>
                    <span className="block text-[13px] text-texto2">{p.texto}</span>
                  </button>
                </li>
              ))}
            </ol>
          </>
        ) : (
          <p className="m-0 text-sm text-texto2">Este motor não tem sequência de ligação.</p>
        )}
      </div>
    </details>
  );
}
