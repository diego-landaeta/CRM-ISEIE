import { useCallback, useEffect, useState } from 'react';
import ConfirmDialog from '@/shared/components/ui/ConfirmDialog';
import { Button } from '@/shared/components/ui/button';
import usePermission from '@/shared/hooks/usePermission';
import { toast } from '@/shared/hooks/useToast';
import { cn } from '@/shared/lib/utils';
import { inputClass } from '@/shared/lib/ui';
import { formatDate } from '@/shared/lib/format';
import { suspenderAlumnoApi, type CampusDelAlumno } from '../api/suspenderAlumno.api';

const deError = (err: unknown) => (err as { data?: { error?: string } })?.data?.error || 'No se ha podido hablar con el CRM.';

/**
 * «Suspender su acceso» en la pestaña Campus de la ficha. Solo salen los campus donde
 * está encendido y los que ya tienen una suspensión hecha desde aquí (para poder
 * reactivarla aunque luego se apague).
 */
export default function SuspenderAlumno({ leadId, onCambio, onSuspendida }: {
  leadId: number | string;
  onCambio?: () => void;
  /** Si consta suspendida desde aquí: el aviso de Moodle llega después, y mientras la ficha no puede decir «Al día». */
  onSuspendida?: (si: boolean) => void;
}) {
  const { can } = usePermission();
  const puede = can('moodle.suspender');
  const [campus, setCampus] = useState<CampusDelAlumno[]>([]);
  const [abierto, setAbierto] = useState<CampusDelAlumno | null>(null);
  const [motivo, setMotivo] = useState('');
  const [enviando, setEnviando] = useState(false);

  const cargar = useCallback(async () => {
    if (!puede || !leadId) return;
    // Si no se puede leer, no sale el botón: el resto de la pestaña no depende de esto.
    try { setCampus(await suspenderAlumnoApi.ver(leadId)); } catch { setCampus([]); }
  }, [puede, leadId]);
  useEffect(() => { setCampus([]); cargar(); }, [cargar]);

  const suspendida = campus.some((c) => c.suspension);
  useEffect(() => { onSuspendida?.(suspendida); }, [onSuspendida, suspendida]);

  const visibles = campus.filter((c) => c.encendido || c.suspension);
  if (!puede || !visibles.length) return null;
  const reactivando = Boolean(abierto?.suspension);
  const corto = !reactivando && motivo.trim().length < 5;

  async function confirmar() {
    if (!abierto || enviando || corto) return;
    setEnviando(true);
    try {
      if (reactivando) {
        const r = await suspenderAlumnoApi.reactivar(leadId, abierto.projectId);
        toast({ title: r.estado === 'ya_reactivada' ? 'Ya estaba reactivada en Moodle' : 'Cuenta reactivada', description: abierto.campus });
      } else {
        await suspenderAlumnoApi.suspender(leadId, abierto.projectId, motivo.trim());
        toast({ title: 'Cuenta suspendida', description: abierto.campus });
      }
    } catch (err) {
      toast({ title: reactivando ? 'No se ha reactivado' : 'No se ha suspendido', description: deError(err), variant: 'destructive' });
    } finally {
      setEnviando(false);
      setAbierto(null);
      setMotivo('');
      cargar();
      onCambio?.();
    }
  }

  return (
    <section aria-label="Suspender su acceso" className="space-y-2">
      <h4 className="text-sm font-semibold text-foreground">Suspender su acceso</h4>
      <ul className="divide-y divide-border/60">
        {visibles.map((c) => (
          <li key={c.projectId} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5 text-sm">
            <span className="min-w-0 basis-0 grow [overflow-wrap:anywhere]">
              {c.campus}
              {c.suspension && (
                <span className="block text-xs text-muted-foreground">
                  Suspendida desde el CRM el {formatDate(c.suspension.desde)}{c.suspension.por ? ` por ${c.suspension.por}` : ''} · {c.suspension.motivo}
                </span>
              )}
            </span>
            <Button type="button" variant="outline" size="sm" onClick={() => setAbierto(c)}>{c.suspension ? 'Reactivar' : 'Suspender'}</Button>
          </li>
        ))}
      </ul>
      <ConfirmDialog
        open={Boolean(abierto)}
        title={reactivando ? '¿Reactivar su cuenta?' : '¿Suspender su cuenta?'}
        message={(
          <div className="space-y-3">
            <p>{reactivando
              ? `Podrá volver a entrar en ${abierto?.campus}, con sus cursos y sus notas como estaban.`
              : `Dejará de poder entrar en ${abierto?.campus}, en todos sus cursos. No se borra nada ni se le quita ningún curso, y se puede reactivar.`}</p>
            {!reactivando && (
              <label className="block text-xs text-muted-foreground">
                Motivo (queda en su ficha)
                <input value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={300}
                  className={cn(inputClass, 'mt-1 text-foreground')} />
              </label>
            )}
            {!reactivando && <p className="text-xs">Si es por una cuota sin pagar, hazlo desde la cuota: así se reactiva sola cuando pague.</p>}
          </div>
        )}
        confirmLabel={reactivando ? 'Reactivar' : 'Suspender'}
        tone={reactivando ? 'default' : 'warning'}
        loading={enviando}
        confirmDisabled={corto}
        onConfirm={confirmar}
        onCancel={() => { setAbierto(null); setMotivo(''); }}
      />
    </section>
  );
}
