import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ArrowCounterClockwise, ArrowsClockwise, FloppyDisk, Lock, Plus } from '@phosphor-icons/react';
import { toast } from '@/shared/hooks/useToast';
import usePermission from '@/shared/hooks/usePermission';
import Casilla from '@/shared/components/ui/Casilla';
import { inputClass } from '@/shared/lib/ui';
import { rolesTutoraApi, type RolDeMoodle, type RolesTutoraDelCampus } from '../api/rolesTutora.api';

/**
 * Integraciones › Moodle: qué roles del curso cuentan como tutora en este campus
 * (CRM-ISEIE#1001 (gemela de CRM#1393)).
 *
 * «Profesor» y «Profesor sin permiso de edición» cuentan siempre y no se pueden quitar.
 * Aquí se AÑADEN otros (en ISEIE, «Gestor»). Lo de esta pantalla manda sobre
 * `MOODLE_ROLES_TUTORA` del servidor, que se queda como valor de serie. No llama al Moodle.
 * Cambiarlo pide «Configurar integraciones» (`integrations.edit`); sin él, los controles salen
 * en gris y deshabilitados (y el servidor lo rechaza igual: `puede('integrations.edit')`).
 */

/** Como lo valida el servidor: el nombre corto de un rol de Moodle. */
const FORMA_DE_ROL = /^[A-Za-z0-9_-]{1,100}$/;
/** Los que el servidor rechaza: con ellos, cada alumno o visitante contaría como tutora. */
const NO_PUEDEN_SER_TUTORA = ['student', 'guest', 'user', 'frontpage'];
const SIN_PERMISO = 'Hace falta «Configurar integraciones»';

/** Sin respuesta del servidor, el navegador dice «Failed to fetch» (o «Load failed»): se dice en español. */
const SIN_CONEXION = /failed to fetch|networkerror|load failed|fetch failed/i;
const mensajeDe = (e: unknown) => {
  const delServidor = (e as { data?: { error?: string } })?.data?.error;
  if (delServidor) return delServidor;
  const m = (e as Error)?.message;
  if (!m || SIN_CONEXION.test(m)) return 'No hay conexión con el servidor. Comprueba la red y vuelve a intentarlo.';
  return m;
};

const SIEMPRE_DE_SERIE: RolDeMoodle[] = [
  { rol: 'editingteacher', nombre: 'Profesor' },
  { rol: 'teacher', nombre: 'Profesor sin permiso de edición' },
];
const lista = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

/** Lo que llega, con forma segura: una respuesta a medias (un servidor viejo) no rompe la tarjeta. */
function normalizar(d: Partial<RolesTutoraDelCampus> | null | undefined): RolesTutoraDelCampus | null {
  if (!d || typeof d !== 'object') return null;
  const origen = d.origen === 'pantalla' || d.origen === 'servidor' ? d.origen : 'serie';
  return {
    siempre: Array.isArray(d.siempre) && d.siempre.length ? d.siempre : SIEMPRE_DE_SERIE,
    anadidos: lista<string>(d.anadidos),
    origen,
    servidor: lista<string>(d.servidor),
    guardados: Array.isArray(d.guardados) ? d.guardados : null,
    disponibles: lista<RolDeMoodle>(d.disponibles),
  };
}

/** «Gestor (manager)», o el nombre corto solo si es un rol propio del campus. */
const nombreDe = (r: RolDeMoodle) => (r.nombre ? `${r.nombre} (${r.rol})` : r.rol);

