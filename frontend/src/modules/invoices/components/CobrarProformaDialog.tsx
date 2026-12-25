import { useId, useState } from 'react';
import { invoicesApi } from '../api/invoices.api';
import type { Invoice } from '../api/invoices.api';
import { formatDateNumeric } from '@/shared/lib/format';
import { toast } from '@/shared/hooks/useToast';
import Dialogo from '@/shared/components/ui/Dialogo';
import Field from '@/shared/components/ui/Field';
import FilaCampos from '@/shared/components/ui/FilaCampos';
import { inputClass } from '@/shared/lib/ui';

const fmt = (n: number | string | null | undefined) =>
  new Intl.NumberFormat('es-ES', { style: 'currency', useGrouping: 'always' as unknown as boolean, currency: 'EUR' }).format(Number(n || 0));

// Hoy en la hora de quien lo usa, no en UTC: a las 21:00 en Caracas ya es mañana en UTC.
function hoy() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const METODOS: Array<[string, string]> = [
  ['transferencia', 'Transferencia'],
  ['deposito', 'Depósito bancario'],
  ['tarjeta', 'Tarjeta'],
  ['bizum', 'Bizum'],
  ['efectivo', 'Efectivo'],
  ['paypal', 'PayPal'],
  ['otro', 'Otro'],
];

/*
  «Cobrada» en una proforma. Una proforma no se marca pagada: se apunta el cobro
  en su venta y la proforma pasa a ser la factura, con su numero y su fecha.
  Antes eran dos pantallas (la venta y la cola de facturacion) y nada lo decia;
  Yolanda se quedo sin saber como hacerlo.
*/
export default function CobrarProformaDialog({ invoice, onClose, onSaved }: {
  invoice: Invoice; onClose: () => void; onSaved: () => void;
}) {
  const id = useId();
  const pendiente = Number(invoice.pendiente_de_la_venta ?? invoice.total ?? 0);
  const [importe, setImporte] = useState(pendiente > 0 ? pendiente.toFixed(2) : '');
  const [fecha, setFecha] = useState(hoy());
  const [metodo, setMetodo] = useState('transferencia');
  // La referencia del banco de una transferencia o un depósito (va al webhook de
  // transferencias de Conexión, si hay uno).
  const [referencia, setReferencia] = useState('');
  const bancario = metodo === 'transferencia' || metodo === 'deposito';
  const [working, setWorking] = useState(false);

  const cifra = Number(String(importe).replace(',', '.'));
  const valido = Number.isFinite(cifra) && cifra > 0 && /^\d{4}-\d{2}-\d{2}$/.test(fecha);
  const salda = valido && cifra >= pendiente - 0.01;

  async function guardar() {
    if (!valido) return;
    setWorking(true);
    try {
      const res = await invoicesApi.cobrarProforma(invoice.id, {
        importe: cifra, fecha, metodo, referencia: bancario && referencia.trim() ? referencia.trim() : null,
      });
      if (res.success) {
        const pagada = res.data?.estado === 'pagada';
        toast({
          title: `${invoice.codigo} ya es factura`,
          description: pagada ? 'Pagada: el cobro cubre la venta.' : 'Emitida: queda parte de la venta por cobrar.',
        });
        // El cobro entra por el mismo `addPayment`: si la comisión de la gestora ya
        // estaba pagada y no se ha subido, se avisa igual (CRM-ISEIE#858).
        const aviso = (res.data as { aviso?: string | null } | undefined)?.aviso;
        if (aviso) toast({ title: 'Comisión ya pagada', description: aviso, variant: 'warning', duration: 10000 });
        onSaved();
      } else {
        toast({ title: 'No se pudo', description: (res as { error?: string }).error, variant: 'destructive' });
      }
    } catch (e: unknown) {
      const err = e as { message?: string };
      toast({ title: 'No se pudo', description: err?.message, variant: 'destructive' });
    } finally { setWorking(false); }
  }

  return (
    <Dialogo open onClose={onClose} bloqueado={working}
      titulo={`Proforma cobrada — Nº ${invoice.codigo || ''}`} ayuda={invoice.cliente_nombre}
      accion={{ texto: working ? 'Guardando…' : 'Apuntar cobro y facturar', onClick: guardar, disabled: working || !valido }}>
      <p className="text-sm text-muted-foreground">
        Se apunta el cobro en la venta y la proforma pasa a ser la <strong className="font-medium text-foreground">factura Nº {invoice.codigo}</strong>,
        con su número y su fecha ({invoice.fecha_emision ? formatDateNumeric(invoice.fecha_emision) : '—'}).
      </p>
      <FilaCampos>
        <Field label="Fecha del cobro" htmlFor={`${id}-fecha`}>
          <input id={`${id}-fecha`} type="date" data-autofocus value={fecha} max={hoy()} onChange={(e) => setFecha(e.target.value)}
            className={inputClass} />
        </Field>
        <Field label="Importe (€)" htmlFor={`${id}-importe`}>
          <input id={`${id}-importe`} type="number" inputMode="decimal" step="0.01" min="0" value={importe}
            onChange={(e) => setImporte(e.target.value)} className={`${inputClass} tabular-nums`} />
        </Field>
      </FilaCampos>
      <Field label="Cómo pagó" htmlFor={`${id}-metodo`}>
        <select id={`${id}-metodo`} value={metodo} onChange={(e) => setMetodo(e.target.value)} className={inputClass}>
          {METODOS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </Field>
      {bancario && (
        <Field label="Referencia del banco (opcional)" htmlFor={`${id}-referencia`}>
          <input id={`${id}-referencia`} value={referencia} maxLength={120} onChange={(e) => setReferencia(e.target.value)}
            placeholder="Nº de operación o concepto" className={inputClass} />
        </Field>
      )}
      <p className="text-sm text-muted-foreground">
        Falta por cobrar de la venta: <strong className="font-medium text-foreground tabular-nums">{fmt(pendiente)}</strong>.{' '}
        {valido && (salda
          ? 'Con este cobro queda saldada y la factura sale pagada.'
          : 'Es un cobro parcial: la factura sale emitida y pasa a pagada cuando se cobre el resto.')}
      </p>
    </Dialogo>
  );
}
