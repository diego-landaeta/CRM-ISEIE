import { useEffect, useState } from 'react';
import Dialogo from '@/shared/components/ui/Dialogo';
import Field from '@/shared/components/ui/Field';
import { cn } from '@/shared/lib/utils';
import { inputClass } from '@/shared/lib/ui';
import { conversionsApi, type Conversion } from '../api/conversions.api';
import { toast } from '@/shared/hooks/useToast';
import { hoyEnMadrid } from '@/shared/lib/fechas';

interface Props {
  open: boolean;
  conversion: Conversion | null;
  onClose: () => void;
  onSaved?: () => void;
}

// FASE DE PRUEBA — diálogo para registrar una devolución sobre una conversión.
export default function RefundDialog({ open, conversion, onClose, onSaved }: Props) {
  const [importe, setImporte] = useState('');
  const [fecha, setFecha] = useState(hoyEnMadrid());
  const [motivo, setMotivo] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setImporte('');
      setFecha(hoyEnMadrid());
      setMotivo('');
    }
  }, [open]);

  if (!open || !conversion) return null;

  const pagado = Number(conversion.importe_pagado);

  async function handleSave() {
    if (!conversion) return;
    const n = Number(importe);
    if (!n || n <= 0) {
      toast({ title: 'Importe inválido', variant: 'destructive' });
      return;
    }
    setSaving(true);
    try {
      const res = await conversionsApi.createRefund(conversion.id, {
        importe: n,
        fecha,
        motivo: motivo || null,
      });
      if (res.success) {
        toast({ title: 'Devolución registrada', description: `${n.toFixed(2)}€` });
        onSaved?.();
      }
    } catch (err: any) {
      toast({ title: 'Error', description: err?.data?.error || err?.message, variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialogo
      open
      onClose={onClose}
      bloqueado={saving}
      titulo="Registrar devolución"
      ayuda={<>{conversion.producto_contratado}<span className="block tabular-nums">Pagado: {pagado.toFixed(2)} €</span></>}
      accion={{ texto: saving ? 'Guardando…' : 'Registrar devolución', onClick: handleSave, disabled: saving || !importe }}
    >
      <p className="rounded-md bg-warning-soft px-3 py-2 text-xs text-warning-soft-foreground">
        En fase de prueba: no la uses todavía en operativa real, pueden perderse datos. El importe se registra, pero no cambia lo pagado de la venta (se resta al leerlo).
      </p>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Importe (€)" required htmlFor="devolucion-importe" hint={`Máximo: ${pagado.toFixed(2)} €`}>
          <input id="devolucion-importe" type="number" step="0.01" min="0.01" max={pagado} data-autofocus
            value={importe} onChange={(e) => setImporte(e.target.value)} placeholder={pagado.toFixed(2)}
            className={cn(inputClass, 'tabular-nums')} />
        </Field>
        <Field label="Fecha" htmlFor="devolucion-fecha">
          <input id="devolucion-fecha" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} className={inputClass} />
        </Field>
      </div>
      <Field label="Motivo" htmlFor="devolucion-motivo">
        <textarea id="devolucion-motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={2}
          placeholder="Por ejemplo: el cliente cancela, error de cobro" className={cn(inputClass, 'h-auto resize-none py-2')} />
      </Field>
    </Dialogo>
  );
}
