import { useId, useLayoutEffect, useRef } from 'react';
import Portal from './portal';
import { useModalAccesible } from '@/shared/hooks/useDialogA11y';
import { X, WarningCircle, Question, Info, CheckCircle } from '@phosphor-icons/react';

const TONE_STYLES = {
  default: { icon: Question, iconBg: 'bg-primary/10 text-primary', confirmBg: 'bg-primary hover:bg-primary/90' },
  destructive: { icon: WarningCircle, iconBg: 'bg-red-100 dark:bg-red-950/40 text-red-700 dark:text-red-400', confirmBg: 'bg-red-600 hover:bg-red-700' },
  warning: { icon: WarningCircle, iconBg: 'bg-amber-100 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400', confirmBg: 'bg-amber-600 hover:bg-amber-700' },
  success: { icon: CheckCircle, iconBg: 'bg-emerald-100 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400', confirmBg: 'bg-emerald-600 hover:bg-emerald-700' },
  info: { icon: Info, iconBg: 'bg-blue-100 dark:bg-blue-950/40 text-blue-700 dark:text-blue-400', confirmBg: 'bg-blue-600 hover:bg-blue-700' },
};

// Doble clic (#1238). Con el diálogo abriéndose o cerrándose en el primer clic,
// el segundo cae en otra cosa: en el fondo (y lo cancelaba) o, ya cerrado, en
// lo que hubiera debajo (en Diplomas › Emitidos abría la ficha de otra fila).
/** Durante este tiempo tras abrir, un clic en el fondo no cierra. */
const FONDO_INACTIVO_MS = 300;
/** Durante este tiempo tras pulsar un botón del diálogo, los clics se tragan. */
const ESCUDO_MS = 400;

/**
 * Se traga los clics que lleguen justo después de este, estén donde estén.
 * Escucha en `window` y en captura, así que funciona aunque el diálogo ya se
 * haya desmontado. Un clic de teclado (Enter/Espacio, `detail` 0) no trae
 * segundo clic detrás: no se protege.
 */
function tragarClicsSiguientes(e) {
  if (typeof window === 'undefined' || !e || e.detail === 0) return;
  const hasta = Date.now() + ESCUDO_MS;
  const tragar = (ev) => {
    if (Date.now() > hasta) { quitar(); return; }
    ev.preventDefault();
    ev.stopPropagation();
  };
  function quitar() {
    window.removeEventListener('click', tragar, true);
    window.removeEventListener('dblclick', tragar, true);
  }
  window.addEventListener('click', tragar, true);
  window.addEventListener('dblclick', tragar, true);
  setTimeout(quitar, ESCUDO_MS);
}

/**
 * Dialog de confirmacion reutilizable.
 *
 * props:
 *  - open: boolean
 *  - title: string
 *  - message: string | ReactNode
 *  - confirmLabel: string (default 'Confirmar')
 *  - cancelLabel: string (default 'Cancelar')
 *  - tone: 'default' | 'destructive' | 'warning' | 'success' | 'info'
 *  - onConfirm: () => void
 *  - onCancel: () => void
 *  - loading: boolean (deshabilita confirm)
 *  - confirmDisabled: boolean (deshabilita confirm sin decir «Procesando…»: falta algo por
 *    hacer, p. ej. marcar «He revisado el temario» en Diplomas, #954, gemela de CRM#1340)
 *
 * Accesible: el foco entra al abrir y vuelve al boton al cerrar, Tab no sale del dialogo
 * y Escape cancela (salvo con `loading`). Ver `useModalAccesible`.
 *
 * Doble clic: el fondo solo cierra si el clic empieza y acaba en él y no en los
 * primeros 300 ms; el segundo clic de un doble clic no pulsa los botones del diálogo;
 * tras pulsar un botón, el segundo clic no atraviesa a la página.
 */
