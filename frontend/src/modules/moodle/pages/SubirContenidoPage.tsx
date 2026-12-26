import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowSquareOut, CheckCircle, ClipboardText, EyeSlash, File, FileArchive, FilmStrip, GraduationCap, LinkSimple,
  MagnifyingGlass, Plus, PuzzlePiece, TextAa, UploadSimple, Warning, X,
} from '@phosphor-icons/react';
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import Select from '@/shared/components/ui/Select';
import Field from '@/shared/components/ui/Field';
import { toast } from '@/shared/hooks/useToast';
import { useProjectContextOpcional } from '@/contexts/ProjectContext';
import {
  contenidoApi, type CampusParaSubir, type CursoParaSubir, type ModuloDelCurso, type Subido, type TipoContenido,
} from '../api/contenido.api';

/**
 * Subir al campus (Diego, 11/12: «subir archivos, crear tareas, vídeos y todo eso para el Moodle
 * desde el CRM»). La tutora redactora elige campus, curso y módulo, y sube lo que ha hecho: un
 * archivo, un vídeo (archivo o enlace de YouTube/Vimeo), un enlace, una página, una tarea, un
 * H5P o un SCORM. Se añade al final del módulo, OCULTO a los alumnos salvo que marque «visible»,
 * y nunca borra ni cambia lo que ya hay.
 */

interface Tipo { id: TipoContenido; label: string; ayuda: string; icon: typeof File; accept?: string }
export const TIPOS: Tipo[] = [
  { id: 'archivo', label: 'Archivo', ayuda: 'PDF, Word, PowerPoint, imágenes…', icon: File },
  { id: 'video', label: 'Vídeo', ayuda: 'Un archivo de vídeo o un enlace de YouTube o Vimeo', icon: FilmStrip, accept: 'video/*,audio/*,.mp4,.m4v,.webm,.mov,.mkv,.avi,.mp3,.m4a,.wav,.ogg' },
  { id: 'enlace', label: 'Enlace', ayuda: 'Una página de fuera', icon: LinkSimple },
  { id: 'pagina', label: 'Página', ayuda: 'Un texto para leer en el campus', icon: TextAa },
  { id: 'tarea', label: 'Tarea', ayuda: 'El alumno entrega un archivo o un texto', icon: ClipboardText },
  { id: 'h5p', label: 'H5P', ayuda: 'Un paquete .h5p (vídeo interactivo, actividad…)', icon: PuzzlePiece, accept: '.h5p' },
  { id: 'scorm', label: 'SCORM', ayuda: 'Un paquete SCORM en .zip', icon: FileArchive, accept: '.zip,application/zip' },
];
const tipoDe = (id: string | null | undefined) => TIPOS.find((t) => t.id === id);

/** Qué es cada actividad de Moodle, en palabras del equipo. */
const NOMBRE_MODULO: Record<string, string> = {
  resource: 'Archivo', url: 'Enlace', page: 'Página', assign: 'Tarea', h5pactivity: 'H5P', scorm: 'SCORM',
  quiz: 'Cuestionario', forum: 'Foro', folder: 'Carpeta', lesson: 'Lección', book: 'Libro', label: 'Texto',
};

/** Un texto escrito a mano como HTML: cada párrafo, su <p>, sin dejar pasar etiquetas. */
export function textoAHtml(texto: string): string {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return texto.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean)
    .map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
}

