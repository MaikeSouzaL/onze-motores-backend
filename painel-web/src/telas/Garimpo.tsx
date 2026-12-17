/**
 * Garimpo do YouTube (16/12/2026): o servidor procura vídeos de rebobinagem pela API oficial do YouTube, a IA assiste
 * cada um pelo link, ouve e transcreve a fala e tira os dados de todos os motores do vídeo. O da busca geral espera o
 * admin conferir aqui (aprova: vira ficha do acervo, com o canal e o link; ou recusa).
 *
 * Canais preferidos (pedido do dono, 16/12): o admin cola o link dos canais que quer ver primeiro; o garimpo vê todos
 * os vídeos deles na ordem da lista e o motor novo entra no acervo sozinho. O que já temos (no acervo ou no app) fica
 * na aba "Já temos" e não entra de novo.
 */
import * as React from 'react';
import { ChevronDown, ChevronUp, ExternalLink, Pause, Pickaxe, Play, Plus, RefreshCw, Search, Trash2, Tv } from 'lucide-react';
import { api } from '@/lib/api';
import { dataBR, mensagemDeErro, numero, plural, quando } from '@/lib/util';
import { useCarregar } from '@/lib/usarDados';
import { Botao } from '@/components/ui/botao';
import { Campo } from '@/components/ui/campo';
import { Cartao, CartaoCorpo, CartaoTopo } from '@/components/ui/cartao';
import { Avatar, Aviso, Dados, Esqueleto, FalhaAoCarregar, Vazio } from '@/components/ui/diversos';
import { Selo } from '@/components/ui/selo';
import { Filtros } from '@/components/ui/segmentado';
import { LinhaClicavel, SetaLinha, Tabela, Td, Th } from '@/components/ui/tabela';
import { LinhaInterruptor } from '@/components/ui/interruptor';
import { Cabecalho } from '@/components/pagina';
import { abrirDialogo, avisar, confirmar } from '@/components/dialogos';

type Situacao = 'pendente' | 'aprovado' | 'repetido' | 'recusado' | 'sem-dados' | 'achado' | 'lendo' | 'erro' | 'fora';
type Fala = { inicio?: number; fim?: number; texto: string };
type Fio = number[];
type Enrolamento = { n: string; es?: number[]; ps?: number[]; f?: Fio[]; cm?: string; lg?: string; bg?: number; gf?: number };
type Ficha = {
  m?: string;
  t?: 'm' | 't';
  cv?: number;
  cvt?: string;
  p?: number;
  v?: string;
  hz?: number;
  z?: number;
  di?: number;
  l?: number;
  cap?: string;
  cod?: string;
  in?: number;
  rpm?: number;
  e?: Enrolamento[];
};
type Video = {
  _id: string;
  videoId: string;
  youtubeId?: string;
  numeroDoMotor?: number;
  motoresNoVideo?: number;
  pedacos?: number;
  pedacosLidos?: number;
  transcricao?: Fala[];
  decididoPor?: string;
  titulo?: string;
  canal?: string;
  publicadoEm?: string;
  duracaoSeg?: number;
  consulta?: string;
  preferido?: boolean;
  situacao: Situacao;
  motivo?: string;
  ficha?: Ficha;
  resumo?: string;
  falta?: string[];
  duvidas?: string[];
  maisDeUmMotor?: boolean;
  parecidoCom?: string[];
  modeloIA?: string;
  erro?: string;
  lidoEm?: string;
  decididoEm?: string;
  motivoRecusa?: string;
  acervoChave?: string;
  updatedAt?: string;
};
type Busca = { _id: string; tipo: 'busca' | 'canal' | 'preferido'; consulta?: string; achados?: number; novos?: number; servem?: number; erro?: string; createdAt: string };
type Estado = {
  ligado: boolean;
  temChaveYoutube: boolean;
  chaveRecusada: boolean;
  iaLigada: boolean;
  desligado: boolean;
  janela: { de: number; ate: number; passoMin?: number };
  hoje: { buscas: number; limiteBuscas: number; paginasCanais?: number; limitePaginasCanais?: number; videos: number; limiteVideos: number };
  cotaYoutubeAcabouHoje: boolean;
  iaPausadaAte: string | null;
  rodando: boolean;
  ultimoPasso: string | null;
  ultimoResultado: string | null;
  ultimoErro: { em: string; mensagem: string } | null;
  porSituacao: Partial<Record<Situacao, number>>;
  ultimasBuscas: Busca[];
  /** O que a IA ainda vai assistir (só os canais da lista, ou a fila toda). */
  filaParaIA?: number;
  /** O botão "Adicionar motores" (17/12): quantos entraram no acervo, quantos vídeos a IA assistiu e por que parou. */
  lote?: { pedidos: number; adicionados: number; assistidos: number; paginas: number; rodando: boolean; inicio: string; fim: string | null; ultimo: string | null; motivo: string | null } | null;
  /** Ajustes do painel (17/12): só os canais da lista e quantos vídeos a IA assiste por dia. */
  ajustes?: { soCanais: boolean; videosPorDia: number; padraoVideosPorDia: number; maxVideosPorDia: number };
};
type Lista = { data: Video[]; total: number };
type Canal = {
  _id: string;
  canalId: string;
  titulo: string;
  handle?: string;
  foto?: string;
  videosNoCanal?: number;
  posicao: number;
  pausado?: boolean;
  vistoTudo?: boolean;
  vistos?: number;
  ultimaVez?: string;
  /** Última conferência dos vídeos novos (a 1ª página do canal, toda noite). */
  novosEm?: string;
  /** Vídeos novos que o canal pôs depois de entrar na lista. */
  novosAchados?: number;
  ultimoNovoEm?: string;
  erro?: string;
  videos: Partial<Record<Situacao, number>>;
  /** Vídeos deste canal que a IA já assistiu até o fim. */
  assistidos?: number;
};

