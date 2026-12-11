import { useEffect, useRef } from 'react';
import { useToast } from '@/shared/hooks/useToast';
import { X, CheckCircle, WarningCircle, Warning, Info } from '@phosphor-icons/react';

// Cuatro maneras de avisar: lo que salió bien, lo que salió mal, lo que hay que
// mirar ('warning') y lo que se explica ('info', ver abajo). La de advertencia ya se pedía («Llevar a Moodle») pero se
// pintaba como un éxito, con el check verde (CRM-ISEIE#858).
const AVISO = 'warning';

/*
  Los avisos emergentes (#863, gemela de CRM#1237):
  · En el móvil cabían 16 px de menos: `right-4 w-full max-w-[380px]` dejaba la
    caja en x = -16 a 375 px. Ahora ocupan el ancho con 16 px a cada lado y, desde
    `sm`, vuelven a ser 380 px a la derecha.
  · Un lector de pantalla no los leía. El contenedor está siempre (vacío no se ve
    ni tapa clics): una región viva que se monta con el aviso dentro no se anuncia
    en todos los lectores. Cada aviso es `status` (educado) o, si es un error,
    `alert` (interrumpe).
  · La descripción de un error iba en gris sobre el fondo rojo claro y no llegaba
    a 4,5:1: ahora hereda el color del aviso.
  · Si al salir el aviso el foco se había perdido (la lista se recargó, el botón
    pulsado ya no existe y el foco cae en <body>), va al aviso, para que el
    teclado siga en un sitio con sentido. Si el foco está en otra parte, no se toca.
  · `variant: 'info'` (CRM#1341): explicar algo que no es ni un éxito ni un error
    («No puedes hacerlo: hace falta el permiso…»), con su icono de información y
    no el check verde de «hecho».
*/
export default function Toaster() {
  const { toasts, addListener, dismiss } = useToast();
  const ultimo = useRef(null);
  const visto = useRef(null);

  useEffect(() => {
    return addListener();
  }, [addListener]);

  const idUltimo = toasts.length ? toasts[toasts.length - 1].id : null;
  useEffect(() => {
    if (idUltimo == null || idUltimo === visto.current) return;
    visto.current = idUltimo;
    const activo = document.activeElement;
    if (!activo || activo === document.body) ultimo.current?.focus();
  }, [idUltimo]);

  return (
    <div
      role="region"
      aria-label="Avisos"
      className="fixed bottom-4 max-lg:bottom-20 inset-x-4 sm:inset-x-auto sm:right-4 sm:w-[380px] z-[100] flex flex-col gap-2 pointer-events-none"
    >
      {toasts.map((t, i) => (
        <div
          key={t.id}
          ref={i === toasts.length - 1 ? ultimo : undefined}
          tabIndex={-1}
          role={t.variant === 'destructive' ? 'alert' : 'status'}
          aria-live={t.variant === 'destructive' ? 'assertive' : 'polite'}
          aria-atomic="true"
          className={`pointer-events-auto flex items-start gap-3 p-4 rounded-lg border focus:outline-none focus-visible:ring-2 focus-visible:ring-ring animate-in slide-in-from-bottom-4 fade-in-0 ${
            t.variant === 'destructive'
              ? 'bg-red-50 border-red-200 text-red-900 dark:bg-red-950 dark:border-red-800 dark:text-red-100'
              : t.variant === AVISO
                ? 'bg-amber-50 border-amber-200 text-amber-900 dark:bg-amber-950 dark:border-amber-800 dark:text-amber-100'
                : 'bg-card border-border text-foreground'
          }`}
        >
          <div className="flex-shrink-0 mt-0.5">
            {t.variant === 'destructive'
              ? <WarningCircle size={18} weight="regular" className="text-red-500" />
              : t.variant === AVISO
                ? <Warning size={18} weight="regular" className="text-amber-500" />
                : t.variant === 'info'
                  ? <Info size={18} weight="regular" className="text-info" />
                  : <CheckCircle size={18} weight="regular" className="text-emerald-500" />
            }
          </div>
          <div className="flex-1 min-w-0">
            {t.title && <p className="text-sm font-semibold">{t.title}</p>}
            {t.description && (
              <p className={`text-xs mt-0.5 ${t.variant === 'destructive' ? '' : 'text-muted-foreground'}`}>{t.description}</p>
            )}
          </div>
          <button type="button" onClick={() => dismiss(t.id)} aria-label="Cerrar aviso"
            className="flex-shrink-0 rounded text-muted-foreground hover:text-foreground transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
            <X size={14} weight="bold" aria-hidden="true" />
          </button>
        </div>
      ))}
    </div>
  );
}
