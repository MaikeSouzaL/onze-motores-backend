/**
 * Uma ficha do acervo de fábrica, para ver e corrigir: os campos da ficha, a foto, de onde ela veio e o desenho do
 * enrolamento feito como o app faz (analisarAcervo), refeito enquanto se digita. Salvar manda só o que mudou
 * (PUT /api/v2/admin/painel/acervo/:id); a ficha fica marcada como corrigida, o seed não a desfaz e o app baixa a correção.
 * Não cria nem apaga fichas.
 */
import * as React from 'react';
import { ArrowLeft, ExternalLink, Play, Plus, Trash2 } from 'lucide-react';
import { lerFichaAcervo, salvarFichaAcervo, type ErroApi } from '@/lib/api';
import { cn } from '@/lib/cn';
import { dataBR, mensagemDeErro, plural } from '@/lib/util';
import { useMudancasNaoSalvas, useRoteador } from '@/roteador';
import { Botao } from '@/components/ui/botao';
import { Bloco } from '@/components/ui/cartao';
import { Campo, RotuloGrupo } from '@/components/ui/campo';
import { Aviso, Dados, Esqueleto, FalhaAoCarregar, Vazio } from '@/components/ui/diversos';
import { Segmentado } from '@/components/ui/segmentado';
import { BarraSalvar, Cabecalho } from '@/components/pagina';
import { avisar } from '@/components/dialogos';
import { Foto, verFoto } from '@/components/foto';
import { PainelDesenhos } from '@/desenho/PreviaDesenhos';
import { analisarAcervo, capaDoVideo, especAcervo, partesDaPotencia, potenciaAcervo, textoConfiabilidade, tituloAcervo, urlFotoAcervo, type ItemAcervo } from '@/desenho/acervo';
import { CAMPOS_TEXTO, MAX_ENROLAMENTOS, TIPOS_ENROLAMENTO, formDeFicha, formDoEnrolamento, lerFormFicha, type FaseForm, type FormEnrolamento, type FormFicha } from '@/desenho/fichaForm';

/** A ficha como o painel recebe: a do app e quem a corrigiu por último. */
type FichaPainel = ItemAcervo & { editadoNoPainel?: boolean; editadoEm?: string | null; editadoPor?: { uid: string; nome: string | null; email: string | null } | null };
type SetF = (parte: Partial<FormFicha>) => void;

/**
 * O vídeo do motor no YouTube: a capa oficial com link para ele e o campo para pôr, trocar ou tirar o link (o app
 * mostra "Assistir ao vídeo"). Capa que não abre some e fica o link.
 */
function VideoDaFicha({ video, f, erro, setF }: { video: string | null | undefined; f: FormFicha; erro?: string; setF: SetF }) {
  const [falhou, setFalhou] = React.useState(false);
  const capa = capaDoVideo(video);
  React.useEffect(() => setFalhou(false), [video]);
  return (
    <Bloco
      titulo="Vídeo no YouTube"
      sub={video ? 'O vídeo deste motor. No app, a ficha tem o botão "Assistir ao vídeo".' : 'Cole o link de um vídeo deste motor: no app, a ficha ganha o botão "Assistir ao vídeo".'}
    >
      {capa && video && !falhou ? (
        <a
          href={video}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Assistir ao vídeo no YouTube"
          className="group relative mb-3 block overflow-hidden rounded-lg border border-borda bg-superficie2"
        >
          {/* Vídeo apagado: o YouTube não dá erro, manda uma imagem cinza de 120×90 (a capa de verdade tem 480 de largura). */}
          <img
            src={capa}
            alt=""
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setFalhou(true)}
            onLoad={(e) => {
              if (e.currentTarget.naturalWidth < 200) setFalhou(true);
            }}
            className="aspect-video w-full object-cover"
          />
          <span className="absolute inset-0 flex items-center justify-center" aria-hidden>
            <span className="flex size-14 items-center justify-center rounded-full bg-black/60 text-white transition-transform group-hover:scale-105">
              <Play className="size-6 fill-current" />
            </span>
          </span>
        </a>
      ) : null}
      {video ? (
        <a href={video} target="_blank" rel="noopener noreferrer" className="mb-3 inline-flex items-center gap-1.5 text-sm text-texto2 hover:text-texto hover:underline">
          Assistir no YouTube
          <ExternalLink className="size-3.5" aria-hidden />
        </a>
      ) : null}
      <Campo
        rotulo="Link do vídeo"
        id="video"
        valor={f.video}
        max={300}
        placeholder="https://youtu.be/..."
        erro={erro}
        ajuda={video ? 'Apague o link para tirar o vídeo da ficha.' : undefined}
        aoDigitar={(t) => setF({ video: t })}
      />
    </Bloco>
  );
}