export default function RolesDeTutoraMoodle({ projectId }: { projectId: number }) {
  const { can } = usePermission();
  const puedeEditar = can('integrations.edit');
  const [datos, setDatos] = useState<RolesTutoraDelCampus | null>(null);
  const [marcados, setMarcados] = useState<string[]>([]);
  // Los nombres cortos escritos a mano, aún sin guardar (salen como casilla, marcada).
  const [propios, setPropios] = useState<string[]>([]);
  const [nuevo, setNuevo] = useState('');
  const [errorNuevo, setErrorNuevo] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  const aplicar = useCallback((bruto: RolesTutoraDelCampus | null) => {
    const d = normalizar(bruto);
    setDatos(d);
    setMarcados(d?.anadidos ?? []);
    setPropios([]);
  }, []);

  const cargar = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      const r = await rolesTutoraApi.ver(projectId);
      aplicar(r.data ?? null);
    } catch (e) {
      setError(mensajeDe(e));
    } finally { setCargando(false); }
  }, [projectId, aplicar]);
  useEffect(() => { cargar(); }, [cargar]);

  async function guardar(roles: string[] | null) {
    setGuardando(true);
    try {
      const r = await rolesTutoraApi.guardar(projectId, roles);
      aplicar(r.data ?? null);
      toast(roles === null
        ? { title: 'Vuelve el valor de serie', description: 'Este campus cuenta como tutora lo que diga el servidor.' }
        : { title: 'Roles de tutora guardados', description: 'Se aplican ya en Mi campus, Consultas y Tutores de este campus.' });
    } catch (e) {
      toast({ title: 'No se han podido guardar los roles', description: mensajeDe(e), variant: 'destructive' });
    } finally { setGuardando(false); }
  }

  function cambiar(rol: string, marcado: boolean) {
    setMarcados((xs) => (marcado ? (xs.includes(rol) ? xs : [...xs, rol]) : xs.filter((x) => x !== rol)));
  }

  function anadirOtro(e: FormEvent) {
    e.preventDefault();
    const rol = nuevo.trim();
    if (!rol) return;
    if (!FORMA_DE_ROL.test(rol)) { setErrorNuevo('Es el nombre corto del rol en Moodle: letras, cifras, «_» o «-», sin espacios.'); return; }
    if (datos?.siempre.some((r) => r.rol === rol)) { setErrorNuevo(`«${rol}» ya cuenta siempre.`); return; }
    if (NO_PUEDEN_SER_TUTORA.includes(rol)) { setErrorNuevo(`«${rol}» no puede contar como tutora: con él, cada alumno o visitante lo sería.`); return; }
    if (!datos?.disponibles.some((r) => r.rol === rol) && !propios.includes(rol)) setPropios((xs) => [...xs, rol]);
    cambiar(rol, true);
    setNuevo('');
    setErrorNuevo(null);
  }

  const bloqueado = !puedeEditar || guardando;
  // Lo marcado frente a lo que cuenta hoy: sin diferencia, no hay nada que guardar. El «Guardar»
  // de la tarjeta del Moodle no guarda los roles, así que un cambio a medias se dice.
  const sinGuardar = !!datos && [...marcados].sort().join(',') !== [...datos.anadidos].sort().join(',');
  const opciones: RolDeMoodle[] = [...(datos?.disponibles ?? []), ...propios.map((rol) => ({ rol, nombre: null }))];
  const nombreCorto = (rol: string) => {
    const r = opciones.find((o) => o.rol === rol);
    return r ? nombreDe(r) : rol;
  };
  const delServidor = datos?.servidor.length ? datos.servidor.map(nombreCorto).join(', ') : null;

  return (
    <section className="rounded-md border border-border p-3 space-y-3" data-testid="moodle-roles-tutora"
      aria-labelledby={`moodle-roles-tutora-titulo-${projectId}`}>
      <div className="space-y-1">
        <h4 id={`moodle-roles-tutora-titulo-${projectId}`} className="text-sm font-semibold">Roles que cuentan como tutora</h4>
        <p className="text-xs text-muted-foreground">
          «Profesor» y «Profesor sin permiso de edición» cuentan siempre. Aquí se <strong>añaden</strong> otros roles del curso
          (por ejemplo «Gestor») para que quien los tenga cuente como tutora en el CRM: Mi campus, Consultas y Tutores.
          Un rol añadido nunca cuenta como alumno y no ve todos los grupos.
        </p>
        <p className="text-xs text-muted-foreground" data-testid="moodle-roles-redactor">
          «Tutor redactor» (<code>tutorredactor</code>, el que crea el plugin del CRM) no hace falta añadirlo: vale siempre para
          redactar el curso, pero no para corregir ni para las consultas de los alumnos.
        </p>
      </div>

      {cargando && !datos && <p className="text-xs text-muted-foreground">Cargando los roles…</p>}
      {error && !datos && (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-xs text-destructive" role="alert">No se han podido leer los roles: {error}</p>
          <button type="button" onClick={cargar} disabled={cargando}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-border bg-card text-xs font-semibold hover:bg-muted disabled:opacity-50">
            <ArrowsClockwise size={12} weight="bold" aria-hidden="true" /> Reintentar
          </button>
        </div>
      )}

      {datos && (
        <div className="space-y-3">
          <div className="space-y-1.5">
            <p className="text-[11px] font-semibold text-muted-foreground">Siempre</p>
            <ul className="space-y-1.5" data-testid="moodle-roles-siempre">
              {datos.siempre.map((r) => (
                <li key={r.rol} className="flex items-start gap-2 text-sm">
                  {/* El candado y «Siempre» ya lo dicen: en el móvil, «· cuenta siempre» se quedaba sola en una línea. */}
                  <Lock size={14} weight="bold" className="mt-[3px] text-muted-foreground flex-shrink-0" role="img" aria-label="Cuenta siempre, no se puede quitar" />
                  <span className="min-w-0">
                    {r.nombre || r.rol} <code className="px-1 rounded bg-muted text-[11px] whitespace-nowrap">{r.rol}</code>
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <fieldset className="space-y-1.5" disabled={bloqueado} title={puedeEditar ? undefined : SIN_PERMISO}>
            <legend className="text-[11px] font-semibold text-muted-foreground mb-1.5">Añadidos en este campus</legend>
            {opciones.map((r) => (
              <Casilla key={r.rol} id={`moodle-rol-${r.rol}-${projectId}`}
                marcada={marcados.includes(r.rol)} deshabilitada={bloqueado}
                onCambiar={(v) => cambiar(r.rol, v)}
                etiqueta={<>{r.nombre || 'Rol propio del campus'} <code className="px-1 rounded bg-muted text-[11px]">{r.rol}</code></>} />
            ))}
          </fieldset>

          <form onSubmit={anadirOtro} className="space-y-1">
            <label htmlFor={`moodle-rol-nuevo-${projectId}`} className="text-[11px] font-semibold text-muted-foreground block">
              Otro rol (su nombre corto en Moodle)
            </label>
            <div className="flex gap-2 max-w-sm">
              <input id={`moodle-rol-nuevo-${projectId}`} value={nuevo} disabled={bloqueado} autoComplete="off"
                onChange={(e) => { setNuevo(e.target.value); setErrorNuevo(null); }}
                placeholder="p. ej. redactora" className={`${inputClass} min-w-0 flex-1 font-mono disabled:opacity-60 disabled:cursor-not-allowed`}
                aria-invalid={errorNuevo ? true : undefined}
                aria-describedby={errorNuevo ? `moodle-rol-nuevo-error-${projectId}` : undefined} />
              <button type="submit" disabled={bloqueado || !nuevo.trim()}
                className="inline-flex flex-shrink-0 items-center gap-1.5 h-9 px-3 rounded-md border border-border bg-card text-xs font-semibold hover:bg-muted disabled:opacity-50">
                <Plus size={12} weight="bold" aria-hidden="true" /> Añadir
              </button>
            </div>
            {errorNuevo && <p id={`moodle-rol-nuevo-error-${projectId}`} className="text-xs text-destructive" role="alert">{errorNuevo}</p>}
          </form>

          <p className="text-xs text-muted-foreground" data-testid="moodle-roles-origen">
            {datos.origen === 'pantalla' && (
              <>Lo de hoy: <strong>elegido en esta pantalla</strong>. {delServidor ? <>El valor de serie del servidor es {delServidor}.</> : 'De serie, el servidor no añade ninguno.'}</>
            )}
            {datos.origen === 'servidor' && (
              <>Lo de hoy: <strong>del servidor</strong>, el valor de serie: {delServidor}. Si guardas aquí, manda lo que marques.</>
            )}
            {datos.origen === 'serie' && (
              <>Lo de hoy: <strong>de serie</strong>, solo «Profesor» y «Profesor sin permiso de edición».</>
            )}
          </p>

          {sinGuardar && (
            <p className="text-xs font-medium text-warning-soft-foreground" data-testid="moodle-roles-sin-guardar" aria-live="polite">
              Hay cambios sin guardar: pulsa «Guardar roles». El «Guardar» del campus no los guarda.
            </p>
          )}

          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => guardar(marcados)} disabled={bloqueado || !sinGuardar}
              title={puedeEditar ? (sinGuardar ? undefined : 'No hay cambios que guardar') : SIN_PERMISO}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 disabled:opacity-50">
              <FloppyDisk size={12} weight="bold" aria-hidden="true" /> {guardando ? 'Guardando…' : 'Guardar roles'}
            </button>
            {datos.origen === 'pantalla' && (
              <button type="button" onClick={() => guardar(null)} disabled={bloqueado}
                title={puedeEditar ? 'Borra lo elegido aquí y vuelve a lo que diga el servidor' : SIN_PERMISO}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-border bg-card text-xs font-semibold hover:bg-muted disabled:opacity-50">
                <ArrowCounterClockwise size={12} weight="bold" aria-hidden="true" /> Volver al valor de serie
              </button>
            )}
          </div>
          {!puedeEditar && <p className="text-xs text-muted-foreground">Solo lo cambia quien tiene «Configurar integraciones».</p>}
        </div>
      )}
    </section>
  );
}
