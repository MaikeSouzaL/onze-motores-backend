/**
 * Cadastro e edição de motor pelo painel (as mesmas etapas do app numa página só: placa, núcleo, enrolamento,
 * ligação, observações e fotos), com a prévia dos desenhos ao lado. O motor novo fica na conta do admin.
 * Ao editar, só o que mudou vai para o servidor. Motor do app antigo (sem `bobinagem`): o enrolamento está só em
 * texto e o painel mostra sem mexer.
 */
import * as React from 'react';
import { Check, Clapperboard, Copy, FileText, ImagePlus, Plus, Sparkles, Trash2, X } from 'lucide-react';
import { criarMotor, atualizarMotor, excluirMotor, enviarArquivo, lerAnotacao, lerMotor } from '@/lib/api';
import { dataBR, fotoReduzida, mensagemDeErro, plural } from '@/lib/util';
import { listaDeDuvidas } from '@/lib/leituraVideo';
import {
  CAMADAS,
  NOME_PARTIDA,
  POLOS,
  PONTAS,
  RAMOS,
  MAX_FOTOS_MOTOR,
  MAX_ETIQUETAS,
  MAX_LETRAS_ETIQUETA,
  apenasNumero,
  formVazio,
  formDeMotor,
  formParaDuplicar,
  limparEtiquetas,
  linkDoYoutube,
  mudancasDoMotor,
  partidasDoForm,
  payloadDeForm,
  polosDaRotacao,
  conferirPolos,
  modoDosGrupos,
  CABOS_DOS_GRUPOS,
  type LigacaoGrupos,
  validar,
  type Fio,
  type FormMotor,
  type LinhaPasso,
} from '@/lib/motorForm';
import { cn } from '@/lib/cn';
import { geometria, trocarMetal, type PartidaTri, type TipoLigacaoEspecial } from '@/rebobinagem';
import { useMudancasNaoSalvas, useRoteador } from '@/roteador';
import { usePainel } from '@/contexto';
import { Botao } from '@/components/ui/botao';
import { Bloco } from '@/components/ui/cartao';
import { Campo, RotuloGrupo } from '@/components/ui/campo';
import { Aviso, Dados, Esqueleto, FalhaAoCarregar, Giro } from '@/components/ui/diversos';
import { Filtros, Segmentado } from '@/components/ui/segmentado';
import { LinhaInterruptor } from '@/components/ui/interruptor';
import { BarraSalvar, Cabecalho } from '@/components/pagina';
import { Foto, verFoto } from '@/components/foto';
import { avisar, confirmar } from '@/components/dialogos';
import { DesenhosDoMotorSalvo, PreviaDesenhos } from '@/desenho/PreviaDesenhos';
import { nomeDoMotor } from './Motores';

/* eslint-disable @typescript-eslint/no-explicit-any */

const LADO_MAXIMO = 1600;
const MAX_IMAGEM = 6 * 1024 * 1024;
const MAX_PDF = 15 * 1024 * 1024;

/** Abre o seletor de arquivo do navegador e devolve o arquivo escolhido (ou null). */
function escolherArquivo(aceita: string): Promise<File | null> {
  return new Promise((resolver) => {
    const entrada = document.createElement('input');
    entrada.type = 'file';
    entrada.accept = aceita;
    entrada.style.display = 'none';
    entrada.addEventListener('change', () => {
      resolver(entrada.files?.[0] ?? null);
      entrada.remove();
    });
    entrada.addEventListener('cancel', () => {
      resolver(null);
      entrada.remove();
    });
    document.body.append(entrada);
    entrada.click();
  });
}

/** Foto reduzida para até 1600 px no lado maior, em JPEG (como o app faz antes de enviar). */
async function fotoEmBase64(arquivo: File): Promise<string> {
  if (!/^image\/(jpeg|png|webp|heic|heif)$/i.test(arquivo.type)) throw new Error('Escolha uma foto em JPG ou PNG.');
  const url = URL.createObjectURL(arquivo);
  try {
    const img = await new Promise<HTMLImageElement>((ok, falha) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => falha(new Error('Não foi possível abrir esta foto. Tente uma foto em JPG ou PNG.'));
      i.src = url;
    });
    const escala = Math.min(1, LADO_MAXIMO / Math.max(img.naturalWidth, img.naturalHeight));
    const tela = document.createElement('canvas');
    tela.width = Math.max(1, Math.round(img.naturalWidth * escala));
    tela.height = Math.max(1, Math.round(img.naturalHeight * escala));
    const c = tela.getContext('2d');
    if (!c) throw new Error('Não foi possível abrir esta foto. Tente uma foto em JPG ou PNG.');
    c.fillStyle = '#fff';
    c.fillRect(0, 0, tela.width, tela.height);
    c.drawImage(img, 0, 0, tela.width, tela.height);
    const base64 = tela.toDataURL('image/jpeg', 0.85).split(',')[1] ?? '';
    if (base64.length * 0.75 > MAX_IMAGEM) throw new Error('A foto passou de 6 MB mesmo reduzida. Escolha outra.');
    return base64;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function arquivoEmBase64(arquivo: File): Promise<string> {
  return new Promise((ok, falha) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(',')[1] ?? '');
    r.onerror = () => falha(new Error('Não foi possível ler o arquivo.'));
    r.readAsDataURL(arquivo);
  });
}

const nomeDoArquivo = (arquivo: File, padrao: string) => (arquivo.name || padrao).replace(/[\\/]/g, '-').slice(0, 120);

/* ---------- cadastro pela foto da anotação (IA, pedido do dono em 06/12/2026) ---------- */

/** Erro da leitura com o motivo de verdade (o admin precisa saber se falta ligar a IA ou pôr créditos). */
function mensagemDaLeitura(e: any): string {
  if (e?.semRede) return mensagemDeErro(e);
  const msg = typeof e?.message === 'string' ? e.message : '';
  switch (e?.codigo) {
    case 'IA_DESLIGADA':
      return /saldo|crédito/i.test(msg)
        ? `${msg} Coloque créditos na conta do opencode.ai e tente de novo.`
        : /chave/i.test(msg)
          ? `${msg} Grave a chave de novo no servidor (bash scripts/ligar-gemini.sh ou ligar-opencode.sh).`
          : 'A IA ainda não foi ligada no servidor. Para ligar, rode no servidor bash scripts/ligar-gemini.sh (grátis) ou ligar-opencode.sh.';
    case 'IA_FALHOU':
    case 'FOTO_SEM_MOTOR':
    case 'FOTO_NAO_ENTENDIDA':
    case 'ARQUIVO_GRANDE':
      return msg || 'Não foi possível ler a foto agora. Tente de novo.';
    default:
      return mensagemDeErro(e, 'Não foi possível ler a foto agora. Tente de novo.');
  }
}

/** Linha de campos lado a lado que vira coluna no celular. */
function Linha({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn('grid grid-cols-[repeat(auto-fit,minmax(140px,1fr))] gap-4', className)}>{children}</div>;
}

function CampoGrupo({ rotulo, children, extra }: { rotulo: string; children: React.ReactNode; extra?: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <RotuloGrupo extra={extra}>{rotulo}</RotuloGrupo>
      {children}
    </div>
  );
}

const Divisor = () => <hr className="m-0 border-0 border-t border-borda" />;

type SetF = (parcial: Partial<FormMotor> | ((f: FormMotor) => Partial<FormMotor>)) => void;

/**
 * Lista de bobinas: "Passo 1", "Passo 2"... (o número depois do "1:" da anotação) e as espiras de cada uma.
 * `espirasPadrao`: o que vale numa linha de espiras vazia (no trifásico, as da primeira bobina).
 */
