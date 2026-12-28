import { useState, useEffect, type FormEvent } from 'react';
import Dialogo from '@/shared/components/ui/Dialogo';
import Field from '@/shared/components/ui/Field';
import { cn } from '@/shared/lib/utils';
import { inputClass } from '@/shared/lib/ui';
import { conversionsApi, type Conversion, type MetodoPago } from '../api/conversions.api';
import { toast } from '@/shared/hooks/useToast';
import { formatCurrency } from '@/shared/lib/format';
import EmitirFacturaCobro, { QueEsCadaUna } from '@/modules/invoices/components/EmitirFacturaCobro';
import DocumentoAlCobrar from './DocumentoAlCobrar';
import { hoyEnMadrid } from '@/shared/lib/fechas';

interface PaymentForm {
  importe: string;
  fecha: string;
  notas: string;
  metodo: MetodoPago | '';
  referencia: string;
}

/*
  LA FORMA DE PAGO DEL ABONO (15/10).

  Este diálogo no la pedía: el abono se guardaba sin método y en la factura caía
  el de la venta. Con el webhook de transferencias (Conexión) hace falta saber si
  entró por transferencia o depósito bancario, que es lo único que se avisa.

  Por defecto «Sin indicar», que es como se guardaba hasta ahora: el aviso sale
  solo cuando alguien elige transferencia o depósito, no por suponerlo.
*/
const FORMAS_DE_PAGO: ReadonlyArray<{ value: MetodoPago | ''; label: string }> = [
  { value: '', label: '— Sin indicar —' },
  { value: 'transferencia', label: 'Transferencia bancaria' },
  { value: 'deposito', label: 'Depósito bancario' },
  { value: 'tarjeta', label: 'Tarjeta' },
  { value: 'efectivo', label: 'Efectivo' },
  { value: 'bizum', label: 'Bizum' },
  { value: 'paypal', label: 'PayPal' },
  { value: 'otro', label: 'Otro' },
];
// Aquí y no importado de la API: la prueba del diálogo sustituye ese módulo entero.
const esBancario = (m: string) => m === 'transferencia' || m === 'deposito';

interface PaymentDialogProps {
  open: boolean;
  onClose: () => void;
  conversion: Conversion | null;
  onPaid?: () => void;
}