const ABAS: Array<{ valor: Situacao; texto: string }> = [
  { valor: 'pendente', texto: 'Para conferir' },
  { valor: 'aprovado', texto: 'Aprovados' },
  { valor: 'repetido', texto: 'Já temos' },
  { valor: 'recusado', texto: 'Recusados' },
  { valor: 'sem-dados', texto: 'Sem dados' },
  { valor: 'achado', texto: 'Na fila' },
  { valor: 'erro', texto: 'Com erro' },
  { valor: 'fora', texto: 'Fora' },
];
const VAZIO: Record<Situacao, string> = {
  pendente: 'Nenhuma ficha esperando conferência. O garimpo lê novos vídeos de madrugada.',
  aprovado: 'Nenhuma ficha aprovada ainda.',
  repetido: 'Nenhum motor repetido. O que já está no acervo ou no app aparece aqui e não entra de novo.',
  recusado: 'Nenhum vídeo recusado.',
  'sem-dados': 'Nenhum vídeo sem dados.',
  achado: 'A fila está vazia: na próxima rodada o garimpo vê se os canais da lista têm vídeo novo.',
  lendo: 'Nenhum vídeo sendo lido agora.',
  erro: 'Nenhum vídeo com erro.',
  fora: 'Nenhum vídeo ficou de fora.',
};
const NOME_ENROLAMENTO: Record<string, string> = { prin: 'Principal', auxi: 'Auxiliar', trif: 'Trifásico', enro: 'Enrolamento', exci: 'Excitação' };
const CAMPO: Record<string, string> = {
  marca: 'marca',
  modelo: 'modelo',
  potencia: 'potência',
  rotacao: 'rotação',
  voltagem: 'tensão',
  frequencia: 'frequência',
  amperagem: 'corrente',
  pacote: 'pacote',
  diametro: 'diâmetro',
  canal: 'ranhuras',
  passe: 'passo',
  espiras: 'espiras',
  bitolaFio: 'fio',
  ligacao: 'ligação',
  bobinagem: 'bobinagem',
  auxiliar: 'auxiliar',
};

const miniatura = (id: string) => `https://i.ytimg.com/vi/${encodeURIComponent(id)}/mqdefault.jpg`;
const linkDoVideo = (id: string, seg?: number) => `https://www.youtube.com/watch?v=${encodeURIComponent(id)}${seg ? `&t=${Math.floor(seg)}s` : ''}`;
/** O id do vídeo no YouTube: o 2º, 3º... motor de um vídeo tem "<id>~2" no registro. */
const idDoYoutube = (v: Video) => v.youtubeId || v.videoId;

