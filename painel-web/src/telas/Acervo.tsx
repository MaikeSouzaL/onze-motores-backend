/**
 * Acervo: as fichas de fábrica que o app usa para achar e desenhar motores (8.216), só para ver.
 * Usa as rotas do app (GET /api/v2/acervo): o admin não tem limite de plano e ver aqui não gasta acesso do dia de ninguém.
 */
import * as React from 'react';
import { ChevronLeft, ChevronRight, Library, RefreshCw, Search, X } from 'lucide-react';
import { listarAcervo } from '@/lib/api';
import { mensagemDeErro, numero } from '@/lib/util';
import { useRoteador } from '@/roteador';
import { Botao } from '@/components/ui/botao';
import { Cartao } from '@/components/ui/cartao';
import { Campo, soDigitos } from '@/components/ui/campo';
import { Aviso, Esqueleto, FalhaAoCarregar, Vazio } from '@/components/ui/diversos';
import { Filtros } from '@/components/ui/segmentado';
import { Celula, LinhaClicavel, SetaLinha, Tabela, Td, Th } from '@/components/ui/tabela';
import { BarraFerramentas, Busca, Cabecalho } from '@/components/pagina';
import { Foto } from '@/components/foto';
import { analisarAcervo, especAcervo, faseNome, tensaoTexto, tituloAcervo, urlFotoAcervo, type ItemAcervo } from '@/desenho/acervo';

const LIMITE = 50;

type Fase = 'todas' | '1' | '3';
type Ordem = 'marca' | 'potencia';
type Resposta = { itens: ItemAcervo[]; total: number; limite: number };
type Filtro = { q: string; marca: string; fase: Fase; polos: string; ranhuras: string; ordem: Ordem };

function filtroDaRota(query: URLSearchParams): Filtro {
  const fase = query.get('fase');
  return {
    q: query.get('q') ?? '',
    marca: query.get('marca') ?? '',
    fase: fase === '1' || fase === '3' ? fase : 'todas',
    polos: soDigitos(2)(query.get('polos') ?? ''),
    ranhuras: soDigitos(3)(query.get('ranhuras') ?? ''),
    ordem: query.get('ordem') === 'potencia' ? 'potencia' : 'marca',
  };
}

