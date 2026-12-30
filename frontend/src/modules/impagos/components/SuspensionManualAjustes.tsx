import { useCallback, useEffect, useState } from 'react';
import usePermission from '@/shared/hooks/usePermission';
import { toast } from '@/shared/hooks/useToast';
import { suspenderAlumnoApi, type AjusteSuspension } from '@/modules/clients/api/suspenderAlumno.api';

/** En qué campus se puede suspender a un alumno desde su ficha, por algo que no es el impago. */
export default function SuspensionManualAjustes() {
  const { can } = usePermission();
  const puede = can('moodle.suspender_ajustes');
  const [campus, setCampus] = useState<AjusteSuspension[] | null>(null);
  const [error, setError] = useState(false);
  const [guardando, setGuardando] = useState<number | null>(null);

  const cargar = useCallback(() => {
    if (!puede) return;
    setError(false);
    suspenderAlumnoApi.ajustes().then(setCampus).catch(() => setError(true));
  }, [puede]);
  useEffect(() => { cargar(); }, [cargar]);
  if (!puede) return null;

  async function cambiar(c: AjusteSuspension, activo: boolean) {
    setGuardando(c.project_id);
    try {
      setCampus(await suspenderAlumnoApi.guardarAjuste(c.project_id, activo));
    } catch (err) {
      toast({ title: 'No se ha guardado', description: (err as { data?: { error?: string } })?.data?.error, variant: 'destructive' });
    } finally { setGuardando(null); }
  }

  return (
    <section className="border-b border-border bg-card px-4 py-3 lg:px-6" aria-labelledby="suspension-manual">
      <h2 id="suspension-manual" className="text-sm font-semibold">Suspender a mano, por otro motivo</h2>
      <p className="mt-0.5 max-w-2xl text-xs text-muted-foreground">
        En los campus marcados, en la ficha del alumno (pestaña Campus) sale «Suspender su acceso». No se borra nada y se puede reactivar.
      </p>
      {error && <p role="alert" className="mt-2 text-sm text-destructive">No se ha podido leer. <button type="button" onClick={cargar} className="underline">Reintentar</button></p>}
      {campus && (campus.length ? (
        <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-2">
          {campus.map((c) => (
            <li key={c.project_id}>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={c.activo} disabled={guardando !== null} onChange={(e) => cambiar(c, e.target.checked)} /> {c.campus}
              </label>
            </li>
          ))}
        </ul>
      ) : <p className="mt-2 text-sm text-muted-foreground">Ningún campus tiene Moodle conectado.</p>)}
    </section>
  );
}