/** 75 → "1:15"; 3725 → "1:02:05" (o momento da fala no vídeo). */
function momento(s = 0) {
  const t = Math.max(0, Math.floor(s));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const seg = String(t % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${seg}` : `${m}:${seg}`;
}
const virgula = (n: number) => String(n).replace('.', ',');

function duracao(s?: number) {
  if (!s) return '—';
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const seg = s % 60;
  return h ? `${h} h ${m} min` : m ? `${m} min${seg ? ` ${seg} s` : ''}` : `${seg} s`;
}

function textoFio(f: Fio) {
  const [qtd, awg, mm, al] = f;
  const medida = mm !== undefined ? `${virgula(mm)} mm (AWG ${awg})` : `AWG ${awg}`;
  return `${qtd > 1 ? `${qtd} × ` : ''}${medida}${al ? ' alumínio' : ''}`;
}

function DadosDaFicha({ f }: { f: Ficha }) {
  return (
    <div className="space-y-3">
      <div className="overflow-hidden rounded-xl border border-borda">
        <Dados
          linhas={[
            f.m ? ['Marca', f.m] : null,
            f.cod ? ['Modelo', f.cod] : null,
            ['Tipo', f.t === 'm' ? 'Monofásico' : 'Trifásico'],
            f.cvt || f.cv ? ['Potência', f.cvt || `${virgula(f.cv as number)} cv`] : null,
            f.p ? ['Polos', f.p] : null,
            f.rpm ? ['Rotação', `${f.rpm} rpm`] : null,
            f.z ? ['Ranhuras', f.z] : null,
            f.v ? ['Tensão', `${f.v} V`] : null,
            f.hz ? ['Frequência', `${f.hz} Hz`] : null,
            f.in ? ['Corrente', `${virgula(f.in)} A`] : null,
            f.l ? ['Pacote', `${virgula(f.l)} mm`] : null,
            f.di ? ['Diâmetro interno', `${virgula(f.di)} mm`] : null,
            f.cap ? ['Capacitor', f.cap] : null,
          ]}
        />
      </div>
      {(f.e ?? []).map((e, i) => (
        <div key={i} className="overflow-hidden rounded-xl border border-borda">
          <p className="m-0 border-b border-borda px-4 py-2 text-[13px] font-medium text-texto">{NOME_ENROLAMENTO[e.n] ?? e.n}</p>
          <Dados
            linhas={[
              e.es?.length ? ['Espiras', e.es.join(' / ')] : null,
              e.ps?.length ? ['Passo', e.ps.map((p) => `1:${p}`).join(', ')] : null,
              e.f?.length ? ['Fio', e.f.map(textoFio).join(' + ')] : null,
              e.cm ? ['Camadas', e.cm === 'dupla' ? 'Dupla' : e.cm === 'mista' ? 'Mista' : 'Única'] : null,
              e.gf ? ['Grupos por fase', e.gf] : null,
              e.bg ? ['Bobinas por grupo', e.bg] : null,
              e.lg ? ['Ligação', e.lg] : null,
            ]}
          />
        </div>
      ))}
    </div>
  );
}

/** Campo do motivo da recusa: guarda o texto fora do React para o botão do diálogo ler. */
function CampoMotivo({ aoMudar }: { aoMudar: (v: string) => void }) {
  const [v, setV] = React.useState('');
  return (
    <Campo
      id="motivo-recusa"
      rotulo="Motivo (opcional)"
      valor={v}
      max={300}
      placeholder="Ex.: os números são de outro motor"
      aoDigitar={(t) => {
        setV(t);
        aoMudar(t);
      }}
    />
  );
}

/** O que é falado no vídeo, como a IA transcreveu: cada trecho abre o vídeo naquele momento. Vem do detalhe do vídeo. */
function OQueFoiFalado({ v }: { v: Video }) {
  const det = useCarregar<Video>(async () => ((await api.get(`/v2/admin/garimpo/videos/${v._id}`)) as { data: Video }).data, [v._id]);
  if (!v.lidoEm && !v.pedacosLidos) return null;
  if (!det.dados) return det.erro ? <FalhaAoCarregar mensagem={det.erro} tentar={det.carregar} /> : <Esqueleto linhas={2} />;
  const falas = (det.dados.transcricao ?? []).filter((f) => f?.texto);
  if (!falas.length) return <p className="m-0 text-sm text-mudo">A IA não transcreveu fala neste vídeo (lido antes da transcrição, ou o vídeo não tem fala).</p>;
  const id = idDoYoutube(v);
  return (
    <details className="group overflow-hidden rounded-xl border border-borda">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-2.5 text-sm font-medium text-texto">
        O que foi falado no vídeo
        <span className="flex items-center gap-1.5 text-xs font-normal text-mudo">
          {numero(falas.length)} {falas.length === 1 ? 'trecho' : 'trechos'}
          <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden />
        </span>
      </summary>
      <ol className="m-0 max-h-80 list-none space-y-2 overflow-y-auto border-t border-borda p-4">
        {falas.map((f, i) => (
          <li key={i} className="flex gap-3 text-sm leading-6">
            <a href={linkDoVideo(id, f.inicio)} target="_blank" rel="noopener noreferrer" className="shrink-0 font-medium tabular-nums text-acento hover:underline" title="Abrir o vídeo neste momento">
              {momento(f.inicio)}
            </a>
            <span className="text-texto2">{f.texto}</span>
          </li>
        ))}
      </ol>
    </details>
  );
}

function Detalhe({ v }: { v: Video }) {
  const id = idDoYoutube(v);
  const repetido = v.situacao === 'repetido';
  return (
    <div className="space-y-4">
      <a href={linkDoVideo(id)} target="_blank" rel="noopener noreferrer" className="group block overflow-hidden rounded-xl border border-borda">
        <img src={miniatura(id)} alt="" className="aspect-video w-full bg-superficie2 object-cover" loading="lazy" />
        <span className="flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium text-acento group-hover:underline">
          <ExternalLink className="size-4" aria-hidden /> Abrir no YouTube
        </span>
      </a>
      <div className="overflow-hidden rounded-xl border border-borda">
        <Dados
          linhas={[
            ['Canal', v.canal || '—'],
            v.publicadoEm ? ['Publicado em', dataBR(v.publicadoEm)] : null,
            ['Duração', duracao(v.duracaoSeg)],
            v.consulta ? ['Achado pela busca', v.consulta] : null,
            v.motoresNoVideo && v.motoresNoVideo > 1 ? ['Motor', `${v.numeroDoMotor ?? 1} de ${v.motoresNoVideo} deste vídeo`] : null,
            v.pedacos && v.pedacos > 1 ? ['Assistido', `${v.pedacosLidos ?? 0} de ${v.pedacos} pedaços de 25 minutos`] : null,
            v.lidoEm ? ['Lido pela IA', `${quando(v.lidoEm)}${v.modeloIA ? ` (${v.modeloIA})` : ''}`] : null,
            v.motivo ? [repetido ? 'Já temos' : 'Por quê', v.motivo] : null,
            v.erro ? ['Erro', <span className="text-erro">{v.erro}</span>] : null,
            v.motivoRecusa ? ['Motivo da recusa', v.motivoRecusa] : null,
            v.decididoEm ? ['Conferido', v.decididoPor === 'garimpo' ? `entrou sozinho (canal preferido), ${quando(v.decididoEm)}` : quando(v.decididoEm)] : null,
          ]}
        />
      </div>
      {v.maisDeUmMotor && !v.motoresNoVideo ? <Aviso tipo="alerta">O vídeo mostra mais de um motor. Confira se os números são todos do mesmo.</Aviso> : null}
      {v.parecidoCom?.length ? (
        <Aviso tipo={repetido ? 'info' : 'alerta'}>
          {repetido ? 'A ficha que já temos no acervo' : 'Parece uma ficha que já está no acervo (mesmo tipo, ranhuras, polos e espiras)'}:{' '}
          {v.parecidoCom.map((c, i) => (
            <React.Fragment key={c}>
              {i ? ', ' : ''}
              <a href={`#/ficha/${encodeURIComponent(c)}`} className="font-medium underline">
                ver ficha
              </a>
            </React.Fragment>
          ))}
          .
        </Aviso>
      ) : null}
      {v.duvidas?.length ? <Aviso>A IA ficou em dúvida sobre: {v.duvidas.map((d) => CAMPO[d] ?? d).join(', ')}. Confira no vídeo.</Aviso> : null}
      {v.ficha ? (
        <div>
          <p className="m-0 mb-2 text-sm font-medium text-texto">O que a IA tirou do vídeo</p>
          <DadosDaFicha f={v.ficha} />
        </div>
      ) : null}
      <OQueFoiFalado v={v} />
      {v.situacao === 'aprovado' && v.acervoChave ? (
        <a href={`#/ficha/${encodeURIComponent(v.acervoChave)}`} className="inline-flex items-center gap-1.5 text-sm font-medium text-acento hover:underline">
          Ver a ficha no acervo
        </a>
      ) : null}
      {v.situacao === 'pendente' ? (
        <p className="m-0 text-sm leading-6 text-texto2">Aprovar coloca a ficha no acervo do app, com o nome do canal e o link do vídeo. Confira os números no vídeo antes.</p>
      ) : null}
    </div>
  );
}