export default function PaymentDialog({ open, onClose, conversion, onPaid }: PaymentDialogProps) {
  const [saving, setSaving] = useState(false);
  // El cobro recién apuntado: se queda abierto para decir qué pasa con su
  // factura y, con «Emitir desde la cola», emitirla ya (CRM#1043).
  const [cobrado, setCobrado] = useState<number | null>(null);
  const [form, setForm] = useState<PaymentForm>({
    importe: '',
    fecha: hoyEnMadrid(),
    notas: '',
    metodo: '',
    referencia: '',
  });

  useEffect(() => {
    if (open) {
      setCobrado(null);
      setForm({ importe: '', fecha: hoyEnMadrid(), notas: '', metodo: '', referencia: '' });
    }
  }, [open]);

  if (!open || !conversion) return null;

  const pendiente = Number(conversion.importe_total) - Number(conversion.importe_pagado);

  async function handleSubmit(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    if (!conversion) return;
    const importe = Number(form.importe);
    if (!importe || importe <= 0) {
      toast({ title: 'Importe no válido', variant: 'destructive' });
      return;
    }
    if (importe > pendiente) {
      toast({ title: 'Importe excede pendiente', description: `Pendiente: ${formatCurrency(pendiente)}`, variant: 'destructive' });
      return;
    }
    setSaving(true);
    async function enviar(permitirDuplicado: boolean) {
      return conversionsApi.addPayment(conversion!.id, {
        importe,
        fecha: form.fecha,
        notas: form.notas || null,
        metodo: form.metodo || null,
        referencia: esBancario(form.metodo) && form.referencia.trim() ? form.referencia.trim() : null,
        ...(permitirDuplicado ? { permitir_duplicado: true } : {}),
      });
    }
    try {
      let res;
      try {
        res = await enviar(false);
      } catch (err: any) {
        // El servidor ha visto un cobro igual muy cerca en el tiempo. Preguntamos
        // en vez de crear el duplicado a ciegas.
        if (err?.data?.code !== 'DUPLICATE_PAYMENT') throw err;
        const seguir = window.confirm(
          `${err.data.error}\n\n¿Seguro que quieres registrarlo igualmente?`,
        );
        if (!seguir) { setSaving(false); return; }
        res = await enviar(true);
      }
      if (res.success) {
        toast({ title: 'Pago registrado', description: formatCurrency(importe) });
        // La comisión de la gestora ya estaba pagada y no se ha subido (CRM-ISEIE#858):
        // el mismo aviso que al borrar un cobro.
        const aviso = (res.data as { aviso?: string | null } | undefined)?.aviso;
        if (aviso) toast({ title: 'Comisión ya pagada', description: aviso, variant: 'warning', duration: 10000 });
        onPaid?.();
        const pagoId = Number((res.data as { payment?: { id?: number } } | undefined)?.payment?.id) || null;
        if (pagoId) setCobrado(pagoId);
        else onClose();
      }
    } catch (err: any) {
      toast({ title: 'Error', description: err?.data?.error || 'Error desconocido', variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  }

  if (cobrado) {
    return (
      <Dialogo open onClose={onClose} titulo="Cobro registrado" cancelar="Cerrar">
        <EmitirFacturaCobro conversionId={conversion.id} paymentId={cobrado} />
        <QueEsCadaUna />
      </Dialogo>
    );
  }

  return (
    <Dialogo
      open
      onClose={onClose}
      bloqueado={saving}
      as="form"
      onSubmit={handleSubmit}
      titulo="Registrar abono"
      ayuda={conversion.producto_contratado}
      accion={{ texto: saving ? 'Guardando…' : 'Registrar abono', type: 'submit', disabled: saving }}
    >
      <dl className="grid grid-cols-3 gap-3 border-y border-border py-3 text-sm">
        {([['Total:', conversion.importe_total], ['Pagado:', conversion.importe_pagado], ['Pendiente:', pendiente]] as const).map(([que, cuanto]) => (
          <div key={que} className="min-w-0">
            <dt className="text-xs text-muted-foreground">{que}</dt>
            <dd className="font-medium tabular-nums">{formatCurrency(cuanto)}</dd>
          </div>
        ))}
      </dl>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Importe del abono (€)" required htmlFor="abono-importe">
          <input id="abono-importe" type="number" step="0.01" min="0.01" max={pendiente} required data-autofocus
            value={form.importe} onChange={e => setForm({ ...form, importe: e.target.value })}
            placeholder={`Máximo ${formatCurrency(pendiente)}`} className={cn(inputClass, 'tabular-nums')} />
        </Field>
        <Field label="Fecha" htmlFor="abono-fecha">
          <input id="abono-fecha" type="date" aria-label="Fecha del abono" value={form.fecha}
            onChange={e => setForm({ ...form, fecha: e.target.value })} className={inputClass} />
        </Field>
      </div>

      <Field label="Forma de pago" htmlFor="abono-metodo">
        <select id="abono-metodo" value={form.metodo} className={inputClass}
          onChange={e => setForm({ ...form, metodo: e.target.value as MetodoPago | '' })}>
          {FORMAS_DE_PAGO.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
        </select>
      </Field>

      {esBancario(form.metodo) && (
        <Field label="Referencia del banco (opcional)" htmlFor="abono-referencia">
          <input id="abono-referencia" value={form.referencia} maxLength={120}
            onChange={e => setForm({ ...form, referencia: e.target.value })}
            placeholder="Nº de operación o concepto" className={inputClass} />
        </Field>
      )}

      <Field label="Notas" htmlFor="abono-notas">
        <input id="abono-notas" value={form.notas} onChange={e => setForm({ ...form, notas: e.target.value })}
          placeholder="Primer plazo, segunda cuota…" className={inputClass} />
      </Field>

      {/* Qué documento sale al guardar, y por qué (CRM#1338, gemela CRM-ISEIE#952). */}
      <DocumentoAlCobrar conversionId={conversion.id} importe={Number(form.importe)} fecha={form.fecha} />
    </Dialogo>
  );
}
