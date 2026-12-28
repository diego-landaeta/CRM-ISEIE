import { useState } from 'react';
import { Phone, EnvelopeSimple, WhatsappLogo, Note } from '@phosphor-icons/react';
import Dialogo from '@/shared/components/ui/Dialogo';
import Field from '@/shared/components/ui/Field';
import { inputClass } from '@/shared/lib/ui';
import { cn } from '@/shared/lib/utils';
import Select from '@/shared/components/ui/Select';
import { toast } from '@/shared/hooks/useToast';
import type { Interaction } from '@/shared/types';
import { conMayuscula } from '@/shared/lib/fechas';

type InteractionTipo = Interaction['tipo'];

const ICONS: Record<InteractionTipo, typeof Phone> = { llamada: Phone, email: EnvelopeSimple, whatsapp: WhatsappLogo, nota: Note };
const COLORS: Record<InteractionTipo, string> = {
  llamada: 'text-info-soft-foreground bg-info-soft',
  email: 'text-success-soft-foreground bg-success-soft',
  whatsapp: 'text-success-soft-foreground bg-success-soft',
  nota: 'text-warning-soft-foreground bg-warning-soft',
};

function defaultDateTimeLocal(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function LeadInteractionsCard({ interacciones, onOpen }: { interacciones: Interaction[]; onOpen: () => void }) {
  return (
    // `data-recorrido`: el paso «Interacciones» del recorrido de la ficha (#619).
    <div data-recorrido="ficha-interacciones" className="bg-card p-5 rounded-lg border border-border">
      <div className="flex items-center justify-between mb-4">
        <h3 className="font-semibold">Interacciones ({interacciones.length})</h3>
        <button onClick={onOpen} className="text-xs font-semibold text-primary hover:underline">
          + Nueva interacción
        </button>
      </div>
      {interacciones.length === 0 ? (
        <div className="text-center py-8">
          <Phone size={32} className="text-muted-foreground/30 mx-auto mb-2" weight="regular" />
          <p className="text-sm text-muted-foreground">No hay interacciones registradas</p>
          <button onClick={onOpen} className="text-xs font-semibold text-primary hover:underline mt-2">
            Registrar la primera interacción
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {interacciones.map((inter, idx) => {
            const Icon = ICONS[inter.tipo] || Note;
            const colorClass = COLORS[inter.tipo] || 'text-muted-foreground bg-muted';
            return (
              <div key={inter.id || idx} className="flex items-start gap-3 p-3.5 rounded-md bg-muted/50">
                <div className={`w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 ${colorClass}`}>
                  <Icon size={16} weight="regular" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-0.5">
                    <span className="text-xs font-medium text-muted-foreground">{conMayuscula(inter.tipo)}</span>
                    <span className="text-xs text-muted-foreground">&bull; {inter.fecha ? new Date(inter.fecha).toLocaleString('es-ES') : ''}</span>
                  </div>
                  <p className="text-sm">{inter.nota || <span className="text-muted-foreground italic">Sin nota</span>}</p>
                  {inter.created_by_nombre && <p className="text-xs text-muted-foreground mt-1">Por {inter.created_by_nombre}</p>}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

interface InteractionDialogProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (tipo: InteractionTipo, nota: string, fechaIso?: string) => Promise<void> | void;
}

export function InteractionDialog({ open, onClose, onSubmit }: InteractionDialogProps) {
  const [tipo, setTipo] = useState<InteractionTipo>('llamada');
  const [nota, setNota] = useState('');
  const [fecha, setFecha] = useState<string>(defaultDateTimeLocal);
  const [loading, setLoading] = useState(false);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    // La nota es opcional en todos los canales: sin ella se guarda de qué fue. Antes,
    // un WhatsApp sin nota ni se guardaba ni avisaba.
    const texto = nota.trim() || `${conMayuscula(tipo)} apuntada desde la ficha`;
    setLoading(true);
    try {
      const fechaIso = fecha ? new Date(fecha).toISOString() : undefined;
      await onSubmit(tipo, texto, fechaIso);
      toast({ title: 'Interacción registrada' });
      setNota('');
      setTipo('llamada');
      setFecha(defaultDateTimeLocal());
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
      titulo="Nueva interacción"
      accion={{ texto: loading ? 'Guardando…' : 'Registrar', type: 'submit', disabled: loading }}
    >
      <Field label="Tipo">
        <Select<InteractionTipo>
          value={tipo}
          onChange={setTipo}
          options={[
            { value: 'llamada', label: 'Llamada' },
            { value: 'email', label: 'Email' },
            { value: 'whatsapp', label: 'WhatsApp' },
            { value: 'nota', label: 'Nota' },
          ]}
          ariaLabel="Tipo de interacción"
        />
      </Field>
      <Field label="Fecha y hora" hint="Cámbiala si fue antes." htmlFor="interaccion-fecha">
        <input id="interaccion-fecha" type="datetime-local" value={fecha} onChange={(e) => setFecha(e.target.value)} className={inputClass} />
      </Field>
      <Field label="Nota" htmlFor="interaccion-nota">
        <textarea id="interaccion-nota" value={nota} onChange={(e) => setNota(e.target.value)}
          placeholder="Opcional" rows={3} className={cn(inputClass, 'h-auto resize-none py-2')} />
      </Field>
    </Dialogo>
  );
}
