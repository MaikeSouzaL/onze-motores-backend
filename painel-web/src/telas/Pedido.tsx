/** Um pedido de ficha: dados do motor, fotos enviadas e a resposta do administrador (ADM-06 do app). */
import * as React from 'react';
import { Cog } from 'lucide-react';
import { listarPedidos, listarUsuarios, responderPedido, ErroApi } from '@/lib/api';
import { dataBR, horaBR, mensagemDeErro, nomeDoUsuario, situacaoDoPedido, TEXTO_PEDIDO, type UsuarioLista } from '@/lib/util';
import { useCarregar } from '@/lib/usarDados';
import { useMudancasNaoSalvas, useRoteador } from '@/roteador';
import { usePainel } from '@/contexto';
import { Botao } from '@/components/ui/botao';
import { Bloco } from '@/components/ui/cartao';
import { Campo } from '@/components/ui/campo';
import { Aviso, Dados, Esqueleto, FalhaAoCarregar, Vazio } from '@/components/ui/diversos';
import { Selo } from '@/components/ui/selo';
import { Segmentado } from '@/components/ui/segmentado';
import { Cabecalho, Coluna, Grade } from '@/components/pagina';
import { Miniaturas } from '@/components/foto';
import { avisar } from '@/components/dialogos';

const ROTULOS: Record<string, string> = {
  modelo: 'Modelo',
  faseTipo: 'Fase',
  quantidadeCanais: 'Ranhuras',
  diametroPacote: 'Diâmetro do pacote',
  comprimentoPacote: 'Comprimento do pacote',
  diametroBoca: 'Diâmetro da boca',
  marca: 'Marca',
  potencia: 'Potência',
  polos: 'Polos',
  rpm: 'Rotação',
  tensao: 'Tensão',
  descricao: 'Descrição',
};
const EM_MM = new Set(['diametroPacote', 'comprimentoPacote', 'diametroBoca']);
const simples = (v: unknown) => (typeof v === 'string' && v.trim() !== '') || typeof v === 'number';

export function valorLegivel(chave: string, v: unknown) {
  const s = String(v).trim();
  if (chave === 'faseTipo') return /^mono/i.test(s) ? 'Monofásico' : /^tri/i.test(s) ? 'Trifásico' : s;
  if (EM_MM.has(chave) && /^\d+([.,]\d+)?$/.test(s)) return `${s.replace('.', ',')} mm`;
  if (chave === 'rpm' && /^\d+$/.test(s)) return `${s} rpm`;
  if (chave === 'tensao' && /^[\d/ ,.]+$/.test(s)) return `${s} V`;
  return s;
}

export const rotuloDaChave = (k: string) => {
  const s = k
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
};