function LinhasDePasso<T extends LinhaPasso | string>({
  itens,
  comEspiras,
  erros,
  prefixo,
  aoMudar,
  espirasPadrao,
}: {
  itens: T[];
  comEspiras: boolean;
  erros: Record<string, string>;
  prefixo: 'principal' | 'aux' | 'tri';
  aoMudar: (v: T[]) => void;
  espirasPadrao?: string;
}) {
  const valorX = (p: T) => (typeof p === 'string' ? p : p.x);
  return (
    <div className="grid gap-3">
      {itens.map((p, i) => (
        <div key={i} className="flex items-start gap-3">
          <Campo
            rotulo={`Passo ${i + 1}`}
            placeholder={i === 0 ? 'Ex.: 8 (de 1:8)' : undefined}
            id={`${prefixo}-x-${i}`}
            valor={valorX(p)}
            modo="numeric"
            max={4}
            erro={erros[`${prefixo === 'aux' ? 'aux' : 'passo'}${i}`]}
            filtro={(v) => apenasNumero(v)}
            aoDigitar={(x) => aoMudar(itens.map((q, j) => (j === i ? (typeof q === 'string' ? x : { ...(q as LinhaPasso), x }) : q)) as T[])}
            className="flex-1"
          />
          {comEspiras ? (
            <Campo
              rotulo={`Espiras ${i + 1}`}
              placeholder={i > 0 && espirasPadrao ? `${espirasPadrao} (igual à 1ª)` : undefined}
              id={`${prefixo}-e-${i}`}
              valor={(p as LinhaPasso).e}
              modo="numeric"
              max={5}
              filtro={(v) => apenasNumero(v)}
              aoDigitar={(e) => aoMudar(itens.map((q, j) => (j === i ? { ...(q as LinhaPasso), e } : q)) as T[])}
              className="flex-1"
            />
          ) : null}
          {itens.length > 1 ? (
            <Botao
              tipo="texto"
              tamanho="icone"
              icone={<Trash2 />}
              aria-label={`Tirar a bobina ${i + 1}`}
              title="Tirar esta bobina"
              className="mt-[26px] shrink-0"
              onClick={() => aoMudar(itens.filter((_, j) => j !== i))}
            />
          ) : null}
        </div>
      ))}
      {itens.length < 12 ? (
        <div>
          <Botao tipo="texto" tamanho="pequeno" icone={<Plus />} onClick={() => aoMudar([...itens, (comEspiras ? { x: '', e: '' } : '') as T])}>
            Adicionar bobina
          </Botao>
        </div>
      ) : null}
    </div>
  );
}

function CamposDeFio({ fio, prefixo, aoMudar }: { fio: Fio; prefixo: string; aoMudar: (f: Fio) => void }) {
  return (
    <Linha>
      <Campo
        rotulo="Fios em paralelo"
        id={`${prefixo}-k`}
        valor={fio.k}
        modo="numeric"
        max={2}
        ajuda="Fios juntos na mão: 1, 2, 3, 4, 5 ou mais."
        filtro={(v) => apenasNumero(v)}
        aoDigitar={(k) => aoMudar({ ...fio, k })}
      />
      <Campo
        rotulo="Bitola"
        id={`${prefixo}-awg`}
        valor={fio.awg}
        unidade="AWG"
        modo="numeric"
        max={2}
        filtro={(v) => apenasNumero(v)}
        ajuda={!fio.awg && fio.mm ? `Guardado em ${String(fio.mm).replace('.', ',')} mm. Digite a bitola para trocar.` : undefined}
        aoDigitar={(awg) => aoMudar({ ...fio, awg, mm: awg ? undefined : fio.mm })}
      />
    </Linha>
  );
}

/** O fio do motor é de alumínio: mostra o de cobre que o substitui com as mesmas espiras (igual ao app). */
function ChaveAluminio({ f, setF }: { f: FormMotor; setF: SetF }) {
  const fio = f.fase === 'mono' ? f.fioPrincipal : f.fioTri;
  const awg = Math.round(Number(String(fio.awg).replace(',', '.')) || 0);
  const k = Math.max(1, Math.round(Number(String(fio.k).replace(',', '.')) || 1));
  const o = f.aluminio && awg > 0 ? trocarMetal(awg, k, 'aluminio', 'cobre')?.opcoes[0] : undefined;
  const texto = !f.aluminio
    ? 'Ligue quando o motor estiver enrolado em alumínio.'
    : o
      ? `Para refazer em cobre com as mesmas espiras: ${o.fios} × ${o.awg} AWG.`
      : 'Preencha a bitola para ver o fio de cobre que o substitui.';
  return (
    <div className="-mx-5 border-y border-borda">
      <LinhaInterruptor id="aluminio" titulo="Fio de alumínio" texto={texto} ligado={f.aluminio} aoMudar={(aluminio) => setF({ aluminio })} />
    </div>
  );
}

/* ---------- cartões ---------- */

function CartaoPlaca({ f, e, setF, travado }: { f: FormMotor; e: Record<string, string>; setF: SetF; travado: boolean }) {
  return (
    <Bloco titulo="Placa" sub="O que está escrito na placa do motor.">
      <div className="grid gap-4">
        <div className="flex flex-wrap gap-x-6 gap-y-4">
          <CampoGrupo rotulo="Fase">
            <Segmentado<'tri' | 'mono'>
              rotulo="Fase"
              opcoes={[
                { valor: 'tri', texto: 'Trifásico', desabilitado: travado },
                { valor: 'mono', texto: 'Monofásico', desabilitado: travado },
              ]}
              valor={f.fase}
              aoMudar={(fase) => setF({ fase })}
            />
          </CampoGrupo>
          <CampoGrupo rotulo="Frequência">
            <Segmentado
              rotulo="Frequência"
              opcoes={[
                { valor: '60', texto: '60 Hz' },
                { valor: '50', texto: '50 Hz' },
              ]}
              valor={f.frequencia}
              aoMudar={(frequencia) => setF({ frequencia })}
            />
          </CampoGrupo>
        </div>
        <Linha>
          <Campo rotulo="Marca" id="marca" valor={f.marca} placeholder="Ex.: WEG" max={200} erro={e.marca} aoDigitar={(marca) => setF({ marca })} />
          <Campo rotulo="Modelo" id="modelo" valor={f.modelo} placeholder="Ex.: 80 ou 90L" max={200} aoDigitar={(modelo) => setF({ modelo })} />
        </Linha>
        <Linha>
          <Campo
            rotulo="Potência"
            id="potencia"
            valor={f.potencia}
            unidade="cv"
            max={20}
            erro={e.potencia}
            ajuda="Use 1,5 ou 1/3."
            filtro={(v) => v.replace(/[^0-9,./]/g, '')}
            aoDigitar={(potencia) => setF({ potencia })}
          />
          <Campo
            rotulo="Rotação"
            id="rotacao"
            valor={f.rotacao}
            unidade="rpm"
            placeholder="1750"
            max={20}
            ajuda="Em motor de duas velocidades, separe com barra."
            filtro={(v) => v.replace(/[^0-9/]/g, '')}
            aoDigitar={(rotacao) => setF({ rotacao })}
          />
        </Linha>
        <Linha>
          <Campo
            rotulo="Tensão"
            id="voltagem"
            valor={f.voltagem}
            unidade="V"
            placeholder="220/380"
            max={60}
            ajuda="Em motor de duas tensões, separe com barra."
            filtro={(v) => v.replace(/[^0-9/ eV.,-]/g, '')}
            aoDigitar={(voltagem) => setF({ voltagem })}
          />
          <Campo
            rotulo="Corrente"
            id="amperagem"
            valor={f.amperagem}
            unidade="A"
            max={60}
            ajuda="Em motor de duas tensões, separe com barra."
            filtro={(v) => v.replace(/[^0-9,./ -]/g, '')}
            aoDigitar={(amperagem) => setF({ amperagem })}
          />
        </Linha>
      </div>
    </Bloco>
  );
}