export default function ConfirmDialog({
  open, title, message,
  confirmLabel = 'Confirmar', cancelLabel = 'Cancelar',
  tone = 'default', onConfirm, onCancel, loading = false, confirmDisabled = false,
}) {
  const ref = useRef(null);
  const tituloId = useId();
  const abiertoEn = useRef(0);
  const pulsadoEnFondo = useRef(false);
  useModalAccesible(ref, { open, onClose: onCancel, bloqueado: loading });
  useLayoutEffect(() => { if (open) abiertoEn.current = Date.now(); }, [open]);
  if (!open) return null;
  const style = TONE_STYLES[tone] || TONE_STYLES.default;
  const Icon = style.icon;
  // Se pasa el evento como antes (onClick={onCancel} / onClick={onConfirm}).
  // El segundo clic de un doble clic (`detail` 2 o más) no pulsa ningún botón del
  // diálogo: si el diálogo se abrió con el primero, el segundo cae donde estaba el
  // puntero, y en el móvil el diálogo ocupa el ancho y ahí puede estar la X, Cancelar
  // o Confirmar (en Configuración › Campos, la papelera cae bajo la X). Si el primero
  // fue un botón del diálogo, al segundo ya se lo traga `tragarClicsSiguientes`.
  const cancelar = (e) => { if (e?.detail >= 2) return; tragarClicsSiguientes(e); onCancel?.(e); };
  const confirmar = (e) => { if (e?.detail >= 2) return; tragarClicsSiguientes(e); onConfirm?.(e); };
  const clicEnFondo = (e) => {
    const vale = pulsadoEnFondo.current && e.target === e.currentTarget
      && Date.now() - abiertoEn.current >= FONDO_INACTIVO_MS;
    pulsadoEnFondo.current = false;
    if (vale && !loading) { tragarClicsSiguientes(e); onCancel?.(); }
  };

  return (
    <Portal>
      <div className="fixed inset-0 !m-0 z-[80] flex items-center justify-center sm:p-4">
        <div className="fixed inset-0 !m-0 bg-black/60 backdrop-blur-sm"
          onPointerDown={(e) => { pulsadoEnFondo.current = e.target === e.currentTarget; }}
          onClick={clicEnFondo} />
        <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={tituloId} className="relative bg-card sm:rounded-lg border border-border w-full max-w-md flex flex-col max-h-[100dvh] sm:max-h-[92vh]">
          {/* Con mucho que leer (el temario de Diplomas, #954, gemela de CRM#1340), se desliza el texto y los botones quedan a la vista. */}
          <div className="px-5 pt-5 pb-3 min-h-0 overflow-y-auto">
            <div className="flex items-start gap-3">
              <div className={`w-10 h-10 rounded-md flex items-center justify-center flex-shrink-0 ${style.iconBg}`}>
                <Icon size={20} weight="regular" />
              </div>
              <div className="min-w-0 flex-1">
                <h2 id={tituloId} className="text-base font-semibold">{title}</h2>
                {message && <div className="text-sm text-muted-foreground mt-1">{message}</div>}
              </div>
              <button type="button" onClick={cancelar} aria-label="Cerrar" disabled={loading} className="p-1.5 rounded-md hover:bg-muted text-muted-foreground hover:text-foreground flex-shrink-0">
                <X size={16} />
              </button>
            </div>
          </div>
          <div className="flex justify-end gap-2 p-4 border-t border-border bg-muted/20">
            <button type="button" data-autofocus onClick={cancelar} disabled={loading}
              className="inline-flex items-center h-9 px-4 rounded-md border border-border bg-card text-sm font-medium hover:bg-muted disabled:opacity-50">
              {cancelLabel}
            </button>
            <button type="button" onClick={confirmar} disabled={loading || confirmDisabled}
              className={`inline-flex items-center h-9 px-4 rounded-md text-white text-sm font-semibold disabled:opacity-50 ${style.confirmBg}`}>
              {loading ? 'Procesando…' : confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </Portal>
  );
}
