/**
 * Diálogos que devolvem a escolha (como o `confirmar` do painel antigo): `await confirmar({...})` → true/false.
 * `abrirDialogo` aceita corpo livre e botões; com `aoConfirmar`, o botão espera a ação e a janela só fecha se der certo.
 */
import * as React from 'react';
import { toast } from 'sonner';
import { Janela } from './ui/dialogo';
import { Botao } from './ui/botao';

type TipoBotao = 'primario' | 'secundario' | 'texto' | 'perigo' | 'perigo-cheio';
export type BotaoDialogo<T> = { texto: string; valor: T | null; tipo?: TipoBotao };

type Pedido = {
  id: number;
  titulo: React.ReactNode;
  descricao?: React.ReactNode;
  corpo?: React.ReactNode | ((fechar: (v: unknown) => void) => React.ReactNode);
  botoes: BotaoDialogo<unknown>[];
  largo?: boolean;
  gaveta?: boolean;
  aoConfirmar?: (valor: unknown) => Promise<boolean> | boolean;
  resolver: (v: unknown) => void;
};

let fila: Pedido[] = [];
let seq = 0;
const ouvintes = new Set<() => void>();
const avisarOuvintes = () => ouvintes.forEach((f) => f());

export function abrirDialogo<T = unknown>(
  op: Omit<Pedido, 'id' | 'resolver' | 'botoes' | 'aoConfirmar'> & { botoes?: BotaoDialogo<T>[]; aoConfirmar?: (valor: T) => Promise<boolean> | boolean },
): Promise<T | null> {
  return new Promise((resolver) => {
    fila = [
      ...fila,
      {
        ...op,
        botoes: (op.botoes ?? [{ texto: 'Fechar', valor: null, tipo: 'secundario' }]) as BotaoDialogo<unknown>[],
        aoConfirmar: op.aoConfirmar as Pedido['aoConfirmar'],
        id: ++seq,
        resolver: resolver as (v: unknown) => void,
      },
    ];
    avisarOuvintes();
  });
}

/** Fecha todas as janelas abertas (como "Fechar"). O roteador chama ao trocar de tela, ex.: botão Voltar do navegador. */
export function fecharDialogos() {
  if (!fila.length) return;
  fila.forEach((p) => p.resolver(null));
  fila = [];
  avisarOuvintes();
}

export function confirmar({ titulo, texto, ok = 'Confirmar', cancelar = 'Cancelar', perigo = false }: { titulo: string; texto?: React.ReactNode; ok?: string; cancelar?: string; perigo?: boolean }) {
  return abrirDialogo<boolean>({
    titulo,
    descricao: texto,
    botoes: [
      { texto: cancelar, valor: null, tipo: 'secundario' },
      { texto: ok, valor: true, tipo: perigo ? 'perigo-cheio' : 'primario' },
    ],
  }).then((v) => v === true);
}

/** Aviso curto no canto (some sozinho). */
export function avisar(texto: string, { erro = false, tempo = 4200 }: { erro?: boolean; tempo?: number } = {}) {
  if (erro) toast.error(texto, { duration: Math.max(tempo, 6000) });
  else toast.success(texto, { duration: tempo });
}

function Um({ p }: { p: Pedido }) {
  const [aberta, setAberta] = React.useState(true);
  const [ocupado, setOcupado] = React.useState<number | null>(null);
  const fechar = React.useCallback(
    (v: unknown) => {
      setAberta(false);
      p.resolver(v);
      setTimeout(() => {
        fila = fila.filter((x) => x.id !== p.id);
        avisarOuvintes();
      }, 160);
    },
    [p],
  );
  const clicar = async (b: BotaoDialogo<unknown>, i: number) => {
    if (b.valor === null || !p.aoConfirmar) return fechar(b.valor);
    setOcupado(i);
    try {
      const ok = await p.aoConfirmar(b.valor);
      if (ok !== false) fechar(b.valor);
    } finally {
      setOcupado(null);
    }
  };
  const corpo = typeof p.corpo === 'function' ? p.corpo(fechar) : p.corpo;
  return (
    <Janela
      aberta={aberta}
      aoFechar={() => ocupado === null && fechar(null)}
      titulo={p.titulo}
      descricao={p.descricao}
      largo={p.largo}
      gaveta={p.gaveta}
      rodape={p.botoes.map((b, i) => (
        <Botao key={i} tipo={b.tipo ?? 'secundario'} carregando={ocupado === i} disabled={ocupado !== null && ocupado !== i} onClick={() => clicar(b, i)}>
          {b.texto}
        </Botao>
      ))}
    >
      {corpo}
    </Janela>
  );
}

export function Dialogos() {
  const lista = React.useSyncExternalStore(
    (f) => {
      ouvintes.add(f);
      return () => ouvintes.delete(f);
    },
    () => fila,
  );
  return (
    <>
      {lista.map((p) => (
        <Um key={p.id} p={p} />
      ))}
    </>
  );
}
