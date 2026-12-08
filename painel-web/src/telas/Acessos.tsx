/**
 * Quem entra no painel (só o dono vê esta tela). O dono vem do servidor (PAINEL_DONO_EMAIL) e não sai por aqui.
 * O dono libera e-mails da equipe. Com os pedidos ligados no servidor (PAINEL_PEDIDOS_DE_ACESSO), quem tenta entrar com
 * outra conta Google vira pedido para ele aceitar ou recusar; desligados (padrão desde 08/12/2026), a pessoa só vê que o
 * painel é da administração. Quem tem acesso é administrador.
 */
import * as React from 'react';
import { Plus, RefreshCw, ShieldCheck } from 'lucide-react';
import { listarAcessos, adicionarAcesso, liberarAcesso, recusarAcesso, apagarAcesso } from '@/lib/api';
import { dataBR, mensagemDeErro, numero, plural, quando } from '@/lib/util';
import { useCarregar } from '@/lib/usarDados';
import { usePainel } from '@/contexto';
import { Botao } from '@/components/ui/botao';
import { Bloco, Cartao } from '@/components/ui/cartao';
import { Campo } from '@/components/ui/campo';
import { Avatar, Esqueleto, FalhaAoCarregar, Vazio } from '@/components/ui/diversos';
import { Segmentado } from '@/components/ui/segmentado';
import { Celula, Tabela, Td, Th } from '@/components/ui/tabela';
import { BarraFerramentas, Cabecalho, Grade } from '@/components/pagina';
import { avisar, confirmar } from '@/components/dialogos';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
type Estado = 'pendente' | 'liberado' | 'recusado';
type Acesso = {
  _id: string;
  email: string;
  nome?: string;
  foto?: string;
  estado: Estado;
  origem?: string;
  decididoEm?: string;
  ultimoAcessoEm?: string;
  tentativas?: number;
  ultimaTentativaEm?: string;
};
type Tipo = 'liberar' | 'recusar' | 'apagar';
const contar = (lista: Acesso[]) => lista.filter((x) => x.estado === 'pendente').length;

const TEXTOS: Record<Tipo, (p: Acesso, pedidos: boolean) => { titulo: string; texto: string; ok: string; perigo?: boolean }> = {
  liberar: (p) => ({
    titulo: 'Dar acesso ao painel?',
    texto: `${p.email} vai entrar como administrador e poderá ver e mudar tudo: usuários, motores, preços e configurações do app.`,
    ok: 'Dar acesso',
  }),
  recusar: (p) =>
    p.estado === 'liberado'
      ? { titulo: 'Tirar o acesso?', texto: `${p.email} deixa de ser administrador e sai do painel na próxima ação. Dá para liberar de novo depois.`, ok: 'Tirar acesso', perigo: true }
      : { titulo: 'Recusar o pedido?', texto: `${p.email} não entra no painel. Novas tentativas dessa conta não voltam a aparecer como pedido.`, ok: 'Recusar', perigo: true },
  apagar: (p, pedidos) => ({
    titulo: 'Apagar da lista?',
    texto: pedidos ? `Se ${p.email} tentar entrar de novo, aparece outra vez em Pedidos.` : `${p.email} sai da lista. Se tentar entrar, só vê que o painel é da administração.`,
    ok: 'Apagar',
    perigo: true,
  }),
};

function detalhe(p: Acesso) {
  if (p.estado === 'liberado') {
    const como = p.origem === 'manual' ? 'Liberado por e-mail' : 'Pedido aceito';
    return [como, p.decididoEm ? ` · ${dataBR(p.decididoEm)}` : '', p.ultimoAcessoEm ? ` · entrou ${quando(p.ultimoAcessoEm)}` : ' · ainda não entrou'].join('');
  }
  const tentativas = (p.tentativas ?? 0) > 0 ? plural(p.tentativas ?? 0, 'tentativa', 'tentativas') : null;
  const ultima = p.ultimaTentativaEm ? quando(p.ultimaTentativaEm) : null;
  return [tentativas, ultima].filter(Boolean).join(' · ') || '—';
}

