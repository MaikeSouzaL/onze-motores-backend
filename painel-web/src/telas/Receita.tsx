/** Receita: assinaturas (estimativa pelos preços de hoje), anúncios premiados vistos e os ganhos do AdMob. */
import * as React from 'react';
import { BadgeDollarSign, Link2, Megaphone, RefreshCw, Store, Wallet } from 'lucide-react';
import { lerResumo, lerAdmob, conectarAdmob, desconectarAdmob } from '@/lib/api';
import { dataBR, dinheiro, horaBR, mensagemDeErro, numero, plural, quando } from '@/lib/util';
import { useCarregar } from '@/lib/usarDados';
import { useRoteador } from '@/roteador';
import { Botao } from '@/components/ui/botao';
import { Bloco } from '@/components/ui/cartao';
import { Aviso, Dados, Esqueleto, FalhaAoCarregar, Secao, Vazio } from '@/components/ui/diversos';
import { Selo } from '@/components/ui/selo';
import { Tabela, Td, Th } from '@/components/ui/tabela';
import { Cabecalho, Grade, Rodape } from '@/components/pagina';
import { Kpi } from '@/components/kpi';
import { GraficoArea, GraficoBarras } from '@/components/graficos';
import { avisar, confirmar } from '@/components/dialogos';

const RETORNO: Record<string, [string, boolean]> = {
  ok: ['AdMob conectado. Os ganhos aparecem abaixo.', false],
  cancelado: ['A conexão com o AdMob foi cancelada na Google.', true],
  expirou: ['O pedido de conexão expirou. Tente conectar de novo.', true],
  negado: ['Só um administrador pode conectar o AdMob.', true],
  'nao-configurado': ['O servidor ainda não tem o cliente OAuth do AdMob.', true],
  'sem-conta': ['A conta Google escolhida não tem conta no AdMob. Conecte com a conta dona do app no AdMob.', true],
  'sem-refresh': ['A Google não devolveu a autorização permanente. Tente de novo e aceite todas as permissões.', true],
  erro: ['Não foi possível concluir a conexão com o AdMob. Tente de novo.', true],
};

const FORMATOS: Record<string, string> = {
  BANNER: 'Faixa (banner)',
  INTERSTITIAL: 'Tela cheia',
  REWARDED: 'Premiado',
  REWARDED_INTERSTITIAL: 'Tela cheia premiado',
  APP_OPEN: 'Abertura do app',
  NATIVE: 'Nativo',
  OUTRO: 'Outro',
};

type Ganho = { ganho?: number; impressoes?: number; cliques?: number };
type Admob = {
  erroLeitura?: string;
  configurado?: boolean;
  conectado?: boolean;
  retorno?: string;
  erro?: string;
  publisherId?: string;
  conectadoEm?: string;
  atualizadoEm?: string;
  ganhos?: {
    hoje: Ganho;
    ontem: Ganho;
    seteDias: Ganho;
    mes: Ganho;
    trintaDias: Ganho;
    porDia: Array<{ dia: string; ganho: number }>;
    porFormato: Array<{ formato: string; ganho: number; impressoes: number; cliques: number }>;
  } | null;
};

const KpiGanho = ({ rotulo, v }: { rotulo: string; v: Ganho | undefined }) => (
  <Kpi rotulo={rotulo} valor={dinheiro(v?.ganho ?? 0)} pe={`${numero(v?.impressoes ?? 0)} impressões · ${numero(v?.cliques ?? 0)} cliques`} />
);

const TITULO_ADMOB = 'Ganhos com anúncios (AdMob)';

