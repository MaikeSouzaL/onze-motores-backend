/**
 * Pedidos de exclusão feitos pela página pública /excluir-conta, por quem não consegue entrar no app (ADM-09 do app).
 * A Google Play exige esse caminho fora do app; quem está no app exclui sozinho em Perfil › Excluir minha conta.
 */
import * as React from 'react';
import { RefreshCw, UserX } from 'lucide-react';
import { listarExclusoes, concluirExclusao } from '@/lib/api';
import { dataBR, mensagemDeErro, numero, quando } from '@/lib/util';
import { useCarregar } from '@/lib/usarDados';
import { usePainel } from '@/contexto';
import { Botao } from '@/components/ui/botao';
import { Cartao } from '@/components/ui/cartao';
import { Dados, Esqueleto, FalhaAoCarregar, Vazio } from '@/components/ui/diversos';
import { Selo } from '@/components/ui/selo';
import { Segmentado } from '@/components/ui/segmentado';
import { LinhaClicavel, SetaLinha, Tabela, Td, Th } from '@/components/ui/tabela';
import { BarraFerramentas, Cabecalho } from '@/components/pagina';
import { abrirDialogo, avisar, confirmar } from '@/components/dialogos';

const SITUACAO: Record<string, string> = { pendente: 'Pendente', concluido: 'Resolvido', 'nao-encontrado': 'Sem conta' };

type Exclusao = { _id: string; email: string; status: string; createdAt?: string; origem?: string; motivo?: string; concluidoEm?: string; uid?: string };

export default function Exclusoes() {
  const { definirContadores } = usePainel();
  const [aba, setAba] = React.useState<'pendentes' | 'resolvidos'>('pendentes');
  const {
    dados: lista,
    setDados,
    erro,
    carregando,
    carregar,
  } = useCarregar<Exclusao[]>(async () => {
    const l = (await listarExclusoes()) as Exclusao[];
    definirContadores({ exclusoes: l.filter((p) => p.status === 'pendente').length });
    return l;
  });

  async function concluir(p: Exclusao, apagarDados: boolean) {
    const ok = await confirmar(
      apagarDados
        ? {
            titulo: 'Apagar a conta e os dados?',
            texto: `Apaga a conta de ${p.email}, os motores, documentos, clientes e fotos. Não tem volta. Se o e-mail não tiver conta, o pedido fica como "Sem conta".`,
            ok: 'Apagar tudo',
            cancelar: 'Voltar',
            perigo: true,
          }
        : { titulo: 'Marcar como resolvido?', texto: 'Nada é apagado. Use quando já resolveu com a pessoa por outro caminho.', ok: 'Marcar', cancelar: 'Voltar' },
    );
    if (!ok) return false;
    try {
      const novo = (await concluirExclusao(p._id, apagarDados)) as Exclusao;
      setDados((antes) => {
        const l = (antes ?? []).map((x) => (x._id === novo._id ? novo : x));
        definirContadores({ exclusoes: l.filter((x) => x.status === 'pendente').length });
        return l;
      });
      avisar(novo.status === 'nao-encontrado' ? 'Nenhuma conta com esse e-mail. Pedido encerrado.' : apagarDados ? 'Conta e dados apagados.' : 'Pedido marcado como resolvido.');
      return true;
    } catch (e) {
      avisar(mensagemDeErro(e, 'Não foi possível concluir agora. Nada foi apagado.'), { erro: true });
      return false;
    }
  }

  function abrir(p: Exclusao) {
    const pendente = p.status === 'pendente';
    abrirDialogo<string>({
      titulo: 'Pedido de exclusão',
      gaveta: true,
      corpo: (
        <div>
          <div className="overflow-hidden rounded-xl border border-borda">
            <Dados
              linhas={[
                ['E-mail', <span className="break-all">{p.email}</span>],
                ['Pedido em', dataBR(p.createdAt)],
                ['Situação', SITUACAO[p.status] ?? p.status],
                p.origem ? ['Origem', p.origem === 'app' ? 'App' : 'Site'] : null,
                p.motivo ? ['Motivo', p.motivo] : null,
                p.concluidoEm ? ['Concluído em', dataBR(p.concluidoEm)] : null,
                p.uid ? ['Conta', <code className="text-xs break-all">{p.uid}</code>] : null,
              ]}
            />
          </div>
          {pendente ? (
            <p className="m-0 mt-4 text-sm leading-6 text-texto2">Responda em até 30 dias. "Apagar a conta e os dados" apaga tudo da conta com este e-mail; "Marcar como resolvido" não apaga nada.</p>
          ) : null}
        </div>
      ),
      botoes: pendente
        ? [
            { texto: 'Marcar como resolvido', valor: 'resolver', tipo: 'secundario' },
            { texto: 'Apagar a conta e os dados', valor: 'apagar', tipo: 'perigo-cheio' },
          ]
        : [{ texto: 'Fechar', valor: null }],
      aoConfirmar: (valor) => concluir(p, valor === 'apagar'),
    });
  }

  const topo = (
    <Cabecalho
      titulo="Pedidos de exclusão"
      texto="Pedidos feitos pela página de exclusão do site, por quem não consegue entrar no app. Responda em até 30 dias."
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
        {erro ? <FalhaAoCarregar mensagem={erro} tentar={carregar} /> : <Esqueleto linhas={5} />}
      </>
    );
  const pendentes = lista.filter((p) => p.status === 'pendente').length;
  const visiveis = lista.filter((p) => (aba === 'pendentes') === (p.status === 'pendente'));

  return (
    <div className="animate-subir">
      {topo}
      <BarraFerramentas>
        <Segmentado
          rotulo="Situação"
          opcoes={[
            { valor: 'pendentes', texto: pendentes > 0 ? `Pendentes · ${numero(pendentes)}` : 'Pendentes' },
            { valor: 'resolvidos', texto: 'Resolvidos' },
          ]}
          valor={aba}
          aoMudar={setAba}
        />
      </BarraFerramentas>
      <Cartao>
        {visiveis.length ? (
          <Tabela>
            <thead>
              <tr>
                <Th>E-mail</Th>
                <Th larga>Motivo</Th>
                <Th larga>Quando</Th>
                <Th>Situação</Th>
                <Th larga>
                  <span className="sr-only">Abrir</span>
                </Th>
              </tr>
            </thead>
            <tbody>
              {visiveis.map((p) => (
                <LinhaClicavel key={p._id} rotulo={p.email} aoAbrir={() => abrir(p)}>
                  <Td className="max-w-0 min-w-[160px]">
                    <span className="block truncate font-medium text-texto">{p.email}</span>
                  </Td>
                  <Td larga className="max-w-[280px] truncate text-texto2">
                    {p.motivo || <span className="text-mudo">—</span>}
                  </Td>
                  <Td larga className="whitespace-nowrap text-texto2" title={dataBR(p.createdAt)}>
                    {quando(p.createdAt)}
                  </Td>
                  <Td>
                    <Selo forte={p.status === 'pendente'}>{SITUACAO[p.status] ?? p.status}</Selo>
                  </Td>
                  <SetaLinha />
                </LinhaClicavel>
              ))}
            </tbody>
          </Tabela>
        ) : (
          <Vazio
            icone={<UserX />}
            titulo={aba === 'pendentes' ? 'Nenhum pedido pendente' : 'Nenhum pedido resolvido'}
            texto={aba === 'pendentes' ? 'Quando alguém pedir a exclusão pelo site, o pedido aparece aqui.' : 'Os pedidos que você concluir ficam aqui.'}
          />
        )}
      </Cartao>
    </div>
  );
}
