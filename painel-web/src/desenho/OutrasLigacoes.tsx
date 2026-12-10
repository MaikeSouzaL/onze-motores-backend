/**
 * Os outros tipos de ligação (igual ao app, componentes/detalhe/OutrasLigacoes.tsx): a partida do trifásico
 * (estrela-triângulo, série-paralelo, enrolamento parcial...), a rede monofásica com capacitor (Steinmetz), as duas
 * velocidades (Dahlander, dois enrolamentos) e o polo sombreado. São quadros de "o que vai em cada fase".
 */
import { geometria, type ResultadoFicha, type TipoLigacaoEspecial } from '@/rebobinagem';

function Quadro({ c }: { c: geometria.ComoLigar }) {
  return (
    <div className="grid gap-2 rounded-lg border border-borda bg-superficie px-4 py-3">
      <p className="m-0 text-sm font-medium text-texto">{c.titulo}</p>
      {c.passos.map((p) => (
        <div key={p.titulo} className="grid gap-1">
          <p className="m-0 text-[13px] font-medium text-texto2">{p.titulo}</p>
          <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-0.5 text-[13px]">
            {(
              [
                ['R', p.r],
                ['S', p.s],
                ['T', p.t],
                ['Unir e isolar', p.unir],
              ] as const
            )
              .filter(([, v]) => v)
              .map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="text-mudo">{k}</dt>
                  <dd className="m-0 text-texto tabular-nums">{v}</dd>
                </div>
              ))}
          </dl>
        </div>
      ))}
      <p className="m-0 text-xs leading-5 text-mudo">{c.nota}</p>
    </div>
  );
}

function Secao({ titulo, texto, children }: { titulo: string; texto?: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-2">
      <p className="m-0 text-xs font-medium tracking-wide text-mudo uppercase">{titulo}</p>
      {texto ? <p className="m-0 text-[13px] leading-5 text-texto2">{texto}</p> : null}
      {children}
    </section>
  );
}

/** Trifásico: a partida escolhida, a rede monofásica (Steinmetz) e a outra velocidade do motor de dois enrolamentos. */
export function LigacoesDoTrifasico({ R }: { R: ResultadoFicha }) {
  if (R.mono) return null;
  const partida = R.partidaTri && R.partidaTri !== 'dir' ? R.partidaTri : null;
  const st = R.especial === 'st' ? geometria.steinmetz(R, R.kW) : null;
  const dois = R.especial === '2e' ? geometria.duasVelocidades('2e', R.polos, R.polos2) : null;
  if (!partida && !st && !dois) return null;
  return (
    <div className="grid gap-4">
      {partida ? (
        <Secao titulo={`Partida: ${geometria.NOME_PARTIDA_TRI[partida].titulo}`} texto={geometria.NOME_PARTIDA_TRI[partida].texto}>
          {geometria.comoPartir(R, partida).map((c) => (
            <Quadro key={c.titulo} c={c} />
          ))}
        </Secao>
      ) : null}
      {st ? (
        <Secao titulo="Rede monofásica (Steinmetz)" texto={geometria.NOME_ESPECIAL.st.texto}>
          <Quadro c={st} />
        </Secao>
      ) : null}
      {dois ? (
        <Secao titulo="Duas velocidades">
          <Quadro c={dois} />
        </Secao>
      ) : null}
    </div>
  );
}

/** Sem desenho automático (Dahlander, polo sombreado): como ligar cada velocidade. */
export function LigacaoSemDesenho({ especial, motivo }: { especial?: string; motivo: string }) {
  const tipo = especial === 'dc' || especial === 'dv' || especial === 'ps' ? (especial as TipoLigacaoEspecial) : motivo === 'Dahlander' ? 'dahlander' : null;
  const c = tipo ? geometria.duasVelocidades(tipo) : null;
  if (!c) return null;
  return (
    <Secao titulo={tipo === 'ps' ? 'Como ligar' : 'Duas velocidades'}>
      <Quadro c={c} />
    </Secao>
  );
}