export default function Receita() {
  const { rota, substituir } = useRoteador();
  const resumo = useCarregar(() => lerResumo());
  const [admob, setAdmob] = React.useState<Admob | undefined>(undefined);
  const [lendoAdmob, setLendoAdmob] = React.useState(false);
  const [conectando, setConectando] = React.useState(false);

  const carregarAdmob = React.useCallback(async (forcar = false) => {
    setLendoAdmob(true);
    try {
      setAdmob(await lerAdmob(forcar));
    } catch (e) {
      setAdmob({ erroLeitura: mensagemDeErro(e, 'Não foi possível ler o AdMob agora.') });
    } finally {
      setLendoAdmob(false);
    }
  }, []);

  React.useEffect(() => {
    const retorno = rota.query.get('admob');
    if (retorno && RETORNO[retorno]) {
      avisar(RETORNO[retorno][0], { erro: RETORNO[retorno][1], tempo: 7000 });
      substituir('receita');
    }
    carregarAdmob();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function conectar() {
    setConectando(true);
    try {
      const { url } = await conectarAdmob();
      location.assign(url);
    } catch (e) {
      setConectando(false);
      avisar(mensagemDeErro(e, 'Não foi possível começar a conexão com o AdMob.'), { erro: true });
    }
  }

  async function desconectar() {
    const ok = await confirmar({
      titulo: 'Desconectar o AdMob?',
      texto: 'O painel deixa de mostrar os ganhos com anúncios e a autorização é retirada na Google. Os anúncios no app continuam funcionando.',
      ok: 'Desconectar',
      perigo: true,
    });
    if (!ok) return;
    try {
      await desconectarAdmob();
      avisar('AdMob desconectado.');
      carregarAdmob(true);
    } catch (e) {
      avisar(mensagemDeErro(e, 'Não foi possível desconectar agora.'), { erro: true });
    }
  }

  const r = resumo.dados;
  return (
    <div>
      <Cabecalho
        titulo="Receita"
        texto="Quanto o app rende com assinaturas e anúncios."
        acoes={
          <Botao
            icone={<RefreshCw />}
            carregando={(resumo.carregando && !!r) || lendoAdmob}
            onClick={() => {
              resumo.carregar();
              carregarAdmob(true);
            }}
          >
            Atualizar
          </Botao>
        }
      />
      <BlocoAdmob a={admob} lendo={lendoAdmob} conectando={conectando} conectar={conectar} desconectar={desconectar} ler={() => carregarAdmob(true)} />

      <Secao titulo="Assinaturas" extra="Estimativa com os preços de hoje" />
      {r ? (
        <div className="animate-subir">
          <Grade colunas="kpi">
            <Kpi
              rotulo="Receita mensal estimada"
              icone={<Wallet />}
              valor={dinheiro(r.pagantes.receitaMensal)}
              pe={`${numero(r.pagantes.mensalCobrado)} mensal · ${numero(r.pagantes.anualCobrado)} anual (anual ÷ 12)`}
            />
            <Kpi
              rotulo="Assinantes pagantes"
              icone={<BadgeDollarSign />}
              valor={numero(r.contas.pago)}
              pe={`${numero(r.pagantes.cortesia)} por cortesia, sem cobrança`}
              href="#/usuarios?filtro=pago"
            />
            <Kpi rotulo="Pela Google Play" icone={<Store />} valor={numero(r.pagantes.googlePlay)} pe={`${numero(r.pagantes.stripe)} pelo Stripe (app antigo)`} />
            <Kpi rotulo="Preços de hoje" icone={<BadgeDollarSign />} valor={dinheiro(r.pagantes.precoMensal)} pe={`por mês · anual ${dinheiro(r.pagantes.precoAnual)}`} href="#/planos" />
          </Grade>
          <Grade className="mt-4">
            <Bloco titulo="Situação das contas" corpo={false}>
              <Dados
                className="py-1"
                linhas={[
                  ['Pagantes', numero(r.contas.pago)],
                  ['Em teste grátis', numero(r.contas.teste)],
                  ['Pagamento em atraso', numero(r.contas.atraso)],
                  ['Canceladas com acesso', numero(r.contas.cancelada)],
                  ['Plano gratuito', numero(r.contas.gratis)],
                  ['Administradores', numero(r.contas.admin)],
                ]}
              />
            </Bloco>
            <Bloco titulo="Anúncios premiados vistos" sub="Contados pelo servidor (cada liberação confirmada pela Google)" corpo={false}>
              <div className="grid grid-cols-4 gap-2 border-b border-borda px-5 py-3 max-[480px]:grid-cols-2">
                {[
                  [r.premiados.hoje, 'hoje'],
                  [r.premiados.seteDias, '7 dias'],
                  [r.premiados.trintaDias, '30 dias'],
                  [r.premiados.pessoasSeteDias, r.premiados.pessoasSeteDias === 1 ? 'pessoa em 7 dias' : 'pessoas em 7 dias'],
                ].map(([n, t], i) => (
                  <div key={i} className="min-w-0">
                    <b className="num block text-lg font-semibold text-texto">{numero(n)}</b>
                    <span className="block truncate text-xs text-mudo">{t}</span>
                  </div>
                ))}
              </div>
              <GraficoBarras serie={r.series.premiados} rotulo="Anúncios premiados por dia" formatar={(n) => plural(n, 'anúncio', 'anúncios')} />
            </Bloco>
          </Grade>
          <Rodape>
            A receita das assinaturas é uma estimativa: soma quem paga pela Google Play ou pelo Stripe com o preço de hoje (quem assinou antes pode pagar outro valor). Cortesias não entram. Atualizado{' '}
            {dataBR(r.geradoEm)} às {horaBR(r.geradoEm)}.
          </Rodape>
        </div>
      ) : resumo.erro ? (
        <FalhaAoCarregar mensagem={resumo.erro} tentar={resumo.carregar} />
      ) : (
        <Esqueleto linhas={6} />
      )}
    </div>
  );
}

function BlocoAdmob({
  a,
  lendo,
  conectando,
  conectar,
  desconectar,
  ler,
}: {
  a: Admob | undefined;
  lendo: boolean;
  conectando: boolean;
  conectar: () => void;
  desconectar: () => void;
  ler: () => void;
}) {
  if (a === undefined)
    return (
      <Bloco titulo={TITULO_ADMOB}>
        <Esqueleto linhas={3} />
      </Bloco>
    );
  if (a.erroLeitura)
    return (
      <Bloco titulo={TITULO_ADMOB}>
        <Aviso tipo="erro">{a.erroLeitura}</Aviso>
        <div className="mt-3">
          <Botao icone={<RefreshCw />} onClick={ler}>
            Tentar de novo
          </Botao>
        </div>
      </Bloco>
    );
  if (!a.configurado)
    return (
      <Bloco titulo={TITULO_ADMOB}>
        <div className="grid gap-4">
          <Aviso>
            Para ver quanto os anúncios rendem, o servidor precisa de um cliente OAuth da Google com a AdMob API. Enquanto isso, o painel mostra os anúncios premiados contados pelo próprio servidor.
          </Aviso>
          <ol className="m-0 grid gap-1.5 pl-5 text-sm leading-6 text-texto2">
            <li>No Google Cloud (mesmo projeto do app), ative a AdMob API.</li>
            <li>Em APIs e serviços › Credenciais, crie um ID do cliente OAuth do tipo Aplicativo da Web.</li>
            <li>
              Em URIs de redirecionamento autorizados, ponha <code>{a.retorno || 'https://api.onzemotores.com.br/api/admob/oauth'}</code>.
            </li>
            <li>
              Ponha o ID e a chave no .env do servidor como <code>ADMOB_OAUTH_CLIENT_ID</code> e <code>ADMOB_OAUTH_CLIENT_SECRET</code> e reinicie a API.
            </li>
            <li>Volte aqui e toque em Conectar o AdMob, com a conta Google dona do AdMob.</li>
          </ol>
        </div>
      </Bloco>
    );
  if (!a.conectado)
    return (
      <Bloco titulo={TITULO_ADMOB}>
        <div className="grid gap-4">
          {a.erro ? <Aviso tipo="erro">{a.erro}</Aviso> : null}
          <p className="m-0 text-sm leading-6 text-texto2">
            Conecte a conta Google dona do AdMob uma vez. O painel só lê os relatórios (permissão de leitura); não mexe nos anúncios nem nos pagamentos.
          </p>
          <div>
            <Botao tipo="primario" icone={<Link2 />} carregando={conectando} onClick={conectar}>
              {conectando ? 'Abrindo a Google…' : 'Conectar o AdMob'}
            </Botao>
          </div>
        </div>
      </Bloco>
    );
  const g = a.ganhos;
  const sub = [a.publisherId ? `Conta ${a.publisherId}` : null, a.conectadoEm ? `conectada em ${dataBR(a.conectadoEm)}` : null, a.atualizadoEm ? `lido ${quando(a.atualizadoEm)}` : null]
    .filter(Boolean)
    .join(' · ');
  return (
    <section className="animate-subir">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="m-0 text-[15px] font-semibold text-texto">{TITULO_ADMOB}</h2>
          {sub ? <p className="m-0 mt-1 text-[13px] text-mudo">{sub}</p> : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Selo ponto>Conectado</Selo>
          <Botao tamanho="pequeno" icone={<RefreshCw />} carregando={lendo} onClick={ler}>
            Ler de novo
          </Botao>
          <Botao tipo="texto" tamanho="pequeno" onClick={desconectar}>
            Desconectar
          </Botao>
        </div>
      </div>
      {a.erro ? (
        <Aviso tipo="erro" className="mb-3">
          {a.erro}
        </Aviso>
      ) : null}
      {g ? (
        <>
          <Grade colunas="kpi">
            <KpiGanho rotulo="Hoje (estimado)" v={g.hoje} />
            <KpiGanho rotulo="Ontem" v={g.ontem} />
            <KpiGanho rotulo="Últimos 7 dias" v={g.seteDias} />
            <KpiGanho rotulo="Este mês" v={g.mes} />
            <KpiGanho rotulo="Últimos 30 dias" v={g.trintaDias} />
          </Grade>
          <Grade className="mt-4">
            <Bloco titulo="Ganho por dia" sub="Últimos 30 dias, em reais" corpo={false}>
              <GraficoArea serie={g.porDia.map((d) => ({ dia: d.dia, n: d.ganho }))} rotulo="Ganho com anúncios por dia" formatar={dinheiro} altura={220} />
            </Bloco>
            <Bloco titulo="Por formato" sub="Últimos 30 dias e o mês atual" corpo={false}>
              {g.porFormato.length ? (
                <Tabela>
                  <thead>
                    <tr>
                      <Th>Formato</Th>
                      <Th direita>Ganho</Th>
                      <Th direita>Impressões</Th>
                      <Th direita>Cliques</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {g.porFormato.map((f) => (
                      <tr key={f.formato} className="last:[&>td]:border-b-0">
                        <Td>{FORMATOS[f.formato] ?? f.formato}</Td>
                        <Td direita className="num">
                          {dinheiro(f.ganho)}
                        </Td>
                        <Td direita className="num">
                          {numero(f.impressoes)}
                        </Td>
                        <Td direita className="num">
                          {numero(f.cliques)}
                        </Td>
                      </tr>
                    ))}
                  </tbody>
                </Tabela>
              ) : (
                <Vazio icone={<Megaphone />} titulo="Sem anúncios no período" texto="Quando houver impressões, os ganhos aparecem por formato." />
              )}
            </Bloco>
          </Grade>
          <Rodape>Valores estimados pelo AdMob, em reais. O valor final é o do pagamento do AdMob, depois do fechamento do mês.</Rodape>
        </>
      ) : null}
    </section>
  );
}
