import { useEffect, useState } from 'react';
import { Phone, Copy, Check, X, DeviceMobile } from '@phosphor-icons/react';
import Portal from '@/shared/components/ui/portal';
import LlamarConZadarma from '@/modules/zadarma/components/LlamarConZadarma';

/**
 * Llamar a un numero, sin que el boton se quede en nada.
 *
 * Antes esto era una linea:
 *
 *   window.location.href = `tel:+34...`;
 *
 * Y en el ordenador **no hace absolutamente nada**. Si el sistema no tiene una
 * aplicacion asociada al protocolo `tel:` —y un Windows normal no la tiene— el
 * navegador lo ignora en silencio: ni abre nada, ni avisa, ni falla. Diego
 * pulsaba y no pasaba nada (tarea #67). En un movil si funciona, y por eso se
 * escapo: se probo donde funcionaba.
 *
 * Aqui no se adivina el dispositivo —eso se hace mal siempre— sino que se
 * enseña el numero y se dan las dos salidas: marcar, que en un movil abre el
 * telefono, y copiar, que sirve en cualquier sitio. Peor que las dos es que no
 * pase nada.
 *
 * NO se manda a WhatsApp Web aunque ahi si haya boton de llamar. Sacar a la
 * gestora del CRM es lo contrario de para lo que existe este modulo: alli no
 * queda registro de la llamada, ni hay plantillas, ni historial del prospecto.
 * Se monto y se quito por eso.
 */
