/**
 * Um usuário: plano, cobrança, pagamentos (com devolução), motores, pedidos de ficha, uso de hoje, concessão manual de plano (ADM-04 do app)
 * e o papel de administrador (o dono dá e tira; pedido dele em 08/12/2026).
 */
import * as React from 'react';
import { ClipboardList, Gift, Receipt, RotateCcw, ShieldCheck, ShieldOff, Sparkles, Undo2 } from 'lucide-react';
import { lerUsuario, definirAssinatura, devolverPagamento, mudarPapel } from '@/lib/api';
import { dataBR, descricaoLonga, horaBR, mensagemDeErro, nomeDoUsuario, numero, plural, quando, situacaoDoPedido, TEXTO_PEDIDO, type UsuarioLista } from '@/lib/util';
import { tituloDoRecurso } from '@/lib/recursos';
import { useCarregar } from '@/lib/usarDados';
import { useRoteador } from '@/roteador';
import { Botao } from '@/components/ui/botao';
import { Bloco } from '@/components/ui/cartao';
import { Avatar, Dados, Esqueleto, FalhaAoCarregar, Vazio } from '@/components/ui/diversos';
import { Selo } from '@/components/ui/selo';
import { ItemLista, ListaSimples } from '@/components/ui/tabela';
import { Cabecalho, Grade, Rodape } from '@/components/pagina';
import { Ranking } from '@/components/graficos';
import { OpcaoGrande } from '@/components/opcoes';
import { abrirDialogo, avisar, confirmar } from '@/components/dialogos';
import { ErroApi } from '@/lib/api';

const DIA = 24 * 60 * 60 * 1000;

/** Cortesia: libera o plano sem cobrança (o mesmo do app). */
const CONCESSOES = [
  { chave: 'teste7', titulo: 'Teste de 7 dias', texto: 'Libera os recursos pagos por 7 dias.', corpo: { status: 'active', plan: null }, dias: 7 },
  { chave: 'mensal', titulo: 'Plano mensal por 30 dias', texto: 'Cortesia, sem cobrança.', corpo: { status: 'active', plan: 'monthly' }, dias: 30 },
  { chave: 'anual', titulo: 'Plano anual por 365 dias', texto: 'Cortesia, sem cobrança.', corpo: { status: 'active', plan: 'annual' }, dias: 365 },
] as const;

const FORMA: Record<string, string> = { pix: 'Pix', cartao: 'Cartão', google_play: 'Google Play' };
const MOTIVO_CANCELAMENTO = (c: { por?: string | null; motivo?: string | null; detalhe?: string | null; devolucao?: boolean; em: string }) =>
  c.devolucao ? `Dinheiro devolvido pelo admin em ${dataBR(c.em)}` : `Pela pessoa no app em ${dataBR(c.em)}${c.motivo ? ` · ${c.motivo}` : ''}${c.detalhe ? ` · “${c.detalhe}”` : ''}`;

const COBRANCA: Record<string, string> = { google_play: 'Google Play', stripe: 'Stripe', cortesia: 'Cortesia do admin (sem cobrança)' };
const ESTADO_PLAY: Record<string, string> = {
  SUBSCRIPTION_STATE_ACTIVE: 'Ativa',
  SUBSCRIPTION_STATE_CANCELED: 'Cancelada (acesso até o fim do período)',
  SUBSCRIPTION_STATE_IN_GRACE_PERIOD: 'Em carência (pagamento com problema)',
  SUBSCRIPTION_STATE_ON_HOLD: 'Suspensa (pagamento recusado)',
  SUBSCRIPTION_STATE_PAUSED: 'Pausada',
  SUBSCRIPTION_STATE_EXPIRED: 'Vencida',
  SUBSCRIPTION_STATE_PENDING: 'Aguardando pagamento',
};

/* eslint-disable @typescript-eslint/no-explicit-any */
type Detalhe = any;

/** O usuário no formato das regras de plano (o mesmo da lista). */
const comoLista = (d: Detalhe): UsuarioLista => ({ ...d.usuario, status: d.assinatura?.status ?? 'free', plan: d.assinatura?.plan ?? null, endDate: d.assinatura?.endDate ?? undefined });

