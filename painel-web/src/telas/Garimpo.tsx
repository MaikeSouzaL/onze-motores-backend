/**
 * Garimpo do YouTube (16/12/2026): o servidor procura vídeos de rebobinagem pela API oficial do YouTube, a IA assiste
 * cada um pelo link e tira os dados do motor. Nada entra no acervo sozinho: aqui o admin confere cada ficha, abre o
 * vídeo e aprova (vira ficha do acervo, com o canal e o link) ou recusa.
 */
import * as React from 'react';
import { ExternalLink, Pickaxe, RefreshCw, Search } from 'lucide-react';
import { api } from '@/lib/api';
import { dataBR, mensagemDeErro, numero, quando } from '@/lib/util';
import { useCarregar } from '@/lib/usarDados';
import { Botao } from '@/components/ui/botao';
import { Campo } from '@/components/ui/campo';
import { Cartao, CartaoCorpo, CartaoTopo } from '@/components/ui/cartao';
import { Aviso, Dados, Esqueleto, FalhaAoCarregar, Vazio } from '@/components/ui/diversos';
import { Selo } from '@/components/ui/selo';
import { Filtros } from '@/components/ui/segmentado';
import { LinhaClicavel, SetaLinha, Tabela, Td, Th } from '@/components/ui/tabela';
import { Cabecalho } from '@/components/pagina';
import { abrirDialogo, avisar } from '@/components/dialogos';

type Situacao = 'pendente' | 'aprovado' | 'recusado' | 'sem-dados' | 'achado' | 'lendo' | 'erro' | 'fora';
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
  titulo?: string;
  canal?: string;
  publicadoEm?: string;
  duracaoSeg?: number;
  consulta?: string;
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
type Busca = { _id: string; tipo: 'busca' | 'canal'; consulta?: string; achados?: number; novos?: number; servem?: number; erro?: string; createdAt: string };
type Estado = {
  ligado: boolean;
  temChaveYoutube: boolean;
  chaveRecusada: boolean;
  iaLigada: boolean;
  desligado: boolean;
  janela: { de: number; ate: number };
  hoje: { buscas: number; limiteBuscas: number; videos: number; limiteVideos: number };
  cotaYoutubeAcabouHoje: boolean;
  iaPausadaAte: string | null;
  rodando: boolean;
  ultimoPasso: string | null;
  ultimoResultado: string | null;
  ultimoErro: { em: string; mensagem: string } | null;
  porSituacao: Partial<Record<Situacao, number>>;
  ultimasBuscas: Busca[];
};
type Lista = { data: Video[]; total: number };

