import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/cn';

/** Botão no estilo shadcn/ui. Cor só na ação principal (laranja) e no perigo. */
export const estiloBotao = cva(
  'inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg font-medium transition-[background-color,color,border-color,box-shadow,transform] duration-150 select-none cursor-pointer disabled:pointer-events-none disabled:opacity-50 active:scale-[0.98] [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*=size-])]:size-4 no-underline hover:no-underline',
  {
    variants: {
      tipo: {
        primario: 'bg-acento text-sobre-acento shadow-sm hover:bg-acento-forte',
        secundario: 'border border-borda bg-superficie text-texto hover:bg-superficie2 hover:border-borda-forte',
        texto: 'text-texto2 hover:bg-superficie2 hover:text-texto',
        perigo: 'border border-borda bg-superficie text-erro hover:bg-erro-suave hover:border-erro/50',
        'perigo-cheio': 'bg-erro text-white shadow-sm hover:brightness-110 claro:text-white',
        link: 'h-auto px-0 text-acento hover:underline',
      },
      tamanho: {
        normal: 'h-9 px-3.5 text-sm',
        pequeno: 'h-8 px-2.5 text-[13px]',
        grande: 'h-11 px-5 text-[15px]',
        icone: 'size-9',
        'icone-pequeno': 'size-8',
      },
    },
    defaultVariants: { tipo: 'secundario', tamanho: 'normal' },
  },
);

type Props = Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'type'> &
  VariantProps<typeof estiloBotao> & {
    carregando?: boolean;
    icone?: React.ReactNode;
    href?: string;
    largo?: boolean;
    type?: 'button' | 'submit';
  };

export const Botao = React.forwardRef<HTMLButtonElement, Props>(function Botao({ className, tipo, tamanho, carregando, icone, href, largo, children, disabled, type = 'button', ...resto }, ref) {
  const classe = cn(estiloBotao({ tipo, tamanho }), largo && 'w-full', className);
  const conteudo = (
    <>
      {carregando ? <Loader2 className="animate-spin" aria-hidden /> : icone}
      {children}
    </>
  );
  if (href && !disabled) {
    return (
      <a href={href} className={classe} onClick={resto.onClick as unknown as React.MouseEventHandler<HTMLAnchorElement>} aria-label={resto['aria-label']} title={resto.title}>
        {conteudo}
      </a>
    );
  }
  return (
    <button ref={ref} type={type} className={classe} disabled={disabled || carregando} aria-busy={carregando || undefined} {...resto}>
      {conteudo}
    </button>
  );
});