const linkDoCanal = (c: Canal) => (c.handle?.startsWith('@') ? `https://www.youtube.com/${c.handle}` : `https://www.youtube.com/channel/${encodeURIComponent(c.canalId)}`);

/** Onde o canal está: o que o admin precisa saber numa linha. */
/** Como está o "Adicionar motores": rodando (com o último vídeo) ou o resultado, com o motivo de ter parado antes. */
function AvisoDoLote({ lote }: { lote: NonNullable<Estado['lote']> }) {
  const placar = `${numero(lote.adicionados)} de ${plural(lote.pedidos, 'motor', 'motores')} no acervo · ${plural(lote.assistidos, 'vídeo assistido', 'vídeos assistidos')}`;
  if (lote.rodando)
    return (
      <Aviso>
        <strong>Adicionando motores:</strong> {placar}.{lote.ultimo ? ` Último: ${lote.ultimo}.` : ' A IA está assistindo o primeiro vídeo.'} A tela se atualiza sozinha.
      </Aviso>
    );
  const completo = lote.adicionados >= lote.pedidos;
  return (
    <Aviso tipo={completo ? undefined : 'alerta'}>
      <strong>Adicionar motores terminou{lote.fim ? ` ${quando(lote.fim)}` : ''}:</strong> {placar}.{!completo && lote.motivo ? ` Parou porque ${lote.motivo}.` : ''}
    </Aviso>
  );
}

function situacaoDoCanal(c: Canal) {
  if (c.pausado) return 'Pausado: o garimpo não vê nem lê os vídeos dele';
  if (!c.vistos && !c.vistoTudo) return 'Ainda não começou · entra na próxima rodada';
  const novos = c.novosEm ? `procurou vídeos novos ${quando(c.novosEm)}` : 'procura vídeos novos toda noite';
  const achou = c.novosAchados ? ` · ${plural(c.novosAchados, 'vídeo novo achado', 'vídeos novos achados')}${c.ultimoNovoEm ? `, o último ${quando(c.ultimoNovoEm)}` : ''}` : '';
  if (c.vistoTudo) return `Lista do canal toda vista · ${novos}${achou}`;
  return `Vendo a lista do canal: ${numero(c.vistos ?? 0)}${c.videosNoCanal ? ` de ${numero(c.videosNoCanal)}` : ''} · ${novos}${achou}`;
}