const ABAS: Array<{ valor: Situacao; texto: string }> = [
  { valor: 'pendente', texto: 'Para conferir' },
  { valor: 'aprovado', texto: 'Aprovados' },
  { valor: 'recusado', texto: 'Recusados' },
  { valor: 'sem-dados', texto: 'Sem dados' },
  { valor: 'achado', texto: 'Na fila' },
  { valor: 'erro', texto: 'Com erro' },
  { valor: 'fora', texto: 'Fora' },
];
const VAZIO: Record<Situacao, string> = {
  pendente: 'Nenhuma ficha esperando conferência. O garimpo lê novos vídeos de madrugada.',
  aprovado: 'Nenhuma ficha aprovada ainda.',
  recusado: 'Nenhum vídeo recusado.',
  'sem-dados': 'Nenhum vídeo sem dados.',
  achado: 'A fila está vazia: na próxima rodada o garimpo procura mais vídeos.',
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
const linkDoVideo = (id: string) => `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`;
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

function Detalhe({ v }: { v: Video }) {
  return (
    <div className="space-y-4">
      <a href={linkDoVideo(v.videoId)} target="_blank" rel="noopener noreferrer" className="group block overflow-hidden rounded-xl border border-borda">
        <img src={miniatura(v.videoId)} alt="" className="aspect-video w-full bg-superficie2 object-cover" loading="lazy" />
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
            v.lidoEm ? ['Lido pela IA', `${quando(v.lidoEm)}${v.modeloIA ? ` (${v.modeloIA})` : ''}`] : null,
            v.motivo ? ['Por quê', v.motivo] : null,
            v.erro ? ['Erro', <span className="text-erro">{v.erro}</span>] : null,
            v.motivoRecusa ? ['Motivo da recusa', v.motivoRecusa] : null,
            v.decididoEm ? ['Conferido', quando(v.decididoEm)] : null,
          ]}
        />
      </div>
      {v.maisDeUmMotor ? <Aviso tipo="alerta">O vídeo mostra mais de um motor. Confira se os números são todos do mesmo.</Aviso> : null}
      {v.parecidoCom?.length ? (
        <Aviso tipo="alerta">
          Parece uma ficha que já está no acervo (mesmo tipo, ranhuras, polos e espiras):{' '}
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

export default function Garimpo() {
  const [aba, setAba] = React.useState<Situacao>('pendente');
  const estado = useCarregar<Estado>(async () => ((await api.get('/v2/admin/garimpo')) as { data: Estado }).data);
  const lista = useCarregar<Lista>(async () => (await api.get(`/v2/admin/garimpo/videos?situacao=${aba}`)) as Lista, [aba]);
  const [procurando, setProcurando] = React.useState(false);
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
      texto="De madrugada o servidor procura vídeos de rebobinagem pela busca oficial do YouTube, e a IA assiste cada um pelo link (nada é baixado). O que tiver espiras, fio ou passo vem para cá. Só entra no acervo o que você aprovar, com o nome do canal e o link do vídeo."
      acoes={
        <>
          <Botao icone={<RefreshCw />} carregando={(estado.carregando || lista.carregando) && !!e} onClick={atualizar}>
            Atualizar
          </Botao>
          <Botao tipo="primario" icone={<Search />} carregando={procurando} disabled={!e?.ligado || e?.rodando} onClick={procurar}>
            Procurar agora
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
      {e.ultimoErro ? (
        <Aviso tipo="erro">
          Último erro ({quando(e.ultimoErro.em)}): {e.ultimoErro.mensagem}
        </Aviso>
      ) : null}

      <Cartao>
        <CartaoTopo titulo="Hoje" sub={`Roda sozinho das ${e.janela.de}h às ${e.janela.ate}h59 (horário de Brasília), um passo a cada 15 minutos.`} />
        <Dados
          linhas={[
            ['Buscas no YouTube', `${numero(e.hoje.buscas)} de ${numero(e.hoje.limiteBuscas)}${e.cotaYoutubeAcabouHoje ? ' (a cota grátis acabou; volta amanhã)' : ''}`],
            ['Vídeos assistidos pela IA', `${numero(e.hoje.videos)} de ${numero(e.hoje.limiteVideos)}${e.iaPausadaAte ? ` (IA no limite até ${quando(e.iaPausadaAte)})` : ''}`],
            ['Na fila para a IA', numero(n('achado'))],
            ['Último passo', e.ultimoPasso ? `${quando(e.ultimoPasso)}${e.ultimoResultado ? `: ${e.ultimoResultado}` : ''}` : 'ainda não rodou'],
          ]}
        />
      </Cartao>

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
                <Th larga>{aba === 'pendente' || aba === 'aprovado' || aba === 'recusado' ? 'O que a IA tirou' : 'Por quê'}</Th>
                <Th larga>Quando</Th>
                <Th larga />
              </tr>
            </thead>
            <tbody>
              {lista.dados.data.map((v) => (
                <LinhaClicavel key={v._id} rotulo={v.titulo} aoAbrir={() => abrir(v)}>
                  <Td>
                    <div className="flex min-w-0 items-center gap-3">
                      <img src={miniatura(v.videoId)} alt="" loading="lazy" className="aspect-video w-24 shrink-0 rounded-md border border-borda bg-superficie2 object-cover" />
                      <div className="min-w-0">
                        <p className="m-0 line-clamp-2 text-sm font-medium text-texto">{v.titulo || v.videoId}</p>
                        <p className="m-0 mt-0.5 text-xs text-mudo">
                          {v.canal || '—'} · {duracao(v.duracaoSeg)}
                        </p>
                        {v.parecidoCom?.length ? <Selo className="mt-1">parece uma ficha do acervo</Selo> : v.maisDeUmMotor ? <Selo className="mt-1">mais de um motor</Selo> : null}
                      </div>
                    </div>
                  </Td>
                  <Td larga className="max-w-[420px] text-texto2">
                    {v.resumo || v.motivo || v.erro || '—'}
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
          <CartaoTopo titulo="Últimas buscas" sub="Pela palavra gasta 100 unidades da cota grátis do YouTube (10 mil por dia); pelo canal que já deu ficha aprovada, 1." />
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
                    {b.tipo === 'canal' ? <span className="text-mudo">Canal: </span> : null}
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
