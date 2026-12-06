/**
 * Rotas por hash (#/rota/param?x=y), as mesmas do painel antigo: os links e a volta do AdMob continuam valendo.
 * A tela aberta pode avisar que tem mudanças não salvas: trocar de tela, sair ou fechar a aba pede confirmação.
 */
import * as React from 'react';
import { confirmar, fecharDialogos } from './components/dialogos';

export type Rota = { rota: string; param: string | null; query: URLSearchParams; hash: string };

export function lerRota(hash = location.hash): Rota {
  const bruto = hash.replace(/^#\/?/, '');
  const [caminho, busca = ''] = bruto.split('?');
  const [rota = '', ...resto] = caminho.split('/').map((p) => {
    try {
      return decodeURIComponent(p);
    } catch {
      return p;
    }
  });
  return { rota, param: resto.join('/') || null, query: new URLSearchParams(busca), hash };
}

type Ctx = {
  rota: Rota;
  /** Muda de tela (passa pela confirmação de mudanças não salvas). */
  ir: (caminho: string) => void;
  /** Troca o endereço sem abrir outra tela (guarda busca e filtro). */
  substituir: (caminho: string) => void;
  /** A tela diz se tem mudanças não salvas. */
  registrarSujo: (fn: (() => boolean) | null) => void;
  temMudancas: () => boolean;
  /** Muda a cada navegação de verdade: a tela monta de novo. */
  visita: number;
};

const Contexto = React.createContext<Ctx | null>(null);

export const TEXTO_SAIR = { titulo: 'Sair sem salvar?', texto: 'As mudanças desta tela ainda não foram salvas e serão perdidas.', ok: 'Sair sem salvar', cancelar: 'Continuar editando', perigo: true };

export function Roteador({ children }: { children: React.ReactNode }) {
  const [estado, setEstado] = React.useState(() => ({ rota: lerRota(), visita: 0 }));
  const sujo = React.useRef<(() => boolean) | null>(null);
  const anterior = React.useRef(location.hash);
  const forcar = React.useRef(false);

  const temMudancas = React.useCallback(() => {
    try {
      return !!sujo.current?.();
    } catch {
      return false;
    }
  }, []);

  React.useEffect(() => {
    const aoMudar = async () => {
      const novo = location.hash;
      if (!forcar.current && temMudancas()) {
        history.replaceState(null, '', anterior.current || '#/');
        if (!(await confirmar(TEXTO_SAIR))) return;
        forcar.current = true;
        location.hash = novo;
        return;
      }
      forcar.current = false;
      anterior.current = novo;
      sujo.current = null;
      fecharDialogos();
      setEstado((s) => ({ rota: lerRota(novo), visita: s.visita + 1 }));
      window.scrollTo({ top: 0 });
    };
    const antesDeFechar = (e: BeforeUnloadEvent) => {
      if (temMudancas()) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('hashchange', aoMudar);
    window.addEventListener('beforeunload', antesDeFechar);
    return () => {
      window.removeEventListener('hashchange', aoMudar);
      window.removeEventListener('beforeunload', antesDeFechar);
    };
  }, [temMudancas]);

  const valor = React.useMemo<Ctx>(
    () => ({
      rota: estado.rota,
      visita: estado.visita,
      ir: (caminho) => {
        const alvo = `#/${caminho.replace(/^#?\/?/, '')}`;
        if (alvo === location.hash) {
          // Mesmo endereço: abre de novo a tela (ex.: tocar no menu da tela em que já está).
          if (!temMudancas()) setEstado((s) => ({ rota: lerRota(alvo), visita: s.visita + 1 }));
          return;
        }
        location.hash = alvo;
      },
      substituir: (caminho) => {
        const alvo = `#/${caminho.replace(/^#?\/?/, '')}`;
        if (location.hash === alvo) return;
        history.replaceState(null, '', alvo);
        anterior.current = alvo;
      },
      registrarSujo: (fn) => {
        sujo.current = fn;
      },
      temMudancas,
    }),
    [estado, temMudancas],
  );
  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
}

export function useRoteador() {
  const c = React.useContext(Contexto);
  if (!c) throw new Error('useRoteador fora do Roteador');
  return c;
}

/** A tela avisa o roteador se tem mudanças não salvas (a função é lida na hora de sair). */
export function useMudancasNaoSalvas(temMudancas: () => boolean) {
  const { registrarSujo } = useRoteador();
  const ref = React.useRef(temMudancas);
  ref.current = temMudancas;
  React.useEffect(() => {
    registrarSujo(() => ref.current());
    return () => registrarSujo(null);
  }, [registrarSujo]);
}