function CartaoNucleo({ f, e, setF }: { f: FormMotor; e: Record<string, string>; setF: SetF }) {
  const sugerido = f.rotacao && !f.polos ? polosDaRotacao(f.rotacao, f.frequencia) : 0;
  // Polos marcados que não batem com a rotação da placa (3535 rpm com 6 polos): o desenho sairia com outros grupos.
  const contra = conferirPolos(f.polos, f.rotacao, f.frequencia, f.especial);
  const polos = POLOS.map(String);
  if (f.polos && !polos.includes(f.polos)) polos.push(f.polos);
  const decimal = (k: 'diametro' | 'pacote' | 'sb' | 'st' | 'sh', rotulo: string) => (
    <Campo rotulo={rotulo} id={k} valor={f[k]} unidade="mm" modo="decimal" max={8} filtro={(v) => apenasNumero(v, true)} aoDigitar={(x) => setF({ [k]: x } as Partial<FormMotor>)} />
  );
  return (
    <Bloco titulo="Núcleo" sub="Polos, ranhuras e medidas do estator.">
      <div className="grid gap-4">
        <div className={cn('flex min-w-0 flex-col gap-1.5', e.polos && 'com-erro')}>
          <RotuloGrupo
            extra={
              sugerido ? (
                <Botao tipo="texto" tamanho="pequeno" onClick={() => setF({ polos: String(sugerido) })}>
                  Pela rotação: {sugerido} polos
                </Botao>
              ) : null
            }
          >
            Polos
          </RotuloGrupo>
          <Filtros rotulo="Polos" opcoes={polos.map((p) => ({ valor: p, texto: p }))} valor={f.polos} aoMudar={(p) => setF({ polos: f.polos === p ? '' : p })} />
          {e.polos ? (
            <p className="m-0 text-[13px] leading-5 text-erro" role="alert">
              {e.polos}
            </p>
          ) : null}
          {contra ? (
            <Aviso tipo="alerta">
              {contra.texto}{' '}
              <Botao tipo="texto" tamanho="pequeno" onClick={() => setF({ polos: String(contra.certos) })}>
                Usar {contra.certos} polos
              </Botao>
            </Aviso>
          ) : null}
        </div>
        <Linha>
          <Campo
            rotulo="Ranhuras (canal)"
            id="ranhuras"
            valor={f.ranhuras}
            modo="numeric"
            max={3}
            erro={e.ranhuras}
            ajuda="Conte as ranhuras do estator."
            filtro={(v) => apenasNumero(v)}
            aoDigitar={(ranhuras) => setF({ ranhuras })}
          />
          {decimal('diametro', 'Diâmetro interno')}
          {decimal('pacote', 'Comprimento do pacote')}
        </Linha>
        <RotuloGrupo>Ranhura</RotuloGrupo>
        <div className="grid grid-cols-3 gap-3">
          {decimal('sb', 'Fundo')}
          {decimal('st', 'Boca')}
          {decimal('sh', 'Altura')}
        </div>
      </div>
    </Bloco>
  );
}

function CartaoEnrolamento({ f, e, setF }: { f: FormMotor; e: Record<string, string>; setF: SetF }) {
  if (f.fase === 'mono') {
    return (
      <Bloco titulo="Enrolamento" sub="Passos e espiras de cada bobina, do principal e do auxiliar.">
        <div className="grid gap-4">
          <RotuloGrupo>Enrolamento principal (trabalho)</RotuloGrupo>
          <LinhasDePasso itens={f.principal} comEspiras erros={e} prefixo="principal" aoMudar={(principal) => setF({ principal })} />
          <RotuloGrupo>Fio do principal</RotuloGrupo>
          <CamposDeFio fio={f.fioPrincipal} prefixo="fio-principal" aoMudar={(fioPrincipal) => setF({ fioPrincipal })} />
          <ChaveAluminio f={f} setF={setF} />
          {f.especial !== 'ps' ? (
            <>
              <Divisor />
              <RotuloGrupo>Enrolamento auxiliar (partida)</RotuloGrupo>
              <LinhasDePasso itens={f.aux} comEspiras erros={e} prefixo="aux" aoMudar={(aux) => setF({ aux })} />
              <RotuloGrupo>Fio do auxiliar</RotuloGrupo>
              <CamposDeFio fio={f.fioAux} prefixo="fio-aux" aoMudar={(fioAux) => setF({ fioAux })} />
            </>
          ) : null}
        </div>
      </Bloco>
    );
  }
  return (
    <Bloco titulo="Enrolamento" sub="Tipo, passos das bobinas, espiras e fio.">
      <div className="grid gap-4">
        <CampoGrupo rotulo="Tipo de enrolamento">
          <Filtros rotulo="Tipo de enrolamento" opcoes={CAMADAS} valor={f.camada} aoMudar={(camada) => setF({ camada })} />
        </CampoGrupo>
        <RotuloGrupo>Passos e espiras de cada bobina</RotuloGrupo>
        <LinhasDePasso
          itens={f.passosTri.map((x, i) => ({ x, e: f.espirasTriLista?.[i] ?? (i === 0 ? f.espirasTri : '') }))}
          comEspiras
          espirasPadrao={f.espirasTri}
          erros={e}
          prefixo="tri"
          aoMudar={(l) => setF({ passosTri: l.map((p) => p.x), espirasTriLista: l.map((p) => p.e), espirasTri: l[0]?.e ?? '' })}
        />
        <p className="text-[13px] leading-5 text-mudo">Bobinas com as mesmas espiras: preencha só as espiras da primeira.</p>
        <RotuloGrupo>Fio</RotuloGrupo>
        <CamposDeFio fio={f.fioTri} prefixo="fio-tri" aoMudar={(fioTri) => setF({ fioTri })} />
        <ChaveAluminio f={f} setF={setF} />
      </div>
    </Bloco>
  );
}