type Resultado = 'concluido' | 'rejeitado' | 'pendente';
const RESULTADOS: Array<{ valor: Resultado; texto: string }> = [
  { valor: 'concluido', texto: 'Respondido' },
  { valor: 'rejeitado', texto: 'Sem ficha' },
  { valor: 'pendente', texto: 'Pendente' },
];

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function Pedido() {
  const { rota, ir } = useRoteador();
  const { definirContadores } = usePainel();
  const id = rota.param ?? '';
  const [resultado, setResultado] = React.useState<Resultado>('concluido');
  const [resposta, setResposta] = React.useState('');
  const [inicial, setInicial] = React.useState<{ resultado: Resultado; resposta: string } | null>(null);
  const [enviando, setEnviando] = React.useState(false);
  const [erroEnvio, setErroEnvio] = React.useState<string | null>(null);

  const {
    dados: d,
    erro,
    carregar,
  } = useCarregar(async () => {
    const [pedidos, usuarios] = await Promise.all([listarPedidos(), listarUsuarios().catch(() => [] as UsuarioLista[])]);
    const p = (pedidos as any[]).find((x) => x._id === id);
    if (!p) throw new ErroApi('Pedido não encontrado. Ele pode ter sido removido.', { status: 404 });
    const dono = (usuarios as UsuarioLista[]).find((u) => u.uid === p.uid);
    definirContadores({ pedidos: (pedidos as any[]).filter((x) => situacaoDoPedido(x.status) === 'aguardando').length });
    const r: Resultado = situacaoDoPedido(p.status) === 'sem-ficha' ? 'rejeitado' : 'concluido';
    const txt = p.resposta ?? '';
    setResultado(r);
    setResposta(txt);
    setInicial({ resultado: r, resposta: txt });
    return { p, dono: dono ? nomeDoUsuario(dono) : null, email: dono?.email ?? null };
  });

  const estado = { resultado, resposta, inicial, enviando };
  const ref = React.useRef(estado);
  ref.current = estado;
  useMudancasNaoSalvas(() => {
    const s = ref.current;
    return !!s.inicial && !s.enviando && (s.resultado !== s.inicial.resultado || s.resposta.trim() !== s.inicial.resposta.trim());
  });

  async function enviar() {
    if (!d) return;
    if (resultado === 'concluido' && !resposta.trim()) {
      setErroEnvio('Escreva a resposta ou o link da ficha para quem pediu.');
      document.getElementById('resposta')?.focus();
      return;
    }
    setEnviando(true);
    ref.current = { ...ref.current, enviando: true };
    setErroEnvio(null);
    try {
      await responderPedido(d.p._id, { status: resultado, resposta: resposta.trim(), motorDados: d.p.motorDados ?? {} });
      avisar(resultado === 'concluido' ? 'Resposta enviada.' : resultado === 'rejeitado' ? 'Marcado como sem ficha.' : 'Pedido voltou para pendente.');
      setInicial({ resultado, resposta: resposta.trim() });
      ref.current = { ...ref.current, inicial: { resultado, resposta: resposta.trim() } };
      ir('pedidos');
    } catch (e) {
      setErroEnvio(mensagemDeErro(e, 'Não foi possível salvar a resposta. Tente de novo.'));
      setEnviando(false);
    }
  }

  const migalha = [{ texto: 'Pedidos de ficha', href: '#/pedidos' }, { texto: 'Pedido' }];
  if (!d)
    return (
      <>
        <Cabecalho migalha={migalha} titulo="Pedido de ficha" />
        {erro ? <FalhaAoCarregar mensagem={erro} tentar={carregar} /> : <Esqueleto linhas={8} />}
      </>
    );
  const { p, dono, email } = d;
  const m = p.motorDados ?? {};
  const conhecidos = Object.keys(ROTULOS).filter((k) => simples(m[k]));
  const outros = Object.keys(m).filter((k) => !ROTULOS[k] && simples(m[k]) && k !== 'fotosUrls');
  const fotos: string[] = Array.isArray(m.fotosUrls) ? m.fotosUrls.filter((u: unknown) => typeof u === 'string' && /^https?:\/\//.test(u)) : [];
  const sit = situacaoDoPedido(p.status);

  return (
    <div className="animate-subir">
      <Cabecalho
        migalha={migalha}
        titulo={String(m.modelo || 'Pedido sem modelo')}
        texto={p.createdAt ? `Pedido em ${dataBR(p.createdAt)} às ${horaBR(p.createdAt)}` : undefined}
        acoes={<Selo forte={sit === 'aguardando'}>{TEXTO_PEDIDO[sit]}</Selo>}
      />
      <Grade>
        <Coluna>
          <Bloco titulo="Quem pediu" corpo={false}>
            <Dados
              className="py-1"
              linhas={[
                ['Nome', dono && p.uid ? <a href={`#/usuario/${encodeURIComponent(p.uid)}`}>{dono}</a> : 'Usuário não encontrado'],
                ['E-mail', email],
              ]}
            />
          </Bloco>
          <Bloco titulo="Motor" corpo={false}>
            {conhecidos.length + outros.length === 0 ? (
              <Vazio icone={<Cog />} titulo="Sem dados" texto="O pedido veio sem dados do motor." />
            ) : (
              <Dados
                className="py-1"
                linhas={[...conhecidos.map((k): [string, string] => [ROTULOS[k], valorLegivel(k, m[k])]), ...outros.map((k): [string, string] => [rotuloDaChave(k), String(m[k])])]}
              />
            )}
          </Bloco>
          {fotos.length ? (
            <Bloco titulo="Fotos enviadas" sub={`${fotos.length} ${fotos.length === 1 ? 'foto' : 'fotos'}`}>
              <Miniaturas fotos={fotos} />
            </Bloco>
          ) : null}
          {p.observacoes ? (
            <Bloco titulo="Observações do usuário">
              <p className="m-0 text-sm leading-6 whitespace-pre-line text-texto">{p.observacoes}</p>
            </Bloco>
          ) : null}
        </Coluna>
        <div className="min-w-0 xl:sticky xl:top-6 xl:self-start">
          <Bloco titulo="Resposta" sub="Quem pediu vê este texto no aviso do app">
            <div className="grid gap-4">
              <Segmentado
                rotulo="Resultado"
                opcoes={RESULTADOS}
                valor={resultado}
                aoMudar={(v) => {
                  setResultado(v);
                  setErroEnvio(null);
                }}
              />
              <Campo
                id="resposta"
                rotulo={resultado === 'rejeitado' ? 'Motivo (aparece para o usuário)' : 'Resposta ou link da ficha'}
                linhas={7}
                max={2000}
                ortografia
                valor={resposta}
                aoDigitar={(v) => {
                  setResposta(v);
                  if (erroEnvio) setErroEnvio(null);
                }}
                ajuda="Ponha aqui o link, o prazo e qualquer recado."
              />
              {erroEnvio ? <Aviso tipo="erro">{erroEnvio}</Aviso> : null}
              <Botao tipo="primario" largo carregando={enviando} onClick={enviar}>
                {enviando ? 'Salvando…' : 'Salvar resposta'}
              </Botao>
            </div>
          </Bloco>
        </div>
      </Grade>
    </div>
  );
}
