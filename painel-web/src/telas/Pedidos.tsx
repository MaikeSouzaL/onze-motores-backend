/** Pedidos de ficha dos usuários, separados em pendentes e respondidos (ADM-05 do app). */
import * as React from 'react';
import { ClipboardList, RefreshCw } from 'lucide-react';
import { listarPedidos, listarUsuarios } from '@/lib/api';
import { dataBR, nomeDoUsuario, numero, quando, semAcento, situacaoDoPedido, TEXTO_PEDIDO, type UsuarioLista } from '@/lib/util';
import { useCarregar } from '@/lib/usarDados';
import { useRoteador } from '@/roteador';
import { usePainel } from '@/contexto';
import { Botao } from '@/components/ui/botao';
import { Cartao } from '@/components/ui/cartao';
import { Esqueleto, FalhaAoCarregar, Vazio } from '@/components/ui/diversos';
import { Selo } from '@/components/ui/selo';
import { Segmentado } from '@/components/ui/segmentado';
import { Celula, LinhaClicavel, SetaLinha, Tabela, Td, Th } from '@/components/ui/tabela';
import { BarraFerramentas, Busca, Cabecalho } from '@/components/pagina';

export const faseDe = (v: unknown) => (/^mono/i.test(String(v ?? '')) ? 'Monofásico' : /^tri/i.test(String(v ?? '')) ? 'Trifásico' : '');

type Aba = 'pendentes' | 'respondidos';
/* eslint-disable @typescript-eslint/no-explicit-any */
type Pedido = any;

export default function Pedidos() {
  const { rota, ir, substituir } = useRoteador();
  const { definirContadores } = usePainel();
  const [aba, setAba] = React.useState<Aba>(rota.query.get('aba') === 'respondidos' ? 'respondidos' : 'pendentes');
  const [q, setQ] = React.useState('');
  const { dados, erro, carregando, carregar } = useCarregar(async () => {
    const [pedidos, usuarios] = await Promise.all([listarPedidos(), listarUsuarios().catch(() => [] as UsuarioLista[])]);
    const nomes: Record<string, string> = {};
    for (const u of usuarios as UsuarioLista[]) nomes[u.uid] = nomeDoUsuario(u);
    definirContadores({ pedidos: (pedidos as Pedido[]).filter((p) => situacaoDoPedido(p.status) === 'aguardando').length });
    return { pedidos: pedidos as Pedido[], nomes };
  });

  const topo = (
    <Cabecalho
      titulo="Pedidos de ficha"
      texto="Fichas que os usuários pediram e não acharam no acervo. Quem pediu vê a sua resposta no aviso do app."
      acoes={
        <Botao icone={<RefreshCw />} carregando={carregando && !!dados} onClick={carregar}>
          Atualizar
        </Botao>
      }
    />
  );
  if (!dados)
    return (
      <>
        {topo}
        {erro ? <FalhaAoCarregar mensagem={erro} tentar={carregar} /> : <Esqueleto linhas={6} />}
      </>
    );
  const { pedidos, nomes } = dados;
  const pendentes = pedidos.filter((p) => situacaoDoPedido(p.status) === 'aguardando').length;
  const busca = semAcento(q.trim());
  const lista = pedidos.filter((p) => {
    if ((aba === 'pendentes') !== (situacaoDoPedido(p.status) === 'aguardando')) return false;
    if (!busca) return true;
    const m = p.motorDados ?? {};
    return semAcento(`${m.modelo ?? ''} ${m.marca ?? ''} ${nomes[p.uid] ?? ''}`).includes(busca);
  });

  return (
    <div className="animate-subir">
      {topo}
      <BarraFerramentas>
        <Segmentado
          rotulo="Situação"
          opcoes={[
            { valor: 'pendentes', texto: pendentes > 0 ? `Pendentes · ${numero(pendentes)}` : 'Pendentes' },
            { valor: 'respondidos', texto: 'Respondidos' },
          ]}
          valor={aba}
          aoMudar={(v) => {
            setAba(v);
            substituir(v === 'respondidos' ? 'pedidos?aba=respondidos' : 'pedidos');
          }}
        />
        <Busca valor={q} aoDigitar={setQ} placeholder="Modelo, marca ou quem pediu" />
      </BarraFerramentas>
      <Cartao>
        {lista.length ? (
          <Tabela>
            <thead>
              <tr>
                <Th>Motor</Th>
                <Th larga>Quem pediu</Th>
                <Th larga>Quando</Th>
                <Th>Situação</Th>
                <Th larga>
                  <span className="sr-only">Abrir</span>
                </Th>
              </tr>
            </thead>
            <tbody>
              {lista.map((p) => {
                const m = p.motorDados ?? {};
                const sit = situacaoDoPedido(p.status);
                const detalhe = [faseDe(m.faseTipo), m.quantidadeCanais ? `${m.quantidadeCanais} ranhuras` : '', m.marca ?? ''].filter(Boolean).join(' · ');
                return (
                  <LinhaClicavel key={p._id} rotulo={String(m.modelo || 'Pedido sem modelo')} aoAbrir={() => ir(`pedido/${encodeURIComponent(p._id)}`)}>
                    <Td className="max-w-0 min-w-[180px]">
                      <Celula titulo={String(m.modelo || 'Pedido sem modelo')} sub={detalhe} />
                    </Td>
                    <Td larga className="text-texto2">
                      {nomes[p.uid] ?? 'Usuário'}
                    </Td>
                    <Td larga className="whitespace-nowrap text-texto2" title={dataBR(p.createdAt)}>
                      {quando(p.createdAt)}
                    </Td>
                    <Td>
                      <Selo forte={sit === 'aguardando'}>{TEXTO_PEDIDO[sit]}</Selo>
                    </Td>
                    <SetaLinha />
                  </LinhaClicavel>
                );
              })}
            </tbody>
          </Tabela>
        ) : (
          <Vazio
            icone={<ClipboardList />}
            titulo={busca ? 'Nenhum pedido encontrado' : aba === 'pendentes' ? 'Nenhum pedido pendente' : 'Nenhum pedido respondido'}
            texto={busca ? 'Mude a busca.' : aba === 'pendentes' ? 'Quando um usuário pedir uma ficha, ela aparece aqui.' : 'Os pedidos que você responder ficam aqui.'}
          />
        )}
      </Cartao>
    </div>
  );
}
