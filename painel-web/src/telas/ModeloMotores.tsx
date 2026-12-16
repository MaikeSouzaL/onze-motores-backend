/**
 * IA de motores (16/12/2026): o modelo que o servidor treina com todas as fichas do acervo e os motores cadastrados.
 * Treina de novo sozinho quando entram motores; aqui o admin vê as versões, quanto cada uma acerta em motores que
 * ela não viu no treino (contra a conta só pela física) e pode mandar treinar agora.
 */
import * as React from 'react';
import { BrainCircuit, RefreshCw } from 'lucide-react';
import { api } from '@/lib/api';
import { dataBR, mensagemDeErro, numero, quando } from '@/lib/util';
import { useCarregar } from '@/lib/usarDados';
import { Botao } from '@/components/ui/botao';
import { Cartao, CartaoCorpo, CartaoTopo } from '@/components/ui/cartao';
import { Dados, Esqueleto, FalhaAoCarregar, Vazio } from '@/components/ui/diversos';
import { Selo } from '@/components/ui/selo';
import { Tabela, Td, Th } from '@/components/ui/tabela';
import { Cabecalho } from '@/components/pagina';
import { avisar } from '@/components/dialogos';

type Medida = { amostras: number; pulado?: string; erroTipico?: number; acerto?: number; erroRanhuras?: number; base?: { erroTipico?: number; acerto?: number; erroRanhuras?: number } };
type Metricas = Record<'tri' | 'mono', Record<string, Medida>>;
type Amostras = { total?: number; acervo?: number; usuario?: number; repetidos?: number; semUso?: number };
type Versao = { versao: number; situacao: 'ativo' | 'reserva' | 'recusado'; motivo?: string; recusa?: string; treinadoEm?: string; duracaoMs?: number; amostras?: Amostras; metricas?: Metricas; tamanho?: number };
type Estado = {
  pronto: boolean;
  ativo: { versao: number; treinadoEm: string; motores: number | null; amostras?: Amostras; metricas?: Metricas } | null;
  treinando: boolean;
  andamento: string;
  versoes: Versao[];
  ultimoErro: { em: string; mensagem: string } | null;
  proximaConferencia: string | null;
  desligado: boolean;
  soAcervo: boolean;
};

const ALVO: Record<string, string> = {
  espiras: 'Espiras',
  inducao: 'Indução no entreferro',
  cobre: 'Fio (cobre na ranhura)',
  passo: 'Passo',
  dupla: 'Camada dupla',
  ramos: 'Ramos em paralelo',
  auxEspiras: 'Espiras do auxiliar',
  auxFio: 'Fio do auxiliar',
  capacitor: 'Capacitor',
  potencia: 'Potência pela medida',
  corrente: 'Corrente pela potência',
};
const SITUACAO: Record<Versao['situacao'], string> = { ativo: 'Em uso', reserva: 'Reserva', recusado: 'Recusada' };
const pct = (x: number) => `${(x * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} %`;

function textoMedida(m: { erroTipico?: number; acerto?: number; erroRanhuras?: number } | undefined): string {
  if (!m) return '—';
  if (m.erroTipico !== undefined) return `erra ${pct(m.erroTipico)}`;
  if (m.acerto !== undefined) return `acerta ${pct(m.acerto)}${m.erroRanhuras !== undefined ? ` (±${m.erroRanhuras.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} ranhura)` : ''}`;
  return '—';
}

function TabelaMetricas({ metricas }: { metricas: Metricas }) {
  const linhas = (['tri', 'mono'] as const).flatMap((tipo) => Object.entries(metricas[tipo] ?? {}).map(([alvo, m]) => ({ tipo, alvo, m })));
  return (
    <Tabela>
      <thead>
        <tr>
          <Th>O que ela prevê</Th>
          <Th>Com a IA</Th>
          <Th larga>Sem a IA</Th>
          <Th larga>Motores</Th>
        </tr>
      </thead>
      <tbody>
        {linhas.map(({ tipo, alvo, m }) => (
          <tr key={tipo + alvo} className="border-t border-borda">
            <Td>
              <span className="font-medium text-texto">{ALVO[alvo] ?? alvo}</span> <span className="text-mudo">· {tipo === 'tri' ? 'trifásico' : 'monofásico'}</span>
            </Td>
            <Td className="whitespace-nowrap">{m.pulado ? <span className="text-mudo">poucos motores</span> : textoMedida(m)}</Td>
            <Td larga className="whitespace-nowrap text-texto2">
              {m.pulado ? '—' : textoMedida(m.base)}
            </Td>
            <Td larga className="text-texto2">
              {numero(m.amostras)}
            </Td>
          </tr>
        ))}
      </tbody>
    </Tabela>
  );
}