export default function Acervo() {
  const { rota, ir, substituir } = useRoteador();
  // O que está nos campos e o que já foi para o servidor (os textos vão 350 ms depois da última tecla).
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
    if (JSON.stringify(campos) === JSON.stringify(filtro)) return;
    const t = setTimeout(() => {
      setFiltro(campos);
      setPagina(1);
    }, 350);
    return () => clearTimeout(t);
  }, [campos, filtro]);

  React.useEffect(() => {
    let vivo = true;
    const p = new URLSearchParams();
    const params: Record<string, unknown> = { pagina, limite: LIMITE, ordem: filtro.ordem };
    const por = (chave: keyof Filtro, valor: string) => {
      const v = valor.trim();
      if (!v) return;
      p.set(chave, v);
      params[chave] = v;
    };
    por('q', filtro.q);
    por('marca', filtro.marca);
    if (filtro.fase !== 'todas') por('fase', filtro.fase);
    por('polos', filtro.polos);
    por('ranhuras', filtro.ranhuras);
    if (filtro.ordem !== 'marca') p.set('ordem', filtro.ordem);
    if (pagina > 1) p.set('pagina', String(pagina));
    substituir(`acervo${p.toString() ? `?${p}` : ''}`);
    setCarregando(true);
    setErro(null);
    listarAcervo(params)
      .then((r: Resposta) => vivo && setDados(r))
      .catch((e) => vivo && setErro(mensagemDeErro(e)))
      .finally(() => vivo && setCarregando(false));
    return () => {
      vivo = false;
    };
  }, [filtro, pagina, recarga, substituir]);

  const carregar = () => setRecarga((n) => n + 1);
  // O mesmo cálculo da ficha aberta (uns 10 ms por página): a lista não promete desenho que a ficha não faz.
  const estados = React.useMemo(() => new Map((dados?.itens ?? []).map((i) => [i.id, analisarAcervo(i).estado])), [dados]);
  const temFiltro = !!(filtro.q.trim() || filtro.marca.trim() || filtro.fase !== 'todas' || filtro.polos || filtro.ranhuras);
  const limpar = () => {
    const vazio: Filtro = { q: '', marca: '', fase: 'todas', polos: '', ranhuras: '', ordem: campos.ordem };
    setCampos(vazio);
    setFiltro(vazio);
    setPagina(1);
  };

  const topo = (
    <Cabecalho
      titulo="Acervo"
      texto="As fichas de fábrica que o app usa para achar e desenhar motores. Só para ver: nada aqui muda o acervo."
      acoes={
        <Botao icone={<RefreshCw />} carregando={carregando && !!dados} onClick={carregar}>
          Atualizar
        </Botao>
      }
    />
  );
  const ferramentas = (
    <div className="mb-4 grid gap-3">
      <BarraFerramentas className="mb-0">
        <Busca valor={campos.q} aoDigitar={(q) => mudar({ q })} placeholder="Marca, carcaça, potência ou aplicação" />
        {dados ? (
          <span className="num text-[13px] text-mudo">
            {numero(dados.total)} {dados.total === 1 ? 'ficha' : 'fichas'} · por {filtro.ordem === 'potencia' ? 'potência' : 'marca'}
          </span>
        ) : null}
      </BarraFerramentas>
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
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
        <Filtros
          rotulo="Ordem"
          opcoes={[
            { valor: 'marca', texto: 'Por marca' },
            { valor: 'potencia', texto: 'Por potência' },
          ]}
          valor={campos.ordem}
          aoMudar={(ordem) => mudar({ ordem }, true)}
        />
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(120px,1fr))] items-end gap-3 sm:max-w-[560px]">
        <Campo id="acervo-marca" rotulo="Marca" valor={campos.marca} aoDigitar={(marca) => mudar({ marca })} max={60} placeholder="WEG, Eberle…" />
        <Campo id="acervo-polos" rotulo="Polos" valor={campos.polos} aoDigitar={(polos) => mudar({ polos })} filtro={soDigitos(2)} modo="numeric" placeholder="4" />
        <Campo id="acervo-ranhuras" rotulo="Ranhuras" valor={campos.ranhuras} aoDigitar={(ranhuras) => mudar({ ranhuras })} filtro={soDigitos(3)} modo="numeric" placeholder="36" />
      </div>
      {temFiltro ? (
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
                <Th>Ficha</Th>
                <Th larga>Fase e tensão</Th>
                <Th larga>Desenho</Th>
                <Th larga direita>
                  <span className="sr-only">Abrir</span>
                </Th>
              </tr>
            </thead>
            <tbody>
              {dados.itens.map((i) => (
                <LinhaClicavel key={i.id} rotulo={tituloAcervo(i)} aoAbrir={() => ir(`ficha/${encodeURIComponent(i.id)}`)}>
                  <Td className="max-w-0 min-w-[220px]">
                    <Celula
                      antes={<Foto src={urlFotoAcervo(i.foto, 'mini')} className="size-11 shrink-0 rounded-lg border border-borda object-contain" />}
                      titulo={tituloAcervo(i)}
                      sub={especAcervo(i) || i.aplicacao || 'Sem dados do núcleo'}
                    />
                  </Td>
                  <Td larga className="text-texto2">
                    {[faseNome(i.fase), tensaoTexto(i.tensao)].filter(Boolean).join(' · ') || <span className="text-mudo">—</span>}
                  </Td>
                  <Td larga className="whitespace-nowrap text-texto2">
                    {estados.get(i.id) === 'pronto' ? 'Desenha' : <span className="text-mudo">{estados.get(i.id) === 'sem-desenho' ? 'Sem desenho' : 'Ficha incompleta'}</span>}
                  </Td>
                  <SetaLinha />
                </LinhaClicavel>
              ))}
            </tbody>
          </Tabela>
        ) : (
          <Vazio
            icone={temFiltro ? <Search /> : <Library />}
            titulo={temFiltro ? 'Nenhuma ficha encontrada' : 'O acervo está vazio'}
            texto={temFiltro ? 'Mude a busca ou os filtros.' : 'O acervo é gravado no servidor pelo seed (npm run seed:acervo).'}
            acao={temFiltro ? <Botao onClick={limpar}>Limpar busca e filtros</Botao> : undefined}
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
