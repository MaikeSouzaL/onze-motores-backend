/**
 * Cadastro por vídeo (pedido do dono em 09/12/2026): o admin manda o link do YouTube ou um vídeo do computador;
 * o servidor baixa, corta em quadros, transcreve, a IA entende e cadastra o motor sozinha, com as fotos tiradas do vídeo.
 * Rotas: #/cadastro-video (começar + leituras recentes) e #/cadastro-video/<id> (acompanhar uma leitura).
 * O vídeo não fica guardado; só as fotos. O motor fica na conta de quem cadastrou (no painel, a conta do admin).
 * Se a conta já tem um motor parecido, a leitura para e a tela pergunta: atualizar o que já tem, cadastrar outro ou
 * deixar como está.
 */
import * as React from 'react';
import { AlertTriangle, ArrowRight, Check, CircleX, Clapperboard, Copy, ExternalLink, Film, Link2, Minus, RefreshCw, Upload } from 'lucide-react';
import { enviarVideoParaLeitura, escolherNaLeituraVideo, iniciarLeituraVideo, lerLeituraVideo, listarLeiturasVideo } from '@/lib/api';
import {
  erroDoArquivo,
  formatarTempo,
  leituraTerminou,
  porcentagemDaLeitura,
  rotuloDaFoto,
  linkNoTempo,
  listaDeDuvidas,
  listaEmFrase,
  mensagemAoComecar,
  mensagemAoEscolher,
  resumoDoParecido,
  rotuloDaFonte,
  rotuloDoCampo,
  tamanhoLegivel,
  textoDoEstado,
  textoDoQueFalta,
  tituloDaLeitura,
  type EscolhaLeitura,
  type EtapaLeitura,
  type Leitura,
} from '@/lib/leituraVideo';
import { dataBR, mensagemDeErro } from '@/lib/util';
import { useRoteador } from '@/roteador';
import { Botao } from '@/components/ui/botao';
import { Bloco, Cartao } from '@/components/ui/cartao';
import { Campo } from '@/components/ui/campo';
import { Aviso, Esqueleto, FalhaAoCarregar, Giro, Secao, Vazio } from '@/components/ui/diversos';
import { Selo } from '@/components/ui/selo';
import { Cabecalho, Grade } from '@/components/pagina';
import { Foto, verFoto } from '@/components/foto';

const INTERVALO = 4000;
const EXPLICACAO = 'O vídeo não fica guardado: só as fotos tiradas dele. O motor fica na conta de quem cadastrou (no painel, a conta do admin).';

export default function CadastroVideo() {
  const { rota } = useRoteador();
  return rota.param ? <VerLeitura id={rota.param} /> : <Comecar />;
}

/* ---------- começar ---------- */

