import Dialogo from '@/shared/components/ui/Dialogo';
import Field from '@/shared/components/ui/Field';
import { inputClass } from '@/shared/lib/ui';
import { cn } from '@/shared/lib/utils';
import { useState } from 'react';
import { payableApi } from '../api/payable.api';
import Select from '@/shared/components/ui/Select';
import { toast } from '@/shared/hooks/useToast';
import { hoyEnMadrid } from '@/shared/lib/fechas';

function fmt(n: number | string | null | undefined): string {
  return new Intl.NumberFormat('es-ES', { style: 'currency', useGrouping: 'always' as unknown as boolean, currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(n || 0));
}

interface Payable {
  id: number;
  proveedor?: string;
  concepto?: string;
  importe_pendiente?: number | string;
}

interface Props {
  payable: Payable;
  onClose: () => void;
  onSaved: () => void;
}

export default function PaymentDialog({ payable, onClose, onSaved }: Props) {
  const pendiente = Number(payable.importe_pendiente || 0);
  const [data, setData] = useState<{
    importe: number | string;
    fecha_pago: string;
    metodo: string;
    referencia: string;
    notas: string;
  }>({
    importe: pendiente, fecha_pago: hoyEnMadrid(),
    metodo: 'transferencia', referencia: '', notas: '',
  });
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!data.importe) return;
    setSaving(true);
    try {
      await payableApi.addPayment(payable.id, { ...data, importe: Number(data.importe) });
      toast({ title: 'Pago registrado' });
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
      titulo="Registrar pago"
      ayuda={<>{[payable.proveedor, payable.concepto].filter(Boolean).join(' · ')}<span className="block tabular-nums">Pendiente: {fmt(pendiente)}</span></>}
      accion={{ texto: saving ? 'Guardando…' : 'Registrar pago', type: 'submit', disabled: saving }}
    >
      <Field label="Importe (€)" required htmlFor="pago-importe">
        <input id="pago-importe" required type="number" step="0.01" max={String(pendiente)} value={data.importe} onChange={e => setData({ ...data, importe: e.target.value })} className={cn(inputClass, 'tabular-nums')} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Fecha" required htmlFor="pago-fecha">
          <input id="pago-fecha" type="date" value={data.fecha_pago} onChange={e => setData({ ...data, fecha_pago: e.target.value })} className={inputClass} required />
        </Field>
        <Field label="Método">
          <Select<string>
            value={data.metodo}
            onChange={(v) => setData({ ...data, metodo: v })}
            options={[
              { value: 'transferencia', label: 'Transferencia' },
              { value: 'tarjeta', label: 'Tarjeta' },
              { value: 'efectivo', label: 'Efectivo' },
              { value: 'otros', label: 'Otros' },
            ]}
            ariaLabel="Método de pago"
          />
        </Field>
      </div>
      <Field label="Referencia" htmlFor="pago-referencia">
        <input id="pago-referencia" placeholder="Opcional" value={data.referencia} onChange={e => setData({ ...data, referencia: e.target.value })} className={inputClass} />
      </Field>
    </Dialogo>
  );
}
