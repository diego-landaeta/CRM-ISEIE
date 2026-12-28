import { useEffect, useState } from 'react';
import { Check } from '@phosphor-icons/react';
import Dialogo from '@/shared/components/ui/Dialogo';
import Field from '@/shared/components/ui/Field';
import { inputClass } from '@/shared/lib/ui';
import { cn } from '@/shared/lib/utils';
import { toast } from '@/shared/hooks/useToast';
import type { Reminder } from '@/shared/types';
import { soloFecha } from '@/shared/lib/fechas';

interface LeadRemindersCardProps {
  reminders: Reminder[];
  onOpen: () => void;
  onComplete: (remId: number) => Promise<void> | void;
}

export default function LeadRemindersCard({ reminders, onOpen, onComplete }: LeadRemindersCardProps) {
  async function handleComplete(remId: number) {
    try {
      await onComplete(remId);
      toast({ title: 'Recordatorio completado' });
    } catch (err: unknown) {
      toast({ title: 'Error', description: err instanceof Error ? err.message : String(err), variant: 'destructive' });
    }
  }

  return (
    <div className="bg-card p-5 rounded-lg border border-border">
      <div className="flex items-center justify-between mb-4">
        <h3 className="font-semibold flex items-center gap-2">
          Recordatorios ({reminders.length})
        </h3>
        <button onClick={onOpen} className="text-xs font-semibold text-primary hover:underline">
          + Nuevo recordatorio
        </button>
      </div>
      {reminders.length === 0 ? (
        <p className="text-sm text-muted-foreground text-center py-6">No hay recordatorios programados</p>
      ) : (
        <div className="space-y-3">
          {reminders.map((rem) => (
            <div
              key={rem.id}
              className={`p-4 rounded-md border ${
                rem.completado
                  ? 'bg-success-soft border-success/30'
                  : 'bg-warning-soft border-warning/30'
              }`}
            >
              <div className="flex items-center justify-between mb-1.5">
                <span className={`text-xs font-medium ${rem.completado ? 'text-success-soft-foreground' : 'text-warning-soft-foreground'}`}>
                  {rem.completado ? 'Completado' : 'Pendiente'}
                </span>
                <span className="text-xs text-muted-foreground font-semibold">
                  {rem.fecha_recordatorio ? (soloFecha(rem.fecha_recordatorio)?.toLocaleDateString('es-ES') ?? '') : ''}
                </span>
              </div>
              {rem.nota && <p className="text-sm">{rem.nota}</p>}
              {rem.created_by_nombre && <p className="text-xs text-muted-foreground mt-1">Por {rem.created_by_nombre}</p>}
              {!rem.completado && (
                <button
                  onClick={() => handleComplete(rem.id)}
                  className="mt-2 text-xs font-semibold text-success-soft-foreground hover:underline flex items-center gap-1"
                >
                  <Check size={12} weight="bold" /> Marcar como completado
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

interface ReminderDialogProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (fecha: string, nota: string) => Promise<void> | void;
  /** La nota con la que se abre: la de lo que se pospone (CLICK-PATH-002). */
  notaInicial?: string;
}

export function ReminderDialog({ open, onClose, onSubmit, notaInicial = '' }: ReminderDialogProps) {
  const [fecha, setFecha] = useState('');
  const [nota, setNota] = useState('');
  const [loading, setLoading] = useState(false);
  // Cada vez que se abre, con su nota: la de lo que se pospone o en blanco.
  useEffect(() => { if (open) setNota(notaInicial); }, [open, notaInicial]);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!fecha) return;
    setLoading(true);
    try {
      await onSubmit(fecha.slice(0, 10), nota);
      toast({ title: 'Recordatorio programado' });
      setFecha('');
      setNota('');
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
      as="form"
      onSubmit={handleSubmit}
      titulo="Programar recordatorio"
      accion={{ texto: loading ? 'Guardando…' : 'Programar', type: 'submit', disabled: loading }}
    >
      <Field label="Fecha" required htmlFor="recordatorio-fecha">
        <input id="recordatorio-fecha" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} className={inputClass} required />
      </Field>
      <Field label="Nota" htmlFor="recordatorio-nota">
        <textarea id="recordatorio-nota" value={nota} onChange={(e) => setNota(e.target.value)}
          placeholder="Qué hay que recordar…" rows={2} className={cn(inputClass, 'h-auto resize-none py-2')} />
      </Field>
    </Dialogo>
  );
}
