/** Usuários: busca por nome ou e-mail e filtro pela situação do plano (ADM-03 do app). */
import * as React from 'react';
import { RefreshCw, Search } from 'lucide-react';
import { listarUsuarios } from '@/lib/api';
import { dataCurta, descricaoDoPlano, nomeDoUsuario, numero, semAcento, situacaoDoUsuario, type Situacao, type UsuarioLista } from '@/lib/util';
import { useCarregar } from '@/lib/usarDados';
import { useRoteador } from '@/roteador';
import { Botao } from '@/components/ui/botao';
import { Cartao } from '@/components/ui/cartao';
import { Avatar, Esqueleto, FalhaAoCarregar, Vazio } from '@/components/ui/diversos';
import { Selo } from '@/components/ui/selo';
import { Filtros } from '@/components/ui/segmentado';
import { Celula, LinhaClicavel, SetaLinha, Tabela, Td, Th } from '@/components/ui/tabela';
import { BarraFerramentas, Busca, Cabecalho } from '@/components/pagina';

type Filtro = 'todos' | Situacao;
const FILTROS: Array<{ valor: Filtro; texto: string }> = [
  { valor: 'todos', texto: 'Todos' },
  { valor: 'pago', texto: 'Pagantes' },
  { valor: 'gratis', texto: 'Gratuito' },
  { valor: 'teste', texto: 'Teste' },
  { valor: 'atraso', texto: 'Em atraso' },
  { valor: 'cancelada', texto: 'Canceladas' },
  { valor: 'admin', texto: 'Admins' },
];
const PAGINA = 100;

type Linha = UsuarioLista & { _sit: Situacao; _busca: string };

export default function Usuarios() {
  const { rota, ir, substituir } = useRoteador();
  const [filtro, setFiltro] = React.useState<Filtro>(() => {
    const f = rota.query.get('filtro');
    return FILTROS.some((x) => x.valor === f) ? (f as Filtro) : 'todos';
  });
  const [q, setQ] = React.useState(rota.query.get('q') ?? '');
  const [mostrar, setMostrar] = React.useState(PAGINA);
  const {
    dados: lista,
    erro,
    carregando,
    carregar,
  } = useCarregar<Linha[]>(async () => (await listarUsuarios()).map((u: UsuarioLista) => ({ ...u, _sit: situacaoDoUsuario(u), _busca: semAcento(`${u.name ?? ''} ${u.email ?? ''}`) })));

  // Guarda busca e filtro no endereço (voltar da tela do usuário mantém a lista como estava).
  React.useEffect(() => {
    const p = new URLSearchParams();
    if (filtro !== 'todos') p.set('filtro', filtro);
    if (q.trim()) p.set('q', q.trim());
    substituir(`usuarios${p.toString() ? `?${p}` : ''}`);
    setMostrar(PAGINA);
  }, [filtro, q, substituir]);

  const topo = (
    <Cabecalho
      titulo="Usuários"
      texto="Toque em uma pessoa para ver o plano, os motores, os pedidos e conceder plano."
      acoes={
        <Botao icone={<RefreshCw />} carregando={carregando && !!lista} onClick={carregar}>
          Atualizar
        </Botao>
      }
    />
  );
  if (!lista)
    return (
      <>
        {topo}
        {erro ? <FalhaAoCarregar mensagem={erro} tentar={carregar} /> : <Esqueleto linhas={8} />}
      </>
    );

  const busca = semAcento(q.trim());
  const contagem = Object.fromEntries(FILTROS.map((f) => [f.valor, f.valor === 'todos' ? lista.length : lista.filter((u) => u._sit === f.valor).length]));
  const filtrada = lista.filter((u) => (filtro === 'todos' || u._sit === filtro) && (!busca || u._busca.includes(busca)));
  const visiveis = filtrada.slice(0, mostrar);

  return (
    <div className="animate-subir">
      {topo}
      <BarraFerramentas>
        <Busca valor={q} aoDigitar={setQ} placeholder="Nome ou e-mail" />
        <span className="num text-[13px] text-mudo">
          {numero(filtrada.length)} {filtrada.length === 1 ? 'usuário' : 'usuários'} · mais recentes primeiro
        </span>
      </BarraFerramentas>
      <Filtros className="mb-4" rotulo="Situação do plano" opcoes={FILTROS.map((f) => ({ ...f, n: contagem[f.valor] }))} valor={filtro} aoMudar={setFiltro} />
      <Cartao>
        {filtrada.length ? (
          <Tabela>
            <thead>
              <tr>
                <Th>Pessoa</Th>
                <Th>Plano</Th>
                <Th larga>Cadastro</Th>
                <Th larga direita>
                  <span className="sr-only">Abrir</span>
                </Th>
              </tr>
            </thead>
            <tbody>
              {visiveis.map((u) => {
                const nome = nomeDoUsuario(u);
                const plano = descricaoDoPlano(u);
                return (
                  <LinhaClicavel key={u.uid} rotulo={`${nome}, ${plano}`} aoAbrir={() => ir(`usuario/${encodeURIComponent(u.uid)}`)}>
                    <Td className="max-w-0 min-w-[200px]">
                      <Celula antes={<Avatar nome={nome} foto={u.photoUrl} />} titulo={nome} sub={u.email ?? ''} />
                    </Td>
                    <Td>
                      {u._sit === 'atraso' ? (
                        <Selo erro>{plano}</Selo>
                      ) : u._sit === 'pago' || u._sit === 'admin' ? (
                        <Selo forte>{plano}</Selo>
                      ) : (
                        <span className="whitespace-nowrap text-texto2">{plano}</span>
                      )}
                    </Td>
                    <Td larga className="num whitespace-nowrap text-texto2">
                      {dataCurta(u.createdAt)}
                    </Td>
                    <SetaLinha />
                  </LinhaClicavel>
                );
              })}
            </tbody>
          </Tabela>
        ) : (
          <Vazio
            icone={<Search />}
            titulo="Nenhum usuário encontrado"
            texto="Mude a busca ou o filtro."
            acao={
              <Botao
                onClick={() => {
                  setQ('');
                  setFiltro('todos');
                }}
              >
                Limpar filtros
              </Botao>
            }
          />
        )}
      </Cartao>
      {filtrada.length > visiveis.length ? (
        <div className="mt-4 flex justify-center">
          <Botao onClick={() => setMostrar((m) => m + PAGINA)}>Mostrar mais ({numero(filtrada.length - visiveis.length)} restantes)</Botao>
        </div>
      ) : null}
    </div>
  );
}
