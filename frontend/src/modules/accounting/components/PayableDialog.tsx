import Dialogo from '@/shared/components/ui/Dialogo';
import Field from '@/shared/components/ui/Field';
import { inputClass } from '@/shared/lib/ui';
import { cn } from '@/shared/lib/utils';
import { conMayuscula } from '@/shared/lib/fechas';
import { useState } from 'react';
import { payableApi } from '../api/payable.api';
import Select from '@/shared/components/ui/Select';
import { toast } from '@/shared/hooks/useToast';
import { hoyEnMadrid } from '@/shared/lib/fechas';

const CATEGORIES = ['salarios', 'alquiler', 'proveedores', 'software', 'publicidad', 'impuestos', 'servicios', 'mantenimiento', 'otros'];

interface Props {
  projectId: number | null | undefined;
  onClose: () => void;
  onSaved: () => void;
}

export default function PayableDialog({ projectId, onClose, onSaved }: Props) {
  const [data, setData] = useState({
    proveedor: '', concepto: '', categoria: 'proveedores',
    importe_total: '', fecha_factura: hoyEnMadrid(),
    fecha_compromiso_pago: '', notas: '',
  });
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!data.proveedor?.trim()) {
      toast({ title: 'Proveedor requerido', variant: 'destructive' });
      return;
    }
    if (!data.concepto?.trim()) {
      toast({ title: 'Concepto requerido', variant: 'destructive' });
      return;
    }
    const importe = Number(data.importe_total);
    if (!data.importe_total || isNaN(importe) || importe <= 0) {
      toast({ title: 'Importe inválido', description: 'Debe ser mayor que 0.', variant: 'destructive' });
      return;
    }
    setSaving(true);
    try {
      await payableApi.create({
        ...data,
        project_id: projectId || null,
        importe_total: importe,
        fecha_compromiso_pago: data.fecha_compromiso_pago || null,
      });
      toast({ title: 'Factura creada' });
      onSaved();
    } catch (err: any) {
      toast({ title: 'Error', description: err?.data?.error || err.message, variant: 'destructive' });
    } finally { setSaving(false); }
  }

  return (
    <Dialogo
      open
      onClose={onClose}
      bloqueado={saving}
      as="form"
      onSubmit={handleSubmit}
      ancho="lg"
      titulo="Nueva factura por pagar"
      accion={{ texto: saving ? 'Guardando…' : 'Crear', type: 'submit', disabled: saving }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Proveedor" required htmlFor="porpagar-proveedor">
          <input id="porpagar-proveedor" required value={data.proveedor} onChange={e => setData({ ...data, proveedor: e.target.value })} className={inputClass} />
        </Field>
        <Field label="Categoría">
          <Select<string>
            value={data.categoria}
            onChange={(v) => setData({ ...data, categoria: v })}
            options={CATEGORIES.map(c => ({ value: c, label: conMayuscula(c) }))}
            ariaLabel="Categoría"
          />
        </Field>
        <Field label="Concepto" required htmlFor="porpagar-concepto" className="sm:col-span-2">
          <input id="porpagar-concepto" required value={data.concepto} onChange={e => setData({ ...data, concepto: e.target.value })} className={inputClass} />
        </Field>
        <Field label="Importe total (€)" required htmlFor="porpagar-importe" className="sm:col-span-2">
          <input id="porpagar-importe" required type="number" step="0.01" value={data.importe_total} onChange={e => setData({ ...data, importe_total: e.target.value })} className={cn(inputClass, 'tabular-nums')} />
        </Field>
        <Field label="Fecha de la factura" required htmlFor="porpagar-fecha">
          <input id="porpagar-fecha" type="date" value={data.fecha_factura} onChange={e => setData({ ...data, fecha_factura: e.target.value })} className={inputClass} required />
        </Field>
        <Field label="Vence" htmlFor="porpagar-vence">
          <input id="porpagar-vence" type="date" value={data.fecha_compromiso_pago} onChange={e => setData({ ...data, fecha_compromiso_pago: e.target.value })} className={inputClass} />
        </Field>
        <Field label="Notas" htmlFor="porpagar-notas" className="sm:col-span-2">
          <textarea id="porpagar-notas" rows={2} placeholder="Opcional" value={data.notas} onChange={e => setData({ ...data, notas: e.target.value })} className={cn(inputClass, 'h-auto resize-none py-2')} />
        </Field>
      </div>
    </Dialogo>
  );
}