export default function Llamar({
  telefono,
  nombre,
  apuntada,
  zadarma,
  apuntarMovil,
  onCerrar,
}: {
  telefono: string;
  nombre?: string | null;
  /** Si el intento quedo registrado. Se dice: es la mitad del sentido de esto. */
  apuntada: boolean;
  /**
   * El prospecto, si su campus tiene Zadarma (#137). Entonces lo primero es
   * llamar por la centralita —queda grabada y se apunta sola al colgar— y el
   * movil pasa a ser la otra salida.
   */
  /** `telefonoFicha`: el teléfono de la ficha, que es al que llama Zadarma (null si no se pudo leer). */
  zadarma?: { leadId: number; projectId: number; telefonoFicha: string | null };
  /**
   * Con Zadarma, lo que se marque en el móvil no pasa por la centralita: al
   * pulsar «Marcar en el móvil» se apunta el intento (primero) y luego se marca.
   */
  apuntarMovil?: () => Promise<boolean>;
  onCerrar: () => void;
}) {
  const [copiado, setCopiado] = useState(false);
  // null: aún no se ha pulsado «Marcar en el móvil» (solo cuenta con Zadarma).
  const [movilApuntada, setMovilApuntada] = useState<boolean | null>(null);

  useEffect(() => {
    const alPulsar = (e: KeyboardEvent) => { if (e.key === 'Escape') onCerrar(); };
    document.addEventListener('keydown', alPulsar);
    return () => document.removeEventListener('keydown', alPulsar);
  }, [onCerrar]);

  // El aviso de copiado se quita solo; no hace falta que nadie lo cierre.
  useEffect(() => {
    if (!copiado) return undefined;
    const t = setTimeout(() => setCopiado(false), 2000);
    return () => clearTimeout(t);
  }, [copiado]);

  const limpio = `+${String(telefono).replace(/[^0-9]/g, '')}`;
  // Zadarma no llama al número de este chat sino al de la FICHA (es el que el
  // servidor manda a la centralita). Si no son el mismo, hay que verlo antes de
  // pulsar: se compara la parte nacional, como el CRM casa los números.
  const deLaFicha = zadarma?.telefonoFicha ? `+${zadarma.telefonoFicha.replace(/[^0-9]/g, '')}` : null;
  const otroNumero = Boolean(deLaFicha) && deLaFicha!.slice(-9) !== limpio.slice(-9);

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(limpio);
      setCopiado(true);
    } catch {
      // Sin permiso de portapapeles no se puede hacer mucho, pero el numero
      // esta a la vista y se puede seleccionar a mano.
      setCopiado(false);
    }
  };

  return (
    <Portal>
      <div
        className="fixed inset-0 z-[65] flex items-center justify-center p-4 bg-black/50"
        onClick={onCerrar}
        role="presentation"
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="wa-llamar-titulo"
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-sm rounded-lg border border-border bg-background shadow-xl"
        >
          <div className="flex items-start justify-between gap-3 p-4 border-b border-border">
            <h2 id="wa-llamar-titulo" className="font-semibold text-foreground">
              Llamar {nombre ? `a ${nombre}` : ''}
            </h2>
            <button type="button" onClick={onCerrar} aria-label="Cerrar"
              className="shrink-0 text-muted-foreground hover:text-foreground rounded
                         focus:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <X size={18} />
            </button>
          </div>

          <div className="p-4 space-y-3">
            <p className="text-center text-xl font-semibold text-foreground tabular-nums select-all">
              {limpio}
            </p>

            {zadarma ? (
              <div className="space-y-1.5">
                <p className="text-sm text-muted-foreground text-center leading-relaxed">
                  Por <strong className="text-foreground">Zadarma</strong>, desde aquí mismo, con el micrófono
                  del ordenador. Se llama al prospecto{deLaFicha ? <> al <strong className="text-foreground tabular-nums">{deLaFicha}</strong>, el de su ficha</> : ' al teléfono de su ficha'}.
                </p>
                {otroNumero && (
                  <p role="status" className="text-xs text-warning-soft-foreground text-center leading-relaxed">
                    Ojo: no es el número de este chat. Zadarma llama al de la ficha; para llamar a este, usa el móvil.
                  </p>
                )}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground text-center leading-relaxed">
                La llamada se hace <strong className="text-foreground">desde tu móvil</strong>.
                WhatsApp no deja hablar desde el ordenador.
              </p>
            )}

            <div className="flex flex-col gap-2 pt-1">
              {zadarma && (
                <LlamarConZadarma leadId={zadarma.leadId} projectId={zadarma.projectId} nombre={nombre} variante="ancho" onHecho={onCerrar} />
              )}
              {/* Un enlace de verdad, no un `window.location`: asi el navegador
                  decide, y en un movil abre el telefono. En el ordenador puede
                  no hacer nada — para eso esta el boton de copiar debajo. */}
              <a
                href={`tel:${limpio}`}
                onClick={zadarma && apuntarMovil ? async (e) => {
                  // El registro PRIMERO y el marcado después, como sin Zadarma:
                  // `tel:` puede congelar la pestaña en un móvil antes de apuntar.
                  e.preventDefault();
                  setMovilApuntada(await apuntarMovil());
                  window.location.href = `tel:${limpio}`;
                } : undefined}
                className={`h-9 px-4 rounded-md text-sm font-medium inline-flex items-center justify-center gap-2 whitespace-nowrap
                           focus:outline-none focus-visible:ring-2 focus-visible:ring-ring ${zadarma
                  // Con Zadarma, el móvil es la segunda salida: un solo botón principal.
                  ? 'border border-border text-foreground hover:bg-muted'
                  : 'bg-primary text-primary-foreground hover:bg-primary/90'}`}
              >
                <DeviceMobile size={15} weight="bold" aria-hidden="true" />
                Marcar en el móvil
              </a>
              <button
                type="button"
                onClick={copiar}
                className="h-9 px-4 rounded-md border border-border text-sm font-medium text-foreground
                           hover:bg-muted inline-flex items-center justify-center gap-2 whitespace-nowrap
                           focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {copiado
                  ? <><Check size={15} weight="bold" aria-hidden="true" /> Copiado</>
                  : <><Copy size={15} aria-hidden="true" /> Copiar el número</>}
              </button>
            </div>

            {/* Si el intento no quedo apuntado hay que DECIRLO: registrar la
                llamada es la mitad del sentido de este boton, y callarlo deja
                un hueco en el historial del prospecto sin que nadie lo sepa. */}
            {zadarma ? (
              // Con Zadarma no se apunta el intento: la llamada entra sola al
              // colgar, con su duración. Lo que se marque en el móvil no pasa
              // por la centralita y no llega: se dice.
              <p className={`text-xs text-center flex items-center justify-center gap-1.5 ${
                movilApuntada === false ? 'text-warning-soft-foreground' : 'text-muted-foreground'
              }`}>
                <Phone size={12} weight="fill" aria-hidden="true" />
                {movilApuntada === null
                  ? 'Por Zadarma se apunta sola al colgar; desde el móvil, se apunta el intento.'
                  : movilApuntada
                    ? 'El intento desde el móvil queda apuntado en el historial.'
                    : 'No se pudo apuntar en el historial — llama igual.'}
              </p>
            ) : (
              <p className={`text-xs text-center flex items-center justify-center gap-1.5 ${
                apuntada ? 'text-muted-foreground' : 'text-warning-soft-foreground'
              }`}>
                <Phone size={12} weight="fill" aria-hidden="true" />
                {apuntada
                  ? 'El intento queda apuntado en el historial.'
                  : 'No se pudo apuntar en el historial — llama igual.'}
              </p>
            )}
          </div>
        </div>
      </div>
    </Portal>
  );
}
