import { useState } from 'react';
import Dialogo from '@/shared/components/ui/Dialogo';
import Field from '@/shared/components/ui/Field';
import { NOMBRE_DEL_ROL } from '@/shared/lib/recorridoGeneral';
import Select from '@/shared/components/ui/Select';
import { toast } from '@/shared/hooks/useToast';

export interface ReassignGestor {
  id: number;
  nombre: string;
  role: string;
}

interface LeadReassignDialogProps {
  open: boolean;
  gestores: ReassignGestor[];
  onClose: () => void;
  onSubmit: (id: number) => Promise<void> | void;
}

export default function LeadReassignDialog({ open, gestores, onClose, onSubmit }: LeadReassignDialogProps) {
  const [reassignId, setReassignId] = useState('');
  const [loading, setLoading] = useState(false);

  if (!open) return null;

  async function handleSubmit() {
    if (!reassignId) return;
    setLoading(true);
    try {
      await onSubmit(Number(reassignId));
      toast({ title: 'Prospecto reasignado' });
      setReassignId('');
      onClose();
    } catch (err: unknown) {
      toast({ title: 'Error', description: err instanceof Error ? err.message : String(err), variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  }

  return (
    <Dialogo
      open={open}
      onClose={onClose}
      bloqueado={loading}
      titulo="Reasignar prospecto"
      ayuda="Quien elijas pasa a llevarlo."
      accion={{ texto: loading ? 'Guardando…' : 'Reasignar', disabled: !reassignId || loading, onClick: handleSubmit }}
    >
      <Field label="Nuevo responsable">
        <Select<string>
          value={reassignId}
          onChange={setReassignId}
          options={[
            { value: '', label: 'Seleccionar responsable' },
            ...gestores
              .filter((g) => ['admin', 'gestor', 'lider_equipo', 'superadmin'].includes(g.role))
              .map((g) => ({ value: String(g.id), label: `${g.nombre} · ${NOMBRE_DEL_ROL[g.role] || g.role}` })),
          ]}
          ariaLabel="Nuevo responsable"
        />
      </Field>
    </Dialogo>
  );
}
