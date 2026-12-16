/**
 * Motores: os motores guardados nas contas do app e as fichas do acervo de fábrica, numa lista só, com busca no servidor.
 * As contas vêm primeiro (mais recentes antes), depois o acervo (por marca). O motor novo vai para a conta do admin
 * (quem tiver "Motores de outras contas" ligado vê); a ficha do acervo abre em "ficha/<id>" e pode ser corrigida.
 */
import * as React from 'react';
import { ChevronLeft, ChevronRight, Clapperboard, Cog, FileText, Plus, RefreshCw, Search, Sparkles, X } from 'lucide-react';
import { listarMotores } from '@/lib/api';
import { dataBR, dataCurta, fotoReduzida, mensagemDeErro, numero } from '@/lib/util';
import { useRoteador } from '@/roteador';
import { Botao } from '@/components/ui/botao';
import { Cartao } from '@/components/ui/cartao';
import { Campo, soDigitos } from '@/components/ui/campo';
import { Aviso, Esqueleto, FalhaAoCarregar, Vazio } from '@/components/ui/diversos';
import { Selo } from '@/components/ui/selo';
import { Filtros } from '@/components/ui/segmentado';
import { Celula, LinhaClicavel, SetaLinha, Tabela, Td, Th } from '@/components/ui/tabela';
import { BarraFerramentas, Busca, Cabecalho } from '@/components/pagina';
import { Foto } from '@/components/foto';
import { especAcervo, faseNome, tensaoTexto, tituloAcervo, urlFotoAcervo, type ItemAcervo } from '@/desenho/acervo';

const LIMITE = 50;

export type MotorLista = {
  id: string;
  origem?: 'conta';
  marca?: string;
  modelo?: string;
  potencia?: string;
  rotacao?: string;
  voltagem?: string;
  fase?: number;
  polos?: number;
  ranhuras?: number;
  foto?: string | null;
  dono: { eu?: boolean; nome?: string; email?: string };
  atualizadoEm?: string;
  /** O garimpo achou este motor num vídeo do YouTube e viu que já temos ("Já temos"). */
  vistoNoYoutubeEm?: string | null;
};

/**
 * Ficha do acervo na lista: `atualizadoEm` é a data da última correção feita no painel; `cadastradoEm`, o dia em que o
 * garimpo do YouTube pôs a ficha no acervo; `vistoNoYoutubeEm`, o dia em que o garimpo achou num vídeo a ficha de
 * fábrica que já temos.
 */
export type FichaLista = ItemAcervo & { origem: 'acervo'; editadoNoPainel?: boolean; atualizadoEm?: string | null; cadastradoEm?: string | null; vistoNoYoutubeEm?: string | null };
export type ItemLista = MotorLista | FichaLista;
const doAcervo = (i: ItemLista): i is FichaLista => i.origem === 'acervo';

/** "1,5 cv · 1735 rpm · 220/380 V", sem repetir a unidade que já veio no texto. */
export function placaCurta(m: Partial<MotorLista>) {
  const partes: string[] = [];
  if (m.potencia) partes.push(/[a-z]/i.test(m.potencia) ? m.potencia : `${m.potencia} cv`);
  if (m.rotacao) partes.push(/[a-z]/i.test(m.rotacao) ? m.rotacao : `${m.rotacao} rpm`);
  if (m.voltagem) partes.push(/v\s*$/i.test(m.voltagem) ? m.voltagem : `${m.voltagem} V`);
  return partes.join(' · ');
}

export function nucleoCurto(m: Partial<MotorLista>) {
  const partes: string[] = [];
  if (m.fase === 1) partes.push('Monofásico');
  if (m.fase === 3) partes.push('Trifásico');
  if (m.polos) partes.push(`${m.polos} polos`);
  if (m.ranhuras) partes.push(`${m.ranhuras} ranhuras`);
  return partes.join(' · ');
}

export const nomeDoMotor = (m: Partial<MotorLista>) => [m.marca, m.modelo].filter(Boolean).join(' ') || 'Motor sem nome';

type Dono = 'todos' | 'admin' | 'uid';
type Origem = 'todos' | 'contas' | 'acervo';
type Fase = 'todas' | '1' | '3';
type Resposta = { itens: ItemLista[]; total: number; totalContas?: number; totalAcervo?: number; totalYoutube?: number; ordem?: 'data' | 'medida'; limite: number };
/** Busca e filtros. Marca, polos e ranhuras só valem para o acervo; "de quem" só para as contas. */
type Filtro = { q: string; origem: Origem; dono: Dono; fase: Fase; marca: string; polos: string; ranhuras: string };