function CartaoLigacao({ f, setF }: { f: FormMotor; setF: SetF }) {
  if (f.fase === 'mono') {
    const precisaCap = f.partida === 'cp' || f.partida === 'psc' || f.partida === 'c2';
    return (
      <Bloco titulo="Partida e cabos" sub="Como o monofásico parte e como saem os cabos.">
        <div className="grid gap-4">
          <RotuloGrupo>Tipo de partida</RotuloGrupo>
          <div role="radiogroup" aria-label="Tipo de partida" className="grid gap-2 sm:grid-cols-2">
            {Object.entries(NOME_PARTIDA).map(([v, p]) => {
              const ativo = f.partida === v;
              return (
                <button
                  key={v}
                  type="button"
                  role="radio"
                  aria-checked={ativo}
                  onClick={() => setF({ partida: v })}
                  className={cn(
                    'flex cursor-pointer flex-col gap-0.5 rounded-lg border px-3.5 py-2.5 text-left transition-colors',
                    ativo ? 'border-texto bg-superficie2' : 'border-borda bg-superficie hover:border-borda-forte',
                  )}
                >
                  <span className="flex items-center justify-between gap-2 text-sm font-medium text-texto">
                    {p.titulo}
                    {ativo ? <Check className="size-4 shrink-0" aria-hidden /> : null}
                  </span>
                  <span className="text-[13px] leading-5 text-mudo">{p.texto}</span>
                </button>
              );
            })}
          </div>
          {precisaCap ? (
            <Linha>
              <Campo rotulo="Capacitor" id="capacitor" valor={f.capacitor} placeholder="Ex.: 40 µF 250 V" max={60} aoDigitar={(capacitor) => setF({ capacitor })} />
            </Linha>
          ) : null}
          <div className="flex flex-wrap gap-x-6 gap-y-4">
            <CampoGrupo rotulo="Rede">
              <Segmentado
                rotulo="Rede"
                opcoes={[
                  { valor: 'fn', texto: 'Fase e neutro' },
                  { valor: 'ff', texto: 'Duas fases' },
                ]}
                valor={f.rede}
                aoMudar={(rede) => setF({ rede })}
              />
            </CampoGrupo>
            <CampoGrupo rotulo="Cabos de saída">
              <Segmentado
                rotulo="Cabos de saída"
                opcoes={[
                  { valor: '6', texto: '6 cabos' },
                  { valor: '4', texto: '4 cabos' },
                  { valor: '2', texto: '2 cabos' },
                ]}
                valor={['6', '4', '2'].includes(f.saida) ? f.saida : '6'}
                aoMudar={(saida) => setF({ saida })}
              />
            </CampoGrupo>
          </div>
          <div className="-mx-5 border-y border-borda">
            <LinhaInterruptor id="bivolt" titulo="Motor bivolt" texto="Duas metades do principal que ligam em série ou em paralelo." ligado={f.bivolt} aoMudar={(bivolt) => setF({ bivolt })} />
            <LinhaInterruptor
              id="polo-sombreado"
              titulo={geometria.NOME_ESPECIAL.ps.titulo}
              texto="Sem bobina auxiliar nem capacitor: uma espira de cobre em curto em cada polo. Ventiladores pequenos, exaustores, bombas de lavadora."
              ligado={f.especial === 'ps'}
              aoMudar={(v) => setF({ especial: v ? 'ps' : '' })}
            />
          </div>
          {f.bivolt ? <CampoDistribuicao f={f} setF={setF} rotulo="Grupos de cada metade" /> : null}
          <Campo
            rotulo="Anotação da ligação"
            id="ligacaoMono"
            valor={f.ligacaoMono}
            placeholder="Ex.: série em 220 V"
            max={120}
            ajuda="Opcional. Aparece em “Ligação” na ficha e no PDF."
            aoDigitar={(ligacaoMono) => setF({ ligacaoMono })}
          />
        </div>
      </Bloco>
    );
  }
  return (
    <Bloco titulo="Ligação" sub="Triângulo ou estrela, grupos em série ou em paralelo, partida e tipo de motor.">
      <div className="flex flex-wrap gap-x-6 gap-y-4">
        <CampoGrupo rotulo="Ligação">
          <Segmentado<'D' | 'Y'>
            rotulo="Ligação"
            opcoes={[
              { valor: 'D', texto: 'Triângulo' },
              { valor: 'Y', texto: 'Estrela' },
            ]}
            valor={f.ligacao}
            aoMudar={(ligacao) => setF({ ligacao })}
          />
        </CampoGrupo>
        <CampoLigacaoGrupos f={f} setF={setF} />
        {f.ramos !== '1' || f.pontas === '9' || f.pontas === '12' ? <CampoDistribuicao f={f} setF={setF} rotulo="Grupos de cada ramo" /> : null}
        <CampoTipoTri f={f} setF={setF} />
      </div>
    </Bloco>
  );
}

/** Trifásico: partida (só as que fecham com os cabos) e tipo de motor (duas velocidades, Steinmetz). Igual ao app. */
/**
 * Ligação dos grupos (igual ao app, pedido do dono em 10/12/2026): série são 6 cabos e paralelo são 12.
 * "Outro" abre as escolhas de antes (3, 6, 9 ou 12 pontas e 1 a 4 ramos), para nenhum motor ficar de fora.
 */
function CampoLigacaoGrupos({ f, setF }: { f: FormMotor; setF: SetF }) {
  const atual = modoDosGrupos(f.pontas, f.ramos);
  const [outroAberto, setOutroAberto] = React.useState(atual === 'outro');
  const modo = outroAberto || atual === 'outro' ? 'outro' : atual;
  return (
    <>
      <CampoGrupo rotulo="Ligação dos grupos">
        <Segmentado<LigacaoGrupos>
          rotulo="Ligação dos grupos"
          opcoes={[
            { valor: 'serie', texto: 'Série' },
            { valor: 'paralelo', texto: 'Paralelo' },
            { valor: 'outro', texto: 'Outro' },
          ]}
          valor={modo}
          aoMudar={(m) => {
            if (m === 'outro') return setOutroAberto(true);
            setOutroAberto(false);
            setF(CABOS_DOS_GRUPOS[m]);
          }}
        />
        <p className="m-0 text-[13px] leading-5 text-mudo">
          {modo === 'serie' ? 'Grupos em série: 6 cabos na caixa.' : modo === 'paralelo' ? 'Grupos em paralelo: 12 cabos na caixa.' : 'Escolha os cabos na caixa e quantos ramos em paralelo.'}
        </p>
      </CampoGrupo>
      {modo === 'outro' ? (
        <>
          <CampoGrupo rotulo="Pontas na caixa">
            <Segmentado rotulo="Pontas na caixa" opcoes={PONTAS.map((p) => ({ valor: p, texto: p }))} valor={f.pontas} aoMudar={(pontas) => setF({ pontas })} />
          </CampoGrupo>
          <CampoGrupo rotulo="Ramos em paralelo">
            <Segmentado rotulo="Ramos em paralelo" opcoes={RAMOS.map((p) => ({ valor: p, texto: p }))} valor={f.ramos} aoMudar={(ramos) => setF({ ramos })} />
          </CampoGrupo>
        </>
      ) : null}
    </>
  );
}

function CampoTipoTri({ f, setF }: { f: FormMotor; setF: SetF }) {
  const partidas = partidasDoForm(f) as PartidaTri[];
  const partida = partidas.includes(f.partidaTri as PartidaTri) ? (f.partidaTri as PartidaTri) : 'dir';
  const especial = (['dc', 'dv', '2e', 'st'].includes(f.especial) ? f.especial : '') as TipoLigacaoEspecial | '';
  return (
    <div className="grid w-full gap-4">
      <CampoGrupo rotulo="Partida">
        <Filtros rotulo="Partida" opcoes={partidas.map((p) => ({ valor: p, texto: geometria.NOME_PARTIDA_TRI[p].curto }))} valor={partida} aoMudar={(partidaTri) => setF({ partidaTri })} />
        {partida !== 'dir' ? <p className="m-0 text-[13px] leading-5 text-mudo">{geometria.NOME_PARTIDA_TRI[partida].texto}</p> : null}
      </CampoGrupo>
      <CampoGrupo rotulo="Tipo de motor">
        <Filtros
          rotulo="Tipo de motor"
          opcoes={[{ valor: '', texto: 'Uma velocidade' }, ...geometria.ESPECIAIS_TRI.map((x) => ({ valor: x, texto: geometria.NOME_ESPECIAL[x].curto }))]}
          valor={especial}
          aoMudar={(v) => setF({ especial: v })}
        />
        {especial ? (
          <p className="m-0 text-[13px] leading-5 text-mudo">
            {geometria.NOME_ESPECIAL[especial].texto}
            {especial === 'dc' || especial === 'dv' ? ' O desenho mostra as bobinas e a ligação de cada velocidade. Nos passos, vale a baixa rotação.' : ''}
          </p>
        ) : null}
      </CampoGrupo>
      {especial === '2e' ? (
        <Linha>
          <Campo
            rotulo="Polos da outra velocidade"
            id="polos2"
            valor={f.polos2}
            modo="numeric"
            max={2}
            placeholder="Ex.: 8"
            ajuda="Os passos e espiras deste cadastro são de um enrolamento; o outro tem os seus polos."
            filtro={(v) => apenasNumero(v)}
            aoDigitar={(polos2) => setF({ polos2 })}
          />
        </Linha>
      ) : null}
    </div>
  );
}

