import type { ReactNode } from 'react';
import { toast } from '@/shared/hooks/useToast';

/*
  UN BOTÓN QUE NO SE PUEDE USAR, PERO QUE NO SE ESCONDE (CRM#1341).

  Se ve igual que el de verdad, apagado, y dice por qué: al pasar el ratón
  (title) y al pulsarlo (un aviso con la frase entera), que es lo que funciona
  también en el móvil, donde no hay «pasar el ratón». Con `aria-disabled` y no
  `disabled`: un botón `disabled` no recibe ni el ratón ni el toque, y entonces
  no podría explicarse. Para un lector de pantalla, el porqué va en su `title`.
*/
export default function AccionNoPermitida({
  porque, children, className = '', ariaLabel, testId,
}: {
  porque: string;
  children: ReactNode;
  className?: string;
  ariaLabel?: string;
  testId?: string;
}) {
  return (
    <button
      type="button"
      aria-disabled="true"
      aria-label={ariaLabel}
      title={porque}
      data-testid={testId}
      data-no-permitida="true"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        toast({ title: 'No puedes hacerlo', description: porque, variant: 'info' });
      }}
      className={`${className} opacity-50 cursor-not-allowed`}
    >
      {children}
    </button>
  );
}
