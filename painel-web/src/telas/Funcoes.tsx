/**
 * Funções do plano pago (ADM-02d do app). Cada função tem um interruptor: ligado, a função fica paga e o admin escolhe
 * quantos acessos por dia quem não paga ainda tem (0 = nenhum). Quem assina, quem está no teste grátis e os admins
 * usam tudo. O servidor guarda, conta o uso do dia e espelha no freeTier do app antigo.
 *
 * Motores de outras contas (06/12/2026, veio de Planos e limites): quem vê os motores cadastrados por todas as contas.
 * Regra fixa: no motor de outra conta a pessoa só duplica (copia para os seus); editar e excluir, só quem cadastrou.
 */
import * as React from 'react';
import { lerConfig, lerMe, listarUsuarios, salvarConfig } from '@/lib/api';
import { mensagemDeErro, plural, semAcento, situacaoDoUsuario, type UsuarioLista } from '@/lib/util';
import { CHAVES_RECURSO, GRUPOS_RECURSO, POR_DIA_MAX, RECURSOS, estadoDaEscolha, lerUsoGratis, textoDoModo, type ModoRecurso } from '@/lib/recursos';
import { useCarregar } from '@/lib/usarDados';
import { useMudancasNaoSalvas } from '@/roteador';
import { Botao } from '@/components/ui/botao';
import { Cartao } from '@/components/ui/cartao';
import { Campo, soDigitos } from '@/components/ui/campo';
import { Aviso, Esqueleto, FalhaAoCarregar, Secao } from '@/components/ui/diversos';
import { LinhaInterruptor } from '@/components/ui/interruptor';
import { BarraFerramentas, BarraSalvar, Busca, Cabecalho, Rodape } from '@/components/pagina';
import { Mudancas } from '@/components/mudancas';
import { abrirDialogo, avisar } from '@/components/dialogos';

const NAO_CONTA_DE_NOVO: Record<string, string> = {
  abrirFicha: 'A mesma ficha aberta de novo no dia não conta.',
  esquemas: 'Abrir de novo os desenhos do mesmo motor no dia não conta.',
  editarMotores: 'Mexer de novo no mesmo motor no dia não conta.',
  induzido: 'Ver de novo o mesmo induzido no dia não conta.',
  trocarTensao: 'Ver de novo a mesma conversão no dia não conta.',
};

type Atual = Record<string, { modo: string; porDia?: number }>;
/** Quem vê os motores de todas as contas: plano gratuito e assinantes (com teste grátis). */
type Catalogo = { gratis: boolean; pago: boolean };
const ligado = (v: boolean) => (v ? 'Vê os motores de todas as contas' : 'Vê só os próprios motores');
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const catalogoDe = (cfg: any): Catalogo => ({ gratis: cfg?.freeTier?.canOnlySeeOwnMotors === false, pago: cfg?.paidTier?.canOnlySeeOwnMotors === false });
type Linha = { pago: boolean; usoGratis: string };
type Escolhas = Record<string, Linha>;

function doServidor(atual: Atual): Escolhas {
  return Object.fromEntries(
    CHAVES_RECURSO.map((k) => {
      const e = atual[k] ?? { modo: 'livre' };
      return [k, { pago: e.modo !== 'livre', usoGratis: e.modo === 'limite' ? String(e.porDia ?? 0) : '0' }];
    }),
  );
}

function ajudaDoCampo(k: string, l: Linha) {
  const n = lerUsoGratis(l.usoGratis);
  const [um, varios] = RECURSOS[k].unidade;
  if (n === null) return '';
  const base =
    n === 0
      ? 'Quem não paga não tem acesso: só quem assina usa. Digite quantos acessos por dia quem não paga pode ter.'
      : `Quem não paga tem ${n} ${n === 1 ? um : varios} por dia; depois, vê a tela para assinar. Zera à meia-noite.`;
  return n > 0 && NAO_CONTA_DE_NOVO[k] ? `${base} ${NAO_CONTA_DE_NOVO[k]}` : base;
}

