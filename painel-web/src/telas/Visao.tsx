/** Visão geral: os números do app (contas, assinaturas, motores, anúncios, uso) e o estado do sistema. */
import * as React from 'react';
import { BadgeDollarSign, ClipboardList, Cog, Library, Megaphone, Plus, RefreshCw, Settings2, Sparkles, UserX, Users, Wallet, Wrench } from 'lucide-react';
import { lerResumo, lerAdmob } from '@/lib/api';
import { dataBR, dinheiro, horaBR, numero, plural } from '@/lib/util';
import { tituloDoRecurso } from '@/lib/recursos';
import { useCarregar } from '@/lib/usarDados';
import { usePainel } from '@/contexto';
import { Botao } from '@/components/ui/botao';
import { Bloco } from '@/components/ui/cartao';
import { Aviso, Dados, Esqueleto, FalhaAoCarregar, Secao, Vazio } from '@/components/ui/diversos';
import { Selo } from '@/components/ui/selo';
import { Cabecalho, Grade } from '@/components/pagina';
import { Kpi } from '@/components/kpi';
import { Faisca, GraficoBarras, Ranking, type Ponto } from '@/components/graficos';

const soma = (serie: Ponto[] | undefined) => (serie ?? []).reduce((a, p) => a + (Number(p.n) || 0), 0);