/** Grupos vizinhos (1 e 2 num ramo, 3 e 4 no outro) ou opostos, de frente um para o outro (1 e 3, 2 e 4). Igual ao app. */
function CampoDistribuicao({ f, setF, rotulo }: { f: FormMotor; setF: SetF; rotulo: string }) {
  return (
    <CampoGrupo rotulo={rotulo}>
      <Segmentado<'vizinhos' | 'opostos'>
        rotulo={rotulo}
        opcoes={[
          { valor: 'vizinhos', texto: 'Vizinhos' },
          { valor: 'opostos', texto: 'Opostos (de frente)' },
        ]}
        valor={f.distribuicao}
        aoMudar={(distribuicao) => setF({ distribuicao })}
      />
    </CampoGrupo>
  );
}

/** Motor do app antigo: o enrolamento guardado em texto, só para ler. */
function CartaoEnrolamentoAntigo({ m }: { m: any }) {
  const aux = m.auxiliar && typeof m.auxiliar === 'object' ? m.auxiliar : {};
  const v = (x: unknown) => (x === null || x === undefined || x === '' ? '—' : String(x));
  return (
    <Bloco titulo="Núcleo e enrolamento" sub="Como o app antigo guardou (só leitura aqui).">
      <Dados
        linhas={[
          ['Fase', v(m.fase)],
          ['Ranhuras (canal)', v(m.canal)],
          ['Diâmetro interno', v(m.diametro)],
          ['Comprimento do pacote', v(m.pacote)],
          ['Área', v(m.area)],
          ['Grupos por fase', v(m.gruposPorFase)],
          ['Bobinas por grupo', v(m.bobinasPorGrupo)],
          ['Condutores por ranhura', v(m.condutorPorRanhura)],
          ['Passo', v(m.passe)],
          ['Espiras', v(m.espiras)],
          ['Fio', v(m.bitolaFio)],
          ['Ligação', v(m.ligacao)],
          m.possuiAuxiliar ? ['Auxiliar: passo', v(aux.passe)] : null,
          m.possuiAuxiliar ? ['Auxiliar: espiras', v(aux.espiras)] : null,
          m.possuiAuxiliar ? ['Auxiliar: fio', v(aux.fio)] : null,
          m.possuiAuxiliar ? ['Capacitor', v(aux.capacitor)] : null,
        ]}
      />
    </Bloco>
  );
}

