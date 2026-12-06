/**
 * Motores: todos os motores guardados no app, de todas as contas, com busca no servidor.
 * O motor novo vai para a conta do admin (quem tiver "Motores de outras contas" ligado vê).
 */
import * as React from 'react';
import { ChevronLeft, ChevronRight, Cog, Plus, RefreshCw, Search } from 'lucide-react';
import { listarMotores } from '@/lib/api';
import { dataBR, dataCurta, fotoReduzida, mensagemDeErro, numero } from '@/lib/util';
import { useRoteador } from '@/roteador';
import { Botao } from '@/components/ui/botao';
import { Cartao } from '@/components/ui/cartao';
import { Aviso, Esqueleto, FalhaAoCarregar, Vazio } from '@/components/ui/diversos';
import { Selo } from '@/components/ui/selo';
import { Filtros } from '@/components/ui/segmentado';
import { Celula, LinhaClicavel, SetaLinha, Tabela, Td, Th } from '@/components/ui/tabela';
import { BarraFerramentas, Busca, Cabecalho } from '@/components/pagina';
import { Foto } from '@/components/foto';

const LIMITE = 50;

export type MotorLista = {
  id: string;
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
};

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
type Resposta = { itens: MotorLista[]; total: number; limite: number };

export default function Motores() {
  const { rota, ir, substituir } = useRoteador();
  const uid = rota.query.get('uid') ?? '';
  const [dono, setDono] = React.useState<Dono>(rota.query.get('dono') === 'admin' ? 'admin' : uid ? 'uid' : 'todos');
  const [q, setQ] = React.useState(rota.query.get('q') ?? '');
  const [qBusca, setQBusca] = React.useState(q);
  const [pagina, setPagina] = React.useState(Math.max(1, Number(rota.query.get('pagina')) || 1));
  const [dados, setDados] = React.useState<Resposta | null>(null);
  const [erro, setErro] = React.useState<string | null>(null);
  const [carregando, setCarregando] = React.useState(true);
  const [recarga, setRecarga] = React.useState(0);

  // A busca vai ao servidor 350 ms depois da última tecla.
  React.useEffect(() => {
    if (q === qBusca) return;
    const t = setTimeout(() => {
      setQBusca(q);
      setPagina(1);
    }, 350);
    return () => clearTimeout(t);
  }, [q, qBusca]);

  React.useEffect(() => {
    let vivo = true;
    const p = new URLSearchParams();
    if (dono === 'admin') p.set('dono', 'admin');
    if (dono === 'uid' && uid) p.set('uid', uid);
    if (qBusca.trim()) p.set('q', qBusca.trim());
    if (pagina > 1) p.set('pagina', String(pagina));
    substituir(`motores${p.toString() ? `?${p}` : ''}`);
    const params: Record<string, unknown> = { pagina, limite: LIMITE };
    if (qBusca.trim()) params.q = qBusca.trim();
    if (dono === 'admin') params.dono = 'admin';
    if (dono === 'uid' && uid) params.uid = uid;
    setCarregando(true);
    setErro(null);
    listarMotores(params)
      .then((r: Resposta) => vivo && setDados(r))
      .catch((e) => vivo && setErro(mensagemDeErro(e)))
      .finally(() => vivo && setCarregando(false));
    return () => {
      vivo = false;
    };
  }, [dono, uid, qBusca, pagina, recarga, substituir]);

  const carregar = () => setRecarga((n) => n + 1);
  const opcoes: Array<{ valor: Dono; texto: string }> = [
    { valor: 'todos', texto: 'Todas as contas' },
    { valor: 'admin', texto: 'Da minha conta' },
  ];
  if (uid) opcoes.push({ valor: 'uid', texto: dados?.itens?.[0]?.dono?.nome ? `De ${dados.itens[0].dono.nome}` : 'De uma pessoa' });

  const topo = (
    <Cabecalho
      titulo="Motores"
      texto='Todos os motores guardados no app. O motor que você cadastra aqui fica na sua conta; quem tiver "Motores de outras contas" ligado também vê.'
      acoes={
        <>
          <Botao icone={<RefreshCw />} carregando={carregando && !!dados} onClick={carregar}>
            Atualizar
          </Botao>
          <Botao tipo="primario" icone={<Plus />} href="#/motor/novo">
            Adicionar motor
          </Botao>
        </>
      }
    />
  );
  const ferramentas = (
    <>
      <BarraFerramentas>
        <Busca valor={q} aoDigitar={setQ} placeholder="Marca, modelo, potência, tensão ou etiqueta" />
        {dados ? (
          <span className="num text-[13px] text-mudo">
            {numero(dados.total)} {dados.total === 1 ? 'motor' : 'motores'} · mais recentes primeiro
          </span>
        ) : null}
      </BarraFerramentas>
      <Filtros
        className="mb-4"
        rotulo="De quem"
        opcoes={opcoes}
        valor={dono}
        aoMudar={(v) => {
          setDono(v);
          setPagina(1);
        }}
      />
    </>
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
  const buscando = !!qBusca.trim();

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
                <Th>Conta</Th>
                <Th larga>Atualizado</Th>
                <Th larga direita>
                  <span className="sr-only">Abrir</span>
                </Th>
              </tr>
            </thead>
            <tbody>
              {dados.itens.map((m) => (
                <LinhaClicavel key={m.id} rotulo={nomeDoMotor(m)} aoAbrir={() => ir(`motor/${encodeURIComponent(m.id)}`)}>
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
                  <Td className="max-w-[200px]">{m.dono.eu ? <Selo forte>Sua conta</Selo> : <span className="block truncate text-texto2">{m.dono.nome || m.dono.email || 'Conta apagada'}</span>}</Td>
                  <Td larga className="num whitespace-nowrap text-texto2" title={dataBR(m.atualizadoEm)}>
                    {dataCurta(m.atualizadoEm)}
                  </Td>
                  <SetaLinha />
                </LinhaClicavel>
              ))}
            </tbody>
          </Tabela>
        ) : (
          <Vazio
            icone={buscando ? <Search /> : <Cog />}
            titulo={buscando ? 'Nenhum motor encontrado' : dono === 'admin' ? 'Nenhum motor na sua conta' : 'Nenhum motor guardado'}
            texto={buscando ? 'Mude a busca ou o filtro.' : 'Cadastre o primeiro motor por aqui.'}
            acao={
              buscando ? (
                <Botao
                  onClick={() => {
                    setQ('');
                    setQBusca('');
                    setPagina(1);
                  }}
                >
                  Limpar busca
                </Botao>
              ) : (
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