function filtroDaRota(query: URLSearchParams): Filtro {
  const origem = query.get('origem');
  const fase = query.get('fase');
  return {
    q: query.get('q') ?? '',
    origem: origem === 'contas' || origem === 'acervo' ? origem : 'todos',
    dono: query.get('dono') === 'admin' ? 'admin' : query.get('uid') ? 'uid' : 'todos',
    fase: fase === '1' || fase === '3' ? fase : 'todas',
    marca: query.get('marca') ?? '',
    polos: soDigitos(2)(query.get('polos') ?? ''),
    ranhuras: soDigitos(3)(query.get('ranhuras') ?? ''),
  };
}

const igual = (a: Filtro, b: Filtro) => JSON.stringify(a) === JSON.stringify(b);

export default function Motores() {
  const { rota, ir, substituir } = useRoteador();
  const uid = rota.query.get('uid') ?? '';
  // O que está nos campos e o que já foi para o servidor (o texto vai 350 ms depois da última tecla).
  const [campos, setCampos] = React.useState<Filtro>(() => filtroDaRota(rota.query));
  const [filtro, setFiltro] = React.useState<Filtro>(campos);
  const [pagina, setPagina] = React.useState(Math.max(1, Number(rota.query.get('pagina')) || 1));
  const [dados, setDados] = React.useState<Resposta | null>(null);
  const [erro, setErro] = React.useState<string | null>(null);
  const [carregando, setCarregando] = React.useState(true);
  const [recarga, setRecarga] = React.useState(0);

  const mudar = (parte: Partial<Filtro>, agora = false) => {
    setCampos((c) => ({ ...c, ...parte }));
    if (agora) {
      setFiltro((f) => ({ ...f, ...parte }));
      setPagina(1);
    }
  };

  React.useEffect(() => {
    if (igual(campos, filtro)) return;
    const t = setTimeout(() => {
      setFiltro(campos);
      setPagina(1);
    }, 350);
    return () => clearTimeout(t);
  }, [campos, filtro]);

  const soAcervo = filtro.origem === 'acervo';
  React.useEffect(() => {
    let vivo = true;
    const params: Record<string, unknown> = { pagina, limite: LIMITE };
    const p = new URLSearchParams();
    const por = (chave: string, valor: string) => {
      const v = valor.trim();
      if (!v) return;
      p.set(chave, v);
      params[chave] = v;
    };
    if (filtro.origem !== 'todos') por('origem', filtro.origem);
    // "De quem" fica no endereço também no acervo (voltar para as contas mantém a escolha), mas só vale para as contas.
    if (filtro.dono === 'admin') p.set('dono', 'admin');
    if (filtro.dono === 'uid' && uid) p.set('uid', uid);
    if (!soAcervo && filtro.dono === 'admin') params.dono = 'admin';
    if (!soAcervo && filtro.dono === 'uid' && uid) params.uid = uid;
    por('q', filtro.q);
    if (soAcervo) {
      if (filtro.fase !== 'todas') por('fase', filtro.fase);
      por('marca', filtro.marca);
      por('polos', filtro.polos);
      por('ranhuras', filtro.ranhuras);
    }
    if (pagina > 1) p.set('pagina', String(pagina));
    substituir(`motores${p.toString() ? `?${p}` : ''}`);
    setCarregando(true);
    setErro(null);
    listarMotores(params)
      .then((r: Resposta) => vivo && setDados(r))
      .catch((e) => vivo && setErro(mensagemDeErro(e)))
      .finally(() => vivo && setCarregando(false));
    return () => {
      vivo = false;
    };
  }, [filtro, soAcervo, uid, pagina, recarga, substituir]);

  const carregar = () => setRecarga((n) => n + 1);
  const temFiltroDoAcervo = soAcervo && !!(filtro.fase !== 'todas' || filtro.marca.trim() || filtro.polos || filtro.ranhuras);
  const temFiltro = !!filtro.q.trim() || temFiltroDoAcervo;
  const limpar = () => {
    const limpo: Filtro = { ...campos, q: '', fase: 'todas', marca: '', polos: '', ranhuras: '' };
    setCampos(limpo);
    setFiltro(limpo);
    setPagina(1);
  };

  const donos: Array<{ valor: Dono; texto: string }> = [
    { valor: 'todos', texto: 'Todas as contas' },
    { valor: 'admin', texto: 'Da minha conta' },
  ];
  if (uid) {
    const daPessoa = dados?.itens.find((i): i is MotorLista => !doAcervo(i));
    donos.push({ valor: 'uid', texto: daPessoa?.dono?.nome ? `De ${daPessoa.dono.nome}` : 'De uma pessoa' });
  }

  const topo = (
    <Cabecalho
      titulo="Motores"
      texto='Os motores guardados nas contas do app e as fichas do acervo de fábrica. O motor que você cadastra aqui fica na sua conta; quem tiver "Motores de outras contas" ligado também vê. A ficha do acervo pode ser corrigida aqui, e o app baixa a correção.'
      acoes={
        <>
          <Botao icone={<RefreshCw />} carregando={carregando && !!dados} onClick={carregar}>
            Atualizar
          </Botao>
          <Botao icone={<Sparkles />} href="#/motor/novo?ia=1">
            Cadastrar pela foto (IA)
          </Botao>
          <Botao icone={<Clapperboard />} href="#/cadastro-video">
            Cadastro por vídeo
          </Botao>
          <Botao icone={<FileText />} href="#/cadastro-pdf">
            Cadastro por PDF
          </Botao>
          <Botao tipo="primario" icone={<Plus />} href="#/motor/novo">
            Adicionar motor
          </Botao>
        </>
      }
    />
  );
  const ferramentas = (
    <div className="mb-4 grid gap-3">
      <BarraFerramentas className="mb-0">
        <Busca valor={campos.q} aoDigitar={(q) => mudar({ q })} placeholder={campos.origem === 'acervo' ? 'Marca, carcaça, potência ou pacote 90x70' : 'Marca, modelo, potência ou pacote 90x70'} />
        {dados ? <span className="num text-[13px] text-mudo">{textoDoTotal(dados, filtro)}</span> : null}
      </BarraFerramentas>
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
        <Filtros
          rotulo="De onde vem"
          opcoes={[
            { valor: 'todos', texto: 'Todos' },
            { valor: 'contas', texto: 'Das contas' },
            { valor: 'acervo', texto: 'Acervo de fábrica' },
          ]}
          valor={campos.origem}
          aoMudar={(origem) => mudar({ origem }, true)}
        />
        {campos.origem === 'acervo' ? (
          <Filtros
            rotulo="Fase"
            opcoes={[
              { valor: 'todas', texto: 'Todas as fases' },
              { valor: '1', texto: 'Monofásico' },
              { valor: '3', texto: 'Trifásico' },
            ]}
            valor={campos.fase}
            aoMudar={(fase) => mudar({ fase }, true)}
          />
        ) : (
          <Filtros rotulo="De quem" opcoes={donos} valor={campos.dono} aoMudar={(dono) => mudar({ dono }, true)} />
        )}
      </div>
      {campos.origem === 'acervo' ? (
        <div className="grid grid-cols-[repeat(auto-fit,minmax(120px,1fr))] items-end gap-3 sm:max-w-[560px]">
          <Campo id="acervo-marca" rotulo="Marca" valor={campos.marca} aoDigitar={(marca) => mudar({ marca })} max={60} placeholder="WEG, Eberle…" />
          <Campo id="acervo-polos" rotulo="Polos" valor={campos.polos} aoDigitar={(polos) => mudar({ polos })} filtro={soDigitos(2)} modo="numeric" placeholder="4" />
          <Campo id="acervo-ranhuras" rotulo="Ranhuras" valor={campos.ranhuras} aoDigitar={(ranhuras) => mudar({ ranhuras })} filtro={soDigitos(3)} modo="numeric" placeholder="36" />
        </div>
      ) : null}
      {temFiltroDoAcervo ? (
        <div>
          <Botao tipo="texto" icone={<X />} onClick={limpar}>
            Limpar busca e filtros
          </Botao>
        </div>
      ) : null}
    </div>
  );
  if (!dados)
    return (
      <>
        {topo}
        {ferramentas}
        {erro ? <FalhaAoCarregar mensagem={erro} tentar={carregar} /> : <Esqueleto linhas={8} />}
      </>
    );

  const paginas = Math.max(1, Math.ceil(dados.total / (dados.limite || LIMITE)));
  const irPara = (n: number) => {
    setPagina(n);
    window.scrollTo({ top: 0 });
  };

  return (
    <div className="animate-subir">
      {topo}
      {ferramentas}
      {erro ? (
        <Aviso tipo="erro" className="mb-4">
          {erro}
        </Aviso>
      ) : null}
      <Cartao className={carregando ? 'opacity-70 transition-opacity' : 'transition-opacity'}>
        {dados.itens.length ? (
          <Tabela>
            <thead>
              <tr>
                <Th>Motor</Th>
                <Th larga>Núcleo</Th>
                <Th>De onde vem</Th>
                <Th larga>Quando</Th>
                <Th larga direita>
                  <span className="sr-only">Abrir</span>
                </Th>
              </tr>
            </thead>
            <tbody>{dados.itens.map((i) => (doAcervo(i) ? <LinhaDoAcervo key={i.id} i={i} abrir={ir} /> : <LinhaDaConta key={i.id} m={i} abrir={ir} />))}</tbody>
          </Tabela>
        ) : (
          <Vazio
            icone={temFiltro ? <Search /> : <Cog />}
            titulo={
              temFiltro
                ? soAcervo
                  ? 'Nenhuma ficha encontrada'
                  : 'Nenhum motor encontrado'
                : soAcervo
                  ? 'O acervo está vazio'
                  : filtro.dono === 'admin'
                    ? 'Nenhum motor na sua conta'
                    : 'Nenhum motor guardado'
            }
            texto={temFiltro ? 'Mude a busca ou os filtros.' : soAcervo ? 'O acervo é gravado no servidor pelo seed (npm run seed:acervo).' : 'Cadastre o primeiro motor por aqui.'}
            acao={
              temFiltro ? (
                <Botao onClick={limpar}>Limpar busca e filtros</Botao>
              ) : soAcervo ? undefined : (
                <Botao tipo="primario" icone={<Plus />} href="#/motor/novo">
                  Adicionar motor
                </Botao>
              )
            }
          />
        )}
      </Cartao>
      {paginas > 1 ? (
        <nav aria-label="Páginas" className="mt-4 flex flex-wrap items-center justify-center gap-3">
          <Botao icone={<ChevronLeft />} disabled={pagina <= 1 || carregando} onClick={() => irPara(pagina - 1)}>
            Anterior
          </Botao>
          <span className="num text-[13px] text-mudo">
            Página {numero(pagina)} de {numero(paginas)}
          </span>
          <Botao disabled={pagina >= paginas || carregando} onClick={() => irPara(pagina + 1)}>
            Próxima
            <ChevronRight />
          </Botao>
        </nav>
      ) : null}
    </div>
  );
}

