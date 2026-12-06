import * as React from 'react';
import { Switch } from 'radix-ui';
import { cn } from '@/lib/cn';

export function Interruptor({ className, ...p }: React.ComponentProps<typeof Switch.Root>) {
  return (
    <Switch.Root
      className={cn(
        'peer inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border border-transparent transition-colors outline-none focus-visible:ring-2 focus-visible:ring-acento focus-visible:ring-offset-2 focus-visible:ring-offset-superficie disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:bg-acento data-[state=unchecked]:bg-superficie3',
        className,
      )}
      {...p}
    >
      <Switch.Thumb className="pointer-events-none block size-5 translate-x-0.5 rounded-full bg-white shadow-md ring-0 transition-transform data-[state=checked]:translate-x-[22px]" />
    </Switch.Root>
  );
}

/** Linha de configuração: título, explicação e o interruptor à direita. */
export function LinhaInterruptor({
  titulo,
  texto,
  ligado,
  aoMudar,
  desabilitado,
  id,
}: {
  titulo: React.ReactNode;
  texto?: React.ReactNode;
  ligado: boolean;
  aoMudar: (v: boolean) => void;
  desabilitado?: boolean;
  id: string;
}) {
  return (
    <div className={cn('flex items-center justify-between gap-4 px-5 py-3.5', desabilitado && 'opacity-60')}>
      <label htmlFor={id} className="min-w-0 cursor-pointer">
        <span className="block text-sm font-medium text-texto">{titulo}</span>
        {texto ? <span className="mt-0.5 block text-[13px] leading-5 text-mudo">{texto}</span> : null}
      </label>
      <Interruptor id={id} checked={ligado} onCheckedChange={aoMudar} disabled={desabilitado} />
    </div>
  );
}