function calcular(r: Escolhas, atual: Atual) {
  const est = Object.fromEntries(CHAVES_RECURSO.map((k) => [k, estadoDaEscolha(r[k].pago, r[k].usoGratis)])) as Record<string, ModoRecurso | null>;
  const erros: Record<string, string> = {};
  for (const k of CHAVES_RECURSO) if (!est[k]) erros[k] = `Digite de 0 a ${POR_DIA_MAX}.`;
  const mudancas = CHAVES_RECURSO.flatMap((k) => {
    const novo = est[k];
    if (!novo) return [];
    const antes = textoDoModo(k, atual[k] ?? { modo: 'livre' });
    const depois = textoDoModo(k, novo);
    return antes === depois ? [] : [{ chave: k, antes, depois, novo }];
  });
  const sujo = JSON.stringify(r) !== JSON.stringify(doServidor(atual));
  return { est, erros, mudancas, sujo, valido: Object.keys(erros).length === 0 };
}

type Mudanca = ReturnType<typeof calcular>['mudancas'][number];

function mudancasDoCatalogo(novo: Catalogo | null, antes: Catalogo | null) {
  if (!novo || !antes) return [];
  const lista: Array<{ titulo: string; antes: string; depois: string; chave: keyof Catalogo }> = [];
  if (novo.gratis !== antes.gratis) lista.push({ chave: 'gratis', titulo: 'Motores de outras contas: plano gratuito', antes: ligado(antes.gratis), depois: ligado(novo.gratis) });
  if (novo.pago !== antes.pago) lista.push({ chave: 'pago', titulo: 'Motores de outras contas: assinantes e teste', antes: ligado(antes.pago), depois: ligado(novo.pago) });
  return lista;
}

function afetadosDoCatalogo(mud: ReturnType<typeof mudancasDoCatalogo>, novo: Catalogo, usuarios: UsuarioLista[]) {
  if (!mud.length) return [];
  const gratuitos = usuarios.filter((u) => situacaoDoUsuario(u) === 'gratis').length;
  const pagantes = usuarios.filter((u) => situacaoDoUsuario(u) === 'pago').length;
  const lista: string[] = [];
  for (const m of mud) {
    if (m.chave === 'gratis') lista.push(`${plural(gratuitos, 'usuário no plano gratuito', 'usuários no plano gratuito')} ${novo.gratis ? 'passa' : 'deixa'}${gratuitos === 1 ? '' : 'm'} a ver os motores das outras contas.`);
    else lista.push(`${plural(pagantes, 'assinante', 'assinantes')} e quem está no teste ${novo.pago ? 'passam' : 'deixam'} a ver os motores das outras contas.`);
  }
  lista.push('No motor de outra conta a pessoa só duplica (copia para os seus motores); editar e excluir, só quem cadastrou, ou o admin. O nome da conta que cadastrou não aparece.');
  return lista;
}

function afetados(mudancas: Mudanca[], usuarios: UsuarioLista[]) {
  const lista: string[] = [];
  if (!mudancas.length) return lista;
  const gratuitos = usuarios.filter((u) => situacaoDoUsuario(u) === 'gratis').length;
  if (usuarios.length) lista.push(`${plural(gratuitos, 'usuário no plano gratuito passa', 'usuários no plano gratuito passam')} a valer a escolha nova na próxima vez que abrir o app.`);
  if (mudancas.some((m) => m.novo.modo !== 'livre')) lista.push('Quem não paga e tentar uma função paga sem acesso, ou passar dos acessos do dia, vê a tela para assinar.');
  if (mudancas.some((m) => m.novo.modo === 'limite')) lista.push('Os acessos do dia zeram à meia-noite (horário de Brasília).');
  if (mudancas.some((m) => m.novo.modo === 'limite' && RECURSOS[m.chave].permissao)) lista.push('No app antigo (versão 1) não há contagem: lá, uma função paga com acessos por dia fica livre.');
  const semTravaNoAntigo = mudancas.filter((m) => m.novo.modo !== 'livre' && !RECURSOS[m.chave].permissao).map((m) => RECURSOS[m.chave].titulo);
  if (semTravaNoAntigo.length) lista.push(`No app antigo (versão 1) não existe esta trava, e lá continua livre: ${semTravaNoAntigo.join(', ')}.`);
  lista.push('Quem assina, quem está no teste grátis e os admins continuam usando tudo.');
  return lista;
}

