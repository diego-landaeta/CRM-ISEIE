import { useCallback, useEffect, useState } from 'react';
import { ArrowSquareOut, ArrowsClockwise, CheckCircle, GraduationCap, MinusCircle, Warning } from '@phosphor-icons/react';
import { Button } from '@/shared/components/ui/button';
import { formatDateTime } from '@/shared/lib/format';
import {
  cursosMoodleApi, type CampusConCursos, type CursoMoodleDelTutor, type CursosMoodleDelCampus,
} from '../api/cursosMoodle.api';

/*
  «Cursos en Moodle», en la ficha del tutor (CRM#1426 / CRM-ISEIE#1018): campus a campus, los
  cursos donde está matriculada, con su rol en cada uno y si ese rol cuenta como tutora en
  ESE campus (CRM#1393: «Profesor» y «Profesor sin permiso de edición» siempre; lo que se
  añada en Integraciones › Moodle, solo en ese campus). Para saber de un vistazo si está
  bien dada de alta.

  Sale en Tutores y en Usuarios › ficha, a quien tiene `tutores.cursos_moodle`. Solo lee:
  cada curso es una llamada al campus, así que van de 20 en 20 («Ver más») y el servidor
  guarda lo leído diez minutos; «Actualizar» lo vuelve a pedir. Si la persona no es tutora
  o no tiene campus, la sección no sale.
*/

const VERDE = 'bg-success-soft text-success-soft-foreground';
const AMBAR = 'bg-warning-soft text-warning-soft-foreground';
const GRIS = 'bg-muted text-muted-foreground';

/** Sin respuesta del servidor, el navegador dice «Failed to fetch» (o «Load failed»): se dice en español. */
const SIN_CONEXION = /failed to fetch|networkerror|load failed|fetch failed/i;
const mensajeDe = (err: unknown, porDefecto: string) => {
  const x = err as { data?: { error?: string }; message?: string };
  if (x?.data?.error) return x.data.error;
  if (x?.message && SIN_CONEXION.test(x.message)) return 'No hay conexión con el servidor. Comprueba la red y pulsa «Reintentar».';
  return x?.message || porDefecto;
};

