/**
 * Dados sem campo (pedido do dono, 17/12/2026): o que a IA ouviu nos vídeos e a ficha do acervo ainda não tem onde
 * guardar. Tudo fica salvo em "Outros dados" de cada ficha; aqui cada dado mostra quantas vezes apareceu, em quais
 * fichas, o campo sugerido e o que implementar (servidor, painel e app) para ele ter campo próprio.
 */
import * as React from 'react';
import { Check, Copy, ListPlus, RefreshCw } from 'lucide-react';
import { api } from '@/lib/api';
import { plural } from '@/lib/util';
import { useCarregar } from '@/lib/usarDados';
import { Botao } from '@/components/ui/botao';
import { Cartao, CartaoCorpo, CartaoTopo } from '@/components/ui/cartao';
import { Esqueleto, FalhaAoCarregar, Vazio } from '@/components/ui/diversos';
import { Selo } from '@/components/ui/selo';
import { Cabecalho } from '@/components/pagina';
import { avisar } from '@/components/dialogos';

type Passo = { onde: string; oQue: string };
type Dado = {
  chave: string;
  nome: string;
  vezes: number;
  totalFichas: number;
  fichas: { id: string; titulo: string; valor: string }[];
  exemplos: string[];
  unidade: string | null;
  jaTemCampo: boolean;
  motivo: string | null;
  sugestao: { campo: string; tipo: 'Number' | 'String' | null; unidade: string | null };
  passos: Passo[];
};
type Resposta = { itens: Dado[]; totalFichas: number };

const tipoEmTexto = (t: Dado['sugestao']['tipo']) => (t === 'Number' ? 'número' : 'texto');

/** O pedido pronto para colar (para quem vai programar): o dado, os exemplos e os passos. */
function textoDoPedido(d: Dado) {
  const cabeca = d.jaTemCampo
    ? `O dado "${d.nome}" já tem o campo ${d.sugestao.campo} na ficha do acervo, mas ficou em "Outros dados" em ${plural(d.totalFichas, 'ficha', 'fichas')}: ${d.motivo}.`
    : `Criar na ficha do acervo o campo ${d.sugestao.campo} (${tipoEmTexto(d.sugestao.tipo)}${d.sugestao.unidade ? `, em ${d.sugestao.unidade}` : ''}) para o dado "${d.nome}", que a IA ouviu ${plural(d.vezes, 'vez', 'vezes')} nos vídeos e hoje fica em "Outros dados".`;
  return [
    cabeca,
    `Exemplos: ${d.exemplos.map((e) => (d.unidade ? `${e} ${d.unidade}` : e)).join('; ')}.`,
    `Fichas: ${d.fichas.map((f) => f.id).join(', ')}${d.totalFichas > d.fichas.length ? ` e mais ${d.totalFichas - d.fichas.length}` : ''}.`,
    'Passos:',
    ...d.passos.map((p, i) => `${i + 1}. ${p.onde}: ${p.oQue}`),
  ].join('\n');
}

