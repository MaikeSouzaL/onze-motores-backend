/** Quem entrou (dono ou não) e os números do menu (pedidos, exclusões e acessos pendentes). */
import * as React from 'react';

export type Eu = { uid?: string; nome?: string; email?: string; foto?: string | null; dono?: boolean };
export type Contadores = { pedidos: number; exclusoes: number; acessos: number };

type Ctx = { eu: Eu; contadores: Contadores; definirContadores: (p: Partial<Contadores>) => void; teste: boolean };

export const ContextoPainel = React.createContext<Ctx>({ eu: {}, contadores: { pedidos: 0, exclusoes: 0, acessos: 0 }, definirContadores: () => {}, teste: false });

export const usePainel = () => React.useContext(ContextoPainel);