/** Lo que se dice de un curso, en texto y no solo en color. */
function Estado({ c }: { c: CursoMoodleDelTutor }) {
  if (c.error) {
    return (
      <span className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium ${GRIS}`}>
        <Warning size={12} weight="bold" aria-hidden /> Rol sin leer
      </span>
    );
  }
  if (c.activa === false) {
    return (
      <span className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium ${GRIS}`}>
        <MinusCircle size={12} weight="bold" aria-hidden /> Matrícula no activa
      </span>
    );
  }
  if (!c.cuenta_como_tutora && c.solo_redacta) {
    // «Tutor redactor» (CRM-ISEIE#962): está bien dada de alta para redactar; no corrige ni atiende consultas.
    return (
      <span className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium ${VERDE}`}>
        <CheckCircle size={12} weight="fill" aria-hidden /> Cuenta para redactar
      </span>
    );
  }
  return c.cuenta_como_tutora ? (
    <span className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium ${VERDE}`}>
      <CheckCircle size={12} weight="fill" aria-hidden /> Cuenta como tutora
    </span>
  ) : (
    <span className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium ${AMBAR}`}>
      <Warning size={12} weight="fill" aria-hidden /> No cuenta como tutora
    </span>
  );
}

function Curso({ c }: { c: CursoMoodleDelTutor }) {
  const roles = c.roles || [];
  return (
    <li className="space-y-1 py-2" data-testid={`curso-moodle-${c.id}`}>
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <span className="min-w-0 grow basis-48 break-words text-sm font-medium">
          {c.nombre || `Curso ${c.id}`}
          {!c.visible && <span className="ml-1.5 text-xs font-normal text-muted-foreground">(oculto a los alumnos)</span>}
        </span>
        <Estado c={c} />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span className="min-w-0 break-words">
          {c.error ? c.error
            : roles.length === 0 ? 'Sin rol en este curso'
              : (
                <>
                  {roles.length === 1 ? 'Rol: ' : 'Roles: '}
                  {roles.map((r, i) => (
                    <span key={r.rol}>
                      {i > 0 && ', '}
                      <span className="font-medium text-foreground">{r.nombre}</span>
                      {r.anadido && ' (añadido en este campus)'}
                    </span>
                  ))}
                </>
              )}
        </span>
        {c.enlace && (
          <a href={c.enlace} target="_blank" rel="noopener noreferrer"
            className="inline-flex items-center gap-1 rounded font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            Participantes en Moodle <ArrowSquareOut size={12} weight="bold" aria-hidden />
            <span className="sr-only">(se abre en otra pestaña)</span>
          </a>
        )}
      </div>
    </li>
  );
}

type Lectura = { datos: CursosMoodleDelCampus | null; cargando: boolean; error: string | null };

function Campus({ tutorId, campus, vuelta, onLeyendo }: {
  tutorId: number; campus: CampusConCursos; vuelta: number; onLeyendo: (id: number, leyendo: boolean) => void;
}) {
  const [l, setL] = useState<Lectura>({ datos: null, cargando: true, error: null });
  const [masCargando, setMasCargando] = useState(false);

  const leer = useCallback(async (actualizar: boolean) => {
    setL((x) => ({ ...x, cargando: true, error: null }));
    try {
      const r = await cursosMoodleApi.cursos(tutorId, campus.project_id, { actualizar });
      setL({ datos: r.success && r.data ? r.data : null, cargando: false, error: r.success ? null : (r.error || 'No se han podido leer sus cursos.') });
    } catch (err) {
      setL({ datos: null, cargando: false, error: mensajeDe(err, 'No se han podido leer sus cursos.') });
    }
  }, [tutorId, campus.project_id]);

  // La primera vez, lo que tenga guardado el servidor; con «Actualizar» (vuelta > 0), de nuevo.
  useEffect(() => { void leer(vuelta > 0); }, [leer, vuelta]);

  // «Actualizar» se queda quieto mientras algún campus lee (QA de #1426: no se veía que hacía algo).
  const ocupado = l.cargando || masCargando;

  // Un campus lento o caído tarda (el cliente reintenta los 5xx, unos 10 s): pasado un rato, se dice.
  const [tarda, setTarda] = useState(false);
  useEffect(() => {
    if (!l.cargando) { setTarda(false); return undefined; }
    const t = setTimeout(() => setTarda(true), 4000);
    return () => clearTimeout(t);
  }, [l.cargando]);
  const aviso = tarda ? ' El campus tarda en contestar; seguimos intentándolo.' : '';
  useEffect(() => { onLeyendo(campus.project_id, ocupado); }, [onLeyendo, campus.project_id, ocupado]);
  useEffect(() => () => onLeyendo(campus.project_id, false), [onLeyendo, campus.project_id]);

  async function verMas() {
    const d = l.datos;
    if (!d) return;
    setMasCargando(true);
    try {
      const r = await cursosMoodleApi.cursos(tutorId, campus.project_id, { pagina: d.pagina + 1 });
      if (r.success && r.data) {
        const nuevo = r.data;
        setL((x) => (x.datos ? { ...x, datos: { ...nuevo, cursos: [...x.datos.cursos, ...nuevo.cursos] } } : x));
      }
    } catch (err) {
      setL((x) => ({ ...x, error: mensajeDe(err, 'No se han podido leer más cursos.') }));
    } finally {
      setMasCargando(false);
    }
  }

  const d = l.datos;
  const cuentan = d ? d.cursos.filter((c) => c.cuenta_como_tutora).length : 0;
  const quedan = d ? d.total - d.cursos.length : 0;
  const titulo = `cursos-moodle-${tutorId}-${campus.project_id}`;
  return (
    <section className="rounded-md border border-border p-3" aria-labelledby={titulo} data-testid={`cursos-campus-${campus.project_id}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h4 id={titulo} className="min-w-0 break-words text-sm font-semibold">{campus.campus}</h4>
        {d && !d.aviso && !d.error && (
          <span className="text-xs text-muted-foreground">
            {d.total === 1 ? '1 curso' : `${d.total} cursos`}
            {d.total > 0 && ` · ${cuentan} de ${d.cursos.length}${quedan > 0 ? ' vistos' : ''} cuentan como tutora`}
          </span>
        )}
      </div>

      {l.cargando && !d && (
        <p className="mt-2 text-xs text-muted-foreground" role="status">Leyendo sus cursos en Moodle…{aviso}</p>
      )}
      {l.error && (
        <div role="alert" className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-destructive">
          <span>{l.error}</span>
          <Button type="button" variant="outline" size="sm" onClick={() => void leer(true)} disabled={l.cargando}>{l.cargando ? 'Leyendo…' : 'Reintentar'}</Button>
        </div>
      )}
      {d?.aviso && <p className="mt-2 text-xs text-muted-foreground">{d.aviso}</p>}
      {d?.error && (
        <div role="alert" className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-destructive">
          <span>{d.error}</span>
          <Button type="button" variant="outline" size="sm" onClick={() => void leer(true)} disabled={l.cargando}>{l.cargando ? 'Leyendo…' : 'Reintentar'}</Button>
        </div>
      )}
      {d && !d.aviso && !d.error && d.total === 0 && (
        <p className="mt-2 text-xs text-warning-soft-foreground">
          No está matriculada en ningún curso de este campus: no verá alumnos, dudas ni entregas. Matricúlala en Moodle con un rol que cuente como tutora.
        </p>
      )}
      {d && d.cursos.length > 0 && (
        <ul className="mt-1 divide-y divide-border" aria-busy={l.cargando || masCargando}>
          {d.cursos.map((c) => <Curso key={c.id} c={c} />)}
        </ul>
      )}
      {d && quedan > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => void verMas()} disabled={masCargando}>
            {masCargando ? 'Leyendo…' : `Ver ${Math.min(quedan, d.por_pagina)} más`}
          </Button>
          <span className="text-xs text-muted-foreground">{d.cursos.length} de {d.total}</span>
        </div>
      )}
      {d && l.cargando ? (
        <p className="mt-2 text-xs text-muted-foreground" role="status">Volviendo a leer de Moodle…{aviso}</p>
      ) : d?.leido_at && (
        <p className="mt-2 text-xs text-muted-foreground">Leído de Moodle el {formatDateTime(d.leido_at)}.</p>
      )}
    </section>
  );
}