export default function Funcoes() {
  const [r, setR] = React.useState<Escolhas | null>(null);
  const [cat, setCat] = React.useState<Catalogo | null>(null);
  const [salvando, setSalvando] = React.useState(false);
  const [q, setQ] = React.useState('');
  const { dados, setDados, erro, carregar } = useCarregar(async () => {
    const [me, usuarios, cfg] = await Promise.all([lerMe(), listarUsuarios().catch(() => [] as UsuarioLista[]), lerConfig()]);
    const atual: Atual | null = me?.recursosPlanoGratis ?? null;
    const catalogo = catalogoDe(cfg);
    setR(atual ? doServidor(atual) : null);
    setCat(catalogo);
    return { atual, catalogo, usuarios: usuarios as UsuarioLista[], semServidor: !atual };
  });

  const atual = dados?.atual ?? null;
  const contaFuncoes = r && atual ? calcular(r, atual) : null;
  const mudCat = mudancasDoCatalogo(cat, dados?.catalogo ?? null);
  const conta = contaFuncoes ? { ...contaFuncoes, sujo: contaFuncoes.sujo || mudCat.length > 0, total: contaFuncoes.mudancas.length + mudCat.length } : null;
  const ref = React.useRef({ conta, salvando });
  ref.current = { conta, salvando };
  useMudancasNaoSalvas(() => !!ref.current.conta?.sujo && !ref.current.salvando);

  const mudarLinha = (k: string, p: Partial<Linha>) => setR((s) => (s ? { ...s, [k]: { ...s[k], ...p } } : s));

  async function revisar() {
    if (!conta || !dados || !atual) return;
    const { est, mudancas, valido, total } = conta;
    if (!valido || !total || !cat) return;
    await abrirDialogo({
      titulo: 'Confirmar mudanças',
      largo: true,
      corpo: (
        <Mudancas
          itens={[...mudCat.map((m) => ({ titulo: m.titulo, antes: m.antes, depois: m.depois })), ...mudancas.map((m) => ({ titulo: RECURSOS[m.chave].titulo, antes: m.antes, depois: m.depois }))]}
          afetados={[...afetadosDoCatalogo(mudCat, cat, dados.usuarios), ...afetados(mudancas, dados.usuarios)]}
        />
      ),
      botoes: [
        { texto: 'Voltar e revisar', valor: null },
        { texto: 'Salvar mudanças', valor: 'salvar', tipo: 'primario' },
      ],
      aoConfirmar: async () => {
        setSalvando(true);
        try {
          const freeFeatures = Object.fromEntries(
            CHAVES_RECURSO.map((k) => {
              const e = est[k]!;
              return [k, e.modo === 'limite' ? { mode: 'limite', perDay: e.porDia } : { mode: e.modo }];
            }),
          );
          // O servidor grava campo a campo: mandar só a chave do catálogo não mexe no limite de motores.
          await salvarConfig({
            freeFeatures,
            ...(mudCat.length ? { freeTier: { canOnlySeeOwnMotors: !cat.gratis }, paidTier: { canOnlySeeOwnMotors: !cat.pago } } : {}),
          });
          const [me, cfg] = await Promise.all([lerMe().catch(() => null), lerConfig().catch(() => null)]);
          const novo: Atual = me?.recursosPlanoGratis ?? atual;
          const novoCat = cfg ? catalogoDe(cfg) : cat;
          setDados((d) => (d ? { ...d, atual: novo, catalogo: novoCat } : d));
          setR(doServidor(novo));
          setCat(novoCat);
          avisar('Funções do plano pago salvas.');
          return true;
        } catch (e) {
          avisar(mensagemDeErro(e, 'Não foi possível salvar. Nada foi alterado.'), { erro: true });
          return false;
        } finally {
          setSalvando(false);
        }
      },
    });
  }

  const topo = (
    <Cabecalho
      titulo="Funções do plano pago"
      texto="Ligue o interruptor para a função ficar paga. Quem assina usa sem limite; quem não paga tem só os acessos por dia que você escolher (0 = nenhum). Quem está no teste grátis e os admins também usam sem limite."
    />
  );
  if (dados?.semServidor)
    return (
      <>
        {topo}
        <Aviso>
          O servidor em uso ainda não tem as funções pagas. Hoje vale só o que está em Planos e limites (motores do plano gratuito) e os PDFs ficam no plano pago. Publique a versão nova do servidor
          para escolher função por função.
        </Aviso>
      </>
    );
  if (!r || !conta || !cat)
    return (
      <>
        {topo}
        {erro ? <FalhaAoCarregar mensagem={erro} tentar={carregar} /> : <Esqueleto linhas={10} />}
      </>
    );

  const { erros, sujo, valido, total } = conta;
  const pagas = CHAVES_RECURSO.filter((k) => r[k].pago).length;
  const busca = semAcento(q.trim());

  return (
    <div className="animate-subir">
      {topo}
      <BarraFerramentas>
        <Busca valor={q} aoDigitar={setQ} placeholder="Buscar função" />
        <span className="text-[13px] text-mudo">
          {plural(pagas, 'função paga', 'funções pagas')} de {CHAVES_RECURSO.length}
        </span>
      </BarraFerramentas>
      {!busca ? (
        <>
          <Secao titulo="Motores de outras contas" />
          <Cartao className="divide-y divide-borda">
            <LinhaInterruptor
              id="cat-gratis"
              titulo="Plano gratuito vê os motores de todas as contas"
              texto={cat.gratis ? 'Ligado · o motor que alguém cadastra aparece para quem não paga' : 'Desligado · quem não paga vê só os próprios motores'}
              ligado={cat.gratis}
              aoMudar={(v) => setCat((c) => (c ? { ...c, gratis: v } : c))}
            />
            <LinhaInterruptor
              id="cat-pago"
              titulo="Assinantes e teste grátis veem os motores de todas as contas"
              texto={cat.pago ? 'Ligado · o motor que alguém cadastra aparece para quem assina' : 'Desligado · quem assina vê só os próprios motores'}
              ligado={cat.pago}
              aoMudar={(v) => setCat((c) => (c ? { ...c, pago: v } : c))}
            />
            <div className="grid gap-1.5 px-5 py-4 text-[13px] leading-5 text-texto2">
              <b className="text-texto">O que cada um pode fazer no motor de outra conta</b>
              <span>Ver a ficha e os desenhos, e duplicar (copiar para os seus motores). A cópia é da pessoa: nela ela edita e exclui à vontade.</span>
              <span>Editar e excluir o motor de outra conta: nunca. Só quem cadastrou, ou o admin. O servidor confere em cada pedido.</span>
              <span>O nome da conta que cadastrou não aparece. Se duplicar é pago ou tem acessos por dia, escolha em Motores › Duplicar motor, logo abaixo.</span>
            </div>
          </Cartao>
        </>
      ) : null}
      {GRUPOS_RECURSO.map((grupo) => {
        const chaves = CHAVES_RECURSO.filter((k) => RECURSOS[k].grupo === grupo && (!busca || semAcento(`${RECURSOS[k].titulo} ${RECURSOS[k].texto}`).includes(busca)));
        if (!chaves.length) return null;
        return (
          <React.Fragment key={grupo}>
            <Secao titulo={grupo} extra={`${chaves.filter((k) => r[k].pago).length} pagas`} />
            <Cartao className="divide-y divide-borda">
              {chaves.map((k) => {
                const def = RECURSOS[k];
                const l = r[k];
                return (
                  <div key={k}>
                    <LinhaInterruptor
                      id={`liga-${k}`}
                      titulo={def.titulo}
                      texto={`${l.pago ? 'Paga' : 'Livre para todos'} · ${def.texto}`}
                      ligado={l.pago}
                      aoMudar={(pago) => mudarLinha(k, { pago })}
                    />
                    {l.pago ? (
                      <div className="max-w-[540px] animate-subir px-5 pb-4">
                        <Campo
                          id={`dia-${k}`}
                          rotulo="Acessos por dia para quem não paga"
                          unidade={def.unidade[1]}
                          modo="numeric"
                          max={4}
                          filtro={soDigitos(4)}
                          valor={l.usoGratis}
                          aoDigitar={(v) => mudarLinha(k, { usoGratis: v })}
                          erro={erros[k]}
                          ajuda={erros[k] ? undefined : ajudaDoCampo(k, l)}
                        />
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </Cartao>
          </React.Fragment>
        );
      })}
      <Rodape>
        O limite de motores guardados fica em Planos e limites. Os PDFs dos documentos da oficina contam também em "Compartilhar e imprimir PDF". Antes de salvar você vê o que muda e quem é afetado.
      </Rodape>
      {sujo || total ? (
        <BarraSalvar erro={!valido} texto={!valido ? 'Há números para corrigir.' : total ? `${plural(total, 'mudança', 'mudanças')} para salvar.` : 'Nada muda no que vale hoje.'}>
          <Botao
            tipo="texto"
            disabled={salvando}
            onClick={() => {
              if (atual) setR(doServidor(atual));
              if (dados?.catalogo) setCat(dados.catalogo);
            }}
          >
            Descartar
          </Botao>
          <Botao tipo="primario" disabled={!valido || total === 0} carregando={salvando} onClick={revisar}>
            Revisar e salvar
          </Botao>
        </BarraSalvar>
      ) : null}
    </div>
  );
}