function textoDoTotal(d: Resposta, f: Filtro) {
  const fichas = (n: number) => `${numero(n)} ${n === 1 ? 'ficha' : 'fichas'}`;
  const doYoutube = d.totalYoutube ?? 0;
  if (f.origem === 'acervo') {
    if (d.ordem === 'medida') return `${fichas(d.total)} do acervo · a medida mais perto primeiro`;
    if (!doYoutube) return `${fichas(d.total)} do acervo · por marca`;
    return `${fichas(d.total)} do acervo · ${numero(doYoutube)} do YouTube primeiro (mais novas antes), depois por marca`;
  }
  const motores = `${numero(d.total)} ${d.total === 1 ? 'motor' : 'motores'}`;
  if (!d.totalAcervo) return `${motores} · mais novos primeiro`;
  if (d.ordem === 'medida') return `${motores} · ${numero(d.totalContas ?? 0)} das contas e ${numero(d.totalAcervo)} do acervo · a medida mais perto primeiro`;
  const recentes = doYoutube ? `${numero(d.totalContas ?? 0)} das contas e ${numero(doYoutube)} do YouTube` : `${numero(d.totalContas ?? 0)} das contas`;
  return `${motores} · mais novos primeiro: ${recentes}, depois ${fichas(d.totalAcervo - doYoutube)} de fábrica por marca`;
}

