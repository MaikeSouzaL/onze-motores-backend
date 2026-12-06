/**
 * Fotos: endereço comum (o servidor guarda as fotos desde 06/12). Fotos antigas que ainda estão no Google Drive
 * podem não abrir: no lugar fica um espaço vazio com um ícone, sem quebrar a tela.
 */
import * as React from 'react';
import { ImageOff } from 'lucide-react';
import { cn } from '@/lib/cn';
import { abrirDialogo } from './dialogos';

export function Foto({ src, alt = '', className, icone = true }: { src: string | null | undefined; alt?: string; className?: string; icone?: boolean }) {
  const [falhou, setFalhou] = React.useState(false);
  React.useEffect(() => setFalhou(false), [src]);
  if (!src || falhou)
    return (
      <span className={cn('flex items-center justify-center bg-superficie2 text-mudo', className)} role={alt ? 'img' : undefined} aria-label={alt || undefined}>
        {icone ? <ImageOff className="size-[40%] max-h-6 max-w-6" aria-hidden /> : null}
      </span>
    );
  return <img src={src} alt={alt} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFalhou(true)} className={cn('bg-superficie2 object-cover', className)} />;
}

export function verFoto(url: string, titulo = 'Foto') {
  return abrirDialogo<string>({
    titulo,
    largo: true,
    corpo: (
      <div className="flex justify-center">
        <Foto src={url} alt={titulo} className="max-h-[70vh] min-h-48 w-auto max-w-full rounded-lg object-contain" />
      </div>
    ),
    botoes: [
      { texto: 'Abrir em outra aba', valor: 'abrir', tipo: 'texto' },
      { texto: 'Fechar', valor: null },
    ],
  }).then((v) => {
    if (v === 'abrir') window.open(url, '_blank', 'noopener');
  });
}

/** Grade de miniaturas que abrem a foto grande. */
export function Miniaturas({ fotos, children }: { fotos: string[]; children?: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-2.5">
      {fotos.map((u, i) => (
        <button
          key={`${u}-${i}`}
          type="button"
          aria-label={`Foto ${i + 1} de ${fotos.length}`}
          onClick={() => verFoto(u, `Foto ${i + 1} de ${fotos.length}`)}
          className="aspect-square cursor-pointer overflow-hidden rounded-lg border border-borda bg-superficie2 p-0 transition-[border-color,transform] hover:border-borda-forte active:scale-[0.98]"
        >
          <Foto src={u} className="size-full" />
        </button>
      ))}
      {children}
    </div>
  );
}