function avisoDaLoja(d: Detalhe) {
  const cobranca = d.assinatura?.cobranca;
  if (cobranca === 'google_play') return ' A assinatura na Google Play continua lá: cancelar ou reembolsar só pela Play Console.';
  if (d.assinatura?.stripe) return ' Se houver assinatura no Stripe, ela continua lá e precisa ser cancelada pelo painel do Stripe.';
  return '';
}

export default function Usuario() {
  const { rota, ir } = useRoteador();
  const uid = rota.param ?? '';
  const [aplicando, setAplicando] = React.useState(false);
  const [devolvendo, setDevolvendo] = React.useState<string | null>(null);
  const [mudandoPapel, setMudandoPapel] = React.useState(false);
  const {
    dados: d,
    erro,
    carregar,
  } = useCarregar<Detalhe>(async () => {
    try {
      return await lerUsuario(uid);
    } catch (e) {
      if ((e as ErroApi)?.status === 404) throw new ErroApi('Usuário não encontrado.', { status: 404 });
      throw e;
    }
  });

  async function aplicar(corpo: Record<string, unknown>, texto: string) {
    setAplicando(true);
    try {
      await definirAssinatura(uid, corpo);
      avisar(texto);
      await carregar();
      return true;
    } catch (e) {
      avisar(mensagemDeErro(e, 'Não foi possível alterar o plano. Nada foi mudado.'), { erro: true });
      return false;
    } finally {
      setAplicando(false);
    }
  }

  /** Diálogo de concessão com as três opções; cada uma pede confirmação com a data de fim. */
  async function abrirConcessao() {
    const nome = nomeDoUsuario(d.usuario);
    const chave = await abrirDialogo<string>({
      titulo: 'Conceder plano',
      descricao: `Escolha o que ${nome} recebe. Nenhuma opção cria cobrança.`,
      corpo: (fechar) => (
        <div className="grid gap-2">
          {CONCESSOES.map((c) => (
            <OpcaoGrande key={c.chave} titulo={c.titulo} texto={c.texto} aoEscolher={() => fechar(c.chave)} />
          ))}
        </div>
      ),
      botoes: [{ texto: 'Cancelar', valor: null }],
    });
    const escolhida = CONCESSOES.find((c) => c.chave === chave);
    if (!escolhida) return;
    const fim = new Date(Date.now() + escolhida.dias * DIA);
    const ok = await confirmar({
      titulo: `${escolhida.titulo}?`,
      texto: `${nome} ficará com acesso até ${dataBR(fim)}. Isto não cria cobrança.${avisoDaLoja(d)}`,
      ok: 'Conceder',
      cancelar: 'Voltar',
    });
    if (!ok) return;
    await aplicar({ ...escolhida.corpo, endDate: fim.toISOString() }, 'Plano concedido.');
  }

  async function voltarAoGratuito() {
    const nome = nomeDoUsuario(d.usuario);
    const ok = await confirmar({
      titulo: 'Voltar para o plano gratuito?',
      texto: `${nome} perde os recursos pagos agora.${avisoDaLoja(d)}`,
      ok: 'Voltar ao gratuito',
      cancelar: 'Manter',
      perigo: true,
    });
    if (!ok) return;
    await aplicar({ status: 'free', plan: null }, 'Usuário no plano gratuito.');
  }

  /** Devolve um pagamento: o dinheiro volta pelo mesmo meio e a conta volta ao gratuito agora (pedido do dono). */
  async function devolver(p: { id: string; valor: string; forma: string | null; data: string }) {
    const nome = nomeDoUsuario(d.usuario);
    const ok = await confirmar({
      titulo: `Devolver ${p.valor} para ${nome}?`,
      texto: (
        <>
          O dinheiro volta {p.forma === 'pix' ? 'por Pix para a conta de onde saiu' : 'para o mesmo cartão'} (pagamento de {dataBR(p.data)}). A assinatura no cartão, se houver, para de cobrar e a
          conta volta para o plano gratuito agora. Não dá para desfazer.
        </>
      ),
      ok: 'Devolver o dinheiro',
      cancelar: 'Voltar',
      perigo: true,
    });
    if (!ok) return;
    setDevolvendo(p.id);
    try {
      const r = await devolverPagamento(uid, p.id);
      avisar(
        r?.cartaoAindaAtivo
          ? 'Dinheiro devolvido e conta no gratuito, mas a assinatura no cartão não foi cancelada: cancele no painel do Stripe.'
          : r?.status === 'pending'
            ? `${p.valor} em devolução (o banco confirma em instantes). A conta voltou para o plano gratuito.`
            : `${p.valor} devolvidos. A conta voltou para o plano gratuito.`,
        { erro: !!r?.cartaoAindaAtivo, tempo: 7000 },
      );
      await carregar();
    } catch (e) {
      avisar(mensagemDeErro(e, 'Não foi possível devolver agora. Nada foi mudado.'), { erro: true });
    } finally {
      setDevolvendo(null);
    }
  }

  /** Dá ou tira o papel de administrador (só o dono): pede confirmação e mostra o resultado na hora. */
  async function trocarPapel(virarAdmin: boolean) {
    const nome = nomeDoUsuario(d.usuario);
    const ok = await confirmar(
      virarAdmin
        ? {
            titulo: `Tornar ${nome} administrador?`,
            texto: `${nome} vai poder entrar neste painel${d.usuario.email ? ` com ${d.usuario.email}` : ''} e mexer em tudo: usuários, planos, pagamentos, motores e configurações. No app, a conta deixa de ver anúncios e de ter limites. Dá para tirar depois.`,
            ok: 'Tornar administrador',
            cancelar: 'Voltar',
          }
        : {
            titulo: `Tirar ${nome} de administrador?`,
            texto: `${nome} sai do painel na próxima ação e perde as funções de administração no app. A conta volta a seguir o plano dela. Dá para tornar administrador de novo depois.`,
            ok: 'Tirar de administrador',
            cancelar: 'Manter',
            perigo: true,
          },
    );
    if (!ok) return;
    setMudandoPapel(true);
    try {
      await mudarPapel(uid, virarAdmin);
      avisar(virarAdmin ? `${nome} agora é administrador.` : `${nome} não é mais administrador.`);
      await carregar();
    } catch (e) {
      avisar(mensagemDeErro(e, 'Não foi possível mudar o papel agora. Nada foi mudado.'), { erro: true });
    } finally {
      setMudandoPapel(false);
    }
  }

  if (!d)
    return (
      <>
        <Cabecalho migalha={[{ texto: 'Usuários', href: '#/usuarios' }, { texto: 'Usuário' }]} titulo="Usuário" />
        {erro ? <FalhaAoCarregar mensagem={erro} tentar={carregar} /> : <Esqueleto linhas={8} />}
      </>
    );

  const u = comoLista(d);
  const nome = nomeDoUsuario(d.usuario);
  const a = d.assinatura;
  const pedidos: any[] = d.pedidos ?? [];
  const pagamentos: any[] = d.pagamentos ?? [];
  const pendentes = pedidos.filter((p) => situacaoDoPedido(p.status) === 'aguardando').length;
  // Papel de administrador: o app lê o papel do banco; com o controle ligado, o painel confere a lista de acesso.
  // As ações acertam as duas coisas juntas, então aparecem também quando uma está diferente da outra.
  const painel = d.acessoPainel ?? { controle: false, dono: false, estado: null };
  const entraNoPainel = !painel.controle || painel.dono || painel.estado === 'liberado';
  const podeMudarPapel = !!d.papel?.podeMudar;
  const mostrarTornar = podeMudarPapel && !(d.usuario.isAdmin && entraNoPainel);
  const mostrarTirar = podeMudarPapel && !d.papel?.eu && !painel.dono && (d.usuario.isAdmin || painel.estado === 'liberado');
  const mudanca = d.usuario.papelMudanca;
  const botoesPapel = (
    <>
      {mostrarTirar ? (
        <Botao tipo="perigo" icone={<ShieldOff />} carregando={mudandoPapel} disabled={aplicando} onClick={() => trocarPapel(false)}>
          Tirar de administrador
        </Botao>
      ) : null}
      {mostrarTornar ? (
        <Botao icone={<ShieldCheck />} carregando={mudandoPapel} disabled={aplicando} onClick={() => trocarPapel(true)}>
          Tornar administrador
        </Botao>
      ) : null}
    </>
  );

  return (
    <div className="animate-subir">
      <Cabecalho
        migalha={[{ texto: 'Usuários', href: '#/usuarios' }, { texto: nome }]}
        titulo={
          <span className="flex min-w-0 items-center gap-3.5">
            <Avatar nome={nome} foto={d.usuario.photoUrl} grande />
            <span className="min-w-0 break-words">{nome}</span>
          </span>
        }
        texto={d.usuario.email ?? undefined}
        acoes={
          d.usuario.isAdmin ? (
            <>
              <Selo forte>{painel.dono ? 'Administrador principal' : 'Administrador'}</Selo>
              {botoesPapel}
            </>
          ) : (
            <>
              {d.situacao !== 'gratis' ? (
                <Botao tipo="perigo" icone={<RotateCcw />} disabled={aplicando || mudandoPapel} onClick={voltarAoGratuito}>
                  Voltar para o plano gratuito
                </Botao>
              ) : null}
              {botoesPapel}
              <Botao tipo="primario" icone={<Gift />} carregando={aplicando} disabled={mudandoPapel} onClick={abrirConcessao}>
                Conceder plano
              </Botao>
            </>
          )
        }
      />
      <Grade>
        <Bloco titulo="Plano" corpo={false}>
          <Dados
            className="py-1"
            linhas={[
              ['Situação', descricaoLonga(u)],
              ['Papel', d.usuario.isAdmin ? 'Administrador' : 'Usuário'],
              painel.controle ? ['Painel admin', painel.dono ? 'Entra (administrador principal)' : painel.estado === 'liberado' ? 'Entra' : 'Não entra'] : null,
              mudanca
                ? [
                    'Papel mudado',
                    `${mudanca.para === 'admin' ? 'Virou administrador' : 'Deixou de ser administrador'} em ${dataBR(mudanca.em)} às ${horaBR(mudanca.em)}${mudanca.por ? ` por ${mudanca.por}` : ''}`,
                  ]
                : null,
              ['Cobrança', a?.cobranca ? COBRANCA[a.cobranca] : 'Nenhuma'],
              a?.googlePlay ? ['Na Google Play', `${ESTADO_PLAY[a.googlePlay.estado] ?? a.googlePlay.estado ?? '—'}${a.googlePlay.autoRenewing === false ? ' · sem renovação automática' : ''}`] : null,
              a?.googlePlay?.productId ? ['Produto da Play', <code>{a.googlePlay.productId}</code>] : null,
              ['Assinatura no Stripe', a?.stripe ? 'Sim' : 'Não'],
              a?.startDate ? ['Início', dataBR(a.startDate)] : null,
              a?.endDate ? [d.situacao === 'pago' ? 'Renova ou vence em' : 'Acesso até', dataBR(a.endDate)] : null,
              ['Teste grátis', a?.trial?.isTrial ? `Em teste até ${dataBR(a.trial.trialEndDate)}` : a?.trial?.trialUsed ? 'Já usou' : 'Ainda não usou'],
              a?.cancelamento ? ['Cancelamento', MOTIVO_CANCELAMENTO(a.cancelamento)] : null,
            ]}
          />
        </Bloco>
        <Bloco titulo="Conta" corpo={false}>
          <Dados
            className="py-1"
            linhas={[
              ['Cadastro', d.usuario.createdAt ? `${dataBR(d.usuario.createdAt)} às ${horaBR(d.usuario.createdAt)}` : null],
              ['Conta ativa', d.usuario.active ? 'Sim' : 'Não'],
              ['Aceite dos termos', d.usuario.aceiteTermos?.em ? `${dataBR(d.usuario.aceiteTermos.em)}${d.usuario.aceiteTermos.versao ? ` · versão ${d.usuario.aceiteTermos.versao}` : ''}` : null],
              ['Motores cadastrados', d.motores > 0 ? <a href={`#/motores?uid=${encodeURIComponent(uid)}`}>{numero(d.motores)}</a> : '0'],
              ['Anúncios premiados hoje', numero(d.premiadosHoje)],
              ['ID', <code className="text-xs break-all">{uid}</code>],
            ]}
          />
        </Bloco>
      </Grade>
      <Bloco className="mt-4" titulo="Pagamentos" sub={pagamentos.length ? 'Os do Stripe podem ser devolvidos daqui' : undefined} corpo={false}>
        {pagamentos.length ? (
          <ListaSimples>
            {pagamentos.map((p) => (
              <ItemLista
                key={p.id}
                direita={
                  p.devolucao ? (
                    <Selo>{p.devolucao.status === 'pending' ? 'Em devolução' : 'Devolvido'}</Selo>
                  ) : p.podeDevolver && !d.usuario.isAdmin ? (
                    <Botao tipo="perigo" tamanho="pequeno" icone={<Undo2 />} carregando={devolvendo === p.id} disabled={!!devolvendo} onClick={() => devolver(p)}>
                      Devolver o dinheiro
                    </Botao>
                  ) : p.forma === 'google_play' ? (
                    <span className="text-[13px] text-mudo">Devolução na Play Console</span>
                  ) : null
                }
              >
                <div className="truncate text-texto">
                  {p.valor} · {p.plano}
                  {p.forma ? ` · ${FORMA[p.forma] ?? p.forma}` : ''}
                </div>
                <div className="text-[13px] text-mudo">
                  {p.data ? `${dataBR(p.data)} às ${horaBR(p.data)}` : ''}
                  {p.devolucao ? ` · devolvido em ${dataBR(p.devolucao.em)}` : ''}
                </div>
              </ItemLista>
            ))}
          </ListaSimples>
        ) : (
          <Vazio icone={<Receipt />} titulo="Sem pagamentos" texto="Este usuário ainda não pagou nada." />
        )}
      </Bloco>
      <Grade className="mt-4">
        <Bloco titulo="Pedidos de ficha" sub={pendentes > 0 ? `${plural(pendentes, 'pedido aguardando', 'pedidos aguardando')} resposta` : plural(pedidos.length, 'pedido', 'pedidos')} corpo={false}>
          {pedidos.length ? (
            <ListaSimples>
              {pedidos.map((p) => {
                const sit = situacaoDoPedido(p.status);
                return (
                  <ItemLista key={p._id} aoAbrir={() => ir(`pedido/${encodeURIComponent(p._id)}`)} direita={<Selo forte={sit === 'aguardando'}>{TEXTO_PEDIDO[sit]}</Selo>}>
                    <div className="truncate text-texto">{String(p.motorDados?.modelo || 'Pedido sem modelo')}</div>
                    <div className="text-[13px] text-mudo">{quando(p.createdAt)}</div>
                  </ItemLista>
                );
              })}
            </ListaSimples>
          ) : (
            <Vazio icone={<ClipboardList />} titulo="Sem pedidos" texto="Este usuário ainda não fez pedidos." />
          )}
        </Bloco>
        <Bloco titulo="Uso hoje" sub="Funções contadas para quem não paga" corpo={false}>
          {d.usoHoje?.length ? (
            <Ranking itens={d.usoHoje.map((x: { recurso: string; total: number }) => ({ rotulo: tituloDoRecurso(x.recurso), valor: x.total }))} />
          ) : (
            <Vazio icone={<Sparkles />} titulo="Nada contado hoje" texto="Quem assina, está no teste ou é admin não tem uso contado." />
          )}
        </Bloco>
      </Grade>
      {d.usuario.isAdmin ? null : <Rodape>Bloquear acesso e abrir no Stripe ainda não existem no servidor.</Rodape>}
    </div>
  );
}
