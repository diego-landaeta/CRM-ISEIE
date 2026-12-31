import { useState, type FormEvent } from 'react';
import { Seccion } from '@/shared/components/ui/Seccion';
import NoSeHaPodidoLeer from '@/shared/components/ui/NoSeHaPodidoLeer';
import { Button } from '@/shared/components/ui/button';
import { useConfirm } from '@/shared/components/ui/useConfirm';
import { toast } from '@/shared/hooks/useToast';
import { horasApi, errorDe, type Tarea } from '../api/horas.api';
import { useCarga } from '../hooks/useCarga';
import { CAMPO } from '../formato';

/** Las tareas sobre las que se cuenta con el contador: cada persona, las suyas. */
export default function MisTareas() {
  const tareas = useCarga(horasApi.tareas, []);
  const proyectos = useCarga(horasApi.proyectos, []);
  const confirmar = useConfirm();
  const [nombre, setNombre] = useState('');
  const [proyecto, setProyecto] = useState('');
  const [editando, setEditando] = useState<{ id: number; nombre: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);

  async function hacer(fn: () => Promise<unknown>, fallo: string) {
    setOcupado(true);
    try {
      await fn();
      await tareas.releer();
    } catch (e) {
      toast({ title: fallo, description: errorDe(e), variant: 'destructive' });
    } finally {
      setOcupado(false);
    }
  }

  function crear(e: FormEvent) {
    e.preventDefault();
    if (!nombre.trim()) return;
    hacer(async () => {
      await horasApi.crearTarea({ nombre: nombre.trim(), project_id: proyecto ? Number(proyecto) : null });
      setNombre('');
    }, 'No se pudo crear la tarea');
  }

  function guardar(e: FormEvent) {
    e.preventDefault();
    if (!editando?.nombre.trim()) return;
    hacer(async () => { await horasApi.renombrarTarea(editando.id, editando.nombre.trim()); setEditando(null); }, 'No se pudo renombrar la tarea');
  }

  async function archivar(t: Tarea) {
    if (!(await confirmar({ title: 'Archivar tarea', message: `¿Archivar «${t.nombre}»? Deja de salir en tu lista, pero sus horas se conservan con su nombre.`, confirmLabel: 'Archivar' }))) return;
    hacer(async () => {
      const r = await horasApi.quitarTarea(t.id);
      toast({ title: r.data?.archivada ? 'Tarea archivada' : 'Tarea borrada (no tenía horas)' });
    }, 'No se pudo archivar la tarea');
  }

  return (
    <Seccion titulo="Mis tareas" detalle="Son las que salen en el contador para elegir en qué se trabaja.">
      <form onSubmit={crear} className="flex flex-wrap gap-2">
        <input className={`${CAMPO} flex-1 basis-48`} value={nombre} maxLength={200} onChange={(e) => setNombre(e.target.value)} placeholder="Nueva tarea" aria-label="Nombre de la tarea nueva" />
        <select className={`${CAMPO} max-sm:flex-1`} value={proyecto} onChange={(e) => setProyecto(e.target.value)} aria-label="Proyecto de la tarea nueva">
          <option value="">Sin proyecto</option>
          {(proyectos.datos || []).map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
        </select>
        <Button type="submit" disabled={ocupado || !nombre.trim()}>Crear tarea</Button>
      </form>
      {tareas.error && <NoSeHaPodidoLeer que="tus tareas" onReintentar={tareas.recargar} />}
      {!tareas.error && !tareas.datos && <p className="pt-3 text-sm text-muted-foreground">Cargando tareas…</p>}
      {tareas.datos?.length === 0 && <p className="pt-3 text-sm text-muted-foreground">Todavía no tienes tareas. Crea la primera.</p>}
      <ul className="mt-2 divide-y divide-border/60">
        {(tareas.datos || []).map((t) => (
          <li key={t.id} className="flex flex-wrap items-center gap-2 py-2">
            {editando?.id === t.id ? (
              <form onSubmit={guardar} className="flex flex-1 flex-wrap gap-2">
                <input autoFocus className={`${CAMPO} flex-1 basis-40`} value={editando.nombre} maxLength={200} onChange={(e) => setEditando({ id: t.id, nombre: e.target.value })} aria-label="Nombre de la tarea" />
                <Button type="submit" size="sm" disabled={ocupado}>Guardar</Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setEditando(null)}>Cancelar</Button>
              </form>
            ) : (
              <>
                <span className="min-w-0 flex-1 text-sm [overflow-wrap:anywhere]">
                  {t.nombre}
                  {t.proyecto && <span className="ml-2 text-xs text-tenue">{t.proyecto}</span>}
                </span>
                <Button type="button" size="sm" variant="ghost" onClick={() => setEditando({ id: t.id, nombre: t.nombre })} aria-label={`Renombrar ${t.nombre}`}>Renombrar</Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => archivar(t)} aria-label={`Archivar ${t.nombre}`}>Archivar</Button>
              </>
            )}
          </li>
        ))}
      </ul>
    </Seccion>
  );
}