const esEnlaceDeVideo = (u: string) => /(youtube\.com|youtu\.be|vimeo\.com)\//i.test(u);
const tamano = (b: number | null | undefined) => (b == null ? '' : b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const fecha = (iso: string) => new Date(iso).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

const VACIO = { tipo: 'archivo' as TipoContenido, nombre: '', descripcion: '', url: '', texto: '', fechaEntrega: '', visible: false, archivo: null as File | null, videoComo: 'archivo' as 'archivo' | 'enlace' };

export default function SubirContenidoPage() {
  const proyecto = useProjectContextOpcional() as { activeProject?: { id?: number | null } | null } | null;
  const deLaCabecera = proyecto?.activeProject?.id && proyecto.activeProject.id > 0 ? proyecto.activeProject.id : null;

  const [campus, setCampus] = useState<CampusParaSubir[] | null>(null);
  const [topeMb, setTopeMb] = useState(500);
  const [campusId, setCampusId] = useState<number | null>(null);
  const [cursos, setCursos] = useState<CursoParaSubir[] | null>(null);
  const [buscar, setBuscar] = useState('');
  const [cursoId, setCursoId] = useState<number | null>(null);
  const [modulos, setModulos] = useState<ModuloDelCurso[] | null>(null);
  const [subidos, setSubidos] = useState<Subido[]>([]);
  const [cargando, setCargando] = useState<'campus' | 'cursos' | 'curso' | null>('campus');
  const [error, setError] = useState<string | null>(null);
  const [seccion, setSeccion] = useState<number | null>(null);
  const [form, setForm] = useState(VACIO);
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [progreso, setProgreso] = useState<number | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    contenidoApi.campus().then((r) => {
      const lista = r.data.campus;
      setCampus(lista);
      setTopeMb(r.data.tope_mb);
      const conectados = lista.filter((c) => c.conectado);
      const inicial = conectados.find((c) => c.id === deLaCabecera) ?? (conectados.length === 1 ? conectados[0] : null);
      setCampusId(inicial?.id ?? null);
    }).catch((e) => setError((e as Error).message)).finally(() => setCargando(null));
  // Solo al entrar: después manda lo que se elija aquí.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setCursos(null); setCursoId(null); setModulos(null); setSeccion(null); setBuscar('');
    if (!campusId) return;
    setCargando('cursos'); setError(null);
    contenidoApi.cursos(campusId).then((r) => setCursos(r.data.cursos))
      .catch((e) => setError((e as Error).message)).finally(() => setCargando(null));
  }, [campusId]);

  const cargarCurso = useCallback(async (pid: number, cid: number) => {
    setCargando('curso'); setError(null);
    try {
      const r = await contenidoApi.curso(pid, cid);
      setModulos(r.data.secciones);
      setSubidos(r.data.subidos);
    } catch (e) {
      setModulos(null);
      setError((e as Error).message);
    } finally { setCargando(null); }
  }, []);

  useEffect(() => {
    setModulos(null); setSeccion(null); setSubidos([]);
    if (campusId && cursoId) cargarCurso(campusId, cursoId);
  }, [campusId, cursoId, cargarCurso]);

  const cursosFiltrados = useMemo(() => {
    const q = buscar.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
    return (cursos ?? []).filter((c) => !q || String(c.nombre ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().includes(q));
  }, [cursos, buscar]);
  const curso = cursos?.find((c) => c.id === cursoId) ?? null;
  const modulo = modulos?.find((m) => m.numero === seccion) ?? null;
  const tipo = tipoDe(form.tipo)!;
  const conArchivo = form.tipo === 'archivo' || form.tipo === 'h5p' || form.tipo === 'scorm' || (form.tipo === 'video' && form.videoComo === 'archivo');
  const subiendo = progreso !== null;

  function abrir(numero: number) {
    setSeccion(numero);
    setForm(VACIO);
    setErrores({});
    setTimeout(() => formRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }), 50);
  }

  function comprobar(): Record<string, string> {
    const e: Record<string, string> = {};
    if (!form.nombre.trim()) e.nombre = 'Ponle un nombre: es lo que verá el alumno en el módulo.';
    if (conArchivo) {
      if (!form.archivo) e.archivo = 'Elige el archivo.';
      else if (form.archivo.size > topeMb * 1048576) e.archivo = `El archivo pasa de ${topeMb} MB.`;
      else if (form.tipo === 'h5p' && !/\.h5p$/i.test(form.archivo.name)) e.archivo = 'Un H5P es un archivo .h5p.';
      else if (form.tipo === 'scorm' && !/\.zip$/i.test(form.archivo.name)) e.archivo = 'Un SCORM es un paquete .zip.';
    }
    if ((form.tipo === 'enlace' || (form.tipo === 'video' && form.videoComo === 'enlace')) && !/^https?:\/\/\S+\.\S+/i.test(form.url.trim())) {
      e.url = 'Pega la dirección completa, empezando por https://';
    }
    if (form.tipo === 'pagina' && !form.texto.trim()) e.texto = 'Escribe el texto de la página.';
    return e;
  }

  async function enviar(ev: React.FormEvent) {
    ev.preventDefault();
    if (!campusId || !cursoId || seccion === null || subiendo) return;
    const e = comprobar();
    setErrores(e);
    if (Object.keys(e).length) return;
    const tipoFinal: TipoContenido = form.tipo === 'video' && form.videoComo === 'enlace' ? 'enlace' : form.tipo;
    setProgreso(0);
    try {
      const r = await contenidoApi.subir(campusId, cursoId, seccion, {
        tipo: tipoFinal,
        nombre: form.nombre.trim(),
        descripcion: form.descripcion.trim() ? textoAHtml(form.descripcion) : '',
        visible: form.visible,
        url: tipoFinal === 'enlace' ? form.url.trim() : undefined,
        texto: form.tipo === 'pagina' ? textoAHtml(form.texto) : undefined,
        // La hora que escribe es la suya (de su ordenador): va con su zona, como ISO.
        fechaEntrega: form.tipo === 'tarea' && form.fechaEntrega ? new Date(form.fechaEntrega).toISOString() : undefined,
        archivo: conArchivo ? form.archivo : null,
        cursoNombre: curso?.nombre ?? undefined,
      }, setProgreso);
      toast({
        title: 'Subido al campus',
        description: `«${r.data.nombre}» está en ${modulo?.nombre || `el módulo ${seccion}`}${r.data.visible ? '' : ', oculto a los alumnos hasta que lo revisen'}.`,
      });
      setSeccion(null);
      setForm(VACIO);
      await cargarCurso(campusId, cursoId);
    } catch (err) {
      toast({ title: 'No se ha podido subir', description: (err as Error).message, variant: 'destructive' });
    } finally { setProgreso(null); }
  }

  const conectados = (campus ?? []).filter((c) => c.conectado);

  return (
    <div className="space-y-3 pb-8">
      <div className="flex items-center gap-2 sm:gap-3">
        <h1 className="flex min-w-0 items-center gap-2 text-base font-semibold text-foreground sm:text-lg">
          <UploadSimple size={20} weight="duotone" aria-hidden="true" className="shrink-0 text-primary" />
          <span className="truncate">Subir al campus</span>
        </h1>
        <span className="hidden text-sm text-muted-foreground sm:inline">Archivos, vídeos, tareas y más, a cada módulo del curso</span>
        <span className="ml-auto shrink-0"><VerRecorrido id="subir-campus" listo={cargando !== 'campus'} /></span>
      </div>

      {error && (
        <p className="flex items-center gap-2 rounded-md bg-destructive-soft px-3 py-2 text-sm text-destructive-soft-foreground" role="alert">
          <Warning size={15} weight="bold" aria-hidden="true" className="shrink-0" />
          <span className="min-w-0">{error}</span>
        </p>
      )}

      {/* 1. Campus y curso. */}
      <div className="flex flex-wrap items-end gap-2 rounded-lg border border-border bg-card p-3" data-recorrido="subir-campus-curso">
        <div className="min-w-[200px]">
          <span className="mb-1 block text-xs font-medium text-muted-foreground">Campus</span>
          <Select<number | null>
            value={campusId}
            onChange={(v) => setCampusId(v)}
            options={conectados.map((c) => ({ value: c.id, label: c.nombre }))}
            placeholder={cargando === 'campus' ? 'Cargando…' : conectados.length ? 'Elige el campus…' : 'Ningún campus con Moodle'}
            ariaLabel="Campus"
            disabled={!conectados.length}
            className="min-w-[200px]"
          />
        </div>
        {campusId && (
          <label className="flex h-9 min-w-0 flex-1 basis-64 items-center gap-2 rounded-md border border-border bg-background px-2.5 focus-within:border-primary">
            <MagnifyingGlass size={14} aria-hidden="true" className="shrink-0 text-muted-foreground" />
            <input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar el curso…"
              aria-label="Buscar el curso" autoComplete="off" className="min-w-0 flex-1 bg-transparent text-sm outline-none" />
            {buscar && (
              <button type="button" onClick={() => setBuscar('')} aria-label="Limpiar búsqueda" className="text-muted-foreground hover:text-foreground">
                <X size={13} weight="bold" />
              </button>
            )}
          </label>
        )}
      </div>

      {campus && campus.length > conectados.length && (
        <p className="text-xs text-muted-foreground">
          Sin Moodle conectado (no salen): {campus.filter((c) => !c.conectado).map((c) => c.nombre).join(', ')}.
        </p>
      )}

      {campusId && !cursoId && (
        cargando === 'cursos' ? (
          <div className="space-y-1" aria-busy="true" aria-label="Cargando cursos">
            {[0, 1, 2].map((i) => <div key={i} className="h-10 animate-pulse rounded-md bg-muted/60" />)}
          </div>
        ) : cursos && (
          cursosFiltrados.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border px-3 py-6 text-center text-sm text-muted-foreground">
              {cursos.length ? 'Ningún curso con ese nombre.' : 'Este campus no tiene cursos.'}
            </p>
          ) : (
            <ul className="divide-y divide-border rounded-lg border border-border bg-card" aria-label="Cursos del campus">
              {cursosFiltrados.slice(0, 60).map((c) => (
                <li key={c.id}>
                  <button type="button" onClick={() => setCursoId(c.id)}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-muted">
                    <GraduationCap size={15} aria-hidden="true" className="shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1 truncate">{c.nombre || `Curso ${c.id}`}</span>
                    {!c.visible && <span className="shrink-0 rounded bg-muted px-1.5 text-[11px] text-muted-foreground">oculto</span>}
                  </button>
                </li>
              ))}
              {cursosFiltrados.length > 60 && (
                <li className="px-3 py-2 text-xs text-muted-foreground">Y {cursosFiltrados.length - 60} más: escribe parte del nombre para encontrarlo.</li>
              )}
            </ul>
          )
        )
      )}

      {/* 2. El curso elegido y sus módulos. */}
      {cursoId && (
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <GraduationCap size={16} weight="duotone" aria-hidden="true" className="shrink-0 text-primary" />
            <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">{curso?.nombre || `Curso ${cursoId}`}</h2>
            <button type="button" onClick={() => setCursoId(null)}
              className="inline-flex h-8 shrink-0 items-center gap-1 rounded-md border border-border bg-card px-2.5 text-xs font-semibold hover:bg-muted">
              Cambiar de curso
            </button>
          </div>

          {cargando === 'curso' ? (
            <div className="space-y-1" aria-busy="true" aria-label="Cargando módulos">
              {[0, 1, 2, 3].map((i) => <div key={i} className="h-12 animate-pulse rounded-md bg-muted/60" />)}
            </div>
          ) : modulos && (
            <ul className="divide-y divide-border rounded-lg border border-border bg-card" aria-label="Módulos del curso">
              {modulos.map((m) => (
                <li key={m.id} className={seccion === m.numero ? 'bg-primary/5' : ''}>
                  <div className="flex items-start gap-2 px-3 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">
                        {m.nombre || (m.numero === 0 ? 'General' : `Módulo ${m.numero}`)}
                        {!m.visible && <span className="ml-1.5 rounded bg-muted px-1.5 text-[11px] font-normal text-muted-foreground">oculto</span>}
                      </p>
                      {m.actividades.length > 0 ? (
                        <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
                          {m.actividades.map((a) => `${NOMBRE_MODULO[a.tipo ?? ''] ?? a.tipo}: ${a.nombre}${a.visible ? '' : ' (oculto)'}`).join(' · ')}
                        </p>
                      ) : <p className="mt-0.5 text-xs text-muted-foreground">Vacío</p>}
                    </div>
                    <button type="button" onClick={() => abrir(m.numero)} disabled={subiendo}
                      className="inline-flex h-8 shrink-0 items-center gap-1 rounded-md bg-primary px-2.5 text-xs font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-60">
                      <Plus size={13} weight="bold" aria-hidden="true" />
                      <span>Añadir</span>
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {/* 3. Lo que se sube. */}
          {seccion !== null && (
            <form ref={formRef} onSubmit={enviar} className="space-y-3 rounded-lg border border-primary/40 bg-card p-3" aria-label="Subir al módulo">
              <div className="flex items-center gap-2">
                <h3 className="min-w-0 flex-1 truncate text-sm font-semibold">
                  Añadir a {modulo?.nombre || (seccion === 0 ? 'General' : `Módulo ${seccion}`)}
                </h3>
                <button type="button" onClick={() => setSeccion(null)} disabled={subiendo} aria-label="Cerrar"
                  className="text-muted-foreground hover:text-foreground disabled:opacity-50">
                  <X size={16} weight="bold" />
                </button>
              </div>

              <div className="flex flex-wrap gap-1" role="group" aria-label="Qué vas a subir">
                {TIPOS.map((t) => {
                  const Icono = t.icon;
                  return (
                    <button key={t.id} type="button" onClick={() => { setForm((f) => ({ ...f, tipo: t.id, archivo: null })); setErrores({}); }}
                      aria-pressed={form.tipo === t.id} disabled={subiendo} title={t.ayuda}
                      className={`inline-flex h-8 items-center gap-1 rounded-md border px-2.5 text-xs font-semibold ${form.tipo === t.id
                        ? 'border-primary bg-primary/10 text-primary' : 'border-border bg-background text-muted-foreground hover:bg-muted'}`}>
                      <Icono size={14} aria-hidden="true" />
                      {t.label}
                    </button>
                  );
                })}
              </div>
              <p className="text-xs text-muted-foreground">{tipo.ayuda}</p>

              <Field label="Nombre" required error={errores.nombre} hint="Lo que verá el alumno en el módulo.">
                <input value={form.nombre} onChange={(e) => setForm((f) => ({ ...f, nombre: e.target.value }))} maxLength={255}
                  disabled={subiendo} className="h-9 w-full rounded-md border border-border bg-background px-2.5 text-sm outline-none focus:border-primary" />
              </Field>

              {form.tipo === 'video' && (
                <div className="flex gap-1" role="group" aria-label="Cómo va el vídeo">
                  {(['archivo', 'enlace'] as const).map((v) => (
                    <button key={v} type="button" onClick={() => setForm((f) => ({ ...f, videoComo: v }))} aria-pressed={form.videoComo === v} disabled={subiendo}
                      className={`h-7 rounded-md border px-2 text-xs font-semibold ${form.videoComo === v ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:bg-muted'}`}>
                      {v === 'archivo' ? 'Subir el archivo' : 'Enlace de YouTube o Vimeo'}
                    </button>
                  ))}
                </div>
              )}

              {conArchivo && (
                <Field label="Archivo" required error={errores.archivo} hint={`Hasta ${topeMb} MB.${form.tipo === 'video' ? ' Un vídeo largo pesa mucho: si ya está en YouTube o Vimeo, mejor el enlace.' : ''}`}>
                  <input type="file" accept={tipo.accept} disabled={subiendo}
                    onChange={(e) => setForm((f) => ({ ...f, archivo: e.target.files?.[0] ?? null, nombre: f.nombre || (e.target.files?.[0]?.name.replace(/\.[^.]+$/, '') ?? '') }))}
                    className="block w-full text-sm file:mr-2 file:h-8 file:rounded-md file:border-0 file:bg-muted file:px-2.5 file:text-xs file:font-semibold" />
                </Field>
              )}

              {(form.tipo === 'enlace' || (form.tipo === 'video' && form.videoComo === 'enlace')) && (
                <Field label="Dirección" required error={errores.url} hint={form.tipo === 'video' || esEnlaceDeVideo(form.url) ? 'El vídeo se verá dentro del campus.' : 'Empieza por https://'}>
                  <input value={form.url} onChange={(e) => setForm((f) => ({ ...f, url: e.target.value }))} type="url" inputMode="url"
                    placeholder="https://" disabled={subiendo}
                    className="h-9 w-full rounded-md border border-border bg-background px-2.5 text-sm outline-none focus:border-primary" />
                </Field>
              )}

              {form.tipo === 'pagina' && (
                <Field label="Texto de la página" required error={errores.texto} hint="Deja una línea en blanco entre párrafos.">
                  <textarea value={form.texto} onChange={(e) => setForm((f) => ({ ...f, texto: e.target.value }))} rows={8} disabled={subiendo}
                    className="w-full rounded-md border border-border bg-background px-2.5 py-2 text-sm outline-none focus:border-primary" />
                </Field>
              )}

              {form.tipo === 'tarea' && (
                <Field label="Fecha de entrega" hint="Vacía, sin fecha. Con tu hora.">
                  <input type="datetime-local" value={form.fechaEntrega} onChange={(e) => setForm((f) => ({ ...f, fechaEntrega: e.target.value }))}
                    disabled={subiendo} className="h-9 rounded-md border border-border bg-background px-2.5 text-sm outline-none focus:border-primary" />
                </Field>
              )}

              <Field label={form.tipo === 'tarea' ? 'Instrucciones' : 'Descripción'} hint={form.tipo === 'tarea' ? 'Qué tiene que entregar el alumno.' : 'Opcional.'}>
                <textarea value={form.descripcion} onChange={(e) => setForm((f) => ({ ...f, descripcion: e.target.value }))} rows={3} disabled={subiendo}
                  className="w-full rounded-md border border-border bg-background px-2.5 py-2 text-sm outline-none focus:border-primary" />
              </Field>

              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" checked={form.visible} onChange={(e) => setForm((f) => ({ ...f, visible: e.target.checked }))} disabled={subiendo} className="mt-0.5" />
                <span>
                  Visible para los alumnos ya
                  <span className="block text-xs text-muted-foreground">
                    {form.visible ? 'Lo verán en cuanto se suba.' : 'Si no, queda oculto hasta que lo revise quien lleva el curso.'}
                  </span>
                </span>
              </label>

              {subiendo && (
                <div className="space-y-1" role="status" aria-live="polite">
                  <div className="h-2 overflow-hidden rounded bg-muted">
                    <div className="h-full bg-primary transition-all" style={{ width: `${progreso}%` }} />
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {progreso! < 100 ? `Subiendo… ${progreso} %` : 'Guardando en el campus… (un SCORM o un vídeo grande tardan un poco)'}
                  </p>
                </div>
              )}

              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setSeccion(null)} disabled={subiendo}
                  className="h-9 rounded-md border border-border px-3 text-sm font-semibold hover:bg-muted disabled:opacity-60">Cancelar</button>
                <button type="submit" disabled={subiendo}
                  className="inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-3 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-60">
                  <UploadSimple size={15} weight="bold" aria-hidden="true" />
                  {subiendo ? 'Subiendo…' : 'Subir al campus'}
                </button>
              </div>
            </form>
          )}

          {/* 4. Lo último subido desde el CRM a este curso. */}
          {subidos.length > 0 && (
            <div className="rounded-lg border border-border bg-card">
              <h3 className="border-b border-border px-3 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Subido desde el CRM</h3>
              <ul className="divide-y divide-border">
                {subidos.map((s) => {
                  const t = tipoDe(s.tipo);
                  const Icono = t?.icon ?? File;
                  return (
                    <li key={s.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                      <Icono size={15} aria-hidden="true" className="shrink-0 text-muted-foreground" />
                      <span className="min-w-0 flex-1 truncate">
                        {s.nombre}
                        <span className="ml-1.5 text-xs text-muted-foreground">
                          {t?.label} · módulo {s.seccion}{s.archivo_bytes ? ` · ${tamano(s.archivo_bytes)}` : ''} · {s.subido_por ?? '—'} · {fecha(s.created_at)}
                        </span>
                      </span>
                      {s.visible
                        ? <CheckCircle size={15} aria-label="Visible" className="shrink-0 text-success" />
                        : <EyeSlash size={15} aria-label="Oculto a los alumnos" className="shrink-0 text-muted-foreground" />}
                      {s.url && (
                        <a href={s.url} target="_blank" rel="noreferrer" className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-primary hover:underline">
                          Abrir <ArrowSquareOut size={12} aria-hidden="true" />
                        </a>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
