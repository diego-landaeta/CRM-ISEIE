import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Warning, GitMerge } from '@phosphor-icons/react';
import Portal from '@/shared/components/ui/portal';

/*
  «FICHA PARECIDA CON VENTA O COBRO» (#1021/#1430).

  Antes de crear una venta, el servidor avisa si hay otra ficha del mismo
  campus con el mismo correo, el mismo teléfono o el mismo nombre y curso que
  ya tiene una venta o un cobro — para no duplicar al alumno sin darse cuenta.
  Responde 409 FICHA_PARECIDA_CON_VENTA con esas fichas.

  Mismo estilo que el aviso de venta repetida (VentaYaExisteAviso, CRM#898).
  Lo usan el formulario de Ventas (con «Fusionar antes») y Conciliación, sin él.
*/

export interface FichaParecida {
  id: number; nombre?: string; email?: string; telefono?: string;
  tiene_venta: boolean; tiene_cobro: boolean;
  motivo: 'correo' | 'telefono' | 'nombre_curso';
  /** Es de otra gestora fuera del alcance de quien vende: sin correo ni teléfono. */
  de_otra_gestora?: boolean;
}

/** Las fichas parecidas, si el error es un 409 FICHA_PARECIDA_CON_VENTA; si no, null. */
export function fichaParecidaDeError(err: unknown): FichaParecida[] | null {
  const e = err as { data?: { code?: string; data?: { fichas?: FichaParecida[] } } };
  return e?.data?.code === 'FICHA_PARECIDA_CON_VENTA' && e.data.data?.fichas ? e.data.data.fichas : null;
}

const ETIQUETA_MOTIVO: Record<FichaParecida['motivo'], string> = {
  correo: 'mismo correo',
  telefono: 'mismo teléfono',
  nombre_curso: 'mismo nombre y curso',
};

interface Props {
  fichas: FichaParecida[] | null;
  /** Cerrar el aviso sin hacer nada (se vuelve al formulario). */
  onCancelar: () => void;
  /** Reenviar el alta con `forzar_ficha_parecida: true`. */
  onCrearIgualmente: () => void | Promise<void>;
  /**
   * «Fusionar antes»: solo tiene sentido si ya hay con quién fusionar (cliente
   * existente/otra gestora). Quien llama abre su propio diálogo de fusión; sin
   * esta prop (Conciliación, que no tiene esa ficha propia), no se muestra.
   */
  onFusionar?: (ficha: FichaParecida) => void;
}

export default function FichaParecidaAviso({ fichas, onCancelar, onCrearIgualmente, onFusionar }: Props) {
  const [creando, setCreando] = useState(false);
  if (!fichas) return null;

  async function crearIgualmente() {
    setCreando(true);
    try { await onCrearIgualmente(); } finally { setCreando(false); }
  }

  return (
    <Portal>
      <div className="fixed inset-0 !m-0 z-[90] flex items-center justify-center p-4">
        <div className="fixed inset-0 !m-0 bg-black/50 backdrop-blur-sm" onClick={onCancelar} />
        <div role="alertdialog" aria-modal="true" className="relative bg-card rounded-lg border border-warning/30 w-full max-w-md p-5 space-y-3">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-md bg-warning-soft text-warning-soft-foreground flex items-center justify-center flex-shrink-0">
              <Warning size={18} weight="bold" />
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="font-semibold text-base">Ficha parecida con venta o cobro</h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Hay otra ficha que ya tiene una venta o un cobro. Revisa si es la misma persona antes de seguir.
              </p>
            </div>
          </div>
          <div className="space-y-2 max-h-56 overflow-y-auto">
            {fichas.map((f) => (
              <div key={f.id} className="rounded-md border border-warning/30 bg-warning-soft p-3 space-y-1.5">
                <p className="text-sm font-semibold truncate">{f.nombre || 'Sin nombre'}</p>
                <p className="text-xs text-muted-foreground truncate">
                  {f.de_otra_gestora ? 'De otra gestora' : <>{f.email || '—'} {f.telefono ? `· ${f.telefono}` : ''}</>}
                </p>
                <p className="text-xs text-warning-soft-foreground">
                  {ETIQUETA_MOTIVO[f.motivo]} · ya tiene {[f.tiene_venta && 'venta', f.tiene_cobro && 'cobro'].filter(Boolean).join(' y ')}
                </p>
                <div className="flex items-center gap-3 pt-0.5">
                  {!f.de_otra_gestora && (
                    <Link to={`/leads/${f.id}`} target="_blank" rel="noreferrer" className="text-xs text-primary font-semibold hover:underline">
                      Ver ficha
                    </Link>
                  )}
                  {onFusionar && !f.de_otra_gestora && (
                    <button type="button" onClick={() => onFusionar(f)}
                      className="text-xs font-semibold text-warning-soft-foreground hover:underline inline-flex items-center gap-1">
                      <GitMerge size={13} weight="bold" /> Fusionar antes
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
          <div className="flex flex-col gap-2">
            <button type="button" onClick={crearIgualmente} disabled={creando}
              className="h-9 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 disabled:opacity-50">
              {creando ? 'Creando…' : 'Crear la venta igualmente'}
            </button>
            <button type="button" onClick={onCancelar} disabled={creando}
              className="h-9 rounded-md border border-border text-sm hover:bg-muted disabled:opacity-50">
              Revisar
            </button>
          </div>
        </div>
      </div>
    </Portal>
  );
}