function Comecar() {
  const { ir } = useRoteador();
  const [link, setLink] = React.useState('');
  const [mandando, setMandando] = React.useState(false);
  const [erroLink, setErroLink] = React.useState<string | null>(null);
  const [jaCadastrado, setJaCadastrado] = React.useState<string | null>(null);

  const [arquivo, setArquivo] = React.useState<File | null>(null);
  const [erroArquivo, setErroArquivo] = React.useState<string | null>(null);
  const [progresso, setProgresso] = React.useState<number | null>(null);
  const cancelar = React.useRef<AbortController | null>(null);
  const entrada = React.useRef<HTMLInputElement>(null);

  const [recentes, setRecentes] = React.useState<Leitura[] | null>(null);
  const [erroLista, setErroLista] = React.useState<string | null>(null);
  const vivo = React.useRef(true);

  const carregarLista = React.useCallback(async () => {
    setErroLista(null);
    try {
      const r = await listarLeiturasVideo();
      if (vivo.current) setRecentes(Array.isArray(r?.leituras) ? r.leituras : []);
    } catch (e) {
      if (vivo.current) setErroLista(mensagemDeErro(e));
    }
  }, []);

  React.useEffect(() => {
    vivo.current = true;
    void carregarLista();
    return () => {
      vivo.current = false;
      cancelar.current?.abort();
    };
  }, [carregarLista]);

  const ocupado = mandando || progresso !== null;

  /** Erro ao começar: 409 mostra o motor que já existe; o resto vira texto claro. */
  function tratarErro(e: any, aoTexto: (t: string | null) => void) {
    if (e?.status === 409 && e?.codigo === 'VIDEO_JA_CADASTRADO') {
      setJaCadastrado(typeof e?.dados?.motorId === 'string' ? e.dados.motorId : '');
      aoTexto(null);
      return;
    }
    aoTexto(mensagemAoComecar(e));
  }

  async function assistir(deNovo = false) {
    const url = link.trim();
    if (!url) return setErroLink('Cole o link do vídeo do YouTube.');
    setErroLink(null);
    setJaCadastrado(null);
    setMandando(true);
    try {
      const r = await iniciarLeituraVideo(url, deNovo);
      if (r?.leitura?.id) ir(`cadastro-video/${encodeURIComponent(r.leitura.id)}`);
      else setErroLink('O servidor não devolveu a leitura. Tente de novo.');
    } catch (e) {
      if (vivo.current) tratarErro(e, setErroLink);
    } finally {
      if (vivo.current) setMandando(false);
    }
  }

  function escolher(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.currentTarget.files?.[0] ?? null;
    e.currentTarget.value = '';
    setJaCadastrado(null);
    if (!f) return;
    setArquivo(f);
    setErroArquivo(erroDoArquivo(f));
  }

  async function enviar() {
    if (!arquivo) return;
    const problema = erroDoArquivo(arquivo);
    if (problema) return setErroArquivo(problema);
    setErroArquivo(null);
    setJaCadastrado(null);
    setProgresso(0);
    cancelar.current = new AbortController();
    try {
      const r = await enviarVideoParaLeitura(arquivo, (p) => vivo.current && setProgresso(p), cancelar.current.signal);
      if (r?.leitura?.id) ir(`cadastro-video/${encodeURIComponent(r.leitura.id)}`);
      else if (vivo.current) setErroArquivo('O servidor não devolveu a leitura. Tente de novo.');
    } catch (e) {
      if (vivo.current) tratarErro(e, setErroArquivo);
    } finally {
      if (vivo.current) setProgresso(null);
    }
  }

  return (
    <>
      <Cabecalho
        migalha={[{ texto: 'Motores', href: '#/motores' }, { texto: 'Cadastro por vídeo' }]}
        titulo="Cadastro por vídeo"
        texto="Mande o link do YouTube ou um vídeo do computador. Nós assistimos, ouvimos a explicação e cadastramos o motor sozinhos, com 3 fotos: a capa, o motor e o selo colado na carcaça, quando ele aparece."
        acoes={
          <Botao icone={<RefreshCw />} onClick={carregarLista} disabled={ocupado}>
            Atualizar
          </Botao>
        }
      />
      <div className="mb-4 grid gap-3">
        <Aviso>{EXPLICACAO}</Aviso>
        {jaCadastrado !== null ? (
          <Aviso tipo="alerta">
            <p>Este vídeo já foi cadastrado nesta conta.</p>
            <p className="mt-2 flex flex-wrap gap-2">
              {jaCadastrado ? (
                <Botao tipo="primario" href={`#/motor/${encodeURIComponent(jaCadastrado)}`}>
                  Abrir o motor
                </Botao>
              ) : null}
              <Botao icone={<RefreshCw />} carregando={mandando} disabled={ocupado} onClick={() => void assistir(true)}>
                Analisar o vídeo de novo
              </Botao>
            </p>
            <p className="mt-2 text-[13px] text-texto2">No fim, você escolhe se atualiza o motor que já tem ou se cadastra outro.</p>
          </Aviso>
        ) : null}
      </div>

      <Grade>
        <Bloco titulo="Link do YouTube" sub="Para vídeos que você mesmo gravou explicando o rebobinamento.">
          <form
            className="grid gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              void assistir();
            }}
          >
            <Campo
              rotulo="Endereço do vídeo"
              id="video-link"
              valor={link}
              aoDigitar={(v) => {
                setLink(v);
                setErroLink(null);
              }}
              placeholder="https://youtu.be/..."
              modo="text"
              max={300}
              erro={erroLink}
              desabilitado={ocupado}
              antes={<Link2 className="ml-3 size-4 text-mudo" aria-hidden />}
            />
            <div>
              <Botao tipo="primario" type="submit" icone={<Clapperboard />} carregando={mandando} disabled={ocupado}>
                {mandando ? 'Começando…' : 'Assistir e cadastrar'}
              </Botao>
            </div>
          </form>
        </Bloco>

        <Bloco titulo="Vídeo do computador" sub="Qualquer vídeo, até 1 GB e 30 minutos.">
          <div className="grid gap-3">
            <input ref={entrada} id="video-arquivo" type="file" accept="video/*" className="sr-only" onChange={escolher} disabled={ocupado} aria-label="Escolher o vídeo" />
            <div className="flex flex-wrap items-center gap-3">
              <Botao icone={<Upload />} onClick={() => entrada.current?.click()} disabled={ocupado}>
                {arquivo ? 'Escolher outro vídeo' : 'Escolher o vídeo'}
              </Botao>
              {arquivo ? (
                <span className="flex min-w-0 items-center gap-2 text-sm text-texto2">
                  <Film className="size-4 shrink-0 text-mudo" aria-hidden />
                  <span className="truncate" title={arquivo.name}>
                    {arquivo.name}
                  </span>
                  <span className="shrink-0 text-mudo">{tamanhoLegivel(arquivo.size)}</span>
                </span>
              ) : (
                <span className="text-sm text-mudo">Nenhum vídeo escolhido.</span>
              )}
            </div>
            {erroArquivo ? <Aviso tipo="erro">{erroArquivo}</Aviso> : null}
            {progresso !== null ? (
              <div className="grid gap-1.5">
                <div
                  className="h-2 overflow-hidden rounded-full bg-superficie3"
                  role="progressbar"
                  aria-label="Envio do vídeo"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(progresso * 100)}
                >
                  <div className="h-full rounded-full bg-acento transition-[width] duration-200" style={{ width: `${Math.round(progresso * 100)}%` }} />
                </div>
                <p className="m-0 text-[13px] text-mudo" aria-live="polite">
                  {progresso >= 1 ? 'Enviado. O servidor está recebendo…' : `Enviando… ${Math.round(progresso * 100)}%. Não feche esta tela.`}
                </p>
              </div>
            ) : null}
            <div>
              <Botao tipo="primario" icone={<Upload />} carregando={progresso !== null} disabled={!arquivo || !!erroDoArquivo(arquivo) || mandando} onClick={enviar}>
                {progresso !== null ? 'Enviando…' : 'Enviar e cadastrar'}
              </Botao>
            </div>
          </div>
        </Bloco>
      </Grade>

      <Secao titulo="Leituras recentes" />
      {erroLista ? (
        <FalhaAoCarregar mensagem={erroLista} tentar={carregarLista} />
      ) : recentes === null ? (
        <Esqueleto linhas={3} />
      ) : recentes.length === 0 ? (
        <Cartao>
          <Vazio icone={<Film />} titulo="Nenhum vídeo lido ainda" texto="Quando você mandar um vídeo, ele aparece aqui para acompanhar." />
        </Cartao>
      ) : (
        <Cartao>
          <ul className="m-0 list-none divide-y divide-borda p-0">
            {recentes.map((l) => (
              <li key={l.id}>
                <a href={`#/cadastro-video/${encodeURIComponent(l.id)}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 text-sm text-texto no-underline hover:bg-superficie2">
                  <span className="min-w-0 flex-1 basis-[220px] truncate font-medium">{tituloDaLeitura(l)}</span>
                  <span className="text-mudo">{l.criadoEm ? dataBR(l.criadoEm) : ''}</span>
                  <Selo erro={l.estado === 'erro'} forte={l.estado === 'pronto' || l.estado === 'escolher'}>
                    {textoDoEstado(l.estado)}
                  </Selo>
                </a>
              </li>
            ))}
          </ul>
        </Cartao>
      )}
    </>
  );
}

/* ---------- acompanhar uma leitura ---------- */

function VerLeitura({ id }: { id: string }) {
  const { ir } = useRoteador();
  const [leitura, setLeitura] = React.useState<Leitura | null>(null);
  const [erro, setErro] = React.useState<string | null>(null);
  const [semSinal, setSemSinal] = React.useState(false);
  const [tentando, setTentando] = React.useState(false);
  const [erroNovo, setErroNovo] = React.useState<string | null>(null);
  const [rodada, setRodada] = React.useState(0);
  const entrada = React.useRef<HTMLInputElement>(null);

  // A porcentagem mostrada: só anda para frente (a estimativa do servidor muda quando ele descobre a duração).
  const [pct, setPct] = React.useState(0);

  // Pergunta a cada 4 s até a leitura terminar. Ao sair da tela (ou trocar de leitura) o relógio para.
  React.useEffect(() => {
    setPct(0);
    let vivo = true;
    let relogio: ReturnType<typeof setTimeout> | undefined;
    let tinha = false;
    const perguntar = async () => {
      try {
        const r = await lerLeituraVideo(id);
        if (!vivo) return;
        const l: Leitura | undefined = r?.leitura;
        if (!l) throw new Error('Resposta sem leitura.');
        tinha = true;
        setLeitura(l);
        setPct((anterior) => porcentagemDaLeitura(l, anterior));
        setErro(null);
        setSemSinal(false);
        if (!leituraTerminou(l.estado)) relogio = setTimeout(perguntar, INTERVALO);
      } catch (e: any) {
        if (!vivo) return;
        if (e?.status === 404) return setErro('Esta leitura não existe mais ou é de outra conta.');
        // Já tinha dados na tela: segue tentando e avisa. Sem dados: mostra a falha com o botão de tentar de novo.
        if (tinha) {
          setSemSinal(true);
          relogio = setTimeout(perguntar, INTERVALO);
        } else setErro(mensagemDeErro(e));
      }
    };
    setLeitura(null);
    setErro(null);
    void perguntar();
    return () => {
      vivo = false;
      if (relogio) clearTimeout(relogio);
    };
  }, [id, rodada]);

  async function tentarDeNovoPeloLink(url: string) {
    setTentando(true);
    setErroNovo(null);
    try {
      const r = await iniciarLeituraVideo(url);
      if (r?.leitura?.id) ir(`cadastro-video/${encodeURIComponent(r.leitura.id)}`);
    } catch (e: any) {
      if (e?.status === 409 && e?.codigo === 'VIDEO_JA_CADASTRADO' && e?.dados?.motorId) ir(`motor/${encodeURIComponent(e.dados.motorId)}`);
      else setErroNovo(mensagemAoComecar(e));
    } finally {
      setTentando(false);
    }
  }

  async function tentarDeNovoComArquivo(f: File) {
    const problema = erroDoArquivo(f);
    if (problema) return setErroNovo(problema);
    setTentando(true);
    setErroNovo(null);
    try {
      const r = await enviarVideoParaLeitura(f, () => {});
      if (r?.leitura?.id) ir(`cadastro-video/${encodeURIComponent(r.leitura.id)}`);
    } catch (e: any) {
      setErroNovo(mensagemAoComecar(e));
    } finally {
      setTentando(false);
    }
  }

  const topo = (
    <Cabecalho
      migalha={[{ texto: 'Motores', href: '#/motores' }, { texto: 'Cadastro por vídeo', href: '#/cadastro-video' }, { texto: 'Leitura' }]}
      titulo={leitura ? tituloDaLeitura(leitura) : 'Leitura do vídeo'}
      texto={leitura ? textoDoEstado(leitura.estado) : undefined}
    />
  );

  if (erro && !leitura)
    return (
      <>
        {topo}
        <FalhaAoCarregar mensagem={erro} tentar={() => setRodada((r) => r + 1)} />
      </>
    );
  if (!leitura)
    return (
      <>
        {topo}
        <Esqueleto linhas={5} />
      </>
    );

  const l = leitura;
  const pronto = l.estado === 'pronto';
  const falhou = l.estado === 'erro';
  const escolhendo = l.estado === 'escolher';
  const cancelado = l.estado === 'cancelado';
  const parado = pronto || falhou || escolhendo || cancelado;
  const duvidas = listaDeDuvidas(l.duvidas ?? []);
  const evidencias = l.evidencias ?? [];
  const fotos = l.fotos ?? [];
  const tempo = (s: number) => {
    const href = linkNoTempo(l, s);
    const texto = formatarTempo(s);
    return href ? (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1 whitespace-nowrap text-acento underline-offset-2 hover:underline"
        title="Abrir o vídeo neste ponto, em outra aba"
      >
        {texto}
        <ExternalLink className="size-3" aria-hidden />
      </a>
    ) : (
      <span className="whitespace-nowrap text-mudo">{texto}</span>
    );
  };

  return (
    <>
      {topo}
      <div className="mb-4 grid gap-3">
        {semSinal ? <Aviso tipo="alerta">Sem resposta do servidor agora. Tentando de novo a cada poucos segundos.</Aviso> : null}
        {pronto && l.via === 'link' ? (
          <Aviso tipo="alerta">
            {fotos.length
              ? 'O YouTube não deixou baixar este vídeo. Analisamos o vídeo pelo link, e as fotos são a miniatura e as imagens do vídeo no YouTube. Para fotos melhores, baixe o vídeo e envie o arquivo.'
              : 'O YouTube não deixou baixar este vídeo. Analisamos o vídeo pelo link, por isso o motor ficou sem foto. Se quiser as fotos, baixe o vídeo e envie o arquivo.'}
          </Aviso>
        ) : null}
        <Aviso>{EXPLICACAO}</Aviso>
      </div>

      {escolhendo && l.parecido ? <Escolher leitura={l} aoEscolhido={setLeitura} /> : null}

      <Bloco
        titulo={
          pronto
            ? l.escolha === 'atualizar'
              ? 'Motor atualizado'
              : 'Motor cadastrado'
            : falhou
              ? 'A leitura não deu certo'
              : escolhendo
                ? 'Leitura pronta'
                : cancelado
                  ? 'Não cadastrado'
                  : 'Lendo o vídeo'
        }
        sub={!parado ? 'Pode levar alguns minutos. Esta tela se atualiza sozinha; pode sair e voltar depois.' : undefined}
      >
        {!parado ? (
          <div className="mb-4 grid gap-2">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-sm font-medium text-texto">{l.etapa || textoDoEstado(l.estado)}</span>
              <span className="text-lg font-semibold tabular-nums text-texto">{pct}%</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-superficie3" role="progressbar" aria-label="Leitura do vídeo" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
              <div className="h-full rounded-full bg-acento transition-[width] duration-700 ease-out motion-reduce:transition-none" style={{ width: `${Math.max(2, pct)}%` }} />
            </div>
            <span className="text-[13px] text-texto2">{textoDoQueFalta(l.faltaSegundos) ?? 'Calculando quanto falta…'}</span>
          </div>
        ) : null}
        <ol className="m-0 grid list-none gap-2.5 p-0" aria-label="Etapas da leitura">
          {(l.etapas ?? []).map((et) => (
            <Etapa key={et.chave} etapa={et} />
          ))}
        </ol>
        {!(l.etapas ?? []).length && !parado ? (
          <p className="m-0 flex items-center gap-2 text-sm text-texto2">
            <Giro /> {l.etapa || textoDoEstado(l.estado)}
          </p>
        ) : null}

        {falhou ? (
          <div className="mt-4 grid gap-3">
            <Aviso tipo="erro">{l.erro?.mensagem || 'Não foi possível ler este vídeo.'}</Aviso>
            {erroNovo ? <Aviso tipo="erro">{erroNovo}</Aviso> : null}
            {l.origem === 'youtube' && l.url ? (
              <div>
                <Botao tipo="primario" icone={<RefreshCw />} carregando={tentando} onClick={() => tentarDeNovoPeloLink(l.url!)}>
                  Tentar de novo
                </Botao>
              </div>
            ) : (
              <div className="grid gap-2">
                <p className="m-0 text-sm text-texto2">O vídeo não fica guardado no servidor. Escolha o arquivo de novo para tentar outra vez{l.nomeArquivo ? ` (${l.nomeArquivo})` : ''}.</p>
                <input
                  ref={entrada}
                  type="file"
                  accept="video/*"
                  className="sr-only"
                  aria-label="Escolher o vídeo de novo"
                  onChange={(e) => {
                    const f = e.currentTarget.files?.[0];
                    e.currentTarget.value = '';
                    if (f) void tentarDeNovoComArquivo(f);
                  }}
                />
                <div>
                  <Botao tipo="primario" icone={<RefreshCw />} carregando={tentando} onClick={() => entrada.current?.click()}>
                    Tentar de novo
                  </Botao>
                </div>
              </div>
            )}
          </div>
        ) : null}

        {cancelado ? (
          <div className="mt-4 grid gap-3">
            <Aviso>Você deixou o motor como estava. Nada foi cadastrado e as fotos deste vídeo foram descartadas.</Aviso>
            <div>
              <Botao icone={<Clapperboard />} href="#/cadastro-video">
                Mandar outro vídeo
              </Botao>
            </div>
          </div>
        ) : null}

        {pronto ? (
          <div className="mt-4 grid gap-3">
            {l.maisDeUmMotor ? <Aviso tipo="alerta">O vídeo mostrava mais de um motor: cadastramos só o primeiro. Para os outros, mande um vídeo de cada.</Aviso> : null}
            {duvidas ? (
              <Aviso tipo="alerta" icone={<AlertTriangle className="size-[18px]" aria-hidden />}>
                Ficamos em dúvida em: {duvidas}. Abra o motor e confira esses campos.
              </Aviso>
            ) : null}
            {l.motorId ? (
              <div>
                <Botao tipo="primario" tamanho="grande" icone={<Clapperboard />} href={`#/motor/${encodeURIComponent(l.motorId)}`}>
                  Abrir o motor
                </Botao>
              </div>
            ) : null}
          </div>
        ) : null}
      </Bloco>

      {pronto || escolhendo ? (
        <>
          <Secao titulo="Fotos tiradas do vídeo" />
          {fotos.length ? (
            <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3 p-0">
              {fotos.map((f, i) => (
                <li key={`${f.url}-${i}`} className="min-w-0">
                  <button
                    type="button"
                    onClick={() => verFoto(f.url, f.tipo === 'placa' ? 'Foto do selo do motor' : 'Foto do motor')}
                    className="block w-full cursor-pointer overflow-hidden rounded-xl border border-borda bg-superficie p-0 text-left hover:border-borda-forte"
                    aria-label={`Ver a foto ${f.tipo === 'placa' ? 'do selo do motor' : 'do motor'}`}
                  >
                    <Foto src={f.url} alt="" className="aspect-[4/3] w-full" />
                  </button>
                  <p className="m-0 mt-1.5 flex items-center justify-between gap-2 text-[13px] text-texto2">
                    {/* A capa (miniatura ou a primeira do motor), o motor e o selo colado na carcaça (vira a foto da placa). */}
                    <span>{rotuloDaFoto(f, fotos).nome}</span>
                    {typeof f.tempo === 'number' ? tempo(f.tempo) : <span className="text-mudo">{rotuloDaFoto(f, fotos).deOnde}</span>}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <Cartao>
              <Vazio icone={<Film />} titulo="Sem fotos" texto={l.via === 'link' ? 'Sem o vídeo baixado não dá para tirar fotos.' : 'Nenhum quadro do vídeo ficou bom para foto.'} />
            </Cartao>
          )}

          <Secao titulo="De onde veio cada dado" extra={`${evidencias.length} ${evidencias.length === 1 ? 'trecho' : 'trechos'}`} />
          {evidencias.length ? (
            <Cartao>
              <ul className="m-0 list-none divide-y divide-borda p-0">
                {evidencias.map((ev, i) => (
                  <li key={i} className="grid grid-cols-[minmax(0,140px)_minmax(0,1fr)] gap-x-4 gap-y-1 px-5 py-3 text-sm max-[560px]:grid-cols-1">
                    <span className="font-medium text-texto">{rotuloDoCampo(ev.campo)}</span>
                    <div className="min-w-0">
                      <p className="m-0 break-words text-texto2">“{ev.trecho}”</p>
                      <p className="m-0 mt-1 flex flex-wrap items-center gap-x-3 text-[13px] text-mudo">
                        {tempo(ev.tempo)}
                        <span>{rotuloDaFonte(ev.fonte)}</span>
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            </Cartao>
          ) : (
            <Cartao>
              <Vazio titulo="Sem trechos guardados" texto="Não ficou marcado de onde veio cada dado." />
            </Cartao>
          )}
        </>
      ) : null}

      {parado ? (
        <>
          <Secao titulo="O que foi dito no vídeo" extra={l.duracao ? `${formatarTempo(l.duracao)} de vídeo${l.quadros ? ` · ${l.quadros} quadros` : ''}` : undefined} />
          <Cartao>
            <ListaDeTempos vazio="Nenhuma fala foi transcrita." itens={(l.transcricao ?? []).map((t) => ({ tempo: t.inicio, texto: t.texto }))} tempo={tempo} />
          </Cartao>
          <Secao titulo="Textos que apareceram na tela" />
          <Cartao>
            <ListaDeTempos vazio="Nenhum texto foi lido na tela." itens={(l.textosNaTela ?? []).map((t) => ({ tempo: t.tempo, texto: t.texto }))} tempo={tempo} />
          </Cartao>
          <Secao titulo="Cenas" />
          <Cartao>
            <ListaDeTempos vazio="Nenhuma cena foi descrita." itens={(l.cenas ?? []).map((t) => ({ tempo: t.tempo, texto: t.descricao }))} tempo={tempo} />
          </Cartao>
        </>
      ) : null}
    </>
  );
}

/** A conta já tem um motor parecido: mostra qual é, o que muda se atualizar e as três escolhas. */
function Escolher({ leitura, aoEscolhido }: { leitura: Leitura; aoEscolhido: (l: Leitura) => void }) {
  const [enviando, setEnviando] = React.useState<EscolhaLeitura | null>(null);
  const [erro, setErro] = React.useState<string | null>(null);
  const p = leitura.parecido!;
  const fotos = leitura.fotos?.length ?? 0;

  async function escolher(acao: EscolhaLeitura) {
    setErro(null);
    setEnviando(acao);
    try {
      const r = await escolherNaLeituraVideo(leitura.id, acao);
      if (r?.leitura) aoEscolhido(r.leitura);
    } catch (e: any) {
      // Já foi resolvida (outro clique ou outra aba): mostra como ficou.
      if (e?.status === 409 && e?.codigo === 'JA_ESCOLHIDO' && e?.dados?.leitura) aoEscolhido(e.dados.leitura);
      else setErro(mensagemAoEscolher(e));
    } finally {
      setEnviando(null);
    }
  }

  return (
    <Bloco
      titulo="Você já tem este motor"
      sub={p.mesmoVideo ? 'Este vídeo já está num motor da sua conta. O que você quer fazer?' : `Achamos na sua conta um motor com ${listaEmFrase(p.iguais)} iguais. O que você quer fazer?`}
      className="mb-4"
    >
      <div className="grid gap-4">
        <a
          href={`#/motor/${encodeURIComponent(p.motorId)}`}
          className="flex items-center gap-3 rounded-xl border border-borda bg-superficie p-3 text-texto no-underline hover:border-borda-forte hover:bg-superficie2"
          title="Abrir o motor que você já tem"
        >
          {p.foto ? <Foto src={p.foto} alt="" className="size-14 shrink-0 rounded-lg" /> : <Film className="size-7 shrink-0 text-texto2" aria-hidden />}
          <span className="min-w-0 flex-1">
            <span className="block text-[13px] text-texto2">O motor que você já tem</span>
            <span className="block font-medium">{resumoDoParecido(p.resumo)}</span>
          </span>
          <ExternalLink className="size-4 shrink-0 text-texto2" aria-hidden />
        </a>

        <div className="grid gap-2">
          <p className="m-0 text-sm font-medium text-texto">Se atualizar, muda isto:</p>
          {p.mudancas.length ? (
            <ul className="m-0 grid list-none gap-1.5 p-0">
              {p.mudancas.map((m) => (
                <li key={m.campo} className="grid grid-cols-[minmax(0,140px)_minmax(0,1fr)] items-baseline gap-x-4 text-sm max-[560px]:grid-cols-1">
                  <span className="text-texto first-letter:uppercase">{m.rotulo}</span>
                  <span className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="break-words text-mudo">{m.antes || 'vazio'}</span>
                    <ArrowRight className="size-3.5 shrink-0 text-texto2" aria-label="passa a" />
                    <span className="break-words font-medium text-texto">{m.depois}</span>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="m-0 text-sm text-texto2">Os dados do vídeo são iguais aos do motor que você já tem.</p>
          )}
          {fotos ? <p className="m-0 text-sm text-texto2">{`O motor também ganha ${fotos === 1 ? '1 foto' : `${fotos} fotos`} do vídeo.`}</p> : null}
        </div>

        {erro ? <Aviso tipo="erro">{erro}</Aviso> : null}
        <div className="flex flex-wrap gap-2">
          <Botao tipo="primario" icone={<RefreshCw />} carregando={enviando === 'atualizar'} disabled={!!enviando && enviando !== 'atualizar'} onClick={() => void escolher('atualizar')}>
            Atualizar o motor que já tenho
          </Botao>
          <Botao icone={<Copy />} carregando={enviando === 'novo'} disabled={!!enviando && enviando !== 'novo'} onClick={() => void escolher('novo')}>
            Cadastrar como outro motor
          </Botao>
          <Botao tipo="texto" carregando={enviando === 'cancelar'} disabled={!!enviando && enviando !== 'cancelar'} onClick={() => void escolher('cancelar')}>
            Deixar como está
          </Botao>
        </div>
        <p className="m-0 text-[13px] text-texto2">Deixar como está não muda nada no motor que você já tem e descarta as fotos deste vídeo.</p>
      </div>
    </Bloco>
  );
}

function ListaDeTempos({ itens, vazio, tempo }: { itens: { tempo: number; texto: string }[]; vazio: string; tempo: (s: number) => React.ReactNode }) {
  if (!itens.length) return <Vazio titulo={vazio} />;
  return (
    <ul className="rolagem-fina m-0 max-h-[420px] list-none divide-y divide-borda overflow-y-auto p-0">
      {itens.map((t, i) => (
        <li key={i} className="grid grid-cols-[72px_minmax(0,1fr)] gap-x-4 px-5 py-2.5 text-sm">
          <span className="font-mono text-[13px]">{tempo(t.tempo)}</span>
          <span className="min-w-0 break-words text-texto2">{t.texto}</span>
        </li>
      ))}
    </ul>
  );
}

const TEXTO_ETAPA: Record<EtapaLeitura['estado'], string> = { feito: 'feito', agora: 'agora', falta: 'falta', pulado: 'não precisou', erro: 'deu erro' };

function Etapa({ etapa }: { etapa: EtapaLeitura }) {
  const icone =
    etapa.estado === 'feito' ? (
      <Check className="size-4 text-texto" aria-hidden />
    ) : etapa.estado === 'agora' ? (
      <Giro />
    ) : etapa.estado === 'erro' ? (
      <CircleX className="size-4 text-erro" aria-hidden />
    ) : etapa.estado === 'pulado' ? (
      <Minus className="size-4 text-mudo" aria-hidden />
    ) : (
      <span className="size-2 rounded-full border border-borda-forte" aria-hidden />
    );
  const apagada = etapa.estado === 'falta' || etapa.estado === 'pulado';
  return (
    <li className="flex items-center gap-3 text-sm" aria-current={etapa.estado === 'agora' ? 'step' : undefined}>
      <span className="flex size-5 shrink-0 items-center justify-center">{icone}</span>
      <span className={etapa.estado === 'erro' ? 'text-erro' : apagada ? 'text-mudo' : 'text-texto'}>{etapa.titulo}</span>
      <span className="sr-only">: {TEXTO_ETAPA[etapa.estado]}</span>
    </li>
  );
}