function CartaoObservacoes({ f, e, setF }: { f: FormMotor; e: Record<string, string>; setF: SetF }) {
  const video = linkDoYoutube(f.video);
  const incluir = () => setF((a) => ({ etiquetas: limparEtiquetas([...a.etiquetas, ...a.etiquetaNova.split(',')]), etiquetaNova: '' }));
  const cheio = f.etiquetas.length >= MAX_ETIQUETAS;
  return (
    <Bloco titulo="Observações, vídeo e etiquetas">
      <div className="grid gap-4">
        <Campo
          rotulo="Observações"
          id="observacoes"
          valor={f.observacoes}
          linhas={4}
          max={5000}
          placeholder="Ex.: motor de bomba, enrolamento original"
          ortografia
          aoDigitar={(observacoes) => setF({ observacoes })}
        />
        <Campo
          rotulo="Vídeo no YouTube"
          id="video"
          valor={f.video}
          max={500}
          placeholder="https://youtu.be/…"
          erro={e.video}
          ajuda={
            video ? (
              <a href={video} target="_blank" rel="noopener noreferrer" className="text-acento underline-offset-2 hover:underline">
                Abrir o vídeo no YouTube
              </a>
            ) : (
              'Cole o link do vídeo deste motor. No app aparece o botão “Assistir ao vídeo”.'
            )
          }
          aoDigitar={(v) => setF({ video: v })}
        />
        <div className="flex min-w-0 flex-col gap-1.5">
          <label htmlFor="etiqueta-nova" className="text-[13px] font-medium text-texto2">
            Etiquetas
          </label>
          {f.etiquetas.length ? (
            <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
              {f.etiquetas.map((et) => (
                <li key={et} className="inline-flex h-7 items-center gap-1 rounded-full border border-borda bg-superficie2 pr-1 pl-3 text-[13px] text-texto">
                  {et}
                  <button
                    type="button"
                    aria-label={`Tirar a etiqueta ${et}`}
                    onClick={() => setF((a) => ({ etiquetas: a.etiquetas.filter((x) => x !== et) }))}
                    className="flex size-5 cursor-pointer items-center justify-center rounded-full text-mudo hover:bg-superficie3 hover:text-texto"
                  >
                    <X className="size-3.5" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          <div className="flex items-start gap-2">
            <div className="flex h-9 min-w-0 flex-1 items-center rounded-lg border border-borda bg-campo transition-[border-color,box-shadow] focus-within:border-acento focus-within:ring-3 focus-within:ring-acento/20 hover:border-borda-forte">
              <input
                id="etiqueta-nova"
                type="text"
                value={f.etiquetaNova}
                maxLength={MAX_LETRAS_ETIQUETA * 3}
                placeholder={cheio ? `Já tem ${MAX_ETIQUETAS} etiquetas` : 'Ex.: bomba, compressor'}
                disabled={cheio}
                autoComplete="off"
                aria-describedby="etiqueta-ajuda"
                onChange={(e) => setF({ etiquetaNova: e.currentTarget.value })}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    incluir();
                  }
                }}
                className="h-full w-full min-w-0 bg-transparent px-3 text-sm text-texto outline-none disabled:cursor-not-allowed"
              />
            </div>
            <Botao icone={<Plus />} disabled={cheio || !f.etiquetaNova.trim()} onClick={incluir}>
              Incluir
            </Botao>
          </div>
          <p id="etiqueta-ajuda" className="m-0 text-[13px] leading-5 text-mudo">
            Ajudam a achar o motor na busca. Separe várias com vírgula. Até {MAX_ETIQUETAS}, de até {MAX_LETRAS_ETIQUETA} letras.
          </p>
        </div>
      </div>
    </Bloco>
  );
}

const ladrilho = 'relative flex size-24 shrink-0 overflow-hidden rounded-lg border border-borda';

function Miniatura({ url, rotulo, aoTirar }: { url: string; rotulo: string; aoTirar: () => void }) {
  return (
    <div role="group" aria-label={rotulo} className={ladrilho}>
      <button type="button" aria-label={`Ver ${rotulo}`} onClick={() => verFoto(fotoReduzida(url, 1600), rotulo)} className="size-full cursor-zoom-in p-0">
        <Foto src={fotoReduzida(url, 400)} className="size-full" />
      </button>
      <button
        type="button"
        aria-label={`Tirar ${rotulo}`}
        title="Tirar"
        onClick={aoTirar}
        className="absolute top-1 right-1 flex size-6 cursor-pointer items-center justify-center rounded-full border border-borda bg-superficie/90 text-texto2 shadow-sm hover:text-texto"
      >
        <X className="size-3.5" aria-hidden />
      </button>
    </div>
  );
}

function Enviando() {
  return (
    <div role="status" className={cn(ladrilho, 'flex-col items-center justify-center gap-1.5 bg-superficie2 text-xs text-mudo')}>
      <Giro />
      Enviando
    </div>
  );
}

function Adicionar({ texto, icone, aoClicar }: { texto: string; icone: React.ReactNode; aoClicar: () => void }) {
  return (
    <button
      type="button"
      onClick={aoClicar}
      className={cn(
        ladrilho,
        'cursor-pointer flex-col items-center justify-center gap-1.5 border-dashed bg-transparent text-xs text-texto2 transition-colors hover:border-borda-forte hover:text-texto [&_svg]:size-5',
      )}
    >
      {icone}
      {texto}
    </button>
  );
}

function CartaoFotos({
  f,
  setF,
  enviando,
  enviarFoto,
  enviarPdf,
}: {
  f: FormMotor;
  setF: SetF;
  enviando: Record<string, string>;
  enviarFoto: (tipo: 'placa' | 'foto') => void;
  enviarPdf: () => void;
}) {
  const valores = Object.values(enviando);
  const enviandoPlaca = valores.includes('placa');
  const enviandoFotos = valores.filter((v) => v === 'foto').length;
  const podeMais = f.fotos.length + enviandoFotos < MAX_FOTOS_MOTOR;
  return (
    <Bloco titulo="Fotos e PDF" sub="As fotos são reduzidas antes de enviar, como no app.">
      <div className="grid gap-4">
        <RotuloGrupo>Foto da placa</RotuloGrupo>
        <div className="flex flex-wrap items-center gap-3">
          {enviandoPlaca ? (
            <Enviando />
          ) : f.fotoPlaca ? (
            <Miniatura url={f.fotoPlaca} rotulo="a foto da placa" aoTirar={() => setF({ fotoPlaca: null })} />
          ) : (
            <Adicionar texto="Enviar foto" icone={<ImagePlus aria-hidden />} aoClicar={() => enviarFoto('placa')} />
          )}
          {f.fotoPlaca && !enviandoPlaca ? (
            <Botao tipo="texto" tamanho="pequeno" onClick={() => enviarFoto('placa')}>
              Trocar
            </Botao>
          ) : null}
        </div>
        <RotuloGrupo
          extra={
            <span className="text-xs text-mudo">
              {f.fotos.length} de {MAX_FOTOS_MOTOR}
            </span>
          }
        >
          Fotos do motor
        </RotuloGrupo>
        <div className="flex flex-wrap gap-3">
          {f.fotos.map((url, i) => (
            <Miniatura key={`${url}-${i}`} url={url} rotulo={`a foto ${i + 1}`} aoTirar={() => setF((a) => ({ fotos: a.fotos.filter((_, j) => j !== i) }))} />
          ))}
          {Array.from({ length: enviandoFotos }, (_, i) => (
            <Enviando key={`env-${i}`} />
          ))}
          {podeMais ? <Adicionar texto="Adicionar" icone={<Plus aria-hidden />} aoClicar={() => enviarFoto('foto')} /> : null}
        </div>
        <RotuloGrupo>PDF do motor</RotuloGrupo>
        {enviando.pdf ? (
          <div role="status" className="flex items-center gap-2 text-sm text-texto2">
            <Giro />
            Enviando o PDF
          </div>
        ) : f.pdfUrl ? (
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
            <FileText className="size-4 shrink-0 text-mudo" aria-hidden />
            <a href={f.pdfUrl} target="_blank" rel="noopener noreferrer" className="min-w-0 truncate text-sm text-texto underline underline-offset-2">
              {f.pdfNome || 'PDF do motor'}
            </a>
            <span className="flex gap-1">
              <Botao tipo="texto" tamanho="pequeno" onClick={enviarPdf}>
                Trocar
              </Botao>
              <Botao tipo="texto" tamanho="pequeno" onClick={() => setF({ pdfUrl: null, pdfNome: null, pdfId: null })}>
                Tirar
              </Botao>
            </span>
          </div>
        ) : (
          <div className="grid justify-items-start gap-1.5">
            <Botao icone={<Plus />} onClick={enviarPdf}>
              Anexar PDF
            </Botao>
            <p className="m-0 text-[13px] leading-5 text-mudo">Opcional: catálogo ou esquema do fabricante, até 15 MB.</p>
          </div>
        )}
      </div>
    </Bloco>
  );
}

/* ---------- tela ---------- */

export default function Motor() {
  const { rota, ir } = useRoteador();
  const { eu } = usePainel();
  const novo = rota.param === 'novo';
  const id = novo ? '' : (rota.param ?? '');
  const de = novo ? rota.query.get('de') : null;
  // Motor novo do zero: dá para preencher pela foto da anotação (IA). "?ia=1" vem do botão da lista.
  const comIA = novo && !de;
  const pedidoIA = comIA && rota.query.get('ia') === '1';

  const [carregando, setCarregando] = React.useState(!novo || !!de);
  const [erro, setErro] = React.useState<string | null>(null);
  const [motor, setMotor] = React.useState<any>(null);
  const [dono, setDono] = React.useState<any>(null);
  const [temDesenhoAntigo, setTemDesenhoAntigo] = React.useState(false);
  const [inicial, setInicial] = React.useState<FormMotor>(formVazio);
  const [f, setFEstado] = React.useState<FormMotor>(formVazio);
  const [tentou, setTentou] = React.useState(false);
  const [salvando, setSalvando] = React.useState(false);
  const [excluindo, setExcluindo] = React.useState(false);
  const [enviando, setEnviando] = React.useState<Record<string, string>>({});
  const [irParaErro, setIrParaErro] = React.useState(0);
  const [lendo, setLendo] = React.useState(false);
  const [leitura, setLeitura] = React.useState<{ duvidas: string[]; maisDeUmMotor: boolean } | null>(null);
  const salvo = React.useRef(false);
  const vivo = React.useRef(true);
  React.useEffect(
    () => () => {
      vivo.current = false;
    },
    [],
  );

  /** Muda o formulário; depois de uma tentativa de salvar, os erros acompanham o que é digitado. */
  const setF: SetF = React.useCallback((parcial) => setFEstado((a) => ({ ...a, ...(typeof parcial === 'function' ? parcial(a) : parcial) })), []);
  const erros = React.useMemo(() => (tentou ? validar(f) : {}), [tentou, f]);

  const carregar = React.useCallback(async () => {
    setCarregando(true);
    setErro(null);
    try {
      if (novo) {
        const r = await lerMotor(de ?? '');
        setFEstado(formParaDuplicar(formDeMotor(r.motor)));
        setInicial(formVazio());
        setMotor(null);
        setDono(null);
      } else {
        const r = await lerMotor(id);
        const ini = formDeMotor(r.motor);
        setMotor(r.motor);
        setDono(r.dono ?? null);
        setTemDesenhoAntigo(!!r.temDesenhoAntigo);
        setInicial(ini);
        setFEstado(structuredClone(ini));
        setTentou(false);
      }
      setCarregando(false);
    } catch (e: any) {
      setCarregando(false);
      setErro(e?.status === 404 ? 'Este motor não existe mais. Ele pode ter sido apagado no app.' : mensagemDeErro(e));
    }
  }, [novo, de, id]);

  React.useEffect(() => {
    if (!novo || de) void carregar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  React.useEffect(() => {
    if (!irParaErro) return;
    document.querySelector('.com-erro')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [irParaErro]);

  const soPlaca = !novo && !!motor && !motor.bobinagem;
  const mudancas = React.useMemo(() => (novo ? null : mudancasDoMotor(inicial, f, { original: motor?.bobinagem ?? null, soPlaca })), [novo, inicial, f, motor, soPlaca]);
  const sujo = novo ? JSON.stringify(f) !== JSON.stringify(inicial) : Object.keys(mudancas ?? {}).length > 0;
  const nEnviando = Object.values(enviando).filter(Boolean).length;

  const estado = { carregando, erro, sujo };
  const ref = React.useRef(estado);
  ref.current = estado;
  useMudancasNaoSalvas(() => !salvo.current && !ref.current.carregando && !ref.current.erro && ref.current.sujo);

  async function salvar() {
    const e = validar(f);
    if (Object.keys(e).length) {
      setTentou(true);
      setIrParaErro((n) => n + 1);
      avisar('Há campos para corrigir.', { erro: true });
      return;
    }
    if (nEnviando) {
      avisar('Espere terminar o envio das fotos.', { erro: true });
      return;
    }
    setSalvando(true);
    try {
      if (novo) {
        const r: any = await criarMotor(payloadDeForm(f));
        const novoId = r?.motor?.id;
        salvo.current = true;
        avisar('Motor cadastrado na sua conta.');
        ir(novoId ? `motor/${encodeURIComponent(novoId)}` : 'motores');
        return;
      }
      const corpo = mudancas ?? {};
      if (!Object.keys(corpo).length) {
        setSalvando(false);
        avisar('Nada mudou.');
        return;
      }
      await atualizarMotor(motor.id, corpo);
      const r: any = await lerMotor(motor.id).catch(() => null);
      if (!vivo.current) return;
      if (r) {
        const ini = formDeMotor(r.motor);
        setMotor(r.motor);
        setDono(r.dono ?? null);
        setInicial(ini);
        setFEstado(structuredClone(ini));
      } else {
        setInicial(structuredClone(f));
      }
      setTentou(false);
      setSalvando(false);
      avisar('Motor salvo.');
    } catch (e) {
      setSalvando(false);
      avisar(mensagemDeErro(e, novo ? 'Não foi possível cadastrar agora. Nada foi salvo.' : 'Não foi possível salvar agora. Nada foi alterado.'), { erro: true });
    }
  }

  async function apagar() {
    const deOutro = motor?.uid !== eu?.uid;
    const ok = await confirmar({
      titulo: 'Apagar este motor?',
      texto: deOutro
        ? `O motor sai da conta de ${dono?.nome || dono?.email || 'outra pessoa'} e de todos que o veem. Não tem volta.`
        : 'O motor sai da sua conta e de todos que o veem. Não tem volta.',
      ok: 'Apagar motor',
      cancelar: 'Voltar',
      perigo: true,
    });
    if (!ok) return;
    setExcluindo(true);
    try {
      await excluirMotor(motor.id);
      salvo.current = true;
      avisar('Motor apagado.');
      ir('motores');
    } catch (e) {
      setExcluindo(false);
      avisar(mensagemDeErro(e, 'Não foi possível apagar agora. O motor continua guardado.'), { erro: true });
    }
  }

  const tirarEnvio = (marca: string) =>
    setEnviando((s) => {
      const n = { ...s };
      delete n[marca];
      return n;
    });

  async function enviarFoto(tipo: 'placa' | 'foto') {
    const arquivo = await escolherArquivo('image/jpeg,image/png,image/webp');
    if (!arquivo || !vivo.current) return;
    const marca = `${tipo}-${Date.now()}`;
    setEnviando((s) => ({ ...s, [marca]: tipo }));
    try {
      const base64 = await fotoEmBase64(arquivo);
      const r: any = await enviarArquivo({
        base64,
        mime: 'image/jpeg',
        nome: nomeDoArquivo(arquivo, 'foto.jpg').replace(/\.\w+$/, '.jpg'),
        finalidade: tipo === 'placa' ? 'motor-placa' : 'motor-foto',
      });
      if (!vivo.current) return;
      if (tipo === 'placa') setF({ fotoPlaca: r.url });
      else setF((a) => ({ fotos: [...a.fotos, r.url] }));
    } catch (e) {
      avisar(mensagemDeErro(e, 'Não foi possível enviar a foto. Tente de novo.'), { erro: true });
    } finally {
      if (vivo.current) tirarEnvio(marca);
    }
  }

  async function enviarPdf() {
    const arquivo = await escolherArquivo('application/pdf');
    if (!arquivo || !vivo.current) return;
    if (arquivo.type !== 'application/pdf') return void avisar('Escolha um arquivo PDF.', { erro: true });
    if (arquivo.size > MAX_PDF) return void avisar('O PDF passou de 15 MB. Escolha um menor.', { erro: true });
    setEnviando((s) => ({ ...s, pdf: 'pdf' }));
    try {
      const base64 = await arquivoEmBase64(arquivo);
      const nome = nomeDoArquivo(arquivo, 'motor.pdf');
      const r: any = await enviarArquivo({ base64, mime: 'application/pdf', nome, finalidade: 'motor-pdf' });
      if (vivo.current) setF({ pdfUrl: r.url, pdfNome: nome, pdfId: r.id ? String(r.id) : null });
    } catch (e) {
      avisar(mensagemDeErro(e, 'Não foi possível enviar o PDF. Tente de novo.'), { erro: true });
    } finally {
      if (vivo.current) tirarEnvio('pdf');
    }
  }

  /** A IA lê a foto da anotação e preenche o formulário; nada é gravado até tocar em "Cadastrar motor". */
  async function lerFoto() {
    if (sujo) {
      const ok = await confirmar({
        titulo: 'Trocar o que já foi preenchido?',
        texto: 'Os campos passam a ter o que a IA ler na foto. As fotos e o PDF que você já enviou continuam.',
        ok: 'Escolher a foto',
        cancelar: 'Voltar',
      });
      if (!ok) return;
    }
    const arquivo = await escolherArquivo('image/jpeg,image/png,image/webp,image/heic,image/heif');
    if (!arquivo || !vivo.current) return;
    setLendo(true);
    try {
      const base64 = await fotoEmBase64(arquivo);
      const r: any = await lerAnotacao(base64);
      if (!vivo.current) return;
      const lido = formDeMotor(r?.motor ?? {});
      // Sem o enrolamento completo, polos e ranhuras lidos ainda valem para o núcleo.
      if (!lido.polos && Number(r?.motor?.polos) > 0) lido.polos = String(r.motor.polos);
      if (!lido.ranhuras && Number(r?.motor?.ranhuras) > 0) lido.ranhuras = String(r.motor.ranhuras);
      setFEstado((a) => ({ ...lido, fotoPlaca: a.fotoPlaca, fotos: a.fotos, pdfUrl: a.pdfUrl, pdfNome: a.pdfNome, pdfId: a.pdfId, acervoId: '' }));
      setTentou(false);
      setLeitura({ duvidas: Array.isArray(r?.duvidas) ? r.duvidas : [], maisDeUmMotor: r?.maisDeUmMotor === true });
      avisar('A IA preencheu o cadastro. Confira os dados antes de cadastrar.');
    } catch (e) {
      if (vivo.current) avisar(e instanceof Error && !(e as any).codigo && !(e as any).status ? e.message : mensagemDaLeitura(e), { erro: true });
    } finally {
      if (vivo.current) setLendo(false);
    }
  }

  const m = motor;
  const titulo = novo ? (de ? 'Duplicar motor' : 'Novo motor') : m ? nomeDoMotor(m) : 'Motor';
  const deOutro = !novo && !!m && m.uid !== eu?.uid;
  const nomeDono = dono?.nome || dono?.email || 'uma conta apagada';
  const topo = (
    <Cabecalho
      migalha={[{ texto: 'Motores', href: '#/motores' }, { texto: novo ? 'Novo' : 'Editar' }]}
      titulo={titulo}
      texto={
        novo
          ? 'O motor fica na sua conta. Quem tiver “Motores de outras contas” ligado em Funções do plano pago também vê.'
          : m
            ? `${deOutro ? `Da conta de ${nomeDono}` : 'Da sua conta'} · cadastrado em ${dataBR(m.createdAt)} · atualizado em ${dataBR(m.updatedAt)}`
            : undefined
      }
      acoes={
        comIA && leitura ? (
          <Botao icone={<Sparkles />} carregando={lendo} onClick={lerFoto}>
            {lendo ? 'A IA está lendo…' : 'Ler outra foto'}
          </Botao>
        ) : !novo && m ? (
          <>
            <Botao icone={<Copy />} href={`#/motor/novo?de=${encodeURIComponent(m.id)}`}>
              Duplicar
            </Botao>
            <Botao tipo="perigo" icone={<Trash2 />} carregando={excluindo} onClick={apagar}>
              Apagar
            </Botao>
          </>
        ) : undefined
      }
    />
  );
  if (carregando)
    return (
      <>
        {topo}
        <Esqueleto linhas={10} />
      </>
    );
  if (erro)
    return (
      <>
        {topo}
        <FalhaAoCarregar mensagem={erro} tentar={carregar} />
      </>
    );

  const avisos: React.ReactNode[] = [];
  if (deOutro)
    avisos.push(
      <Aviso key="dono" tipo="alerta">
        Este motor é da conta de {nomeDono}. O que você mudar aqui muda na conta dessa pessoa.{' '}
        {dono?.uid ? (
          <a href={`#/usuario/${encodeURIComponent(dono.uid)}`} className="text-texto underline underline-offset-2">
            Ver a pessoa
          </a>
        ) : null}
      </Aviso>,
    );
  if (!novo && m?.leituraVideoId)
    avisos.push(
      <Aviso key="video" icone={<Clapperboard className="size-[18px]" aria-hidden />}>
        Cadastrado automaticamente a partir de um vídeo.{' '}
        <a href={`#/cadastro-video/${encodeURIComponent(String(m.leituraVideoId))}`} className="text-texto underline underline-offset-2">
          Ver a leitura do vídeo
        </a>
      </Aviso>,
    );
  if (de) avisos.push(<Aviso key="copia">Cópia de outro motor, sem as fotos e o PDF. Confira os dados e cadastre.</Aviso>);
  if (soPlaca)
    avisos.push(
      <Aviso key="antigo" tipo="alerta">
        Motor do app antigo: o núcleo e o enrolamento estão só em texto. Aqui dá para mudar a placa, as observações, as etiquetas, as fotos e o PDF. Para mudar o enrolamento, abra o motor no app e
        toque em Editar.
      </Aviso>,
    );
  if (temDesenhoAntigo) avisos.push(<Aviso key="desenho">Este motor tem o desenho de ligação feito à mão no app antigo. O painel não mostra nem muda esse desenho; ele continua guardado.</Aviso>);
  if (comIA && !leitura)
    avisos.push(
      <div key="ia-pedir" className="flex flex-col gap-3 rounded-xl border border-borda bg-superficie px-4 py-3 sm:flex-row sm:items-center">
        <Sparkles className="hidden size-5 shrink-0 text-mudo sm:block" aria-hidden />
        <div className="min-w-0 flex-1 text-sm leading-6">
          <p className="m-0 font-medium text-texto">Preencher pela foto da anotação</p>
          <p className="m-0 text-texto2">Envie a foto do caderno onde o motor foi anotado. A IA preenche os campos e você confere antes de cadastrar. A foto não fica guardada no motor.</p>
        </div>
        <Botao tipo={pedidoIA ? 'primario' : 'secundario'} icone={<Sparkles />} carregando={lendo} onClick={lerFoto}>
          {lendo ? 'A IA está lendo…' : 'Escolher a foto'}
        </Botao>
      </div>,
    );
  if (leitura) {
    const duvidas = listaDeDuvidas(leitura.duvidas);
    avisos.push(
      <Aviso key="ia-lido" tipo="alerta" icone={<Sparkles className="size-[18px]" aria-hidden />}>
        <p>Dados lidos da foto pela IA. Confira os números antes de cadastrar.{duvidas ? ` A IA leu com dúvida: ${duvidas}.` : ''}</p>
        {leitura.maisDeUmMotor ? <p>A foto tinha mais de um motor: a IA leu só o primeiro. Para os outros, envie uma foto de cada.</p> : null}
      </Aviso>,
    );
  }

  const nMudancas = novo ? 0 : Object.keys(mudancas ?? {}).length;
  const nErros = Object.keys(erros).length;
  const mostrarBarra = novo || nMudancas > 0 || nErros > 0;

  const fotosEObs = (
    <>
      <CartaoFotos f={f} setF={setF} enviando={enviando} enviarFoto={enviarFoto} enviarPdf={enviarPdf} />
      <CartaoObservacoes f={f} e={erros} setF={setF} />
    </>
  );

  return (
    <>
      {topo}
      {avisos.length ? <div className="mb-4 grid gap-3">{avisos}</div> : null}
      {soPlaca ? (
        // Motor do app antigo: os desenhos saem do enrolamento em texto, como no app (só para ver).
        <div className="grid min-w-0 gap-4 xl:grid-cols-2 xl:items-start">
          <div className="flex min-w-0 flex-col gap-4 xl:col-start-1 xl:row-start-1">
            <CartaoPlaca f={f} e={erros} setF={setF} travado />
            <CartaoEnrolamentoAntigo m={m} />
          </div>
          <div className="grid min-w-0 content-start gap-4 xl:sticky xl:top-4 xl:col-start-2 xl:row-span-2 xl:row-start-1 xl:max-h-[calc(100vh-2rem)] xl:overflow-y-auto xl:rounded-xl rolagem-fina">
            <DesenhosDoMotorSalvo motor={m} />
          </div>
          <div className="flex min-w-0 flex-col gap-4 xl:col-start-1 xl:row-start-2">{fotosEObs}</div>
        </div>
      ) : (
        // No computador: o formulário à esquerda e a prévia presa à direita, à vista enquanto se preenche.
        // No celular: placa, núcleo, enrolamento e ligação, a prévia, depois fotos e observações.
        <div className="grid min-w-0 gap-4 xl:grid-cols-2 xl:items-start">
          <div className="flex min-w-0 flex-col gap-4 xl:col-start-1 xl:row-start-1">
            <CartaoPlaca f={f} e={erros} setF={setF} travado={false} />
            <CartaoNucleo f={f} e={erros} setF={setF} />
            <CartaoEnrolamento f={f} e={erros} setF={setF} />
            <CartaoLigacao f={f} setF={setF} />
          </div>
          <div className="min-w-0 xl:sticky xl:top-4 xl:col-start-2 xl:row-span-2 xl:row-start-1 xl:max-h-[calc(100vh-2rem)] xl:overflow-y-auto xl:rounded-xl rolagem-fina">
            <PreviaDesenhos form={f} />
          </div>
          <div className="flex min-w-0 flex-col gap-4 xl:col-start-1 xl:row-start-2">{fotosEObs}</div>
        </div>
      )}
      {mostrarBarra ? (
        <BarraSalvar
          erro={nErros > 0}
          texto={nErros > 0 ? `${plural(nErros, 'campo para corrigir', 'campos para corrigir')}.` : nEnviando ? 'Enviando arquivo…' : novo ? 'O motor fica na sua conta.' : 'Há mudanças para salvar.'}
        >
          {novo ? (
            <Botao tipo="texto" href="#/motores">
              Cancelar
            </Botao>
          ) : (
            <Botao
              tipo="texto"
              disabled={salvando}
              onClick={() => {
                setFEstado(structuredClone(inicial));
                setTentou(false);
              }}
            >
              Descartar
            </Botao>
          )}
          <Botao tipo="primario" carregando={salvando} disabled={nEnviando > 0 || lendo} onClick={salvar}>
            {novo ? 'Cadastrar motor' : 'Salvar'}
          </Botao>
        </BarraSalvar>
      ) : null}
    </>
  );
}
