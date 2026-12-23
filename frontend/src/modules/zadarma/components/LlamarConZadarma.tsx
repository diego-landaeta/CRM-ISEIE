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
  /**
   * `compacto`: el botón pequeño. `ancho`: el del diálogo «Llamar».
   * `cabecera`: junto a «Llamar» en la barra de la ficha (escritorio).
   * `redondo`: entre los botones redondos de la ficha en el móvil.
   */
  variante?: 'compacto' | 'ancho' | 'cabecera' | 'redondo';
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

  // Con el mismo aspecto que «Llamar» y «WhatsApp» de la barra de la ficha.
  if (variante === 'cabecera') {
    return (
      <button type="button" onClick={pulsar} title={titulo}
        aria-label="Llamar con Zadarma"
        className={`inline-flex h-8 items-center gap-[7px] whitespace-nowrap rounded-[7px] border bg-card px-3 text-[13px] font-medium transition-colors
                    hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50
                    ${sinExtension ? 'border-border text-muted-foreground' : 'border-primary/40 text-primary'}`}>
        <PhoneOutgoing size={16} aria-hidden="true" />
        <span className="max-lg:hidden">Zadarma</span>
      </button>
    );
  }

  // Como los botones redondos de la ficha en el móvil (Llamar, WhatsApp, Nota).
  if (variante === 'redondo') {
    return (
      <button type="button" onClick={pulsar} title={titulo}
        aria-label="Llamar con Zadarma"
        className="group grid justify-items-center gap-1 text-[11.5px] text-muted-foreground focus-visible:outline-none disabled:opacity-50">
        <span className={`grid h-11 w-11 place-items-center rounded-full border transition-colors group-hover:bg-muted group-focus-visible:ring-2 group-focus-visible:ring-ring
                          ${sinExtension ? 'border-border text-muted-foreground' : 'border-primary/40 text-primary'}`}>
          <PhoneOutgoing size={16} aria-hidden="true" />
        </span>
        Zadarma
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
