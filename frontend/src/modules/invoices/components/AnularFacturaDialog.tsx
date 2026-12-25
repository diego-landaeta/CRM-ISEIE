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

/*
  ANULAR UNA FACTURA EMITIDA (CRM#793, Diego 18/11/2026).

  Una emitida no se borra ni se cambia. Si hay que dejarla sin efecto se anula
  indicando el motivo: queda apuntado quién y por qué, y sale su abono
  (rectificativa) por lo que quede sin abonar. La factura sigue en la serie con
  su número, marcada como anulada, y su abono la deja a cero.
*/
export default function AnularFacturaDialog({ invoice, onClose, onAnulada }: {
  invoice: Invoice; onClose: () => void; onAnulada: () => void;
}) {
  const id = useId();
  const [motivo, setMotivo] = useState('');
  const [working, setWorking] = useState(false);
  const valido = motivo.trim().length >= 3;

  async function anular() {
    if (!valido) return;
    setWorking(true);
    try {
      const res = await invoicesApi.anular(invoice.id, motivo.trim());
      if (res.success) {
        const abono = res.data?.abono?.codigo;
        toast({ title: `✓ ${invoice.codigo} anulada`, description: abono ? `Abono ${abono}` : undefined });
        onAnulada();
      } else {
        toast({ title: 'No se pudo anular', description: (res as { error?: string }).error, variant: 'destructive' });
      }
    } catch (e: unknown) {
      const err = e as { data?: { error?: string }; message?: string };
      toast({ title: 'No se pudo anular', description: err?.data?.error || err?.message, variant: 'destructive' });
    } finally { setWorking(false); }
  }

  return (
    <Dialogo open onClose={onClose} bloqueado={working} focoEnCancelar
      titulo={`Anular la factura ${invoice.codigo || ''}`}
      ayuda={`${invoice.cliente_nombre} · ${fmt(invoice.total)}`}
      accion={{ texto: working ? 'Anulando…' : 'Anular y emitir su abono', onClick: anular, disabled: working || !valido, tono: 'peligro' }}>
      <p className="text-sm text-muted-foreground">
        Una factura emitida no se borra ni se cambia. Al anularla sigue en la serie con su número,
        marcada como anulada, y sale su <strong className="font-medium text-foreground">abono</strong> (rectificativa) que la deja a cero.
        Queda apuntado quién la anuló y por qué.
      </p>
      <Field label="Motivo de la anulación" htmlFor={`${id}-motivo`} hint="Indica el motivo para poder anular."
        error={!valido && motivo.length > 0 ? 'Escribe el motivo (al menos 3 letras).' : undefined}>
        <textarea id={`${id}-motivo`} value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={3} maxLength={500}
          placeholder="Por ejemplo: cliente equivocado, cobro devuelto, emitida dos veces…"
          className={cn(inputClass, 'h-auto resize-none py-2')} />
      </Field>
    </Dialogo>
  );
}
