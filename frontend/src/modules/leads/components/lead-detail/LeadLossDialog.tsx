import { useState } from 'react';
import Dialogo from '@/shared/components/ui/Dialogo';
import { inputClass } from '@/shared/lib/ui';
import { cn } from '@/shared/lib/utils';
import Field from '@/shared/components/ui/Field';
import Select from '@/shared/components/ui/Select';

interface LeadLossDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: (reason: string) => void;
  loading?: boolean;
}

const REASON_LABELS: Record<string, string> = {
  precio: 'Precio',
  falta_interes: 'Falta de interés',
  sin_respuesta: 'Sin respuesta',
  competencia: 'Competencia',
  timing: 'Timing (no es el momento)',
  otro: 'Otro',
};

export default function LeadLossDialog({ open, onClose, onConfirm, loading }: LeadLossDialogProps) {
  const [reason, setReason] = useState('');
  const [detalle, setDetalle] = useState('');
  if (!open) return null;

  // Cuando reason='otro' el texto libre es obligatorio (mín 3 chars).
  // Para los demás motivos el detalle es opcional y se concatena si existe.
  const needsDetail = reason === 'otro';
  const canConfirm = reason && (!needsDetail || detalle.trim().length >= 3);

  function buildMotivo() {
    const base = REASON_LABELS[reason] || reason;
    return detalle.trim() ? `${base}: ${detalle.trim()}` : base;
  }

  return (
    <Dialogo
      open={open}
      onClose={onClose}
      bloqueado={loading}
      ancho="sm"
      titulo="Motivo de pérdida"
      ayuda="Hace falta para marcarlo como no interesado. Queda en su historial."
      accion={{ texto: loading ? 'Guardando…' : 'Confirmar', tono: 'peligro', disabled: !canConfirm || loading, onClick: () => onConfirm(buildMotivo()) }}
    >
      <Select<string>
        value={reason}
        onChange={(v) => { setReason(v); if (v !== 'otro') setDetalle(''); }}
        options={[
          { value: '', label: 'Selecciona un motivo' },
          ...Object.entries(REASON_LABELS).map(([value, label]) => ({ value, label })),
        ]}
        ariaLabel="Motivo de pérdida"
      />
      {reason && (
        <Field label="Detalle" required={needsDetail} hint={`${detalle.length} de 500`} htmlFor="perdida-detalle">
          <textarea
            id="perdida-detalle"
            rows={3}
            value={detalle}
            onChange={(e) => setDetalle(e.target.value)}
            placeholder={needsDetail ? 'Describe el motivo…' : 'Opcional'}
            className={cn(inputClass, 'h-auto resize-none py-2')}
            maxLength={500}
          />
        </Field>
      )}
    </Dialogo>
  );
}