const numero = (v: string) => v.replace(/[^0-9.,]/g, '').slice(0, 10);
const inteiro = (v: string) => v.replace(/\D/g, '').slice(0, 6);

export default function FichaAcervo() {
  const { rota } = useRoteador();
  const id = rota.param ?? '';
  const [item, setItem] = React.useState<FichaPainel | null | undefined>(undefined);
  const [f, setFEstado] = React.useState<FormFicha | null>(null);
  const [erro, setErro] = React.useState<string | null>(null);
  const [recarga, setRecarga] = React.useState(0);
  const [tentou, setTentou] = React.useState(false);
  const [salvando, setSalvando] = React.useState(false);
  const [errosServidor, setErrosServidor] = React.useState<Record<string, string>>({});
  const [irParaErro, setIrParaErro] = React.useState(0);

  React.useEffect(() => {
    let vivo = true;
    setErro(null);
    lerFichaAcervo(id)
      .then((r: FichaPainel | null) => {
        if (!vivo) return;
        setItem(r);
        setFEstado(r ? formDeFicha(r) : null);
      })
      .catch((e) => {
        if (!vivo) return;
        if ((e as ErroApi).status === 404 || (e as ErroApi).status === 400) setItem(null);
        else setErro(mensagemDeErro(e));
      });
    return () => {
      vivo = false;
    };
  }, [id, recarga]);

  const setF: SetF = React.useCallback((parte) => {
    setFEstado((atual) => (atual ? { ...atual, ...parte } : atual));
    setErrosServidor({});
  }, []);

  const leitura = React.useMemo(() => (item && f ? lerFormFicha(item, f) : null), [item, f]);
  const a = React.useMemo(() => (leitura ? analisarAcervo(leitura.previa) : null), [leitura]);
  const ferro = React.useMemo(
    () =>
      leitura
        ? { diametro: leitura.previa.diametroInterno ?? undefined, pacote: leitura.previa.comprimento ?? undefined, ranhuraAltura: undefined, ranhuraBoca: undefined, ranhuraFundo: undefined }
        : null,
    [leitura],
  );
  const sujo = !!leitura && (Object.keys(leitura.corpo).length > 0 || Object.keys(leitura.erros).length > 0);
  const erros = React.useMemo(() => ({ ...(tentou ? leitura?.erros : {}), ...errosServidor }), [tentou, leitura, errosServidor]);
  const nErros = Object.keys(erros).length;

  const estado = { sujo, salvando };
  const ref = React.useRef(estado);
  ref.current = estado;
  useMudancasNaoSalvas(() => ref.current.sujo && !ref.current.salvando);

  React.useEffect(() => {
    if (!irParaErro) return;
    document.querySelector('.com-erro')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [irParaErro]);

  async function salvar() {
    if (!item || !leitura) return;
    if (Object.keys(leitura.erros).length) {
      setTentou(true);
      setIrParaErro((n) => n + 1);
      avisar('Há campos para corrigir.', { erro: true });
      return;
    }
    if (!Object.keys(leitura.corpo).length) {
      avisar('Nada mudou.');
      return;
    }
    setSalvando(true);
    try {
      const nova: FichaPainel | null = await salvarFichaAcervo(item.id, leitura.corpo);
      if (nova) {
        setItem(nova);
        setFEstado(formDeFicha(nova));
      } else setRecarga((n) => n + 1);
      setTentou(false);
      avisar('Ficha corrigida. O app recebe a correção na próxima vez que atualizar o acervo.');
    } catch (e) {
      const doServidor = (e as ErroApi).dados as { erros?: Record<string, string> } | null;
      if (doServidor?.erros) {
        setErrosServidor(doServidor.erros);
        setIrParaErro((n) => n + 1);
      }
      avisar(mensagemDeErro(e, 'Não foi possível salvar agora. Nada foi alterado.'), { erro: true });
    } finally {
      setSalvando(false);
    }
  }

  const migalha = [{ texto: 'Motores', href: '#/motores?origem=acervo' }, { texto: item ? tituloAcervo(item) : 'Ficha do acervo' }];
  if (erro)
    return (
      <>
        <Cabecalho migalha={migalha} titulo="Ficha do acervo" />
        <FalhaAoCarregar mensagem={erro} tentar={() => setRecarga((n) => n + 1)} />
      </>
    );
  if (item === undefined)
    return (
      <>
        <Cabecalho migalha={migalha} titulo="Ficha do acervo" />
        <Esqueleto linhas={8} />
      </>
    );
  if (!item || !f || !leitura || !a)
    return (
      <>
        <Cabecalho migalha={migalha} titulo="Ficha do acervo" />
        <Vazio
          titulo="Ficha não encontrada"
          texto="Esta ficha não está no acervo."
          acao={
            <Botao href="#/motores?origem=acervo" icone={<ArrowLeft />}>
              Voltar ao acervo
            </Botao>
          }
        />
      </>
    );

  const urlFoto = urlFotoAcervo(item.foto, 'grande');
  const incompleta = a.estado === 'faltam' || a.estado === 'inconsistente';
  const quem = item.editadoPor ? item.editadoPor.nome || item.editadoPor.email || item.editadoPor.uid : null;

  return (
    <div className="animate-subir">
      <Cabecalho migalha={migalha} titulo={tituloAcervo(item)} texto={especAcervo(item) || undefined} />
      <div className="grid min-w-0 gap-4 xl:grid-cols-2 xl:items-start">
        <div className="flex min-w-0 flex-col gap-4">
          {item.editadoNoPainel ? (
            <Aviso>
              Ficha corrigida no painel{quem ? ` por ${quem}` : ''}
              {item.editadoEm ? ` em ${dataBR(item.editadoEm)}` : ''}. O seed do acervo não desfaz a correção.
            </Aviso>
          ) : null}
          {item.fotos?.length ? (
            <Bloco titulo="Fotos do motor" sub={`${item.fotos.some((f) => f.tipo === 'selo') ? 'O motor e o selo dele' : 'O motor'}. A primeira do motor é a da lista.`}>
              <div className={`grid gap-3 ${item.fotos.length > 2 ? 'grid-cols-2 sm:grid-cols-3' : 'grid-cols-2'}`}>
                {item.fotos.map((f) => {
                  const url = urlFotoAcervo(f.id, 'grande');
                  if (!url) return null;
                  const nome = f.tipo === 'selo' ? 'Selo do motor' : 'Motor';
                  return (
                    <figure key={f.id} className="m-0 grid gap-1.5">
                      <button
                        type="button"
                        onClick={() => verFoto(url, `${nome} · ${tituloAcervo(item)}`)}
                        aria-label={`Ampliar a foto: ${nome.toLowerCase()}`}
                        className="block w-full cursor-zoom-in overflow-hidden rounded-lg border border-borda bg-superficie2 p-0"
                      >
                        <Foto src={url} alt={`${nome}: ${tituloAcervo(item)}`} className="aspect-video w-full object-cover" />
                      </button>
                      <figcaption className="text-xs text-mudo">{nome}</figcaption>
                    </figure>
                  );
                })}
              </div>
            </Bloco>
          ) : urlFoto ? (
            <Bloco titulo="Foto" sub="Foto de referência deste modelo, achada na internet: o motor da bancada pode ter outra cor ou acabamento.">
              <button
                type="button"
                onClick={() => verFoto(urlFoto, tituloAcervo(item))}
                aria-label="Ampliar a foto"
                className="block w-full cursor-zoom-in overflow-hidden rounded-lg border border-borda bg-white p-0"
              >
                <Foto src={urlFoto} alt={`Foto do motor ${tituloAcervo(item)}`} className="h-56 w-full bg-white object-contain" />
              </button>
            </Bloco>
          ) : null}
          {incompleta ? (
            <Aviso tipo="alerta">
              {a.estado === 'inconsistente'
                ? 'Os dados desta ficha não fecham um enrolamento. O motivo está no quadro do desenho.'
                : 'Esta ficha está incompleta: não dá para desenhar o enrolamento. O que falta está no quadro do desenho.'}
            </Aviso>
          ) : null}
          {item.avisos?.length ? <Aviso>{item.avisos[0]}</Aviso> : null}
          <CartaoPlaca item={item} f={f} e={erros} setF={setF} mudouPotencia={'potenciaCv' in leitura.corpo} />
          <CartaoEstator f={f} e={erros} setF={setF} />
          <CartaoEnrolamentos f={f} e={erros} setF={setF} />
          <Bloco titulo="Cabos" sub="A cor do cabo de cada terminal, como na ficha.">
            <Campo
              rotulo="Terminal e cor"
              id="cabos"
              valor={f.cabos}
              linhas={Math.min(8, Math.max(3, f.cabos.split('\n').length + 1))}
              erro={erros.cabos}
              ajuda="Uma linha por terminal, por exemplo T1/U1: AZ. Vazio tira os cabos da ficha."
              aoDigitar={(cabos) => setF({ cabos })}
            />
          </Bloco>
          {item.extras?.length ? (
            <Bloco
              titulo="Outros dados"
              sub={
                <>
                  O que foi dito deste motor e ainda não tem campo na ficha. Em{' '}
                  <a href="#/dados-sem-campo" className="text-texto underline-offset-2 hover:underline">
                    Dados sem campo
                  </a>{' '}
                  está como criar o campo.
                </>
              }
              corpo={false}
            >
              <Dados className="pt-1 pb-3" linhas={item.extras.map((x) => [x.nome, x.unidade ? `${x.valor} ${x.unidade}` : x.valor])} />
            </Bloco>
          ) : null}
          <VideoDaFicha video={item.video} f={f} erro={erros.video} setF={setF} />
          <Bloco titulo="De onde vem esta ficha" corpo={false}>
            <Dados
              className="pt-1"
              linhas={[
                ['Confiabilidade', textoConfiabilidade(item.confiabilidade)],
                item.arquivoOrigem ? ['Origem', `${item.arquivoOrigem}${item.pagina ? `, página ${item.pagina}` : ''}`] : null,
                item.codigo ? ['Código', item.codigo] : null,
              ]}
            />
            <div className="grid gap-3 px-5 pt-2 pb-5">
              {item.estimados?.length ? <p className="m-0 text-[13px] leading-5 text-mudo">Valores estimados na ficha: {item.estimados.join(', ')}. Confira no motor.</p> : null}
              {item.textoOcr ? (
                <details>
                  <summary className="cursor-pointer text-[13px] font-medium text-texto2 select-none">Texto lido da tabela de origem</summary>
                  <pre className="m-0 mt-2 max-h-72 overflow-auto rounded-lg border border-borda bg-superficie2 p-3 text-xs leading-5 whitespace-pre-wrap text-texto2">{item.textoOcr}</pre>
                </details>
              ) : null}
            </div>
          </Bloco>
        </div>
        <div className="min-w-0 xl:sticky xl:top-4 xl:max-h-[calc(100vh-2rem)] xl:overflow-y-auto xl:rounded-xl rolagem-fina">
          <Bloco titulo="Desenho do enrolamento" sub={sujo ? 'Com os dados do formulário, ainda sem salvar: muda enquanto você digita.' : 'Feito com esta ficha, como o app faz.'}>
            <PainelDesenhos a={a} ferro={ferro} onde="acervo" />
          </Bloco>
        </div>
      </div>
      {sujo ? (
        <BarraSalvar erro={nErros > 0} texto={nErros > 0 ? `${plural(nErros, 'campo para corrigir', 'campos para corrigir')}.` : 'Há mudanças para salvar. O app recebe a correção.'}>
          <Botao
            tipo="texto"
            disabled={salvando}
            onClick={() => {
              setFEstado(formDeFicha(item));
              setTentou(false);
              setErrosServidor({});
            }}
          >
            Descartar
          </Botao>
          <Botao tipo="primario" carregando={salvando} onClick={salvar}>
            Salvar
          </Botao>
        </BarraSalvar>
      ) : null}
    </div>
  );
}

function Linha({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn('grid grid-cols-[repeat(auto-fit,minmax(140px,1fr))] gap-4', className)}>{children}</div>;
}

function CartaoPlaca({ item, f, e, setF, mudouPotencia }: { item: ItemAcervo; f: FormFicha; e: Record<string, string>; setF: SetF; mudouPotencia: boolean }) {
  // O texto de potência lido da tabela às vezes traz marca e carcaça coladas: o app mostra esses pedaços quando o campo está vazio.
  const partes = partesDaPotencia(item.potenciaCvTexto);
  const lido = (campo: 'marca' | 'carcaca') => (!item[campo] && partes[campo] ? `Vazio na ficha: o app mostra "${partes[campo]}", lido do texto da potência.` : undefined);
  const texto = (campo: keyof typeof CAMPOS_TEXTO, rotulo: string, placeholder?: string, ajuda?: string) => (
    <Campo
      rotulo={rotulo}
      id={campo}
      valor={f[campo]}
      max={CAMPOS_TEXTO[campo]}
      erro={e[campo]}
      placeholder={placeholder}
      ajuda={ajuda}
      aoDigitar={(v) => setF({ [campo]: v } as Partial<FormFicha>)}
    />
  );
  const potenciaLida = potenciaAcervo(item);
  return (
    <Bloco titulo="Ficha" sub="Os dados da placa. Campo vazio tira o valor da ficha.">
      <div className="grid gap-4">
        <Linha>
          {texto('marca', 'Marca', partes.marca ?? undefined, lido('marca'))}
          {texto('aplicacao', 'Aplicação', 'Bomba, compressor…')}
        </Linha>
        <div className={cn('flex min-w-0 flex-col gap-1.5', e.fase && 'com-erro')}>
          <RotuloGrupo>Fase</RotuloGrupo>
          <Segmentado<FaseForm>
            rotulo="Fase"
            opcoes={[
              { valor: '1', texto: 'Monofásico' },
              { valor: '3', texto: 'Trifásico' },
              { valor: 'sem', texto: 'Não informada' },
            ]}
            valor={f.fase}
            aoMudar={(fase) => setF({ fase })}
          />
          {e.fase ? (
            <p className="m-0 text-[13px] leading-5 text-erro" role="alert">
              {e.fase}
            </p>
          ) : null}
        </div>
        <Linha>
          <Campo
            rotulo="Potência"
            id="potenciaCv"
            unidade="cv"
            modo="decimal"
            valor={f.potenciaCv}
            filtro={numero}
            erro={e.potenciaCv ?? e.potenciaCvTexto}
            ajuda={
              item.potenciaCvTexto
                ? mudouPotencia
                  ? `Ao salvar, vale o número digitado e o texto "${item.potenciaCvTexto}" sai da ficha.`
                  : `Lido da tabela: "${item.potenciaCvTexto}"${potenciaLida ? ` (o app mostra ${potenciaLida})` : ''}.`
                : undefined
            }
            aoDigitar={(potenciaCv) => setF({ potenciaCv })}
          />
          <Campo rotulo="Potência" id="potenciaKw" unidade="kW" modo="decimal" valor={f.potenciaKw} filtro={numero} erro={e.potenciaKw} aoDigitar={(potenciaKw) => setF({ potenciaKw })} />
          <Campo rotulo="Polos" id="polos" modo="numeric" valor={f.polos} filtro={inteiro} erro={e.polos} aoDigitar={(polos) => setF({ polos })} />
          <Campo rotulo="Rotação" id="rpm" unidade="rpm" modo="numeric" valor={f.rpm} filtro={inteiro} erro={e.rpm} aoDigitar={(rpm) => setF({ rpm })} />
        </Linha>
        <Linha>
          {texto('tensao', 'Tensão', '220/380')}
          <Campo rotulo="Frequência" id="frequencia" unidade="Hz" modo="numeric" valor={f.frequencia} filtro={inteiro} erro={e.frequencia} aoDigitar={(frequencia) => setF({ frequencia })} />
          <Campo
            rotulo="Corrente nominal"
            id="correnteNominal"
            unidade="A"
            modo="decimal"
            valor={f.correnteNominal}
            filtro={numero}
            erro={e.correnteNominal}
            aoDigitar={(correnteNominal) => setF({ correnteNominal })}
          />
          <Campo
            rotulo="Corrente a vazio"
            id="correnteVazio"
            unidade="A"
            modo="decimal"
            valor={f.correnteVazio}
            filtro={numero}
            erro={e.correnteVazio}
            aoDigitar={(correnteVazio) => setF({ correnteVazio })}
          />
        </Linha>
        <Linha>
          {texto('carcaca', 'Carcaça', partes.carcaca ?? '100L', lido('carcaca'))}
          {texto('capacitor', 'Capacitor', '25 µF')}
        </Linha>
      </div>
    </Bloco>
  );
}

function CartaoEstator({ f, e, setF }: { f: FormFicha; e: Record<string, string>; setF: SetF }) {
  const mm = (campo: 'diametroInterno' | 'diametroExterno' | 'diametroRotor' | 'comprimento', rotulo: string) => (
    <Campo rotulo={rotulo} id={campo} unidade="mm" modo="decimal" valor={f[campo]} filtro={numero} erro={e[campo]} aoDigitar={(v) => setF({ [campo]: v } as Partial<FormFicha>)} />
  );
  return (
    <Bloco titulo="Estator" sub="Ranhuras e medidas do núcleo.">
      <Linha>
        <Campo rotulo="Ranhuras" id="ranhuras" modo="numeric" valor={f.ranhuras} filtro={inteiro} erro={e.ranhuras} aoDigitar={(ranhuras) => setF({ ranhuras })} />
        {mm('diametroInterno', 'Diâmetro interno')}
        {mm('comprimento', 'Comprimento')}
        {mm('diametroExterno', 'Diâmetro externo')}
        {mm('diametroRotor', 'Diâmetro do rotor')}
      </Linha>
    </Bloco>
  );
}

function CartaoEnrolamentos({ f, e, setF }: { f: FormFicha; e: Record<string, string>; setF: SetF }) {
  const mudar = (k: number, parte: Partial<FormEnrolamento>) => setF({ enrolamentos: f.enrolamentos.map((x, j) => (j === k ? { ...x, ...parte } : x)) });
  return (
    <Bloco
      titulo="Enrolamento"
      sub="Fios, passos e espiras de cada enrolamento. O desenho muda enquanto você digita."
      acoes={
        f.enrolamentos.length < MAX_ENROLAMENTOS ? (
          <Botao tamanho="pequeno" icone={<Plus />} onClick={() => setF({ enrolamentos: [...f.enrolamentos, formDoEnrolamento(null)] })}>
            Adicionar
          </Botao>
        ) : null
      }
    >
      <div className="grid gap-5">
        {e.enrolamentos ? <Aviso tipo="erro">{e.enrolamentos}</Aviso> : null}
        {f.enrolamentos.length ? null : <p className="m-0 text-sm text-mudo">A ficha não traz o enrolamento. Use “Adicionar” para escrever o que está no motor.</p>}
        {f.enrolamentos.map((x, k) => {
          // Tipo fora da lista (ou nenhum) continua como veio até o admin escolher outro.
          const SEM = '_sem';
          const tipos = TIPOS_ENROLAMENTO.some((t) => t.valor === x.n) ? TIPOS_ENROLAMENTO : [...TIPOS_ENROLAMENTO, { valor: x.n || SEM, texto: x.n || 'Sem tipo' }];
          const base = `enrolamento-${k}`;
          return (
            <fieldset key={k} className={cn('m-0 grid min-w-0 gap-4 border-0 p-0', k > 0 && 'border-t border-borda pt-5')}>
              <legend className="sr-only">Enrolamento {k + 1}</legend>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Segmentado rotulo={`Tipo do enrolamento ${k + 1}`} opcoes={tipos} valor={x.n || SEM} aoMudar={(n) => mudar(k, { n: n === SEM ? '' : n })} />
                <Botao tipo="texto" tamanho="pequeno" icone={<Trash2 />} onClick={() => setF({ enrolamentos: f.enrolamentos.filter((_, j) => j !== k) })}>
                  Tirar
                </Botao>
              </div>
              <Linha>
                <Campo
                  rotulo="Fios"
                  id={`${base}-fios`}
                  valor={x.fios}
                  max={120}
                  placeholder="1x18 + 1x19"
                  erro={e[`${base}-fios`]}
                  ajuda="Quantidade x bitola (AWG)."
                  aoDigitar={(fios) => mudar(k, { fios })}
                />
                <Campo
                  rotulo="Passos"
                  id={`${base}-passos`}
                  valor={x.passos}
                  max={160}
                  placeholder="8, 10"
                  erro={e[`${base}-passos`]}
                  ajuda="O x de cada passo 1:x."
                  aoDigitar={(passos) => mudar(k, { passos })}
                />
                <Campo
                  rotulo="Espiras"
                  id={`${base}-espiras`}
                  valor={x.espiras}
                  max={160}
                  placeholder="24"
                  erro={e[`${base}-espiras`]}
                  ajuda="Por bobina, na ordem dos passos."
                  aoDigitar={(espiras) => mudar(k, { espiras })}
                />
              </Linha>
              <Linha>
                <Campo rotulo="Camada" id={`${base}-camada`} valor={x.camada} max={160} placeholder="única, dupla ou mista" aoDigitar={(camada) => mudar(k, { camada })} />
                <Campo rotulo="Ligação" id={`${base}-ligacao`} valor={x.ligacao} max={160} placeholder="Triângulo, estrela…" aoDigitar={(ligacao) => mudar(k, { ligacao })} />
              </Linha>
            </fieldset>
          );
        })}
      </div>
    </Bloco>
  );
}