export default function CursosMoodleDelTutor({ tutorId, className = 'mt-6 border-t border-border pt-4' }: { tutorId: number; className?: string }) {
  const [campus, setCampus] = useState<CampusConCursos[] | null>(null);
  const [vuelta, setVuelta] = useState(0);
  const [leyendo, setLeyendo] = useState<number[]>([]);
  const onLeyendo = useCallback((id: number, si: boolean) => {
    setLeyendo((xs) => (si ? (xs.includes(id) ? xs : [...xs, id]) : (xs.includes(id) ? xs.filter((x) => x !== id) : xs)));
  }, []);

  useEffect(() => {
    let vivo = true;
    cursosMoodleApi.campus(tutorId)
      .then((r) => { if (vivo) setCampus(r.success && Array.isArray(r.data?.campus) ? r.data.campus : []); })
      // Sin permiso, no es tutora o el servidor no tiene la ruta: la sección no sale.
      .catch(() => { if (vivo) setCampus([]); });
    return () => { vivo = false; };
  }, [tutorId]);

  if (!campus || campus.length === 0) return null;
  const titulo = `cursos-moodle-${tutorId}`;
  return (
    <section className={`${className} space-y-3 scroll-mt-20 max-sm:scroll-mt-56`} aria-labelledby={titulo} data-testid="cursos-moodle-del-tutor">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h3 id={titulo} className="flex items-center gap-1.5 text-sm font-bold">
            <GraduationCap size={14} weight="bold" aria-hidden /> Cursos en Moodle
          </h3>
          <p className="mt-0.5 text-secundario text-muted-foreground">
            Campus a campus, dónde está matriculada y con qué rol. Qué roles cuentan como tutora se elige en Integraciones › Moodle de cada campus.
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" className="gap-1.5" onClick={() => setVuelta((v) => v + 1)}
          disabled={leyendo.length > 0}>
          <ArrowsClockwise size={14} weight="bold" aria-hidden className={leyendo.length > 0 ? 'motion-safe:animate-spin' : undefined} />
          {leyendo.length > 0 ? 'Leyendo…' : 'Actualizar'}
        </Button>
      </div>
      {campus.map((c) => <Campus key={c.project_id} tutorId={tutorId} campus={c} vuelta={vuelta} onLeyendo={onLeyendo} />)}
    </section>
  );
}