export default function ModeloMotores() {
  const { dados: e, erro, carregando, carregar } = useCarregar<Estado>(async () => (await api.get('/v2/admin/modelo-motores')) as Estado);
  const [pedindo, setPedindo] = React.useState(false);

  // Enquanto treina, acompanha sozinho a cada 5 s
  React.useEffect(() => {
    if (!e?.treinando) return;
    const r = setInterval(carregar, 5000);
    return () => clearInterval(r);
  }, [e?.treinando, carregar]);

  async function treinar() {
    setPedindo(true);
    try {
      const r = (await api.post('/v2/admin/modelo-motores/treinar')) as { message?: string };
      avisar(r.message ?? 'O treino começou.');
      await carregar();
    } catch (x) {
      avisar(mensagemDeErro(x, 'Não deu para começar o treino agora.'), { erro: true });
    } finally {
      setPedindo(false);
    }
  }

  const topo = (
    <Cabecalho
      titulo="IA de motores"
      texto="Aprende com todas as fichas do acervo e com os motores que os usuários cadastram. Treina de novo sozinha quando entram motores: confere a cada 10 minutos e espera 5 minutos sem mudança. Uma versão nova só entra no lugar da atual se acertar mais que a conta só pela física e não piorar."
      acoes={
        <>
          <Botao icone={<RefreshCw />} carregando={carregando && !!e} onClick={carregar}>
            Atualizar
          </Botao>
          <Botao tipo="primario" icone={<BrainCircuit />} carregando={pedindo} disabled={!!e?.treinando} onClick={treinar}>
            {e?.treinando ? 'Treinando…' : 'Treinar agora'}
          </Botao>
        </>
      }
    />
  );
  if (!e)
    return (
      <>
        {topo}
        {erro ? <FalhaAoCarregar mensagem={erro} tentar={carregar} /> : <Esqueleto linhas={6} />}
      </>
    );

  const a = e.ativo;
  return (
    <div className="animate-subir space-y-4">
      {topo}
      {e.treinando ? (
        <Cartao>
          <CartaoCorpo>
            <p className="m-0 text-sm text-texto">Treinando agora{e.andamento ? `: ${e.andamento}` : '…'}</p>
            <p className="m-0 mt-1 text-xs text-mudo">Leva alguns minutos. O app continua usando a versão atual até a nova ficar pronta.</p>
          </CartaoCorpo>
        </Cartao>
      ) : null}
      {e.ultimoErro ? (
        <Cartao>
          <CartaoCorpo>
            <p className="m-0 text-sm text-erro">O último treino falhou ({quando(e.ultimoErro.em)}): {e.ultimoErro.mensagem}</p>
          </CartaoCorpo>
        </Cartao>
      ) : null}
      {!a ? (
        <Cartao>
          <Vazio
            icone={<BrainCircuit />}
            titulo={e.treinando ? 'Primeiro treino em andamento' : 'Ainda sem versão em uso'}
            texto={e.desligado ? 'O treino automático está desligado neste servidor (IA_MOTORES_DESLIGADO=1). Use "Treinar agora".' : 'O primeiro treino começa 1 minuto depois de o servidor subir. Ou use "Treinar agora".'}
          />
        </Cartao>
      ) : (
        <>
          <Cartao>
            <CartaoTopo titulo={`Versão ${a.versao} em uso`} sub={`Treinada ${quando(a.treinadoEm)} (${dataBR(a.treinadoEm)})`} />
            <Dados
              linhas={[
                ['Motores usados no treino', numero(a.amostras?.total ?? a.motores ?? 0)],
                ['Do acervo', numero(a.amostras?.acervo ?? 0)],
                ['Dos usuários', e.soAcervo ? 'fora (IA_MOTORES_SO_ACERVO=1)' : numero(a.amostras?.usuario ?? 0)],
                ['Repetidos (entraram uma vez)', numero(a.amostras?.repetidos ?? 0)],
                ['Sem medidas para aprender', numero(a.amostras?.semUso ?? 0)],
                ['Próxima conferência', e.desligado ? 'treino automático desligado' : e.proximaConferencia ? quando(e.proximaConferencia) : '—'],
              ]}
            />
          </Cartao>
          {a.metricas ? (
            <Cartao>
              <CartaoTopo titulo="Quanto ela acerta" sub="Medido em motores de núcleos que ela não viu no treino. Erro do caso típico (metade dos motores erra menos que isso)." />
              <TabelaMetricas metricas={a.metricas} />
            </Cartao>
          ) : null}
        </>
      )}
      {e.versoes.length ? (
        <Cartao>
          <CartaoTopo titulo="Versões guardadas" sub="Ficam as 5 últimas. Recusada: não acertou o bastante e a versão em uso continuou." />
          <Tabela>
            <thead>
              <tr>
                <Th>Versão</Th>
                <Th>Situação</Th>
                <Th larga>Quando</Th>
                <Th larga>Motores</Th>
                <Th larga>Espiras (tri)</Th>
                <Th larga>Por quê</Th>
              </tr>
            </thead>
            <tbody>
              {e.versoes.map((v) => (
                <tr key={v.versao} className="border-t border-borda">
                  <Td className="font-medium text-texto">{v.versao}</Td>
                  <Td>
                    <Selo forte={v.situacao === 'ativo'} erro={v.situacao === 'recusado'}>
                      {SITUACAO[v.situacao]}
                    </Selo>
                  </Td>
                  <Td larga className="whitespace-nowrap text-texto2" title={dataBR(v.treinadoEm)}>
                    {quando(v.treinadoEm)}
                  </Td>
                  <Td larga className="text-texto2">
                    {numero(v.amostras?.total ?? 0)}
                  </Td>
                  <Td larga className="whitespace-nowrap text-texto2">
                    {textoMedida(v.metricas?.tri?.espiras)}
                  </Td>
                  <Td larga className="max-w-[320px] text-texto2">
                    {v.recusa ?? v.motivo ?? '—'}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Tabela>
        </Cartao>
      ) : null}
    </div>
  );
}
