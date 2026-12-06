/**
 * Uma ficha do acervo, só para ver: os dados como o app mostra (Ficha, Estator, De onde vem) e os desenhos
 * feitos com ela (analisarAcervo, o mesmo cálculo do app). Abrir aqui não gasta acesso do dia de ninguém.
 */
import * as React from 'react';
import { ArrowLeft } from 'lucide-react';
import { lerFichaAcervo } from '@/lib/api';
import { mensagemDeErro } from '@/lib/util';
import { useRoteador } from '@/roteador';
import { Botao } from '@/components/ui/botao';
import { Bloco } from '@/components/ui/cartao';
import { Aviso, Dados, Esqueleto, FalhaAoCarregar, Vazio } from '@/components/ui/diversos';
import { Cabecalho } from '@/components/pagina';
import { Foto, verFoto } from '@/components/foto';
import { PainelDesenhos } from '@/desenho/PreviaDesenhos';
import { analisarAcervo, especAcervo, faseNome, partesDaPotencia, potenciaAcervo, tensaoTexto, textoConfiabilidade, tituloAcervo, urlFotoAcervo, type ItemAcervo } from '@/desenho/acervo';

const v = (x: string | number | null | undefined) => (x === null || x === undefined || x === '' ? null : x);
const mm = (x: number | null) => (x ? `${String(x).replace('.', ',')} mm` : null);

