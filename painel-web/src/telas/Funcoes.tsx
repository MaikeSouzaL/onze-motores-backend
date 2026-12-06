/**
 * Funções do plano pago (ADM-02d do app). Cada função tem um interruptor: ligado, a função fica paga e o admin escolhe
 * quantos acessos por dia quem não paga ainda tem (0 = nenhum). Quem assina, quem está no teste grátis e os admins
 * usam tudo. O servidor guarda, conta o uso do dia e espelha no freeTier do app antigo.
 */
import * as React from 'react';
import { lerMe, listarUsuarios, salvarConfig } from '@/lib/api';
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
  const [salvando, setSalvando] = React.useState(false);
  const [q, setQ] = React.useState('');
  const { dados, setDados, erro, carregar } = useCarregar(async () => {
    const [me, usuarios] = await Promise.all([lerMe(), listarUsuarios().catch(() => [] as UsuarioLista[])]);
    const atual: Atual | null = me?.recursosPlanoGratis ?? null;
    setR(atual ? doServidor(atual) : null);
    return { atual, usuarios: usuarios as UsuarioLista[], semServidor: !atual };
  });

  const atual = dados?.atual ?? null;
  const conta = r && atual ? calcular(r, atual) : null;
  const ref = React.useRef({ conta, salvando });
  ref.current = { conta, salvando };
  useMudancasNaoSalvas(() => !!ref.current.conta?.sujo && !ref.current.salvando);

  const mudarLinha = (k: string, p: Partial<Linha>) => setR((s) => (s ? { ...s, [k]: { ...s[k], ...p } } : s));

  async function revisar() {
    if (!conta || !dados || !atual) return;
    const { est, mudancas, valido } = conta;
    if (!valido || !mudancas.length) return;
    await abrirDialogo({
      titulo: 'Confirmar mudanças',
      largo: true,
      corpo: <Mudancas itens={mudancas.map((m) => ({ titulo: RECURSOS[m.chave].titulo, antes: m.antes, depois: m.depois }))} afetados={afetados(mudancas, dados.usuarios)} />,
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
          await salvarConfig({ freeFeatures });
          const me = await lerMe().catch(() => null);
          const novo: Atual = me?.recursosPlanoGratis ?? atual;
          setDados((d) => (d ? { ...d, atual: novo } : d));
          setR(doServidor(novo));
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
  if (!r || !conta)
    return (
      <>
        {topo}
        {erro ? <FalhaAoCarregar mensagem={erro} tentar={carregar} /> : <Esqueleto linhas={10} />}
      </>
    );

  const { erros, mudancas, sujo, valido } = conta;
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
      {sujo || mudancas.length ? (
        <BarraSalvar erro={!valido} texto={!valido ? 'Há números para corrigir.' : mudancas.length ? `${plural(mudancas.length, 'mudança', 'mudanças')} para salvar.` : 'Nada muda no que vale hoje.'}>
          <Botao tipo="texto" disabled={salvando} onClick={() => atual && setR(doServidor(atual))}>
            Descartar
          </Botao>
          <Botao tipo="primario" disabled={!valido || mudancas.length === 0} carregando={salvando} onClick={revisar}>
            Revisar e salvar
          </Botao>
        </BarraSalvar>
      ) : null}
    </div>
  );
}