/** O selo "YouTube" de quem o garimpo achou num vídeo: cadastrado por ele ou "já temos". */
function SeloYoutube({ cadastradoEm, vistoEm }: { cadastradoEm?: string | null; vistoEm?: string | null }) {
  if (cadastradoEm)
    return (
      <span title={`O garimpo do YouTube cadastrou em ${dataBR(cadastradoEm)}`}>
        <Selo ponto>YouTube</Selo>
      </span>
    );
  if (vistoEm)
    return (
      <span title={`O garimpo achou este motor num vídeo do YouTube em ${dataBR(vistoEm)} e viu que já temos`}>
        <Selo>Visto no YouTube</Selo>
      </span>
    );
  return null;
}

function LinhaDaConta({ m, abrir }: { m: MotorLista; abrir: (c: string) => void }) {
  return (
    <LinhaClicavel rotulo={nomeDoMotor(m)} aoAbrir={() => abrir(`motor/${encodeURIComponent(m.id)}`)}>
      <Td className="max-w-0 min-w-[200px]">
        <Celula
          antes={<Foto src={m.foto ? fotoReduzida(m.foto, 120) : null} className="size-11 shrink-0 rounded-lg border border-borda" />}
          titulo={nomeDoMotor(m)}
          sub={placaCurta(m) || 'Sem dados da placa'}
        />
      </Td>
      <Td larga className="text-texto2">
        {nucleoCurto(m) || <span className="text-mudo">—</span>}
      </Td>
      <Td className="max-w-[200px]">
        <span className="flex flex-wrap items-center gap-1">
          {m.dono.eu ? <Selo forte>Sua conta</Selo> : <span className="block max-w-full truncate text-texto2">{m.dono.nome || m.dono.email || 'Conta apagada'}</span>}
          <SeloYoutube vistoEm={m.vistoNoYoutubeEm} />
        </span>
      </Td>
      <Td larga className="num whitespace-nowrap text-texto2" title={dataBR(maisNova(m.atualizadoEm, m.vistoNoYoutubeEm))}>
        {dataCurta(maisNova(m.atualizadoEm, m.vistoNoYoutubeEm))}
      </Td>
      <SetaLinha />
    </LinhaClicavel>
  );
}

