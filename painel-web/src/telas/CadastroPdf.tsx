/**
 * Cadastro por PDF (pedido do dono em 09/12/2026): o admin manda um PDF com dados de rebobinagem (tabela do
 * fabricante, fichas, catálogo) e o servidor, com a IA, cadastra todos os motores do documento de uma vez.
 * Rotas: #/cadastro-pdf (mandar + leituras recentes) e #/cadastro-pdf/<id> (acompanhar uma leitura).
 * O PDF não fica guardado. Os motores ficam na conta de quem mandou (no painel, a conta do admin); o que a conta já
 * tem (mesma marca e modelo) não é cadastrado de novo.
 */
import * as React from 'react';
import { ArrowRight, Check, CircleX, FileText, Minus, RefreshCw, Upload } from 'lucide-react';
import { enviarPdfParaLeitura, lerLeituraPdf, listarLeiturasPdf } from '@/lib/api';
import { erroDoPdf, leituraPdfTerminou, mensagemAoMandarPdf, resumoDaLeituraPdf, textoDaSituacao, textoDoEstadoPdf, type LeituraPdf, type MotorDaLeituraPdf } from '@/lib/leituraPdf';
import { tamanhoLegivel } from '@/lib/leituraVideo';
import { dataBR, mensagemDeErro } from '@/lib/util';
import { useRoteador } from '@/roteador';
import { Botao } from '@/components/ui/botao';
import { Bloco, Cartao } from '@/components/ui/cartao';
import { Aviso, Esqueleto, FalhaAoCarregar, Giro, Secao, Vazio } from '@/components/ui/diversos';
import { Selo } from '@/components/ui/selo';
import { Cabecalho } from '@/components/pagina';

const INTERVALO = 3000;
const EXPLICACAO =
  'O PDF não fica guardado: só os motores cadastrados. Eles ficam na conta de quem mandou (no painel, a conta do admin). O motor que a conta já tem (mesma marca e modelo) não é cadastrado de novo.';
const titulo = (l: Pick<LeituraPdf, 'nomeArquivo'>) => l.nomeArquivo || 'PDF enviado';

export default function CadastroPdf() {
  const { rota } = useRoteador();
  return rota.param ? <VerLeitura id={rota.param} /> : <Mandar />;
}

/* ---------- mandar o PDF ---------- */

