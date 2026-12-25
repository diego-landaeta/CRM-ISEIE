import { useId, useState } from 'react';
import { invoicesApi } from '../api/invoices.api';
import type { Invoice } from '../api/invoices.api';
import { toast } from '@/shared/hooks/useToast';
import Dialogo from '@/shared/components/ui/Dialogo';
import Field from '@/shared/components/ui/Field';
import { inputClass } from '@/shared/lib/ui';
import { cn } from '@/shared/lib/utils';

const fmt = (n: number | string | null | undefined) =>
  new Intl.NumberFormat('es-ES', { style: 'currency', useGrouping: 'always' as unknown as boolean, currency: 'EUR' }).format(Number(n || 0));

/**
 * Lo que la pantalla ya sabe para decir que NO se puede eliminar (CRM#1034).
 * Si es la última de su serie solo lo sabe el servidor: lo dice con un 409.
 * Es la misma regla que `motivoParaNoEliminarPorError` (invoices.model.js).
 */
export function porQueNoSeElimina(inv: Pick<Invoice, 'estado' | 'sent_at' | 'fecha_pago' | 'anulada_at' | 'tipo'>): string | null {
  if (inv.tipo === 'rectificativa') return 'Es un abono: deshace otra factura y no se borra.';
  if (inv.anulada_at) return 'Ya está anulada y tiene su abono: no se puede eliminar.';
  if (inv.sent_at || inv.estado === 'enviada') return 'Ya se envió al cliente: hay que anularla con su abono.';
  if (inv.estado === 'pagada' || inv.fecha_pago) return 'Tiene un cobro: hay que anularla con su abono.';
  return null;
}

/*
  ELIMINAR UNA FACTURA EMITIDA POR ERROR (CRM#1034, norma de Diego del 19/11/2026).

  Anular una factura es su abono; borrarla, solo si se emitió por error. Y solo
  si no se ha enviado, no tiene cobro y es la última de su serie, para no dejar
  un hueco en la numeración. Pide el motivo, que queda en el Registro con quién
  y cuándo. En cualquier otro caso explica que hay que anularla y lleva a ello.
*/
export default function EliminarPorErrorDialog({ invoice, onClose, onEliminada, onAnular }: {
  invoice: Invoice; onClose: () => void; onEliminada: () => void;
  /** Abre «Anular» con esta factura; sin él, no sale el botón. */
  onAnular?: () => void;
}) {
  const id = useId();
  const [motivo, setMotivo] = useState('');
  const [working, setWorking] = useState(false);
  // Lo que se sabe aquí, o lo que contestó el servidor (p. ej. «no es la última»).
  const [pega, setPega] = useState<string | null>(() => porQueNoSeElimina(invoice));
  const valido = motivo.trim().length >= 3;

  async function eliminar() {
    if (!valido || pega) return;
    setWorking(true);
    try {
      const res = await invoicesApi.eliminarPorError(invoice.id, motivo.trim());
      if (res.success) {
        toast({ title: `✓ ${invoice.codigo || 'Factura'} eliminada`, description: 'Queda apuntado en el Registro.' });
        onEliminada();
      } else {
        setPega((res as { error?: string }).error || 'No se pudo eliminar.');
      }
    } catch (e: unknown) {
      const err = e as { status?: number; data?: { error?: string; code?: string }; message?: string };
      if (err?.data?.code === 'NO_SE_PUEDE_ELIMINAR' || err?.data?.code === 'FACTURA_EMITIDA') {
        setPega(err.data.error || 'No se puede eliminar: hay que anularla.');
      } else {
        toast({ title: 'No se pudo eliminar', description: err?.data?.error || err?.message, variant: 'destructive' });
      }
    } finally { setWorking(false); }
  }

  // Si no se puede eliminar, la acción es anularla (si quien lo mira puede y tiene sentido).
  const anularla = onAnular && invoice.tipo !== 'rectificativa' && !invoice.anulada_at
    ? { texto: 'Anularla', onClick: () => onAnular(), tono: 'peligro' as const }
    : undefined;

  return (
    <Dialogo open onClose={onClose} bloqueado={working} focoEnCancelar capa="z-[85]"
      titulo={`Eliminar la factura ${invoice.codigo || ''}`}
      ayuda={`${invoice.cliente_nombre} · ${fmt(invoice.total)}`}
      accion={pega ? anularla : { texto: working ? 'Eliminando…' : 'Eliminar', onClick: eliminar, disabled: working || !valido, tono: 'peligro' }}>
      {pega ? (
        <div role="alert" className="space-y-1 rounded-md border border-warning/40 bg-warning-soft p-3 text-sm text-warning-soft-foreground">
          <p className="font-medium">No se puede eliminar</p>
          <p>{pega}</p>
          <p>Al anularla sigue en la serie con su número y sale su abono, que la deja a cero.</p>
        </div>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            Es una factura <strong className="font-medium text-foreground">emitida</strong>. Bórrala solo si se emitió por error: no se ha enviado,
            no tiene cobro y es la última de su serie. Si la factura era buena, no la borres: anúlala.
            La venta se queda y podrás volver a facturarla. No se puede deshacer.
          </p>
          <Field label="Por qué se emitió por error" htmlFor={`${id}-motivo`} hint="Indica el motivo para poder eliminar."
            error={!valido && motivo.length > 0 ? 'Escribe el motivo (al menos 3 letras).' : undefined}>
            <textarea id={`${id}-motivo`} value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={3} maxLength={500}
              placeholder="Por ejemplo: duplicada, a quien no era, emitida antes de tiempo…"
              className={cn(inputClass, 'h-auto resize-none py-2')} />
          </Field>
          <p className="text-sm text-muted-foreground">Queda en el Registro: quién, cuándo, el número y el motivo.</p>
        </>
      )}
    </Dialogo>
  );
}