export default function FichaAcervo() {
  const { rota } = useRoteador();
  const id = rota.param ?? '';
  const [item, setItem] = React.useState<ItemAcervo | null | undefined>(undefined);
  const [erro, setErro] = React.useState<string | null>(null);
  const [recarga, setRecarga] = React.useState(0);

  React.useEffect(() => {
    let vivo = true;
    setErro(null);
    lerFichaAcervo(id)
      .then((r: ItemAcervo | null) => vivo && setItem(r))
      .catch((e) => {
        if (!vivo) return;
        if ((e as { status?: number }).status === 404 || (e as { status?: number }).status === 400) setItem(null);
        else setErro(mensagemDeErro(e));
      });
    return () => {
      vivo = false;
    };
  }, [id, recarga]);

  const a = React.useMemo(() => (item ? analisarAcervo(item) : null), [item]);
  const ferro = React.useMemo(
    () => (item ? { diametro: item.diametroInterno ?? undefined, pacote: item.comprimento ?? undefined, ranhuraAltura: undefined, ranhuraBoca: undefined, ranhuraFundo: undefined } : null),
    [item],
  );

  const migalha = [{ texto: 'Acervo', href: '#/acervo' }, { texto: item ? tituloAcervo(item) : 'Ficha' }];
  if (erro)
    return (
      <>
        <Cabecalho migalha={migalha} titulo="Ficha do acervo" />
        <FalhaAoCarregar mensagem={erro} tentar={() => setRecarga((n) => n + 1)} />
      </>
    );
  if (item === undefined)
    return (
      <>
        <Cabecalho migalha={migalha} titulo="Ficha do acervo" />
        <Esqueleto linhas={8} />
      </>
    );
  if (!item || !a)
    return (
      <>
        <Cabecalho migalha={migalha} titulo="Ficha do acervo" />
        <Vazio
          titulo="Ficha não encontrada"
          texto="Esta ficha não está mais no acervo."
          acao={
            <Botao href="#/acervo" icone={<ArrowLeft />}>
              Voltar ao acervo
            </Botao>
          }
        />
      </>
    );

  // Marca, carcaça e potência separadas do texto da tabela (que às vezes traz as três coladas).
  const partes = partesDaPotencia(item.potenciaCvTexto);
  const marcaFicha = item.marca || partes.marca;
  const carcacaFicha = item.carcaca || partes.carcaca;
  const urlFoto = urlFotoAcervo(item.foto, 'grande');
  const incompleta = a.estado === 'faltam' || a.estado === 'inconsistente';
  const estator: Array<[string, string | number | null]> = [
    ['Ranhuras', v(item.ranhuras)],
    ['Diâmetro interno', mm(item.diametroInterno)],
    ['Diâmetro externo', mm(item.diametroExterno)],
    ['Diâmetro do rotor', mm(item.diametroRotor)],
    ['Comprimento', mm(item.comprimento)],
  ];

  return (
    <div className="animate-subir">
      <Cabecalho migalha={migalha} titulo={tituloAcervo(item)} texto={especAcervo(item) || undefined} />
      <div className="grid min-w-0 gap-4 xl:grid-cols-2 xl:items-start">
        <div className="flex min-w-0 flex-col gap-4">
          {urlFoto ? (
            <Bloco titulo="Foto" sub="Foto de referência deste modelo, achada na internet: o motor da bancada pode ter outra cor ou acabamento.">
              <button
                type="button"
                onClick={() => verFoto(urlFoto, tituloAcervo(item))}
                aria-label="Ampliar a foto"
                className="block w-full cursor-zoom-in overflow-hidden rounded-lg border border-borda bg-white p-0"
              >
                <Foto src={urlFoto} alt={`Foto do motor ${tituloAcervo(item)}`} className="h-56 w-full bg-white object-contain" />
              </button>
            </Bloco>
          ) : null}
          {incompleta ? (
            <Aviso tipo="alerta">
              {a.estado === 'inconsistente'
                ? 'Os dados desta ficha não fecham um enrolamento. O motivo está no quadro do desenho.'
                : 'Esta ficha está incompleta: não dá para desenhar o enrolamento. O que falta está no quadro do desenho.'}
            </Aviso>
          ) : null}
          {item.avisos?.length ? <Aviso>{item.avisos[0]}</Aviso> : null}
          <Bloco titulo="Ficha" corpo={false}>
            <Dados
              className="py-1"
              linhas={[
                ['Marca', v(marcaFicha)],
                ['Aplicação', v(item.aplicacao)],
                ['Fase', faseNome(item.fase) || null],
                ['Potência', potenciaAcervo(item)],
                ['Polos', v(item.polos)],
                ['Rotação', item.rpm ? `${item.rpm} rpm` : null],
                ['Tensão', tensaoTexto(item.tensao) || null],
                ['Frequência', item.frequencia ? `${item.frequencia} Hz` : null],
                ['Corrente', item.correnteNominal ? `${String(item.correnteNominal).replace('.', ',')} A` : null],
                ['Carcaça', v(carcacaFicha)],
                ['Capacitor', v(item.capacitor)],
              ]}
            />
          </Bloco>
          <Bloco titulo="Estator" corpo={false}>
            {estator.some((l) => l[1] !== null) ? <Dados className="py-1" linhas={estator} /> : <p className="m-0 px-5 py-4 text-sm text-mudo">A ficha não traz as medidas do núcleo.</p>}
          </Bloco>
          <Bloco titulo="De onde vem esta ficha" corpo={false}>
            <Dados
              className="pt-1"
              linhas={[
                ['Confiabilidade', textoConfiabilidade(item.confiabilidade)],
                item.arquivoOrigem ? ['Origem', `${item.arquivoOrigem}${item.pagina ? `, página ${item.pagina}` : ''}`] : null,
                item.codigo ? ['Código', item.codigo] : null,
              ]}
            />
            <div className="grid gap-3 px-5 pt-2 pb-5">
              {item.estimados?.length ? <p className="m-0 text-[13px] leading-5 text-mudo">Valores estimados na ficha: {item.estimados.join(', ')}. Confira no motor.</p> : null}
              {item.textoOcr ? (
                <details>
                  <summary className="cursor-pointer text-[13px] font-medium text-texto2 select-none">Texto lido da tabela de origem</summary>
                  <pre className="m-0 mt-2 max-h-72 overflow-auto rounded-lg border border-borda bg-superficie2 p-3 text-xs leading-5 whitespace-pre-wrap text-texto2">{item.textoOcr}</pre>
                </details>
              ) : null}
            </div>
          </Bloco>
        </div>
        <div className="min-w-0 xl:sticky xl:top-4 xl:max-h-[calc(100vh-2rem)] xl:overflow-y-auto xl:rounded-xl rolagem-fina">
          <Bloco titulo="Desenho do enrolamento" sub="Feito com esta ficha, como o app faz. Só para ver.">
            <PainelDesenhos a={a} ferro={ferro} onde="acervo" />
          </Bloco>
        </div>
      </div>
    </div>
  );
}