function CartaoDoDado({ d }: { d: Dado }) {
  const [copiado, setCopiado] = React.useState(false);
  async function copiar() {
    try {
      await navigator.clipboard.writeText(textoDoPedido(d));
      setCopiado(true);
      avisar('Pedido copiado. Cole na conversa com quem vai programar.');
      setTimeout(() => setCopiado(false), 2500);
    } catch {
      avisar('Não deu para copiar. Selecione o texto dos passos e copie à mão.', { erro: true });
    }
  }
  return (
    <Cartao>
      <CartaoTopo
        titulo={
          <span className="flex flex-wrap items-center gap-2">
            {d.nome}
            {d.jaTemCampo ? <Selo>já tem campo</Selo> : null}
          </span>
        }
        sub={`${plural(d.vezes, 'vez', 'vezes')} em ${plural(d.totalFichas, 'ficha', 'fichas')}`}
        acoes={
          <Botao tamanho="pequeno" icone={copiado ? <Check /> : <Copy />} onClick={copiar}>
            {copiado ? 'Copiado' : 'Copiar o pedido'}
          </Botao>
        }
      />
      <CartaoCorpo className="grid gap-4 border-t border-borda">
        <div className="grid gap-1.5">
          <p className="m-0 text-[13px] font-medium text-texto2">{d.jaTemCampo ? 'Campo que já existe' : 'Campo sugerido'}</p>
          <p className="m-0 text-sm text-texto">
            <code className="rounded bg-superficie2 px-1.5 py-0.5 text-[13px]">{d.sugestao.campo}</code>
            {d.jaTemCampo ? (
              <span className="text-texto2"> · ficou aqui porque {d.motivo}</span>
            ) : (
              <span className="text-texto2">
                {' '}
                · {tipoEmTexto(d.sugestao.tipo)}
                {d.sugestao.unidade ? `, em ${d.sugestao.unidade}` : ''}
              </span>
            )}
          </p>
        </div>
        <div className="grid gap-1.5">
          <p className="m-0 text-[13px] font-medium text-texto2">Valores ouvidos</p>
          <div className="flex flex-wrap gap-1.5">
            {d.exemplos.map((e) => (
              <Selo key={e}>{d.unidade ? `${e} ${d.unidade}` : e}</Selo>
            ))}
          </div>
        </div>
        <div className="grid gap-1.5">
          <p className="m-0 text-[13px] font-medium text-texto2">Fichas</p>
          <ul className="m-0 grid list-none gap-1 p-0">
            {d.fichas.map((f) => (
              <li key={f.id} className="min-w-0 text-sm">
                <a href={`#/ficha/${encodeURIComponent(f.id)}`} className="text-texto underline-offset-2 hover:underline">
                  {f.titulo}
                </a>
                <span className="text-mudo"> · {f.valor}</span>
              </li>
            ))}
            {d.totalFichas > d.fichas.length ? <li className="text-[13px] text-mudo">e mais {plural(d.totalFichas - d.fichas.length, 'ficha', 'fichas')}</li> : null}
          </ul>
        </div>
        <details className="group">
          <summary className="cursor-pointer text-[13px] font-medium text-texto2 select-none hover:text-texto">
            {d.jaTemCampo ? 'O que fazer' : 'Como implementar o campo'} ({plural(d.passos.length, 'passo', 'passos')})
          </summary>
          <ol className="m-0 mt-3 grid list-decimal gap-2.5 pl-5 text-sm leading-6 marker:text-mudo">
            {d.passos.map((p) => (
              <li key={p.onde} className="pl-1">
                <span className="font-medium text-texto">{p.onde}</span>
                <span className="block text-texto2">{p.oQue}</span>
              </li>
            ))}
          </ol>
        </details>
      </CartaoCorpo>
    </Cartao>
  );
}

export default function DadosSemCampo() {
  const dados = useCarregar<Resposta>(async () => ((await api.get('/v2/admin/painel/dados-sem-campo')) as { data: Resposta }).data);
  const r = dados.dados;
  return (
    <div className="animate-subir space-y-4">
      <Cabecalho
        titulo="Dados sem campo"
        texto='O que a IA ouviu nos vídeos e a ficha do acervo ainda não tem onde guardar. Nada se perde: fica salvo em "Outros dados" de cada ficha. Aqui cada dado mostra o campo sugerido e o que implementar para ele ter campo próprio.'
        acoes={
          <Botao icone={<RefreshCw />} carregando={dados.carregando && !!r} onClick={dados.carregar}>
            Atualizar
          </Botao>
        }
      />
      {!r && dados.erro ? (
        <FalhaAoCarregar mensagem={dados.erro} tentar={dados.carregar} />
      ) : !r ? (
        <Esqueleto linhas={6} />
      ) : !r.itens.length ? (
        <Vazio
          icone={<ListPlus />}
          titulo="Nenhum dado sem campo"
          texto="Quando a IA ouvir num vídeo um dado que a ficha não tem (por exemplo, a resistência da bobina), ele aparece aqui com o que implementar."
        />
      ) : (
        <>
          <p className="m-0 text-sm text-texto2">
            {plural(r.itens.length, 'dado', 'dados')} sem campo em {plural(r.totalFichas, 'ficha', 'fichas')}, os mais frequentes primeiro.
          </p>
          {r.itens.map((d) => (
            <CartaoDoDado key={d.chave} d={d} />
          ))}
        </>
      )}
    </div>
  );
}
