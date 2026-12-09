import { useId, useRef, useState } from 'react';
import { X } from '@phosphor-icons/react';
import { useModalAccesible } from '@/shared/hooks/useDialogA11y';
import { formatCurrency, formatDate } from '@/shared/lib/format';
import { sumarDias, type CuotaFicha } from '../api/impagos.api';

/*
  ACORDAR OTRA FECHA (CRM-ISEIE#1028, gemela de CRM#1439). La comercial apunta lo que ha hablado con el
  alumno: la cuota pasa a vencer el día acordado, el aviso y la suspensión se
  cuentan desde ahí y queda quién lo acordó. Si ya estaba suspendido por esa
  cuota, se reactiva.
*/

interface Props {
  cuota: CuotaFicha;
  hoy: string;
  guardando: boolean;
  error: string | null;
  onGuardar: (fecha: string, nota: string) => void;
  onCerrar: () => void;
}

export default function AcuerdoDialog({ cuota, hoy, guardando, error, onGuardar, onCerrar }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();
  const minimo = sumarDias(hoy, 1);
  const maximo = sumarDias(hoy, 90);
  const [fecha, setFecha] = useState(cuota.acuerdo_fecha && cuota.acuerdo_fecha > hoy ? cuota.acuerdo_fecha : sumarDias(hoy, 7));
  const [nota, setNota] = useState(cuota.acuerdo_nota || '');
  useModalAccesible(ref, { onClose: onCerrar, bloqueado: guardando });

  const fueraDeRango = !fecha || fecha < minimo || fecha > maximo;

  function enviar(ev: React.FormEvent) {
    ev.preventDefault();
    if (fueraDeRango || guardando) return;
    onGuardar(fecha, nota.trim());
  }

  return (
    <div className="fixed inset-0 !m-0 z-[80] flex items-end sm:items-center justify-center sm:p-4">
      <div className="fixed inset-0 !m-0 bg-black/60 backdrop-blur-sm" onClick={() => !guardando && onCerrar()} />
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={`${id}-t`}
        className="relative bg-card sm:rounded-lg border border-border w-full max-w-md">
        <form onSubmit={enviar}>
          <div className="flex items-start justify-between gap-3 px-4 py-3 border-b border-border">
            <div className="min-w-0">
              <h2 id={`${id}-t`} className="text-base font-semibold">Acordar otra fecha de pago</h2>
              <p className="text-xs text-muted-foreground">
                Cuota {cuota.numero} · {formatCurrency(cuota.importe)} · vencía el {formatDate(cuota.fecha_vencimiento)}
              </p>
            </div>
            <button type="button" onClick={onCerrar} disabled={guardando} aria-label="Cerrar"
              className="p-1 rounded-md text-muted-foreground hover:bg-muted"><X size={16} /></button>
          </div>
          <div className="px-4 py-3 space-y-3">
            <div>
              <label htmlFor={`${id}-f`} className="block text-sm font-medium mb-1">Paga el día</label>
              <input id={`${id}-f`} type="date" value={fecha} min={minimo} max={maximo} required
                onChange={(e) => setFecha(e.target.value)} aria-invalid={fueraDeRango || undefined} aria-describedby={`${id}-a`}
                className="h-9 w-full rounded-md border border-border bg-card px-2 text-sm" />
              <p id={`${id}-a`} className={fueraDeRango ? 'text-xs text-destructive font-medium mt-1' : 'text-xs text-muted-foreground mt-1'}>
                {fueraDeRango ? 'De mañana a 90 días desde hoy.' : `Si ese día no ha pagado, se avisa otra vez y se suspende ${cuota.dias_gracia === 1 ? 'al día siguiente' : `a los ${cuota.dias_gracia} días`}.`}
              </p>
            </div>
            <div>
              <label htmlFor={`${id}-n`} className="block text-sm font-medium mb-1">Qué se ha hablado <span className="text-muted-foreground font-normal">(opcional)</span></label>
              <textarea id={`${id}-n`} value={nota} maxLength={300} rows={3} onChange={(e) => setNota(e.target.value)}
                placeholder="Por ejemplo: cobra la nómina el día 5"
                className="w-full rounded-md border border-border bg-card px-2 py-1.5 text-sm" />
            </div>
            {error && <p role="alert" className="text-sm text-destructive font-medium">{error}</p>}
          </div>
          <div className="flex justify-end gap-2 px-4 py-3 border-t border-border">
            <button type="button" onClick={onCerrar} disabled={guardando}
              className="h-9 px-3 rounded-md border border-border text-sm font-medium hover:bg-muted">Cancelar</button>
            <button type="submit" disabled={fueraDeRango || guardando}
              className="h-9 px-3 rounded-md bg-primary text-primary-foreground text-sm font-semibold disabled:opacity-50">
              {guardando ? 'Guardando…' : 'Guardar el acuerdo'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