function Mandar() {
  const { ir } = useRoteador();
  const [arquivo, setArquivo] = React.useState<File | null>(null);
  const [erroArquivo, setErroArquivo] = React.useState<string | null>(null);
  const [progresso, setProgresso] = React.useState<number | null>(null);
  const cancelar = React.useRef<AbortController | null>(null);
  const entrada = React.useRef<HTMLInputElement>(null);

  const [recentes, setRecentes] = React.useState<LeituraPdf[] | null>(null);
  const [erroLista, setErroLista] = React.useState<string | null>(null);
  const vivo = React.useRef(true);

  const carregarLista = React.useCallback(async () => {
    setErroLista(null);
    try {
      const r = await listarLeiturasPdf();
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

  function escolher(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.currentTarget.files?.[0] ?? null;
    e.currentTarget.value = '';
    if (!f) return;
    setArquivo(f);
    setErroArquivo(erroDoPdf(f));
  }

  async function enviar() {
    if (!arquivo) return;
    const problema = erroDoPdf(arquivo);
    if (problema) return setErroArquivo(problema);
    setErroArquivo(null);
    setProgresso(0);
    cancelar.current = new AbortController();
    try {
      const r = await enviarPdfParaLeitura(arquivo, (p) => vivo.current && setProgresso(p), cancelar.current.signal);
      if (r?.leitura?.id) ir(`cadastro-pdf/${encodeURIComponent(r.leitura.id)}`);
      else if (vivo.current) setErroArquivo('O servidor não devolveu a leitura. Tente de novo.');
    } catch (e: any) {
      if (vivo.current) setErroArquivo(mensagemAoMandarPdf(e));
    } finally {
      if (vivo.current) setProgresso(null);
    }
  }

  const enviando = progresso !== null;

  return (
    <>
      <Cabecalho
        migalha={[{ texto: 'Motores', href: '#/motores' }, { texto: 'Cadastro por PDF' }]}
        titulo="Cadastro por PDF"
        texto="Mande um PDF com dados de rebobinagem, como a tabela de bobinagem de um fabricante, fichas ou um catálogo. Nós lemos o documento inteiro e cadastramos todos os motores dele de uma vez."
        acoes={
          <Botao icone={<RefreshCw />} onClick={carregarLista} disabled={enviando}>
            Atualizar
          </Botao>
        }
      />
      <div className="mb-4">
        <Aviso>{EXPLICACAO}</Aviso>
      </div>

      <Bloco titulo="PDF do computador" sub="Até 10 MB e 100 motores por PDF.">
        <div className="grid gap-3">
          <input ref={entrada} id="pdf-arquivo" type="file" accept="application/pdf,.pdf" className="sr-only" onChange={escolher} disabled={enviando} aria-label="Escolher o PDF" />
          <div className="flex flex-wrap items-center gap-3">
            <Botao icone={<Upload />} onClick={() => entrada.current?.click()} disabled={enviando}>
              {arquivo ? 'Escolher outro PDF' : 'Escolher o PDF'}
            </Botao>
            {arquivo ? (
              <span className="flex min-w-0 items-center gap-2 text-sm text-texto2">
                <FileText className="size-4 shrink-0 text-mudo" aria-hidden />
                <span className="truncate" title={arquivo.name}>
                  {arquivo.name}
                </span>
                <span className="shrink-0 text-mudo">{tamanhoLegivel(arquivo.size)}</span>
              </span>
            ) : (
              <span className="text-sm text-mudo">Nenhum PDF escolhido.</span>
            )}
          </div>
          {erroArquivo ? <Aviso tipo="erro">{erroArquivo}</Aviso> : null}
          {enviando ? (
            <div className="grid gap-1.5">
              <div
                className="h-2 overflow-hidden rounded-full bg-superficie3"
                role="progressbar"
                aria-label="Envio do PDF"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(progresso * 100)}
              >
                <div className="h-full rounded-full bg-acento transition-[width] duration-200" style={{ width: `${Math.round(progresso * 100)}%` }} />
              </div>
              <p className="m-0 text-[13px] text-mudo" aria-live="polite">
                {progresso >= 1 ? 'Enviado. O servidor está recebendo…' : `Enviando… ${Math.round(progresso * 100)}%.`}
              </p>
            </div>
          ) : null}
          <div>
            <Botao tipo="primario" icone={<Upload />} carregando={enviando} disabled={!arquivo || !!erroDoPdf(arquivo)} onClick={enviar}>
              {enviando ? 'Enviando…' : 'Ler e cadastrar os motores'}
            </Botao>
          </div>
        </div>
      </Bloco>

      <Secao titulo="Leituras recentes" />
      {erroLista ? (
        <FalhaAoCarregar mensagem={erroLista} tentar={carregarLista} />
      ) : recentes === null ? (
        <Esqueleto linhas={3} />
      ) : recentes.length === 0 ? (
        <Cartao>
          <Vazio icone={<FileText />} titulo="Nenhum PDF lido ainda" texto="Quando você mandar um PDF, ele aparece aqui para acompanhar." />
        </Cartao>
      ) : (
        <Cartao>
          <ul className="m-0 list-none divide-y divide-borda p-0">
            {recentes.map((l) => (
              <li key={l.id}>
                <a href={`#/cadastro-pdf/${encodeURIComponent(l.id)}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 text-sm text-texto no-underline hover:bg-superficie2">
                  <span className="min-w-0 flex-1 basis-[220px] truncate font-medium">{titulo(l)}</span>
                  <span className="text-texto2">{l.estado === 'pronto' ? resumoDaLeituraPdf(l) : ''}</span>
                  <span className="text-mudo">{l.criadoEm ? dataBR(l.criadoEm) : ''}</span>
                  <Selo erro={l.estado === 'erro'} forte={l.estado === 'pronto'}>
                    {textoDoEstadoPdf(l.estado)}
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
  const [leitura, setLeitura] = React.useState<LeituraPdf | null>(null);
  const [erro, setErro] = React.useState<string | null>(null);
  const [semSinal, setSemSinal] = React.useState(false);
  const [rodada, setRodada] = React.useState(0);

  // Pergunta a cada 3 s até a leitura terminar. Ao sair da tela (ou trocar de leitura) o relógio para.
  React.useEffect(() => {
    let vivo = true;
    let relogio: ReturnType<typeof setTimeout> | undefined;
    let tinha = false;
    const perguntar = async () => {
      try {
        const r = await lerLeituraPdf(id);
        if (!vivo) return;
        const l: LeituraPdf | undefined = r?.leitura;
        if (!l) throw new Error('Resposta sem leitura.');
        tinha = true;
        setLeitura(l);
        setErro(null);
        setSemSinal(false);
        if (!leituraPdfTerminou(l.estado)) relogio = setTimeout(perguntar, INTERVALO);
      } catch (e: any) {
        if (!vivo) return;
        if (e?.status === 404) return setErro('Esta leitura não existe mais ou é de outra conta.');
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

  const topo = (
    <Cabecalho
      migalha={[{ texto: 'Motores', href: '#/motores' }, { texto: 'Cadastro por PDF', href: '#/cadastro-pdf' }, { texto: 'Leitura' }]}
      titulo={leitura ? titulo(leitura) : 'Leitura do PDF'}
      texto={leitura ? resumoDaLeituraPdf(leitura) : undefined}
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

  return (
    <>
      {topo}
      <div className="mb-4 grid gap-3">
        {semSinal ? <Aviso tipo="alerta">Sem resposta do servidor agora. Tentando de novo a cada poucos segundos.</Aviso> : null}
        {pronto && l.passou ? <Aviso tipo="alerta">Este PDF tem mais de 100 motores: cadastramos os 100 primeiros. Para o resto, mande o PDF dividido em partes.</Aviso> : null}
        {pronto && l.totais.semVaga ? <Aviso tipo="alerta">O plano desta conta chegou ao limite de motores: os que ficaram sem vaga não foram cadastrados.</Aviso> : null}
      </div>

      {!pronto && !falhou ? (
        <Bloco titulo="Lendo o PDF" sub="Costuma levar de alguns segundos a poucos minutos. Esta tela se atualiza sozinha; pode sair e voltar depois.">
          <p className="m-0 flex items-center gap-2 text-sm text-texto2" aria-live="polite">
            <Giro /> {l.etapa || textoDoEstadoPdf(l.estado)}
          </p>
        </Bloco>
      ) : null}

      {falhou ? (
        <Bloco titulo="A leitura não deu certo">
          <div className="grid gap-3">
            <Aviso tipo="erro">{l.erro?.mensagem || 'Não deu para ler este PDF.'}</Aviso>
            <div>
              <Botao tipo="primario" icone={<Upload />} href="#/cadastro-pdf">
                Mandar outro PDF
              </Botao>
            </div>
          </div>
        </Bloco>
      ) : null}

      {pronto ? (
        <Bloco titulo={l.totais.cadastrados ? 'Motores cadastrados' : 'Nenhum motor novo'} sub="Abra cada motor para conferir os dados antes de rebobinar.">
          {l.motores.length ? (
            <ul className="m-0 grid list-none gap-0 divide-y divide-borda p-0">
              {l.motores.map((m, i) => (
                <LinhaDoMotor key={`${m.rotulo}-${i}`} motor={m} />
              ))}
            </ul>
          ) : (
            <p className="m-0 text-sm text-texto2">Nenhum motor neste PDF.</p>
          )}
          {l.duvidas?.length ? (
            <div className="mt-4">
              <Aviso tipo="alerta">
                <p className="m-0 font-medium">Confira com atenção:</p>
                <ul className="mb-0 mt-1 pl-5">
                  {l.duvidas.map((d, i) => (
                    <li key={i}>{d}</li>
                  ))}
                </ul>
              </Aviso>
            </div>
          ) : null}
          <div className="mt-4 flex flex-wrap gap-2">
            <Botao icone={<Upload />} href="#/cadastro-pdf">
              Mandar outro PDF
            </Botao>
            <Botao href="#/motores">Ver a lista de motores</Botao>
          </div>
        </Bloco>
      ) : null}
    </>
  );
}

function LinhaDoMotor({ motor: m }: { motor: MotorDaLeituraPdf }) {
  const icone =
    m.situacao === 'cadastrado' ? (
      <Check className="size-4 text-texto" aria-hidden />
    ) : m.situacao === 'ja-tinha' ? (
      <Minus className="size-4 text-mudo" aria-hidden />
    ) : (
      <CircleX className="size-4 text-erro" aria-hidden />
    );
  const conteudo = (
    <>
      <span className="shrink-0">{icone}</span>
      <span className="min-w-0 flex-1 truncate font-medium text-texto">{m.rotulo}</span>
      <Selo erro={m.situacao === 'sem-vaga'} forte={m.situacao === 'cadastrado'}>
        {textoDaSituacao(m.situacao)}
      </Selo>
      {m.motorId ? <ArrowRight className="size-4 shrink-0 text-mudo" aria-hidden /> : null}
    </>
  );
  return (
    <li>
      {m.motorId ? (
        <a href={`#/motor/${encodeURIComponent(m.motorId)}`} className="flex items-center gap-3 py-2.5 text-sm no-underline hover:bg-superficie2">
          {conteudo}
        </a>
      ) : (
        <div className="flex items-center gap-3 py-2.5 text-sm">{conteudo}</div>
      )}
    </li>
  );
}
