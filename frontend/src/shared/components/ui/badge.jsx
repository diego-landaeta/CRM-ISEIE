import { cva } from 'class-variance-authority';
import { cn } from '@/shared/lib/utils';

const badgeVariants = cva(
  // Rediseño #1441: la etiqueta es una píldora suave (12 px, peso medio); el color
  // fuerte se queda para los botones. Las variantes de estado evitan escribirla a mano.
  'inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-px text-xs font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2',
  {
    variants: {
      variant: {
        default: 'border-transparent bg-info-soft text-info-soft-foreground',
        secondary: 'border-transparent bg-muted text-muted-foreground',
        destructive: 'border-transparent bg-destructive-soft text-destructive-soft-foreground',
        exito: 'border-transparent bg-success-soft text-success-soft-foreground',
        aviso: 'border-transparent bg-warning-soft text-warning-soft-foreground',
        outline: 'border-border text-foreground',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  }
);

function Badge({ className, variant, ...props }) {
  return <div className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge };
