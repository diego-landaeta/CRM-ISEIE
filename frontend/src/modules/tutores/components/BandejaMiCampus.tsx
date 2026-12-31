import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowSquareOut, CheckCircle, PaperPlaneRight } from '@phosphor-icons/react';
import { Button } from '@/shared/components/ui/button';
import Iniciales from '@/shared/components/ui/Iniciales';
import { toast } from '@/shared/hooks/useToast';
import { cn } from '@/shared/lib/utils';
import { consultasApi, type ConsultaFila } from '@/modules/consultas/api/consultas.api';
import type { MiCampus } from '../api/tutores.api';
import { SOLO_DESDE_MOODLE } from '../lib/adminDelSitio';

/*
  LO QUE HAY QUE HACER, EN UN SOLO SITIO (Diego, 24/11: «que ahí también, no solo sean
  consultas, sino que lleguen las tareas y corregirlas desde ahí… para las tutoras
  redactoras, y que puedan ver entre uno y varios campus»).

  · El selector de campus: todos juntos, o uno o varios. Se recuerda en este navegador.
  · «Por responder»: sus consultas abiertas (las de Consultas, no una copia), con el
    último mensaje y la respuesta escrita aquí mismo. La conversación entera, adjuntos y
    respuestas guardadas siguen en la consulta: «Abrir».
  · «Por corregir»: cada entrega sin nota, la más antigua primero. «Corregir» abre esa
    entrega en la pantalla de corregir de Mi campus (nota y comentario a Moodle).
*/

// ─── Qué campus se ven ──────────────────────────────────────────────────────

const CLAVE_CAMPUS = 'crm.miCampus.campus.v1';

/** Los campus elegidos la última vez; [] = todos. Sin almacenamiento (privado, pruebas), todos. */
export function leerCampusElegidos(): number[] {
  try {
    const v = JSON.parse(localStorage.getItem(CLAVE_CAMPUS) || '[]');
    return Array.isArray(v) ? v.map(Number).filter((n) => Number.isInteger(n) && n > 0) : [];
  } catch { return []; }
}

export function guardarCampusElegidos(ids: number[]) {
  try {
    if (ids.length) localStorage.setItem(CLAVE_CAMPUS, JSON.stringify(ids));
    else localStorage.removeItem(CLAVE_CAMPUS);
  } catch { /* sin almacenamiento: se elige cada vez */ }
}

/**
 * Pulsar un campus: desde «Todos», se queda solo ese; si no, se suma o se quita. Quitar el
 * último, o tenerlos todos, es lo mismo que «Todos».
 */
export function alternarCampus(elegidos: number[], id: number, total: number): number[] {
  if (!elegidos.length) return total > 1 ? [id] : [];
  const siguen = elegidos.includes(id) ? elegidos.filter((x) => x !== id) : [...elegidos, id];
  return siguen.length === 0 || siguen.length >= total ? [] : siguen;
}

// Rediseño #1441: las medidas de `Chip` (28 px, esquinas de 7, letra de 13).
const chip = 'inline-flex h-7 items-center rounded-[7px] border px-2.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40';

export function SelectorCampus({ todos, elegidos, cambiar, cargando }: {
  todos: Array<{ projectId: number; campus: string }>;
  elegidos: number[];
  cambiar: (ids: number[]) => void;
  cargando?: boolean;
}) {
  const todosActivos = elegidos.length === 0;
  const estilo = (activo: boolean) => cn(chip, activo
    ? 'border-primary bg-info-soft text-primary'
    : 'border-border bg-card text-muted-foreground hover:text-foreground');
  return (
    <div role="group" aria-label="Campus que ves" data-recorrido="mi-campus-selector" aria-busy={cargando || undefined}
      className="flex flex-wrap items-center gap-1.5 border-b border-border px-4 py-2.5 lg:px-6">
      <span className="mr-1 text-xs text-tenue">Campus:</span>
      <button type="button" aria-pressed={todosActivos} onClick={() => cambiar([])} className={estilo(todosActivos)}>
        Todos <span className="ml-1 tabular-nums opacity-70">{todos.length}</span>
      </button>
      {todos.map((c) => {
        const activo = !todosActivos && elegidos.includes(c.projectId);
        return (
          <button key={c.projectId} type="button" aria-pressed={activo} onClick={() => cambiar(alternarCampus(elegidos, c.projectId, todos.length))}
            className={estilo(activo)}>
            {c.campus}
          </button>
        );
      })}
    </div>
  );
}

// ─── Por corregir ───────────────────────────────────────────────────────────

export interface EntregaPorCorregir {
  projectId: number; campus: string; cursoId: number; curso: string | null;
  tareaId: number; tarea: string | null; alumnoId: number; alumno: string | null; entregadaAt: string | null;
  /** Con la cuenta de administración del sitio (excepción): se corrige en Moodle, en `moodleUrl`. */
  soloDesdeMoodle?: boolean; moodleUrl?: string | null;
}

/**
 * Los campus donde su cuenta es la de administración del sitio (excepción, 24/11), con la
 * dirección de su mensajería: ahí responde y corrige en Moodle, no desde el CRM.
 */
export function campusSoloDesdeMoodle(datos: MiCampus | null): Map<number, string | null> {
  return new Map((datos?.campus || []).filter((c) => c.soloDesdeMoodle)
    .map((c) => [c.projectId, c.url ? `${c.url}/message/index.php` : null]));
}

const enlaceMoodle = 'inline-flex h-7 shrink-0 items-center gap-1 rounded-[7px] border border-border bg-card px-2.5 text-sm font-medium text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

/** Todas las entregas sin nota de lo leído, la más antigua primero (sin fecha, al final). */
export function entregasPorCorregir(datos: MiCampus | null): EntregaPorCorregir[] {
  const lista: EntregaPorCorregir[] = [];
  for (const c of datos?.campus || []) {
    for (const k of c.cursos) {
      for (const t of k.tareas) {
        for (const e of t.sinCorregir) {
          lista.push({
            projectId: c.projectId, campus: c.campus, cursoId: k.id, curso: k.nombre,
            tareaId: t.id, tarea: t.nombre, alumnoId: e.alumnoId, alumno: e.alumno, entregadaAt: e.entregadaAt,
            ...(c.soloDesdeMoodle ? { soloDesdeMoodle: true, moodleUrl: e.corregirUrl || t.corregirUrl || null } : {}),
          });
        }
      }
    }
  }
  const t = (x: string | null) => (x ? new Date(x).getTime() : Number.MAX_SAFE_INTEGER);
  return lista.sort((a, b) => t(a.entregadaAt) - t(b.entregadaAt));
}

const corregirEn = (e: EntregaPorCorregir) => `/mis-cursos/campus/tarea/${e.projectId}/${e.cursoId}/${e.tareaId}?alumno=${e.alumnoId}`;

export function haceCuanto(iso: string | null) {
  if (!iso) return null;
  const min = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  if (min < 60) return `hace ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 48) return `hace ${h} h`;
  return `hace ${Math.floor(h / 24)} días`;
}

const VISIBLES = 6;

function Cabecera({ titulo, n }: { titulo: string; n: number }) {
  return (
    <h3 className="flex items-baseline gap-2 py-2 text-sm font-semibold text-foreground">
      {titulo}
      <span className="font-medium tabular-nums text-muted-foreground">{n}</span>
    </h3>
  );
}

/** Una fila de la portada: el avatar de 28 px, quién y qué, y su botón (12 px arriba y abajo, 24 a los lados). */
const FILA = 'grid grid-cols-[28px_minmax(0,1fr)_auto] items-center gap-3 border-b border-border/60 px-4 py-3 text-sm lg:px-6';

function VerMas({ total, todas, alternar }: { total: number; todas: boolean; alternar: () => void }) {
  if (total <= VISIBLES) return null;
  return (
    <button type="button" onClick={alternar} className="mx-4 my-2 text-sm font-medium text-primary hover:underline lg:mx-6">
      {todas ? 'Ver menos' : `Ver las ${total}`}
    </button>
  );
}

export function PorCorregir({ entregas }: { entregas: EntregaPorCorregir[] }) {
  const [todas, setTodas] = useState(false);
  const vistas = todas ? entregas : entregas.slice(0, VISIBLES);
  return (
    <div data-recorrido="mi-campus-corregir" data-testid="por-corregir">
      <Cabecera titulo="Por corregir" n={entregas.length} />
      {entregas.length === 0 ? (
        <p className="flex items-center gap-1.5 border-b border-border/60 px-4 pb-3 text-sm text-muted-foreground lg:px-6">
          <CheckCircle size={13} weight="fill" className="text-success" aria-hidden /> Ninguna entrega esperando nota.
        </p>
      ) : (
        <ul>
          {vistas.map((e) => (
            <li key={`${e.projectId}-${e.tareaId}-${e.alumnoId}`} className={FILA}>
              <Iniciales nombre={e.alumno} neutro className="h-7 w-7 text-xs" />
              <div className="min-w-0">
                <p className="truncate font-semibold text-foreground">{e.alumno || 'Alumno'}</p>
                <p className="truncate text-sm text-muted-foreground">{e.tarea || 'Tarea'}</p>
                <p className="mt-0.5 truncate text-xs text-tenue" title={e.campus}>
                  {e.curso || `Curso ${e.cursoId}`}{e.entregadaAt ? ` · entregada ${haceCuanto(e.entregadaAt)}` : ''}
                </p>
              </div>
              {e.soloDesdeMoodle ? (
                // La cuenta de administración del sitio: el plugin no califica como ella.
                <a href={e.moodleUrl || '#'} target="_blank" rel="noopener noreferrer" title={SOLO_DESDE_MOODLE}
                  aria-label={`Corregir en Moodle la entrega de ${e.alumno || 'el alumno'} en ${e.tarea || 'la tarea'}`} className={enlaceMoodle}>
                  Corregir en Moodle <ArrowSquareOut size={12} aria-hidden />
                </a>
              ) : (
                <Button size="sm" variant="outline" asChild>
                  <Link to={corregirEn(e)} aria-label={`Corregir la entrega de ${e.alumno || 'el alumno'} en ${e.tarea || 'la tarea'}`}>Corregir</Link>
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <VerMas total={entregas.length} todas={todas} alternar={() => setTodas((x) => !x)} />
    </div>
  );
}

// ─── Por responder ──────────────────────────────────────────────────────────

function ConsultaPorResponder({ c, plazoHoras, respondida, enMoodle, destacada = false }: {
  c: ConsultaFila; plazoHoras: number; respondida: (id: number) => void;
  /** La que más espera: su «Responder» va en el color de la acción principal. */
  destacada?: boolean;
  /** Con la cuenta de administración del sitio: dónde se responde en Moodle (undefined = aquí). */
  enMoodle?: string | null;
}) {
  const [abierta, setAbierta] = useState(false);
  const [texto, setTexto] = useState('');
  const [enviando, setEnviando] = useState(false);
  const desde = c.espera_desde || c.entrada_at;
  const fueraDePlazo = desde ? Date.now() - new Date(desde).getTime() > plazoHoras * 3600000 : false;
  const campo = `respuesta-${c.id}`;

  async function enviar() {
    const limpio = texto.trim();
    if (!limpio || enviando) return;
    setEnviando(true);
    try {
      const r = await consultasApi.responder(c.id, limpio, []);
      if (r?.data && r.data.enviado === false) {
        toast({ title: 'Respuesta guardada, pero no ha llegado al campus', description: r.data.error || 'Reinténtalo desde la consulta.', variant: 'destructive' });
      } else {
        toast({ title: 'Respuesta enviada', description: `${c.alumno_nombre || 'El alumno'} la verá en Moodle.` });
      }
      respondida(c.id);
    } catch (e) {
      const err = e as { data?: { error?: string }; message?: string };
      toast({ title: 'No se ha podido enviar', description: err?.data?.error || err?.message, variant: 'destructive' });
    } finally { setEnviando(false); }
  }

  return (
    <li className="border-b border-border/60" data-testid="consulta-por-responder">
      <div className={cn(FILA, 'border-b-0')}>
        <Iniciales nombre={c.alumno_nombre} neutro className="h-7 w-7 text-xs" />
        <div className="min-w-0">
          {/* El nombre abre la conversación entera. */}
          <Link to={`/consultas/${c.id}`} title="Abrir la conversación entera"
            className="block truncate font-semibold text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {c.alumno_nombre || 'Alumno'}
          </Link>
          {c.ultimo_mensaje && (
            <p className="line-clamp-2 text-sm text-muted-foreground">«{c.ultimo_mensaje}»</p>
          )}
          {/* El curso y cuánto espera; el campus, al pasar por encima (o si no hay curso).
              La espera no se recorta nunca: si falta sitio, se corta el curso. */}
          <p className="mt-0.5 flex text-xs text-tenue" title={c.campus || undefined}>
            <span className="min-w-0 truncate">{c.curso_nombre || c.campus}</span>
            {desde && <span className="shrink-0 whitespace-pre"> · <span className={fueraDePlazo ? 'font-medium text-destructive' : ''} title={fueraDePlazo ? `Lleva más de ${plazoHoras} h esperando` : undefined}>{haceCuanto(desde)}</span></span>}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {enMoodle !== undefined ? (
            <a href={enMoodle || '#'} target="_blank" rel="noopener noreferrer" title={SOLO_DESDE_MOODLE} className={enlaceMoodle}>
              Responder en Moodle <ArrowSquareOut size={12} aria-hidden />
            </a>
          ) : !abierta && (
            <Button size="sm" variant={destacada ? 'default' : 'outline'} onClick={() => setAbierta(true)} aria-controls={campo}>
              Responder
            </Button>
          )}
        </div>
      </div>
      {enMoodle !== undefined && <p className="-mt-2 pb-3 pl-[3.25rem] pr-4 text-xs text-tenue lg:pl-[4.25rem] lg:pr-6">{SOLO_DESDE_MOODLE}</p>}
      {abierta && (
        <div className="space-y-2 pb-3 pl-[3.25rem] pr-4 lg:pl-[4.25rem] lg:pr-6">
          <label htmlFor={campo} className="sr-only">Tu respuesta a {c.alumno_nombre || 'el alumno'}</label>
          <textarea id={campo} value={texto} autoFocus rows={3} maxLength={20000}
            onChange={(e) => setTexto(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); enviar(); } }}
            placeholder="Escribe tu respuesta. Le llega al alumno en Moodle, a tu nombre."
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-normal text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
          <div className="flex flex-wrap items-center justify-end gap-2">
            <span className="mr-auto text-secundario text-muted-foreground">Ctrl + Intro para enviar. Para adjuntar, ábrela.</span>
            <Button size="sm" variant="ghost" className="h-8 text-secundario" onClick={() => { setAbierta(false); setTexto(''); }} disabled={enviando}>Cancelar</Button>
            <Button size="sm" className="h-8 text-secundario" onClick={enviar} disabled={enviando || !texto.trim()}>
              <PaperPlaneRight size={13} className="mr-1.5" aria-hidden /> {enviando ? 'Enviando…' : 'Enviar'}
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}

export function PorResponder({ consultas, plazoHoras, error, respondida, soloMoodle }: {
  consultas: ConsultaFila[] | null; plazoHoras: number; error: string | null; respondida: (id: number) => void;
  /** Los campus donde responde en Moodle (`campusSoloDesdeMoodle`). */
  soloMoodle?: Map<number, string | null>;
}) {
  const [todas, setTodas] = useState(false);
  const lista = consultas || [];
  const vistas = todas ? lista : lista.slice(0, VISIBLES);
  return (
    <div data-recorrido="mi-campus-responder" data-testid="por-responder">
      <Cabecera titulo="Por responder" n={lista.length} />
      {error ? (
        <p className="border-b border-border/60 px-4 pb-3 text-sm text-muted-foreground lg:px-6">{error} <Link to="/consultas" className="font-medium text-primary hover:underline">Ir a Consultas</Link></p>
      ) : consultas === null ? (
        <div className="mx-4 mb-3 h-10 animate-pulse rounded-md bg-muted lg:mx-6" aria-label="Leyendo tus consultas" />
      ) : lista.length === 0 ? (
        <p className="flex items-center gap-1.5 border-b border-border/60 px-4 pb-3 text-sm text-muted-foreground lg:px-6">
          <CheckCircle size={13} weight="fill" className="text-success" aria-hidden /> Ninguna consulta esperando respuesta.
        </p>
      ) : (
        <ul>
          {vistas.map((c, i) => (
            <ConsultaPorResponder key={c.id} c={c} plazoHoras={c.plazo_horas ?? plazoHoras} respondida={respondida} destacada={i === 0}
              enMoodle={soloMoodle?.has(Number(c.project_id)) ? soloMoodle.get(Number(c.project_id)) ?? null : undefined} />
          ))}
        </ul>
      )}
      <VerMas total={lista.length} todas={todas} alternar={() => setTodas((x) => !x)} />
    </div>
  );
}
