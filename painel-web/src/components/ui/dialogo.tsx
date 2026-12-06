import * as React from 'react';
import { Dialog } from 'radix-ui';
import { X } from 'lucide-react';
import { cn } from '@/lib/cn';

/**
 * Janela por cima da tela (Radix: foco preso, Esc fecha, leitor de tela anuncia). `gaveta` abre do lado direito
 * (detalhes); no celular as duas ocupam a largura.
 */
export function Janela({
  aberta,
  aoFechar,
  titulo,
  descricao,
  children,
  rodape,
  largo,
  gaveta,
}: {
  aberta: boolean;
  aoFechar: () => void;
  titulo: React.ReactNode;
  descricao?: React.ReactNode;
  children?: React.ReactNode;
  rodape?: React.ReactNode;
  largo?: boolean;
  gaveta?: boolean;
}) {
  return (
    <Dialog.Root open={aberta} onOpenChange={(v) => !v && aoFechar()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-sobreposicao backdrop-blur-[2px] data-[state=open]:animate-[entrar_150ms_ease-out]" />
        <Dialog.Content
          className={cn(
            'fixed z-50 flex flex-col bg-superficie text-texto shadow-flutuante outline-none',
            gaveta
              ? 'inset-y-0 right-0 w-full max-w-[460px] border-l border-borda data-[state=open]:animate-gaveta'
              : cn(
                  'top-1/2 left-1/2 max-h-[calc(100dvh-32px)] w-[calc(100vw-24px)] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-borda data-[state=open]:animate-entrar',
                  largo ? 'max-w-[640px]' : 'max-w-[440px]',
                ),
          )}
          aria-describedby={descricao ? undefined : undefined}
        >
          <div className="flex items-start justify-between gap-4 px-5 pt-5 pb-2">
            <div className="min-w-0">
              <Dialog.Title className="m-0 text-[17px] leading-6 font-semibold">{titulo}</Dialog.Title>
              {descricao ? (
                <Dialog.Description className="m-0 mt-1.5 text-sm leading-6 text-texto2">{descricao}</Dialog.Description>
              ) : (
                <Dialog.Description className="sr-only">{titulo}</Dialog.Description>
              )}
            </div>
            <Dialog.Close className="-mt-1 -mr-1 inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-mudo hover:bg-superficie2 hover:text-texto" aria-label="Fechar">
              <X className="size-4" />
            </Dialog.Close>
          </div>
          {children ? <div className="min-h-0 flex-1 overflow-y-auto px-5 py-2 text-sm leading-6 text-texto2 rolagem-fina">{children}</div> : null}
          {rodape ? <div className="flex flex-wrap justify-end gap-2 px-5 pt-3 pb-5 max-[480px]:[&>*]:flex-1">{rodape}</div> : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