export default function Visao() {
  const { definirContadores } = usePainel();
  const { dados, erro, carregando, carregar } = useCarregar(async () => {
    const [r, admob] = await Promise.all([lerResumo(), lerAdmob().catch(() => null)]);
    definirContadores({ pedidos: r.pedidosFicha.pendentes, exclusoes: r.exclusoesPendentes });
    return { r, admob };
  });
  const r = dados?.r;
  const topo = (
    <Cabecalho
      titulo="Visão geral"
      texto={r ? `Números de hoje, ${dataBR(r.geradoEm)}, às ${horaBR(r.geradoEm)}.` : 'Os números do Onze Motores.'}
      acoes={
        <>
          <Botao icone={<RefreshCw />} carregando={carregando && !!r} onClick={carregar}>
            Atualizar
          </Botao>
          <Botao tipo="primario" icone={<Plus />} href="#/motor/novo">
            Adicionar motor
          </Botao>
        </>
      }
    />
  );
  if (!r)
    return (
      <>
        {topo}
        {erro ? <FalhaAoCarregar mensagem={erro} tentar={carregar} /> : <Esqueleto linhas={8} />}
      </>
    );
  const { contas, pagantes, motores, pedidosFicha, exclusoesPendentes, premiados, usoGratis, series, sistema } = r;
  const ganhos = dados?.admob?.conectado && dados.admob.ganhos ? dados.admob.ganhos : null;

  return (
    <div className="animate-subir">
      {topo}
      {sistema.manutencao || sistema.exigirAtualizacao ? (
        <div className="mb-5 grid gap-3">
          {sistema.manutencao ? (
            <Aviso tipo="alerta" icone={<Wrench className="size-[18px]" />}>
              <p>
                <b className="text-texto">O app está em manutenção.</b> Quem abre vê só o aviso de manutenção. <a href="#/sistema">Abrir Sistema</a>
              </p>
            </Aviso>
          ) : null}
          {sistema.exigirAtualizacao ? <Aviso tipo="alerta">Atualização obrigatória ligada: quem tem versão abaixo de {sistema.versaoMinima} precisa atualizar para entrar.</Aviso> : null}
        </div>
      ) : null}

      <Grade colunas="kpi">
        <Kpi rotulo="Usuários" icone={<Users />} valor={numero(contas.total)} pe={`+${numero(contas.novos7)} nos últimos 7 dias`} href="#/usuarios" extra={<Faisca serie={series.contasNovas} />} />
        <Kpi
          rotulo="Assinantes pagantes"
          icone={<BadgeDollarSign />}
          valor={numero(contas.pago)}
          pe={`${numero(pagantes.mensal)} mensal · ${numero(pagantes.anual)} anual`}
          href="#/usuarios?filtro=pago"
        />
        <Kpi rotulo="Receita mensal estimada" icone={<Wallet />} valor={dinheiro(pagantes.receitaMensal)} pe="Assinaturas cobradas, preço de hoje" href="#/receita" />
        {ganhos ? (
          <Kpi rotulo="Anúncios neste mês" icone={<Megaphone />} valor={dinheiro(ganhos.mes.ganho)} pe={`Hoje ${dinheiro(ganhos.hoje.ganho)} · AdMob`} href="#/receita" />
        ) : (
          <Kpi
            rotulo="Anúncios premiados"
            icone={<Megaphone />}
            valor={numero(premiados.seteDias)}
            pe={`nos últimos 7 dias · ${plural(premiados.pessoasSeteDias, 'pessoa', 'pessoas')}`}
            href="#/receita"
            extra={<Faisca serie={series.premiados} />}
          />
        )}
      </Grade>

      <Secao titulo="Contas" extra={`${numero(contas.novos30)} novas nos últimos 30 dias`} />
      <Grade colunas="kpi">
        <Kpi rotulo="Em teste grátis" valor={numero(contas.teste)} href="#/usuarios?filtro=teste" />
        <Kpi rotulo="Plano gratuito" valor={numero(contas.gratis)} href="#/usuarios?filtro=gratis" />
        <Kpi rotulo="Pagamento em atraso" valor={numero(contas.atraso)} href="#/usuarios?filtro=atraso" />
        <Kpi rotulo="Canceladas com acesso" valor={numero(contas.cancelada)} pe="Até o fim do período pago" href="#/usuarios?filtro=cancelada" />
      </Grade>

      <Secao titulo="Motores e pedidos" />
      <Grade colunas="kpi">
        <Kpi
          rotulo="Motores cadastrados"
          icone={<Cog />}
          valor={numero(motores.total)}
          pe={`${plural(motores.contasComMotor, 'conta tem', 'contas têm')} motor`}
          href="#/motores?origem=contas"
          extra={<Faisca serie={series.motoresNovos} />}
        />
        <Kpi rotulo="Motores da sua conta" icone={<Cog />} valor={numero(motores.daContaAdmin)} pe="Aparecem para quem vê outras contas" href="#/motores?dono=admin" />
        <Kpi rotulo="Fichas no acervo" icone={<Library />} valor={numero(motores.acervo)} pe="Acervo de fábrica: abrir e corrigir" href="#/motores?origem=acervo" />
        <Kpi rotulo="Pedidos de ficha" icone={<ClipboardList />} valor={numero(pedidosFicha.pendentes)} pe={`pendentes de ${numero(pedidosFicha.total)}`} href="#/pedidos" />
        <Kpi rotulo="Pedidos de exclusão" icone={<UserX />} valor={numero(exclusoesPendentes)} pe="pendentes (responder em até 30 dias)" href="#/exclusoes" />
      </Grade>

      <Secao titulo="Últimos 30 dias" />
      <Grade colunas={3}>
        <Bloco titulo="Contas novas" sub={`${numero(soma(series.contasNovas))} no período`} corpo={false}>
          <GraficoBarras serie={series.contasNovas} rotulo="Contas novas por dia" formatar={(n) => plural(n, 'conta', 'contas')} />
        </Bloco>
        <Bloco titulo="Motores novos" sub={`${numero(soma(series.motoresNovos))} no período`} corpo={false}>
          <GraficoBarras serie={series.motoresNovos} rotulo="Motores novos por dia" formatar={(n) => plural(n, 'motor', 'motores')} />
        </Bloco>
        <Bloco titulo="Anúncios premiados vistos" sub={`${numero(premiados.trintaDias)} no período`} corpo={false}>
          <GraficoBarras serie={series.premiados} rotulo="Anúncios premiados por dia" formatar={(n) => plural(n, 'anúncio', 'anúncios')} />
        </Bloco>
      </Grade>

      <Grade className="mt-4">
        <Bloco titulo="Uso das funções por quem não paga" sub="Últimos 7 dias, funções com acessos por dia" corpo={false}>
          {usoGratis.length ? (
            <Ranking
              itens={usoGratis.map((u: { recurso: string; total: number; pessoas: number }) => ({
                rotulo: tituloDoRecurso(u.recurso),
                valor: u.total,
                texto: `${numero(u.total)} · ${plural(u.pessoas, 'pessoa', 'pessoas')}`,
              }))}
            />
          ) : (
            <Vazio icone={<Sparkles />} titulo="Sem uso contado" texto="Aparece aqui quando há funções pagas com acessos por dia para quem não paga." />
          )}
        </Bloco>
        <Bloco
          titulo="Estado do app"
          corpo={false}
          acoes={
            <Botao tipo="texto" tamanho="pequeno" href="#/sistema">
              Abrir Sistema
            </Botao>
          }
        >
          <Dados
            className="py-1"
            linhas={[
              [
                'Manutenção',
                sistema.manutencao ? (
                  <Selo forte ponto>
                    Ligada
                  </Selo>
                ) : (
                  'Desligada'
                ),
              ],
              ['Versão mínima', `${sistema.versaoMinima || '—'}${sistema.exigirAtualizacao ? ' · atualização obrigatória' : ''}`],
              ['Anúncios', sistema.anuncios ? <Selo ponto>Ligados</Selo> : 'Desligados'],
              ['Anúncio premiado', sistema.premiado ? <Selo ponto>Ligado</Selo> : 'Desligado'],
              ['Teste grátis', sistema.testeGratis ? `Ligado${sistema.diasTeste ? `, ${plural(sistema.diasTeste, 'dia', 'dias')}` : ''}` : 'Desligado'],
              ['Motores no plano gratuito', sistema.motoresNoGratuito === null ? null : numero(sistema.motoresNoGratuito)],
              ['Assinaturas por loja', `${numero(pagantes.googlePlay)} Google Play · ${numero(pagantes.stripe)} Stripe · ${numero(pagantes.cortesia)} cortesia`],
            ]}
          />
        </Bloco>
      </Grade>

      <Secao titulo="Configurar o app" />
      <Grade colunas={3}>
        <Atalho href="#/planos" icone={<BadgeDollarSign />} titulo="Planos e limites" texto="Preços, limite do gratuito, teste grátis e oferta" />
        <Atalho href="#/funcoes" icone={<Sparkles />} titulo="Funções do plano pago" texto="O que é pago e os acessos por dia de quem não paga" />
        <Atalho
          href="#/sistema"
          icone={<Settings2 />}
          titulo="Sistema"
          texto={`Manutenção ${sistema.manutencao ? 'ligada' : 'desligada'} · mínima ${sistema.versaoMinima || '—'} · anúncios ${sistema.anuncios ? 'ligados' : 'desligados'}`}
        />
      </Grade>
    </div>
  );
}

function Atalho({ href, icone, titulo, texto }: { href: string; icone: React.ReactNode; titulo: string; texto: string }) {
  return (
    <a
      href={href}
      className="group flex items-start gap-3 rounded-xl border border-borda bg-superficie p-4 text-texto no-underline transition-colors hover:border-borda-forte hover:bg-superficie2/40 hover:no-underline"
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-superficie2 text-texto2 [&_svg]:size-[18px]">{icone}</span>
      <span className="min-w-0">
        <b className="block text-sm font-medium">{titulo}</b>
        <span className="mt-0.5 block text-[13px] leading-5 text-mudo">{texto}</span>
      </span>
    </a>
  );
}