export default function Acessos() {
  const { eu, definirContadores } = usePainel();
  const [aba, setAba] = React.useState<Estado>('pendente');
  const [email, setEmail] = React.useState('');
  const [erroEmail, setErroEmail] = React.useState<string | null>(null);
  const [salvando, setSalvando] = React.useState(false);
  const [ocupado, setOcupado] = React.useState<string | null>(null);
  const { dados, setDados, erro, carregando, carregar } = useCarregar<{ donos: string[]; pedidos?: boolean; lista: Acesso[] }>(async () => {
    const r = await listarAcessos();
    definirContadores({ acessos: contar(r.lista) });
    return r;
  });

  const mudarLista = (f: (l: Acesso[]) => Acesso[]) =>
    setDados((d) => {
      if (!d) return d;
      const lista = f(d.lista);
      definirContadores({ acessos: contar(lista) });
      return { ...d, lista };
    });
  // Servidor antigo não manda "pedidos": vale o de antes (ligados).
  const pedidos = dados?.pedidos !== false;
  const guardar = (doc: Acesso) => mudarLista((l) => (l.some((x) => x._id === doc._id) ? l.map((x) => (x._id === doc._id ? doc : x)) : [doc, ...l]));

  async function agir(p: Acesso, tipo: Tipo) {
    if (!(await confirmar({ ...TEXTOS[tipo](p, pedidos), cancelar: 'Voltar' }))) return;
    setOcupado(`${p._id}:${tipo}`);
    try {
      if (tipo === 'apagar') {
        await apagarAcesso(p._id);
        mudarLista((l) => l.filter((x) => x._id !== p._id));
        avisar('Apagado da lista.');
        return;
      }
      guardar(tipo === 'liberar' ? await liberarAcesso(p._id) : await recusarAcesso(p._id));
      avisar(tipo === 'liberar' ? `${p.email} já pode entrar no painel.` : p.estado === 'liberado' ? 'Acesso tirado.' : 'Pedido recusado.');
    } catch (e) {
      avisar(mensagemDeErro(e), { erro: true });
    } finally {
      setOcupado(null);
    }
  }

  async function adicionar() {
    if (!dados) return;
    const e = email.trim().toLowerCase();
    if (!EMAIL.test(e)) return setErroEmail('Digite um e-mail válido.');
    if (dados.donos.includes(e)) return setErroEmail('Este é o e-mail do administrador principal: já tem acesso.');
    if (dados.lista.find((x) => x.email === e)?.estado === 'liberado') return setErroEmail('Este e-mail já tem acesso.');
    const ok = await confirmar({
      titulo: 'Dar acesso ao painel?',
      texto: `${e} vai entrar como administrador, com a conta Google desse e-mail, e poderá ver e mudar tudo: usuários, motores, preços e configurações do app.`,
      ok: 'Dar acesso',
      cancelar: 'Voltar',
    });
    if (!ok) return;
    setSalvando(true);
    setErroEmail(null);
    try {
      guardar(await adicionarAcesso(e));
      setEmail('');
      setAba('liberado');
      avisar(`${e} já pode entrar no painel.`);
    } catch (err) {
      setErroEmail(mensagemDeErro(err));
    } finally {
      setSalvando(false);
    }
  }

  const topo = (
    <Cabecalho
      titulo="Acessos ao painel"
      texto={
        pedidos
          ? 'Só você e os e-mails liberados aqui entram. Quem tenta entrar com outra conta Google aparece em Pedidos para você aceitar ou recusar. Quem tem acesso é administrador do app.'
          : 'Só você e os e-mails liberados aqui entram. Outra conta não entra nem vira pedido: só vê que o painel é da administração. Quem tem acesso é administrador do app.'
      }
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
        {erro ? <FalhaAoCarregar mensagem={erro} tentar={carregar} /> : <Esqueleto linhas={5} />}
      </>
    );

  const nPendentes = contar(dados.lista);
  const lista = dados.lista.filter((x) => x.estado === aba);
  const nLiberados = dados.lista.filter((x) => x.estado === 'liberado').length;

  const acoes = (p: Acesso) => {
    const b = (texto: string, tipo: Tipo, estilo: 'secundario' | 'primario' | 'perigo' | 'texto') => (
      <Botao key={tipo} tipo={estilo} tamanho="pequeno" carregando={ocupado === `${p._id}:${tipo}`} disabled={!!ocupado} onClick={() => agir(p, tipo)}>
        {texto}
      </Botao>
    );
    if (p.estado === 'pendente') return [b('Recusar', 'recusar', 'secundario'), b('Aceitar', 'liberar', 'primario')];
    if (p.estado === 'liberado') return [b('Tirar acesso', 'recusar', 'perigo')];
    return [b('Apagar', 'apagar', 'texto'), b('Liberar', 'liberar', 'secundario')];
  };

  return (
    <div className="animate-subir">
      {topo}
      <Grade>
        <Bloco titulo="Administrador principal" sub="Definido no servidor. Sempre entra e é o único que cuida desta lista.">
          <div className="grid gap-3">
            {dados.donos.map((e) => (
              <Celula
                key={e}
                antes={<Avatar nome={e} foto={eu.email === e ? eu.foto : null} />}
                titulo={<span className="break-all whitespace-normal">{e}</span>}
                sub={eu.email === e ? 'Você' : 'Principal'}
              />
            ))}
          </div>
        </Bloco>
        <Bloco
          titulo="Liberar um e-mail"
          sub={pedidos ? 'A pessoa entra com a conta Google desse e-mail. Não precisa esperar o pedido.' : 'Para pôr alguém da equipe: a pessoa entra com a conta Google desse e-mail.'}
        >
          <form
            noValidate
            className="flex flex-wrap items-start gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              adicionar();
            }}
          >
            <Campo
              className="min-w-[200px] flex-1"
              id="novo-email"
              rotulo="E-mail"
              tipo="email"
              modo="email"
              valor={email}
              placeholder="nome@gmail.com"
              erro={erroEmail}
              desabilitado={salvando}
              aoDigitar={(v) => {
                setEmail(v);
                if (erroEmail) setErroEmail(null);
              }}
            />
            <Botao type="submit" tipo="primario" icone={<Plus />} carregando={salvando} className="mt-[26px] max-[480px]:mt-0 max-[480px]:w-full">
              Dar acesso
            </Botao>
          </form>
        </Bloco>
      </Grade>
      <BarraFerramentas className="mt-6">
        <Segmentado
          rotulo="Situação"
          opcoes={[
            { valor: 'pendente', texto: nPendentes > 0 ? `Pedidos · ${numero(nPendentes)}` : 'Pedidos' },
            { valor: 'liberado', texto: 'Com acesso' },
            { valor: 'recusado', texto: 'Recusados' },
          ]}
          valor={aba}
          aoMudar={setAba}
        />
      </BarraFerramentas>
      <Cartao>
        {lista.length ? (
          <Tabela>
            <thead>
              <tr>
                <Th>Conta</Th>
                <Th larga>{aba === 'liberado' ? 'Acesso' : 'Tentativas'}</Th>
                <Th direita>
                  <span className="sr-only">Ações</span>
                </Th>
              </tr>
            </thead>
            <tbody>
              {lista.map((p) => (
                <tr key={p._id} className="last:[&>td]:border-b-0">
                  <Td className="max-w-0 min-w-[170px]">
                    <Celula antes={<Avatar nome={p.nome || p.email} foto={p.foto} />} titulo={p.nome || p.email} sub={p.nome ? p.email : aba === 'pendente' ? 'Sem nome na conta Google' : ''} />
                  </Td>
                  <Td larga className="text-texto2" title={p.ultimaTentativaEm ? dataBR(p.ultimaTentativaEm) : undefined}>
                    {detalhe(p)}
                  </Td>
                  <Td direita>
                    <div className="flex flex-wrap justify-end gap-2">{acoes(p)}</div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Tabela>
        ) : (
          <Vazio
            icone={<ShieldCheck />}
            titulo={aba === 'pendente' ? 'Nenhum pedido de acesso' : aba === 'liberado' ? 'Só você tem acesso' : 'Nenhum pedido recusado'}
            texto={
              aba === 'pendente'
                ? pedidos
                  ? 'Quando alguém tentar entrar no painel com a conta Google, o pedido aparece aqui.'
                  : 'Os pedidos de acesso estão desligados: quem não é da administração não entra nem vira pedido.'
                : aba === 'liberado'
                  ? 'Libere um e-mail acima ou aceite um pedido.'
                  : 'Os pedidos que você recusar ficam aqui. Novas tentativas dessas contas não voltam a pedir.'
            }
          />
        )}
      </Cartao>
      {nLiberados > 0 && aba !== 'liberado' ? <p className="m-0 mt-3 text-[13px] text-mudo">{`${plural(nLiberados, 'pessoa tem', 'pessoas têm')} acesso além de você.`}</p> : null}
    </div>
  );
}
