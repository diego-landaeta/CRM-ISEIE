import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva } from 'class-variance-authority';
import { cn } from '@/shared/lib/utils';

const buttonVariants = cva(
  // Rediseño #1441: 32 px de alto (28 el pequeño), letra de 13, esquinas de 7 px y 7 px entre icono y texto.
  'inline-flex items-center justify-center gap-[7px] whitespace-nowrap rounded-[7px] text-[13px] font-medium ring-offset-background transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50',
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground hover:bg-primary/90',
        destructive: 'bg-destructive text-destructive-foreground hover:bg-destructive/90',
        // El secundario de siempre: blanco con borde fino (en oscuro, la tarjeta).
        outline: 'border border-border bg-card hover:bg-accent hover:text-accent-foreground',
        secondary: 'bg-secondary text-secondary-foreground hover:bg-secondary/80',
        // El discreto: sin borde y en el gris secundario (Importar, Exportar, Anterior).
        ghost: 'text-muted-foreground hover:bg-accent hover:text-accent-foreground',
        link: 'text-primary underline-offset-4 hover:underline',
      },
      size: {
        default: 'h-8 px-3',
        // El pequeño solo baja de alto (28 px); la letra sigue en 13 para que
        // «Configurar» se lea igual en una fila que en la cabecera.
        sm: 'h-7 px-2.5',
        lg: 'h-10 px-5 text-sm',
        icon: 'h-8 w-8',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  }
);

/**
 * Button — wrapper shadcn con variantes (variant, size).
 * Acepta cualquier prop de <button> nativo + asChild para Slot.
 *
 * @type {React.ForwardRefExoticComponent<
 *   React.ButtonHTMLAttributes<HTMLButtonElement> & {
 *     variant?: 'default' | 'destructive' | 'outline' | 'secondary' | 'ghost' | 'link';
 *     size?: 'default' | 'sm' | 'lg' | 'icon';
 *     asChild?: boolean;
 *   } & React.RefAttributes<HTMLButtonElement>
 * >}
 */
const Button = React.forwardRef(({ className, variant, size, asChild = false, ...props }, ref) => {
  const Comp = asChild ? Slot : 'button';
  return <Comp className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props} />;
});
Button.displayName = 'Button';

// `buttonVariants` da la forma de botón a lo que no puede ser un <Button> (un <Link>, un <a>).
export { Button, buttonVariants };
