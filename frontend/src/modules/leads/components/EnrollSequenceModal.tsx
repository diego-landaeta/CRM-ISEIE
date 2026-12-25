import { useEffect, useState } from 'react';
import { CheckCircle } from '@phosphor-icons/react';
import Dialogo from '@/shared/components/ui/Dialogo';
import { useProjectContext } from '@/contexts/ProjectContext';
import client from '@/shared/api/client';
import { toast } from '@/shared/hooks/useToast';

interface Sequence {
  id: number;
  nombre: string;
  active: boolean;
  steps?: unknown[];
  steps_count?: number;
  trigger_event?: string | null;
}

interface Props {
  leadId: number | string | null;
  open: boolean;
  onClose: () => void;
  onEnrolled?: () => void;
}

export default function EnrollSequenceModal({ leadId, open, onClose, onEnrolled }: Props) {
  const { activeProject } = useProjectContext();
  const [sequences, setSequences] = useState<Sequence[]>([]);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const [enrolling, setEnrolling] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setSelected(null);
    (async () => {
      try {
        // En modo "Todos los proyectos" activeProject.id es -1, no sirve.
        // Resolvemos el project_id del lead.
        let pid = activeProject?.id && activeProject.id > 0 ? activeProject.id : null;
        if (!pid && leadId != null) {
          const leadRes = await client.get(`/leads/${leadId}`);
          if (leadRes.success) pid = leadRes.data?.project_id;
        }
        if (!pid) { setLoading(false); return; }
        const res = await client.get(`/secuencias-email?projectId=${pid}`);
        if (!cancelled && res.success) {
          setSequences((res.data || []).filter((s) => s.active));
        }
      } catch (err) {
        if (!cancelled) toast({ title: 'Error', description: err.message, variant: 'destructive' });
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [open, activeProject?.id, leadId]);

  async function enroll() {
    if (!selected) return;
    setEnrolling(true);
    try {
      const res = await client.post('/secuencias-email/runs/start', {
        sequence_id: selected,
        lead_id: leadId,
      });
      if (res.success) {
        if (res.data) {
          toast({ title: 'Añadido a la secuencia' });
          onEnrolled?.();
        } else {
          toast({ title: 'Ya estaba en esa secuencia' });
          onClose();
        }
      }
    } catch (err) {
      toast({ title: 'Error', description: err.message, variant: 'destructive' });
    } finally {
      setEnrolling(false);
    }
  }

  if (!open) return null;

  return (
    <Dialogo
      open={open}
      onClose={onClose}
      bloqueado={enrolling}
      titulo="Añadir a una secuencia de correos"
      accion={{ texto: enrolling ? 'Añadiendo…' : 'Añadir', disabled: !selected || enrolling, onClick: enroll }}
    >
      {loading && <p className="py-6 text-center text-sm text-muted-foreground">Cargando…</p>}
      {!loading && sequences.length === 0 && (
        <p className="py-6 text-center text-sm text-muted-foreground">Este campus no tiene secuencias activas.</p>
      )}
      {!loading && sequences.length > 0 && (
        <ul className="divide-y divide-border/60 border-y border-border/60">
          {sequences.map((s) => {
            const elegida = selected === s.id;
            const correos = s.steps_count ?? (Array.isArray(s.steps) ? s.steps.length : 0);
            return (
              <li key={s.id}>
                <button
                  type="button"
                  aria-pressed={elegida}
                  onClick={() => setSelected(s.id)}
                  className={`flex w-full items-center gap-3 px-2 py-2.5 text-left transition-colors ${elegida ? 'bg-muted' : 'hover:bg-muted/50'}`}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{s.nombre}</span>
                    <span className="block text-xs text-muted-foreground">{correos} {correos === 1 ? 'correo' : 'correos'}</span>
                  </span>
                  {elegida && <CheckCircle size={16} weight="fill" className="shrink-0 text-primary" aria-hidden="true" />}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Dialogo>
  );
}