/** A data mais nova das duas (texto ISO). */
function maisNova(a?: string | null, b?: string | null) {
  if (!a || !b) return a || b || undefined;
  return new Date(a).getTime() >= new Date(b).getTime() ? a : b;
}

function LinhaDoAcervo({ i, abrir }: { i: FichaLista; abrir: (c: string) => void }) {
  const quando = maisNova(maisNova(i.atualizadoEm, i.cadastradoEm), i.vistoNoYoutubeEm);
  const porque = !quando
    ? undefined
    : quando === i.atualizadoEm
      ? `Corrigida no painel em ${dataBR(quando)}`
      : quando === i.cadastradoEm
        ? `Cadastrada pelo garimpo do YouTube em ${dataBR(quando)}`
        : `Vista num vídeo do YouTube em ${dataBR(quando)}`;
  return (
    <LinhaClicavel rotulo={tituloAcervo(i)} aoAbrir={() => abrir(`ficha/${encodeURIComponent(i.id)}`)}>
      <Td className="max-w-0 min-w-[200px]">
        <Celula
          antes={<Foto src={urlFotoAcervo(i.foto, 'mini')} className="size-11 shrink-0 rounded-lg border border-borda object-contain" />}
          titulo={tituloAcervo(i)}
          sub={[faseNome(i.fase), tensaoTexto(i.tensao)].filter(Boolean).join(' · ') || i.aplicacao || 'Sem dados da placa'}
        />
      </Td>
      <Td larga className="text-texto2">
        {especAcervo(i) || <span className="text-mudo">—</span>}
      </Td>
      <Td className="max-w-[200px]">
        <span className="flex flex-wrap gap-1">
          {i.cadastradoEm ? null : <Selo>Acervo de fábrica</Selo>}
          <SeloYoutube cadastradoEm={i.cadastradoEm} vistoEm={i.vistoNoYoutubeEm} />
          {i.editadoNoPainel ? <Selo ponto>Corrigida</Selo> : null}
        </span>
      </Td>
      <Td larga className="num whitespace-nowrap text-texto2" title={porque}>
        {quando ? dataCurta(quando) : <span className="text-mudo">—</span>}
      </Td>
      <SetaLinha />
    </LinhaClicavel>
  );
}