function contagemDoCanal(c: Canal) {
  const v = c.videos;
  return [
    plural(c.assistidos ?? 0, 'vídeo assistido', 'vídeos assistidos'),
    v.achado ? `${numero(v.achado)} na fila` : null,
    v.pendente ? `${numero(v.pendente)} para conferir` : null,
    v.aprovado ? `${numero(v.aprovado)} no acervo` : null,
    v.repetido ? `${numero(v.repetido)} já temos` : null,
    v['sem-dados'] ? `${numero(v['sem-dados'])} sem dados` : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** Canais preferidos: o admin cola o link e o garimpo vê os vídeos deles antes de tudo, na ordem da lista. */
/** Ajustes do garimpo (pedido do dono, 17/12): só os canais da lista e quantos vídeos a IA assiste por dia. */
function Ajustes({ e, aoSalvar }: { e: Estado; aoSalvar: (novo: Estado) => void }) {
  const a = e.ajustes ?? { soCanais: true, videosPorDia: e.hoje.limiteVideos, padraoVideosPorDia: e.hoje.limiteVideos, maxVideosPorDia: 100 };
  const [videos, setVideos] = React.useState(String(a.videosPorDia));
  const [erro, setErro] = React.useState<string | null>(null);
  const [salvando, setSalvando] = React.useState<'canais' | 'videos' | null>(null);
  React.useEffect(() => setVideos(String(a.videosPorDia)), [a.videosPorDia]);

  async function salvar(corpo: { soCanais?: boolean; videosPorDia?: number }, qual: 'canais' | 'videos') {
    setSalvando(qual);
    try {
      const r = (await api.put('/v2/admin/garimpo/ajustes', corpo)) as { message?: string; data?: Estado };
      if (r.data) aoSalvar(r.data);
      avisar(r.message ?? 'Ajustes salvos.');
      return true;
    } catch (x) {
      avisar(mensagemDeErro(x, 'Não deu para salvar os ajustes agora.'), { erro: true });
      return false;
    } finally {
      setSalvando(null);
    }
  }

  function salvarVideos() {
    const n = Number(videos);
    if (!videos.trim() || !Number.isInteger(n) || n < 0 || n > a.maxVideosPorDia) {
      setErro(`Use um número de 0 a ${a.maxVideosPorDia}.`);
      return;
    }
    setErro(null);
    if (n !== a.videosPorDia) salvar({ videosPorDia: n }, 'videos');
  }

  const mudou = videos.trim() !== String(a.videosPorDia);
  return (
    <Cartao>
      <CartaoTopo titulo="Ajustes" sub="Valem a partir do próximo passo do garimpo." />
      <div className="border-t border-borda">
        <LinhaInterruptor
          id="so-canais"
          titulo="Só os canais da lista"
          texto={
            a.soCanais
              ? 'A IA assiste só os vídeos dos canais preferidos abaixo. Não procura outros vídeos no YouTube.'
              : 'Quando os canais da lista acabarem, o garimpo procura outros vídeos no YouTube pelas palavras de rebobinagem.'
          }
          ligado={a.soCanais}
          desabilitado={salvando === 'canais'}
          aoMudar={(v) => salvar({ soCanais: v }, 'canais')}
        />
      </div>
      <CartaoCorpo className="border-t border-borda">
        <form
          className="flex flex-col gap-2 sm:flex-row sm:items-start"
          onSubmit={(ev) => {
            ev.preventDefault();
            salvarVideos();
          }}
        >
          <Campo
            id="videos-por-dia"
            className="sm:w-56"
            rotulo="Vídeos por dia"
            valor={videos}
            max={3}
            modo="numeric"
            unidade="vídeos"
            filtro={(t) => t.replace(/\D/g, '').slice(0, 3)}
            erro={erro}
            aoDigitar={(t) => {
              setVideos(t);
              if (erro) setErro(null);
            }}
          />
          <Botao type="submit" tipo={mudou ? 'primario' : 'secundario'} carregando={salvando === 'videos'} disabled={!mudou} className="sm:mt-[26px]">
            Salvar
          </Botao>
        </form>
        <p className="mt-2 mb-0 text-[13px] leading-5 text-mudo">
          Quantos vídeos a IA assiste por noite, de 0 a {a.maxVideosPorDia}. Cada vídeo pode trazer mais de um motor; vídeo longo conta um por pedaço de 25 minutos. O Gemini grátis responde cerca de
          20 pedidos por dia em cada modelo: acima disso, o garimpo para e continua na noite seguinte.
        </p>
      </CartaoCorpo>
    </Cartao>
  );
}

function CanaisPreferidos({ temChave, soCanais, aoMudar }: { temChave: boolean; soCanais: boolean; aoMudar: () => void }) {
  const canais = useCarregar<Canal[]>(async () => ((await api.get('/v2/admin/garimpo/canais')) as { data: Canal[] }).data);
  const [link, setLink] = React.useState('');
  const [erroLink, setErroLink] = React.useState<string | null>(null);
  const [adicionando, setAdicionando] = React.useState(false);
  const [ocupado, setOcupado] = React.useState<string | null>(null);
  const lista = canais.dados ?? [];

  async function adicionar() {
    if (!link.trim()) {
      setErroLink('Cole o link do canal do YouTube.');
      return;
    }
    setAdicionando(true);
    setErroLink(null);
    try {
      const r = (await api.post('/v2/admin/garimpo/canais', { link: link.trim() }, { tempo: 30000 })) as { message?: string };
      avisar(r.message ?? 'Canal adicionado.');
      setLink('');
      canais.carregar();
      aoMudar();
    } catch (x) {
      setErroLink(mensagemDeErro(x, 'Não deu para adicionar o canal agora.'));
    } finally {
      setAdicionando(false);
    }
  }

  async function acao(c: Canal, nome: string, fazer: () => Promise<unknown>) {
    setOcupado(`${c._id}:${nome}`);
    try {
      const r = (await fazer()) as { message?: string };
      if (r?.message) avisar(r.message);
      canais.carregar();
      aoMudar();
    } catch (x) {
      avisar(mensagemDeErro(x, 'Não deu para salvar agora.'), { erro: true });
    } finally {
      setOcupado(null);
    }
  }

  async function remover(c: Canal) {
    const ok = await confirmar({
      titulo: `Tirar ${c.titulo} da lista?`,
      texto: 'Os vídeos dele que ainda esperam na fila saem também. As fichas já conferidas continuam no acervo.',
      ok: 'Tirar da lista',
      perigo: true,
    });
    if (ok) acao(c, 'remover', () => api.del(`/v2/admin/garimpo/canais/${c._id}`));
  }

  const girando = (nome: string, c: Canal) => ocupado === `${c._id}:${nome}`;
  return (
    <Cartao>
      <CartaoTopo
        titulo="Canais preferidos"
        sub={`O garimpo vê todos os vídeos destes canais, na ordem da lista. A IA assiste cada um, ouve o que é falado e põe no acervo de fábrica sozinha cada motor com os dados de rebobinagem; o que já temos não entra de novo. Toda noite procura os vídeos novos de cada canal e assiste eles antes dos outros.${soCanais ? '' : ' Quando acabarem, volta a procurar sozinho no YouTube.'}`}
      />
      <CartaoCorpo>
        <form
          className="flex flex-col gap-2 sm:flex-row sm:items-start"
          onSubmit={(ev) => {
            ev.preventDefault();
            adicionar();
          }}
        >
          <Campo
            id="link-canal"
            className="min-w-0 flex-1"
            rotulo="Link do canal"
            valor={link}
            max={300}
            placeholder="youtube.com/@canal ou o link de um vídeo do canal"
            desabilitado={!temChave || adicionando}
            erro={erroLink}
            ajuda={!temChave ? 'Precisa da chave da API do YouTube no servidor.' : undefined}
            aoDigitar={(t) => {
              setLink(t);
              if (erroLink) setErroLink(null);
            }}
          />
          <Botao type="submit" tipo="primario" icone={<Plus />} carregando={adicionando} disabled={!temChave} className="sm:mt-[26px]">
            Adicionar canal
          </Botao>
        </form>
      </CartaoCorpo>
      {!canais.dados && canais.erro ? (
        <CartaoCorpo>
          <FalhaAoCarregar mensagem={canais.erro} tentar={canais.carregar} />
        </CartaoCorpo>
      ) : !canais.dados ? (
        <CartaoCorpo>
          <Esqueleto linhas={2} />
        </CartaoCorpo>
      ) : !lista.length ? (
        <Vazio
          icone={<Tv />}
          titulo="Nenhum canal na lista"
          texto={
            soCanais
              ? 'Ponha aqui o link dos canais que a IA deve assistir. Sem canais na lista, o garimpo não assiste nada.'
              : 'Sem canais preferidos, o garimpo procura sozinho no YouTube pelas palavras de rebobinagem.'
          }
        />
      ) : (
        <ol className="m-0 list-none divide-y divide-borda border-t border-borda p-0">
          {lista.map((c, i) => {
            const contagem = contagemDoCanal(c);
            return (
              <li key={c._id} className="flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-3.5">
                <span className="w-5 shrink-0 text-right text-sm font-medium tabular-nums text-mudo" aria-label={`Posição ${c.posicao}`}>
                  {c.posicao}
                </span>
                <Avatar nome={c.titulo} foto={c.foto} className={c.pausado ? 'opacity-50' : undefined} />
                <div className="min-w-0 flex-1 basis-56">
                  <p className="m-0 flex min-w-0 items-center gap-2 text-sm font-medium text-texto">
                    <a href={linkDoCanal(c)} target="_blank" rel="noopener noreferrer" className="truncate text-texto no-underline hover:underline">
                      {c.titulo}
                    </a>
                    {c.handle ? <span className="truncate font-normal text-mudo">{c.handle}</span> : null}
                  </p>
                  {c.erro ? (
                    <p className="m-0 mt-0.5 text-xs text-erro">Falhou da última vez: {c.erro} Tenta de novo sozinho em algumas horas.</p>
                  ) : (
                    <p className="m-0 mt-0.5 text-xs text-mudo">{situacaoDoCanal(c)}</p>
                  )}
                  {contagem ? <p className="m-0 mt-0.5 text-xs text-texto2">{contagem}</p> : null}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Botao
                    tipo="texto"
                    tamanho="icone-pequeno"
                    aria-label={`Subir ${c.titulo}`}
                    title="Subir na lista"
                    icone={<ChevronUp />}
                    disabled={i === 0 || !!ocupado}
                    carregando={girando('subir', c)}
                    onClick={() => acao(c, 'subir', () => api.post(`/v2/admin/garimpo/canais/${c._id}/mover`, { direcao: 'subir' }))}
                  />
                  <Botao
                    tipo="texto"
                    tamanho="icone-pequeno"
                    aria-label={`Descer ${c.titulo}`}
                    title="Descer na lista"
                    icone={<ChevronDown />}
                    disabled={i === lista.length - 1 || !!ocupado}
                    carregando={girando('descer', c)}
                    onClick={() => acao(c, 'descer', () => api.post(`/v2/admin/garimpo/canais/${c._id}/mover`, { direcao: 'descer' }))}
                  />
                  <Botao
                    tamanho="pequeno"
                    icone={<Search />}
                    aria-label={`Ver agora os vídeos de ${c.titulo}`}
                    title="Vê agora a próxima página de vídeos do canal, sem gastar a IA"
                    disabled={!temChave || !!c.pausado || !!ocupado}
                    carregando={girando('ver', c)}
                    onClick={() => acao(c, 'ver', () => api.post(`/v2/admin/garimpo/canais/${c._id}/ver`, undefined, { tempo: 30000 }))}
                  >
                    Ver vídeos agora
                  </Botao>
                  <Botao
                    tipo="texto"
                    tamanho="icone-pequeno"
                    aria-label={c.pausado ? `Retomar ${c.titulo}` : `Pausar ${c.titulo}`}
                    title={c.pausado ? 'Retomar' : 'Pausar'}
                    icone={c.pausado ? <Play /> : <Pause />}
                    disabled={!!ocupado}
                    carregando={girando('pausar', c)}
                    onClick={() => acao(c, 'pausar', () => api.post(`/v2/admin/garimpo/canais/${c._id}/pausar`, { pausado: !c.pausado }))}
                  />
                  <Botao
                    tipo="texto"
                    tamanho="icone-pequeno"
                    aria-label={`Tirar ${c.titulo} da lista`}
                    title="Tirar da lista"
                    icone={<Trash2 />}
                    className="hover:text-erro"
                    disabled={!!ocupado}
                    carregando={girando('remover', c)}
                    onClick={() => remover(c)}
                  />
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </Cartao>
  );
}

export default function Garimpo() {
  const [aba, setAba] = React.useState<Situacao>('pendente');
  const estado = useCarregar<Estado>(async () => ((await api.get('/v2/admin/garimpo')) as { data: Estado }).data);
  const lista = useCarregar<Lista>(async () => (await api.get(`/v2/admin/garimpo/videos?situacao=${aba}`)) as Lista, [aba]);
  const [procurando, setProcurando] = React.useState(false);
  const [adicionando, setAdicionando] = React.useState(false);
  const e = estado.dados;

  const atualizar = React.useCallback(() => {
    estado.carregar();
    lista.carregar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Enquanto um passo roda no servidor (a IA assistindo um vídeo), acompanha sozinho a cada 5 s
  const rodando = !!e?.rodando;
  React.useEffect(() => {
    if (!rodando) return;
    const r = setInterval(atualizar, 5000);
    return () => clearInterval(r);
  }, [rodando, atualizar]);

  /** "Adicionar motores" (pedido do dono, 17/12): a IA assiste agora até pôr no acervo o número de "Vídeos por dia". */
  async function adicionarMotores() {
    const quantos = e?.ajustes?.videosPorDia ?? e?.hoje.limiteVideos ?? 0;
    if (quantos < 1) {
      avisar('Ponha em "Vídeos por dia" quantos motores quer adicionar (de 1 a 100) e salve.', { erro: true });
      return;
    }
    const ok = await confirmar({
      titulo: `Adicionar ${plural(quantos, 'motor', 'motores')} agora?`,
      texto: `A IA assiste agora os vídeos dos canais da lista e põe ${plural(quantos, 'motor', 'motores')} no acervo de fábrica, com o link do vídeo. Leva de 1 a 3 minutos por vídeo e usa a cota do Gemini de hoje. Vídeo sem dados de rebobinagem ou de motor que já temos não conta: ela assiste no máximo ${plural(quantos * 2, 'vídeo', 'vídeos')}.`,
      ok: 'Adicionar',
    });
    if (!ok) return;
    setAdicionando(true);
    try {
      const r = (await api.post('/v2/admin/garimpo/adicionar-motores')) as { message?: string; data?: Estado };
      if (r.data) estado.setDados(r.data);
      avisar(r.message ?? 'Começou.');
    } catch (x) {
      avisar(mensagemDeErro(x, 'Não deu para começar agora.'), { erro: true });
    } finally {
      setAdicionando(false);
    }
  }

  // Quando o "Adicionar motores" termina, a lista mostra os motores novos
  const loteRodando = !!e?.lote?.rodando;
  const loteRodava = React.useRef(loteRodando);
  React.useEffect(() => {
    if (loteRodava.current && !loteRodando) lista.carregar();
    loteRodava.current = loteRodando;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loteRodando]);

  async function procurar() {
    setProcurando(true);
    try {
      const r = (await api.post('/v2/admin/garimpo/procurar', undefined, { tempo: 60000 })) as { message?: string; data?: Estado };
      if (r.data) estado.setDados(r.data);
      avisar(r.message ?? 'Pronto.', { erro: /^erro/.test(r.message ?? '') });
      lista.carregar();
    } catch (x) {
      avisar(mensagemDeErro(x, 'Não deu para procurar agora.'), { erro: true });
    } finally {
      setProcurando(false);
    }
  }

  async function decidir(v: Video, acao: 'aprovar' | 'recusar', motivo?: string) {
    try {
      const r = (await api.post(`/v2/admin/garimpo/videos/${v._id}/${acao}`, acao === 'recusar' ? { motivo } : undefined)) as { message?: string };
      avisar(r.message ?? 'Pronto.');
      atualizar();
      return true;
    } catch (x) {
      avisar(mensagemDeErro(x, 'Não deu para salvar agora.'), { erro: true });
      return false;
    }
  }

  function abrir(v: Video) {
    let motivo = '';
    const pendente = v.situacao === 'pendente';
    abrirDialogo<'aprovar' | 'recusar'>({
      titulo: v.titulo || 'Vídeo',
      gaveta: true,
      corpo: (
        <div className="space-y-4">
          <Detalhe v={v} />
          {pendente ? <CampoMotivo aoMudar={(t) => (motivo = t)} /> : null}
        </div>
      ),
      botoes: pendente
        ? [
            { texto: 'Recusar', valor: 'recusar', tipo: 'secundario' },
            { texto: 'Aprovar e pôr no acervo', valor: 'aprovar', tipo: 'primario' },
          ]
        : [{ texto: 'Fechar', valor: null }],
      aoConfirmar: (acao) => decidir(v, acao, motivo),
    });
  }

  const topo = (
    <Cabecalho
      titulo="Garimpo do YouTube"
      texto={
        e?.ajustes?.soCanais === false
          ? 'De madrugada o servidor vê todos os vídeos dos seus canais preferidos e procura outros pela busca oficial do YouTube. A IA assiste cada um pelo link (nada é baixado), ouve o que é falado e tira os dados de todos os motores. Motor dos canais preferidos entra no acervo de fábrica sozinho; o da busca geral espera você aprovar aqui. O que já temos não entra de novo.'
          : 'De madrugada a IA assiste os vídeos dos canais da sua lista pelo link (nada é baixado), ouve o que é falado e põe no acervo de fábrica cada motor com os dados de rebobinagem, com o link do vídeo para assistir. O que já temos no acervo ou no app não entra de novo.'
      }
      acoes={
        <>
          <Botao icone={<RefreshCw />} carregando={(estado.carregando || lista.carregando) && !!e} onClick={atualizar}>
            Atualizar
          </Botao>
          <Botao icone={<Search />} carregando={procurando} disabled={!e?.ligado || e?.rodando} onClick={procurar}>
            Procurar agora
          </Botao>
          <Botao tipo="primario" icone={<Plus />} carregando={adicionando || loteRodando} disabled={!e?.ligado || !e?.iaLigada || e?.rodando} onClick={adicionarMotores}>
            {loteRodando ? 'Adicionando motores' : 'Adicionar motores'}
          </Botao>
        </>
      }
    />
  );
  if (!e)
    return (
      <>
        {topo}
        {estado.erro ? <FalhaAoCarregar mensagem={estado.erro} tentar={estado.carregar} /> : <Esqueleto linhas={6} />}
      </>
    );

  const n = (s: Situacao) => e.porSituacao[s] ?? 0;
  return (
    <div className="animate-subir space-y-4">
      {topo}
      {!e.temChaveYoutube ? (
        <Aviso tipo="alerta">
          Falta a chave da API do YouTube no servidor. Crie uma chave grátis da "YouTube Data API v3" no Google Cloud e rode <code>bash scripts/ligar-youtube.sh</code> no servidor.
        </Aviso>
      ) : null}
      {e.chaveRecusada ? <Aviso tipo="erro">O YouTube recusou a chave da API. Confira a chave e rode o scripts/ligar-youtube.sh de novo.</Aviso> : null}
      {e.desligado ? <Aviso>O garimpo está desligado neste servidor (GARIMPO_DESLIGADO=1).</Aviso> : null}
      {!e.iaLigada ? <Aviso tipo="alerta">A IA que assiste os vídeos está sem chave (Gemini). O garimpo só procura; não lê nenhum vídeo.</Aviso> : null}
      {e.lote ? <AvisoDoLote lote={e.lote} /> : null}
      {e.ultimoErro ? (
        <Aviso tipo="erro">
          Último erro ({quando(e.ultimoErro.em)}): {e.ultimoErro.mensagem}
        </Aviso>
      ) : null}

      <Cartao>
        <CartaoTopo
          titulo="Hoje"
          sub={`Roda sozinho das ${e.janela.de}h às ${e.janela.ate}h59 (horário de Brasília), um passo a cada ${e.janela.passoMin ?? 15} minutos. Vídeo longo é assistido em pedaços de 25 minutos, um por passo.`}
        />
        <Dados
          linhas={[
            e.ajustes?.soCanais === false
              ? ['Buscas no YouTube', `${numero(e.hoje.buscas)} de ${numero(e.hoje.limiteBuscas)}${e.cotaYoutubeAcabouHoje ? ' (a cota grátis acabou; volta amanhã)' : ''}`]
              : null,
            e.hoje.limitePaginasCanais !== undefined ? ['Páginas dos canais preferidos', `${numero(e.hoje.paginasCanais ?? 0)} de ${numero(e.hoje.limitePaginasCanais)}`] : null,
            ['Vídeos assistidos pela IA', `${numero(e.hoje.videos)} de ${numero(e.hoje.limiteVideos)}${e.iaPausadaAte ? ` (IA no limite até ${quando(e.iaPausadaAte)})` : ''}`],
            ['Já temos (não entraram de novo)', numero(n('repetido'))],
            ['Na fila para a IA', numero(e.filaParaIA ?? n('achado'))],
            ['Último passo', e.ultimoPasso ? `${quando(e.ultimoPasso)}${e.ultimoResultado ? `: ${e.ultimoResultado}` : ''}` : 'ainda não rodou'],
          ]}
        />
      </Cartao>

      <Ajustes e={e} aoSalvar={(novo) => estado.setDados(novo)} />

      <CanaisPreferidos temChave={e.temChaveYoutube} soCanais={e.ajustes?.soCanais !== false} aoMudar={atualizar} />

      <Cartao>
        <CartaoCorpo className="space-y-4">
          <Filtros rotulo="Situação" opcoes={ABAS.map((a) => ({ ...a, n: n(a.valor) }))} valor={aba} aoMudar={setAba} />
        </CartaoCorpo>
        {!lista.dados && lista.erro ? (
          <CartaoCorpo>
            <FalhaAoCarregar mensagem={lista.erro} tentar={lista.carregar} />
          </CartaoCorpo>
        ) : !lista.dados ? (
          <CartaoCorpo>
            <Esqueleto linhas={4} />
          </CartaoCorpo>
        ) : !lista.dados.data.length ? (
          <Vazio icone={<Pickaxe />} titulo="Nada aqui" texto={VAZIO[aba]} />
        ) : (
          <Tabela>
            <thead>
              <tr>
                <Th>Vídeo</Th>
                <Th larga>{aba === 'pendente' || aba === 'aprovado' || aba === 'recusado' || aba === 'repetido' ? 'O que a IA tirou' : 'Por quê'}</Th>
                <Th larga>Quando</Th>
                <Th larga />
              </tr>
            </thead>
            <tbody>
              {lista.dados.data.map((v) => (
                <LinhaClicavel key={v._id} rotulo={v.titulo} aoAbrir={() => abrir(v)}>
                  <Td>
                    <div className="flex min-w-0 items-center gap-3">
                      <img src={miniatura(idDoYoutube(v))} alt="" loading="lazy" className="aspect-video w-24 shrink-0 rounded-md border border-borda bg-superficie2 object-cover" />
                      <div className="min-w-0">
                        <p className="m-0 line-clamp-2 text-sm font-medium text-texto">{v.titulo || v.videoId}</p>
                        <p className="m-0 mt-0.5 text-xs text-mudo">
                          {v.canal || '—'} · {duracao(v.duracaoSeg)}
                        </p>
                        {v.motoresNoVideo && v.motoresNoVideo > 1 ? (
                          <Selo className="mt-1">
                            motor {v.numeroDoMotor ?? 1} de {v.motoresNoVideo}
                          </Selo>
                        ) : v.parecidoCom?.length && v.situacao !== 'repetido' ? (
                          <Selo className="mt-1">parece uma ficha do acervo</Selo>
                        ) : v.maisDeUmMotor ? (
                          <Selo className="mt-1">mais de um motor</Selo>
                        ) : v.situacao === 'achado' && v.pedacos && v.pedacos > 1 ? (
                          <Selo className="mt-1">
                            {v.pedacosLidos ?? 0} de {v.pedacos} pedaços assistidos
                          </Selo>
                        ) : v.decididoPor === 'garimpo' ? (
                          <Selo className="mt-1">entrou sozinho</Selo>
                        ) : v.preferido && v.situacao === 'achado' ? (
                          <Selo className="mt-1">canal preferido</Selo>
                        ) : null}
                      </div>
                    </div>
                  </Td>
                  <Td larga className="max-w-[420px] text-texto2">
                    {v.resumo || v.motivo || v.erro || '—'}
                    {v.situacao === 'repetido' && v.resumo && v.motivo ? <p className="m-0 mt-0.5 text-xs text-mudo">{v.motivo}</p> : null}
                  </Td>
                  <Td larga className="whitespace-nowrap text-texto2" title={dataBR(v.updatedAt)}>
                    {quando(v.updatedAt)}
                  </Td>
                  <SetaLinha />
                </LinhaClicavel>
              ))}
            </tbody>
          </Tabela>
        )}
        {lista.dados && lista.dados.total > lista.dados.data.length ? (
          <CartaoCorpo>
            <p className="m-0 text-xs text-mudo">
              Mostrando {numero(lista.dados.data.length)} de {numero(lista.dados.total)}.
            </p>
          </CartaoCorpo>
        ) : null}
      </Cartao>

      {e.ultimasBuscas.length ? (
        <Cartao>
          <CartaoTopo
            titulo="Últimas buscas"
            sub="Pela palavra gasta 100 unidades da cota grátis do YouTube (10 mil por dia); uma página de canal preferido, 2; o canal que já deu ficha aprovada, 1."
          />
          <Tabela>
            <thead>
              <tr>
                <Th>Busca</Th>
                <Th larga>Vídeos</Th>
                <Th larga>Quando</Th>
              </tr>
            </thead>
            <tbody>
              {e.ultimasBuscas.map((b) => (
                <tr key={b._id} className="border-t border-borda">
                  <Td className="text-texto">
                    {b.tipo === 'canal' ? <span className="text-mudo">Canal: </span> : b.tipo === 'preferido' ? <span className="text-mudo">Canal preferido: </span> : null}
                    {b.consulta}
                    {b.erro ? <span className="text-erro"> · falhou ({b.erro})</span> : null}
                  </Td>
                  <Td larga className="whitespace-nowrap text-texto2">
                    {b.erro ? '—' : `${numero(b.achados ?? 0)} achados · ${numero(b.novos ?? 0)} novos · ${numero(b.servem ?? 0)} servem`}
                  </Td>
                  <Td larga className="whitespace-nowrap text-texto2" title={dataBR(b.createdAt)}>
                    {quando(b.createdAt)}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Tabela>
        </Cartao>
      ) : null}
    </div>
  );
}
