import * as React from 'react';
import { mensagemDeErro } from './util';

/**
 * Carrega dados da API para uma tela: `dados` fica com o último que deu certo (Atualizar não apaga a tela),
 * `erro` com a mensagem pronta. Respostas antigas (de uma busca já trocada) são ignoradas.
 */
export function useCarregar<T>(buscar: () => Promise<T>, deps: React.DependencyList = [], { inicial = true }: { inicial?: boolean } = {}) {
  const [dados, setDados] = React.useState<T | null>(null);
  const [erro, setErro] = React.useState<string | null>(null);
  const [carregando, setCarregando] = React.useState(inicial);
  const seq = React.useRef(0);
  const buscarRef = React.useRef(buscar);
  buscarRef.current = buscar;

  const carregar = React.useCallback(async () => {
    const meu = ++seq.current;
    setCarregando(true);
    setErro(null);
    try {
      const r = await buscarRef.current();
      if (meu !== seq.current) return null;
      setDados(r);
      return r;
    } catch (e) {
      if (meu !== seq.current) return null;
      setErro(mensagemDeErro(e));
      return null;
    } finally {
      if (meu === seq.current) setCarregando(false);
    }
  }, []);

  React.useEffect(() => {
    if (inicial) carregar();
    return () => {
      seq.current++;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return { dados, setDados, erro, carregando, carregar };
}
