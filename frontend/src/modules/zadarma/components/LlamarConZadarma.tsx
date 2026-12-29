import { PhoneOutgoing } from '@phosphor-icons/react';
import { toast } from '@/shared/hooks/useToast';
import { abrirTelefono } from '../lib/telefono';
import { useZadarma } from '../hooks/useZadarma';

/**
 * «Llamar con Zadarma» (CRM#137).
 *
 * Abre el teléfono del CRM y llama al prospecto desde el navegador (Diego, 23/12/2026):
 * se habla con el micrófono del ordenador, sin otra aplicación. Sale por la centralita:
 * al colgar se apunta sola en la ficha, sin que nadie tenga que escribir nada.
 *
 * Sin Zadarma en el campus no se pinta: el botón de siempre (móvil) sigue al
 * lado. Conectado pero sin extensión para esta persona, se pinta y lo explica
 * al pulsarlo, en vez de esconderse sin que nadie sepa por qué.
 */
export default function LlamarConZadarma({
  leadId,
  projectId,
  nombre,
  variante = 'compacto',
  onHecho,
}: {
  leadId: number;
  projectId: number | null | undefined;
  /** Para enseñar a quién se está llamando. */
  nombre?: string | null;
  /** `compacto`: el botón pequeño de la ficha. `ancho`: el del diálogo «Llamar». */
  variante?: 'compacto' | 'ancho';
  onHecho?: () => void;
}) {
  const campus = useZadarma(projectId);

  if (!campus) return null;
  const sinExtension = !campus.extension;
  const titulo = sinExtension
    ? 'No tienes extensión de Zadarma en este campus. Pídesela a un admin (Integraciones › Zadarma).'
    : `Llama desde el CRM, con el micrófono del ordenador (extensión ${campus.extension})`;

  function pulsar() {
    if (sinExtension) {
      toast({ title: 'Sin extensión de Zadarma', description: titulo, variant: 'destructive' });
      return;
    }
    abrirTelefono({ leadId, projectId: Number(projectId), nombre });
    onHecho?.();
  }

  if (variante === 'ancho') {
    return (
      <button type="button" onClick={pulsar} title={titulo}
        aria-label="Llamar con Zadarma"
        className={`h-9 px-4 rounded-md text-sm font-medium inline-flex items-center justify-center gap-2 whitespace-nowrap
                    focus:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60
                    ${sinExtension
                      ? 'border border-border text-muted-foreground hover:bg-muted'
                      : 'bg-primary text-primary-foreground hover:bg-primary/90'}`}>
        <PhoneOutgoing size={15} weight="bold" aria-hidden="true" />
        Llamar con Zadarma
      </button>
    );
  }

  return (
    <button type="button" onClick={pulsar} title={titulo}
      aria-label="Llamar con Zadarma"
      className={`inline-flex items-center gap-1 h-6 px-2 rounded-md border text-xs
                  focus:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60
                  ${sinExtension
                    ? 'border-border text-muted-foreground/70 hover:bg-muted'
                    : 'border-primary/40 text-primary hover:bg-primary/10'}`}>
      <PhoneOutgoing size={12} weight="bold" aria-hidden="true" />
      Zadarma
    </button>
  );
}
