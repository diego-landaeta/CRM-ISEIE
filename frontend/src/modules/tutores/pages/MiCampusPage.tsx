import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { EtiquetaEnPruebas } from '@/shared/components/ui/EnPruebas';
import MisCursosPage from './MisCursosPage';
import { soloEsTutorRedactor } from '@/shared/lib/roles';
import {
  ArrowSquareOut, ArrowsClockwise, CaretRight, ChatCircleText, CheckCircle, ClipboardText, Coins, Eye, GraduationCap, Info, ListBullets, Warning,
} from '@phosphor-icons/react';

/** Para buscar un curso sin que importen mayúsculas ni tildes. */
const sinTildes = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
import PageHeader from '@/shared/components/ui/PageHeader';
import { Button } from '@/shared/components/ui/button';
import Iniciales from '@/shared/components/ui/Iniciales';
import { Badge } from '@/shared/components/ui/badge';
import Pestanas from '@/shared/components/ui/Pestanas';
import { Tabla, Th, Td, Fila } from '@/shared/components/ui/Tabla';
import { FranjaCifras, CifraFranja } from '@/shared/components/ui/FranjaCifras';
import { toast } from '@/shared/hooks/useToast';
import { cn } from '@/shared/lib/utils';
import {
  tutoresApi, type MiCampus, type MiCampusCurso, type MiCampusPendiente, type MiCampusMensaje,
} from '../api/tutores.api';
// Lo que hay que hacer en un solo sitio y el selector de campus (Diego, 24/11).
import {
  SelectorCampus, PorResponder, PorCorregir, entregasPorCorregir, leerCampusElegidos, guardarCampusElegidos, campusSoloDesdeMoodle, haceCuanto,
} from '../components/BandejaMiCampus';
import { SOLO_DESDE_MOODLE } from '../lib/adminDelSitio';
import { consultasApi, type ConsultaFila } from '@/modules/consultas/api/consultas.api';
// El % hecho con su barra: el mismo componente que la ficha del cliente (gemela de CRM#871).
import Progreso from '@/modules/moodle/components/ProgresoCurso';
// El recorrido guiado de la pantalla (#611): solo con el botón (#681).
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import MenuAcciones, { OpcionMenu } from '@/shared/components/ui/MenuAcciones';
// La redactora ve lo suyo (CRM#1026): su cuenta y su rol en los cursos que redacta. En pruebas.
import RedaccionEnMoodle from '../components/RedaccionEnMoodle';
import { SOLO_EN_PRUEBAS } from '@/shared/lib/enPruebas';
// «Mi campus» de administración (Diego, 25/11, gemela de CRM): todo el campus, con su permiso.
import usePermission from '@/shared/hooks/usePermission';
import CampusAdministracion from '../components/CampusAdministracion';
// Supervisión de tutores (la dirección, 26/11/2026): con `tutores.supervisar`, lo de los demás tutores, solo lectura.
import SupervisionTutores from '../components/SupervisionTutores';
import { soloSupervisaTutores } from '@/shared/lib/soloSupervisaTutores';

/*
  «Mi campus» (#408, gemela de CRM#681): lo que la tutora tiene que hacer hoy en Moodle.

  Jerarquía: primero lo que pide acción, todo junto (Diego, 24/11: un solo sitio para
  la tutora redactora): las consultas por responder, que se contestan aquí mismo, y
  las entregas por corregir, cada una con su «Corregir». Después, curso a curso, sus
  tareas y sus alumnos; y al lado, lo que tiene pendiente por desarrollar. Arriba, el
  selector de campus: todos juntos o uno o varios, y se recuerda. Las cifras se leen
  de Moodle en el momento (copia de dos minutos por campus en el servidor).

  Sistema: la escala de texto del CRM, filas con separadores finos (no tarjetas
  dentro de tarjetas), controles de 32 px y color solo para el estado y la acción.

  GEMELA de CRM#1084: aquí también se corrige desde el CRM (CorregirTareaPage, con el
  plugin de Moodle). Desde la #1392 «Mis cursos y comisiones» es una pestaña, como en el 360.
*/

const fechaCorta = (iso: string | null) => (iso
  ? new Date(iso).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })
  : '—');
/** Con el año: un mensaje sin responder puede ser de hace meses. */
const fechaLarga = (iso: string | null) => (iso
  ? new Date(iso).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' })
  : '—');

function ultimoAcceso(iso: string | null) {
  if (!iso) return 'Nunca ha entrado';
  const dias = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
  if (dias <= 0) return 'Hoy';
  if (dias === 1) return 'Ayer';
  return `Hace ${dias} días`;
}

/** Sin entrar al curso en una semana (o nunca): conviene escribirle antes de que lo deje. */
const DIAS_SIN_ENTRAR = 7;
function sinEntrar(iso: string | null) {
  return !iso || Date.now() - new Date(iso).getTime() >= DIAS_SIN_ENTRAR * 86400000;
}

/** «Vence en 19 días», «Vence hoy», «Vencido hace 3 días». */
function plazo(iso: string | null): { texto: string; vencido: boolean } | null {
  if (!iso) return null;
  const dias = Math.round((new Date(String(iso).slice(0, 10)).getTime() - new Date(new Date().toDateString()).getTime()) / 86400000);
  if (dias === 0) return { texto: 'Vence hoy', vencido: false };
  if (dias > 0) return { texto: `Vence en ${dias} ${dias === 1 ? 'día' : 'días'}`, vencido: false };
  return { texto: `Vencido hace ${-dias} ${dias === -1 ? 'día' : 'días'}`, vencido: true };
}

const ESTADO_PENDIENTE: Record<string, string> = {
  pendiente_asignar: 'Sin asignar', asignado: 'Asignado', en_desarrollo: 'En desarrollo', publicado: 'Publicado',
};

/** Por qué un alumno sale con «—» en vez de un %: no se sabe, que no es «0 %». */
function sinProgreso(curso: MiCampusCurso) {
  if (curso.avisoProgreso) return curso.avisoProgreso;
  if (curso.seguimiento === false) return 'Este curso no tiene activado el seguimiento de finalización en Moodle';
  return 'Moodle no da su avance: el curso no tiene actividades con finalización';
}

const porCorregirDe = (k: MiCampusCurso) => k.tareas.reduce((s, t) => s + t.sinCorregir.length, 0);
/** Sus mensajes de Moodle sin responder (también los de antes de conectar el campus). */
const mensajesDe = (k: MiCampusCurso) => k.sinResponder ?? [];
const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

const accion = 'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md px-3 text-secundario font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1';

/** Una fila de «Por hacer»: qué es, de quién y el botón que lo resuelve. */
function PorHacer({ tono, icono, titulo, detalle, children }: {
  tono: 'corregir' | 'duda'; icono: React.ReactNode; titulo: string; detalle: string; children: React.ReactNode;
}) {
  return (
    <li className="flex items-center gap-3 py-2.5">
      <span aria-hidden className={cn('grid h-8 w-8 shrink-0 place-items-center rounded-md',
        tono === 'corregir' ? 'bg-warning-soft dark:bg-warning/15 text-warning-soft-foreground' : 'bg-info-soft dark:bg-info/15 text-info-soft-foreground')}>
        {icono}
      </span>
      <div className="min-w-0 flex-1">
        <p className="line-clamp-2 text-normal font-medium text-foreground sm:truncate">{titulo}</p>
        <p className="truncate text-secundario text-muted-foreground">{detalle}</p>
      </div>
      {children}
    </li>
  );
}

/** Un mensaje de Moodle sin responder: se contesta en la mensajería del campus. */
function MensajeSinResponder({ mensaje }: { mensaje: MiCampusMensaje }) {
  return (
    <PorHacer tono="duda" icono={<ChatCircleText size={15} weight="bold" />}
      titulo={mensaje.alumno || 'Alumno'} detalle={`Mensaje en Moodle sin responder desde el ${fechaLarga(mensaje.desde)}`}>
      <a href={mensaje.responderUrl} target="_blank" rel="noopener noreferrer"
        className={cn(accion, 'border border-border bg-card text-foreground hover:bg-muted')}>
        Responder en Moodle <ArrowSquareOut size={12} aria-hidden />
      </a>
    </PorHacer>
  );
}

/** El avance medio del curso: la media de los % que da Moodle. Sin ninguno, null («—»: no se sabe, que no es 0 %). */
function avanceMedio(curso: MiCampusCurso) {
  const con = curso.alumnos.map((a) => a.progreso).filter((p): p is number => typeof p === 'number');
  return con.length ? Math.round(con.reduce((s, p) => s + p, 0) / con.length) : null;
}

/**
 * Un curso, como fila de la tabla «Mis cursos» (rediseño #1441): curso, campus, alumnos,
 * avance medio, lo que tiene por hacer y quién lleva días sin entrar. Al pulsar el nombre
 * se abre debajo, a todo el ancho, lo de siempre: lo pendiente, sus tareas y sus alumnos.
 */
function Curso({ projectId, campus, campusUrl, curso, abierto, alternar, mensajeria }: {
  projectId: number; campus: string; campusUrl?: string | null; curso: MiCampusCurso; abierto: boolean; alternar: () => void;
  /** Con la cuenta de administración del sitio (excepción): su mensajería de Moodle; responde y corrige allí. */
  mensajeria?: string | null;
}) {
  const nombre = curso.nombre || `Curso ${curso.id}`;
  // El campus lleva a su Moodle: con varios campus, «Ir a Moodle» de arriba no sabría a cuál.
  const celdaCampus = (
    <Td className="text-muted-foreground">
      {campusUrl ? (
        <a href={campusUrl} target="_blank" rel="noopener noreferrer" title="Abrir el campus"
          className="inline-flex items-center gap-1 hover:text-foreground hover:underline">
          {campus} <ArrowSquareOut size={11} aria-hidden />
        </a>
      ) : campus}
    </Td>
  );
  // Con muchos cursos (más de 40 en el campus), la lista llega sin leer cada curso: se abre en su ficha.
  if (curso.sinDetalle) {
    return (
      <tbody data-testid="curso-campus">
        <Fila>
          <Td className="max-w-[28rem] font-medium">
            <Link to={`/mis-cursos/campus/curso/${projectId}/${curso.id}`}
              className="inline-flex max-w-full items-center gap-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <span className="truncate">{nombre}</span>
              <CaretRight size={12} weight="bold" aria-hidden className="shrink-0 text-tenue" />
            </Link>
          </Td>
          {celdaCampus}
          <Td colSpan={4} className="text-tenue">Ábrelo para ver sus temas y todas sus actividades</Td>
        </Fila>
      </tbody>
    );
  }
  const corregir = (tareaId: number) => `/mis-cursos/campus/tarea/${projectId}/${curso.id}/${tareaId}`;
  const enMoodle = mensajeria !== undefined;
  const conEntregas = curso.tareas.filter((t) => t.sinCorregir.length > 0);
  const porCorregir = porCorregirDe(curso);
  const dudas = curso.dudas.length;
  const mensajes = mensajesDe(curso);
  const alDia = porCorregir === 0 && dudas === 0 && mensajes.length === 0;
  const panel = `curso-${curso.id}`;
  const media = avanceMedio(curso);
  const sinEntrarN = curso.alumnos.filter((a) => sinEntrar(a.ultimoAcceso)).length;
  return (
    <tbody data-testid="curso-campus">
      <Fila className={cn(abierto && 'bg-muted/30')}>
        <Td className="max-w-[28rem] font-medium">
          <button type="button" onClick={alternar} data-recorrido="mi-campus-curso" aria-expanded={abierto} aria-controls={panel}
            className="inline-flex max-w-full items-center gap-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <CaretRight size={12} weight="bold" aria-hidden className={cn('shrink-0 text-tenue transition-transform duration-200', abierto && 'rotate-90')} />
            <span className="truncate">{nombre}</span>
          </button>
        </Td>
        {celdaCampus}
        <Td numero>{curso.alumnos.length}</Td>
        <Td numero title={media === null ? sinProgreso(curso) : undefined}>{media === null ? '—' : `${media} %`}</Td>
        <Td>
          <div className="flex items-center gap-1.5">
            {porCorregir > 0 && <Badge variant="aviso">{plural(porCorregir, 'entrega por corregir', 'entregas por corregir')}</Badge>}
            {dudas > 0 && <Badge>{plural(dudas, 'duda', 'dudas')}</Badge>}
            {mensajes.length > 0 && <Badge>{plural(mensajes.length, 'mensaje sin responder', 'mensajes sin responder')}</Badge>}
            {alDia && <span className="inline-flex items-center gap-1 text-muted-foreground"><CheckCircle size={12} weight="fill" className="text-success" aria-hidden /> Al día</span>}
          </div>
        </Td>
        <Td title={sinEntrarN > 0 ? `Llevan ${DIAS_SIN_ENTRAR} días o más sin entrar al curso, o no han entrado nunca` : undefined}>
          {sinEntrarN > 0
            ? <Badge variant="aviso">{plural(sinEntrarN, 'alumno', 'alumnos')}</Badge>
            : <span className="text-tenue">—</span>}
        </Td>
      </Fila>

      {abierto && (
        <tr>
        <td colSpan={6} className="whitespace-normal border-b border-border/60 bg-muted/20 px-4 pb-3 pt-1 lg:pl-11 lg:pr-6">
        <div id={panel}>
          {curso.error && (
            <p role="alert" className="mt-2 flex items-start gap-2 rounded-md bg-warning-soft dark:bg-transparent dark:ring-1 dark:ring-inset dark:ring-warning/35 px-3 py-2 text-secundario text-warning-soft-foreground">
              <Warning size={14} weight="fill" className="mt-0.5 shrink-0" aria-hidden /> {curso.error}
            </p>
          )}

          {!alDia && (
            <ul className="divide-y divide-border" aria-label="Por hacer">
              {conEntregas.map((t) => (
                <PorHacer key={`t-${t.id}`} tono="corregir" icono={<ClipboardText size={15} weight="bold" />}
                  titulo={t.nombre || 'Tarea'}
                  detalle={`${t.sinCorregir.map((e) => e.alumno || 'Alumno').join(', ')} · entregada ${fechaCorta(t.sinCorregir[0]?.entregadaAt ?? null)}${t.entrega ? ` · fecha límite ${fechaCorta(t.entrega)}` : ''}`}>
                  {enMoodle ? (
                    <a href={t.corregirUrl} target="_blank" rel="noopener noreferrer" title={SOLO_DESDE_MOODLE}
                      className={cn(accion, 'border border-border bg-card text-foreground hover:bg-muted')}>
                      Corregir en Moodle <ArrowSquareOut size={12} aria-hidden />
                    </a>
                  ) : (
                    <Link to={corregir(t.id)} className={cn(accion, 'border border-border bg-card text-foreground hover:bg-muted')}>
                      Corregir{t.sinCorregir.length > 1 ? ` (${t.sinCorregir.length})` : ''}
                    </Link>
                  )}
                </PorHacer>
              ))}
              {curso.dudas.map((d) => (
                <PorHacer key={`d-${d.consultaId}`} tono="duda" icono={<ChatCircleText size={15} weight="bold" />}
                  titulo={d.alumno || 'Alumno'} detalle={`Espera respuesta desde el ${fechaCorta(d.desde)}`}>
                  {enMoodle ? (
                    <a href={mensajeria || '#'} target="_blank" rel="noopener noreferrer" title={SOLO_DESDE_MOODLE}
                      className={cn(accion, 'border border-border bg-card text-foreground hover:bg-muted')}>
                      Responder en Moodle <ArrowSquareOut size={12} aria-hidden />
                    </a>
                  ) : (
                    <Link to={`/consultas/${d.consultaId}`} className={cn(accion, 'border border-border bg-card text-foreground hover:bg-muted')}>Responder</Link>
                  )}
                </PorHacer>
              ))}
              {mensajes.map((m) => <MensajeSinResponder key={`m-${m.conversacionId}`} mensaje={m} />)}
            </ul>
          )}

          <Link to={`/mis-cursos/campus/curso/${projectId}/${curso.id}`}
            className="-mx-2 mt-2 flex items-center gap-3 rounded-md px-2 py-2.5 text-secundario font-medium text-primary hover:bg-muted/60">
            <ListBullets size={15} className="shrink-0" aria-hidden />
            <span className="flex-1">Ver el curso completo <span className="font-normal text-muted-foreground">· temas y todas las actividades</span></span>
            <CaretRight size={12} className="shrink-0" aria-hidden />
          </Link>

          {curso.tareas.length > 0 && (
            <div className="mt-2">
              <h3 className="py-1.5 text-tabla text-muted-foreground">Tareas del curso</h3>
              <ul className="divide-y divide-border">
                {curso.tareas.map((t) => (
                  <li key={t.id}>
                    <Link to={corregir(t.id)} className="-mx-2 flex items-center gap-3 rounded-md px-2 py-2 hover:bg-muted/60">
                      <ClipboardText size={15} className="shrink-0 text-muted-foreground" aria-hidden />
                      <span className="min-w-0 flex-1 truncate text-secundario font-medium text-foreground">{t.nombre}</span>
                      {t.sinCorregir.length > 0
                        ? <span className="shrink-0 text-secundario font-medium text-warning">{plural(t.sinCorregir.length, 'por corregir', 'por corregir')}</span>
                        : <span className="shrink-0 text-secundario text-muted-foreground">{t.entrega ? `Fecha límite ${fechaCorta(t.entrega)}` : 'Al día'}</span>}
                      <CaretRight size={12} className="shrink-0 text-muted-foreground" aria-hidden />
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <details className="group/alumnos mt-1">
            <summary className="-mx-2 flex cursor-pointer list-none items-center gap-2 rounded-md px-2 py-2 text-secundario font-medium text-muted-foreground hover:bg-muted/60 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
              <CaretRight size={11} weight="bold" aria-hidden className="transition-transform group-open/alumnos:rotate-90" />
              Alumnos matriculados <span className="tabular-nums">({curso.alumnos.length})</span>
              <a href={curso.url} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}
                className="ml-auto inline-flex items-center gap-1 text-primary hover:underline">
                Abrir el curso <ArrowSquareOut size={11} aria-hidden />
              </a>
            </summary>
            {curso.alumnos.length > 0 && (curso.avisoProgreso || curso.seguimiento === false) && (
              <p className="pb-1 text-secundario text-muted-foreground">
                {curso.avisoProgreso || 'Este curso no tiene activado el seguimiento de finalización en Moodle: el % hecho sale como «—».'}
              </p>
            )}
            {curso.alumnos.length === 0 ? (
              <p className="pb-2 text-secundario text-muted-foreground">Sin alumnos activos en este curso.</p>
            ) : (
              <table className="w-full">
                <thead className="sr-only sm:not-sr-only">
                  <tr className="border-b border-border text-left">
                    <th scope="col" className="py-1.5 text-tabla text-muted-foreground">Alumno</th>
                    <th scope="col" className="hidden py-1.5 text-tabla text-muted-foreground sm:table-cell">Último acceso</th>
                    <th scope="col" className="hidden py-1.5 text-tabla text-muted-foreground sm:table-cell">Hecho</th>
                    <th scope="col" className="py-1.5"><span className="sr-only">Escribir</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {[...curso.alumnos].sort((x, y) => Number(sinEntrar(y.ultimoAcceso)) - Number(sinEntrar(x.ultimoAcceso))).map((a) => (
                    <tr key={a.id} data-testid="alumno-campus">
                      <td className="py-2 pr-3">
                        <span className="flex items-center gap-2.5">
                          <Iniciales nombre={a.nombre} tamano="xs" />
                          <span className="min-w-0">
                            <span className="block truncate text-secundario font-medium text-foreground">{a.nombre || 'Sin nombre'}</span>
                            <span className="block truncate text-secundario text-muted-foreground sm:hidden">
                              {ultimoAcceso(a.ultimoAcceso)} · {a.progreso === null || a.progreso === undefined ? <span title={sinProgreso(curso)}>— hecho</span> : <span className="tabular-nums">{a.progreso}% hecho</span>}
                            </span>
                          </span>
                        </span>
                      </td>
                      <td className={cn('hidden py-2 pr-3 text-secundario tabular-nums sm:table-cell', sinEntrar(a.ultimoAcceso) ? 'font-medium text-warning' : 'text-muted-foreground')}>
                        {ultimoAcceso(a.ultimoAcceso)}
                      </td>
                      <td className="hidden py-2 pr-3 text-secundario sm:table-cell" data-testid="progreso-alumno">
                        <Progreso valor={a.progreso} motivo={sinProgreso(curso)} />
                      </td>
                      <td className="py-2 text-right">
                        <a href={a.mensajeUrl} target="_blank" rel="noopener noreferrer" aria-label={`Escribir a ${a.nombre || 'este alumno'} en Moodle`}
                          className="inline-flex h-8 items-center rounded-md px-2 text-secundario font-medium text-primary hover:bg-muted">
                          Escribir
                        </a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </details>
        </div>
        </td>
        </tr>
      )}
    </tbody>
  );
}

function PorDesarrollar({ lista }: { lista: MiCampusPendiente[] }) {
  return (
    <section aria-labelledby="mi-campus-pendientes" data-recorrido="mi-campus-por-desarrollar">
      <div className="flex items-baseline gap-2 px-4 pb-1.5 pt-5 lg:px-6">
        <h2 id="mi-campus-pendientes" className="text-sm font-semibold text-foreground">Por desarrollar en Moodle</h2>
        <span className="font-medium tabular-nums text-tenue">{lista.length}</span>
      </div>
      {lista.length === 0 ? (
        <p className="border-b border-border/60 px-4 pb-3 text-[13px] text-muted-foreground lg:px-6">No tienes cursos pendientes de desarrollar.</p>
      ) : (
        <ul className="divide-y divide-border/60 border-b border-border/60">
          {lista.map((p) => {
            const pl = plazo(p.fechaComprometida);
            const hechos = [p.avance.foto, p.avance.video].filter(Boolean).length;
            return (
              <li key={p.id} className="max-w-3xl space-y-2.5 px-4 py-3 lg:px-6" data-testid="pendiente-campus">
                <div>
                  <p className="text-normal font-medium leading-snug text-foreground">{p.nombre}</p>
                  <p className="mt-0.5 text-secundario text-muted-foreground">
                    {p.campus} · {ESTADO_PENDIENTE[p.estado] || p.estado}
                    {pl && <> · <span className={pl.vencido ? 'font-medium text-destructive' : ''}>{pl.texto}</span></>}
                  </p>
                </div>
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-secundario">
                    <span className="text-muted-foreground">Módulos</span>
                    <span className="font-medium tabular-nums text-foreground">{p.avance.modulos}%</span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={p.avance.modulos} aria-valuemin={0} aria-valuemax={100} aria-label="Avance de los módulos">
                    <div className="h-full rounded-full bg-primary transition-[width] duration-300" style={{ width: `${Math.min(100, p.avance.modulos)}%` }} />
                  </div>
                  <ul className="flex gap-4 pt-0.5 text-secundario" aria-label={`Material: ${hechos} de 2 listos`}>
                    <Hito hecho={p.avance.foto} texto="Foto" />
                    <Hito hecho={p.avance.video} texto="Vídeo" />
                  </ul>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function Hito({ hecho, texto }: { hecho: boolean; texto: string }) {
  return (
    <li className={cn('inline-flex items-center gap-1.5', hecho ? 'text-foreground' : 'text-muted-foreground')}>
      {hecho
        ? <CheckCircle size={14} weight="fill" className="text-success" aria-hidden />
        : <span aria-hidden className="h-3.5 w-3.5 rounded-full border-[1.5px] border-dashed border-muted-foreground/60" />}
      {texto}<span className="sr-only">{hecho ? ': listo' : ': falta'}</span>
    </li>
  );
}

/** «a», «a y b», «a, b y c». */
function enFrase(partes: React.ReactNode[]) {
  return partes.map((p, i) => (
    <span key={i}>{i > 0 && (i === partes.length - 1 ? ' y ' : ', ')}{p}</span>
  ));
}

/**
 * La línea de arriba (Carlos, 05/11): «X cursos por desarrollar · Y dudas sin responder ·
 * Z tareas por corregir». Sin campus conectado no se dice «al día» (no se sabe), pero los
 * cursos por desarrollar sí se saben: salen del CRM, no de Moodle.
 */
function Resumen({ porCorregir, dudas, porDesarrollar, conCampus }: { porCorregir: number; dudas: number; porDesarrollar: number; conCampus: boolean }) {
  const desarrollar = porDesarrollar > 0 && (
    <strong key="p" className="font-semibold text-primary">{plural(porDesarrollar, 'curso por desarrollar', 'cursos por desarrollar')}</strong>
  );
  if (!conCampus || (porCorregir === 0 && dudas === 0)) {
    if (!conCampus && !desarrollar) return null;
    return (
      <p className="flex flex-wrap items-center gap-x-2 text-[13px] text-foreground" data-testid="resumen-mi-campus" data-recorrido="mi-campus-resumen">
        {conCampus && (
          <>
            <CheckCircle size={14} weight="fill" className="text-success" aria-hidden />
            <span>Estás al día: nada por corregir ni dudas sin contestar.</span>
          </>
        )}
        {desarrollar && <span>{conCampus ? (porDesarrollar === 1 ? 'Te queda' : 'Te quedan') : 'Tienes'} {desarrollar}.</span>}
      </p>
    );
  }
  const partes = [
    porCorregir > 0 && <strong key="c" className="font-semibold text-warning">{plural(porCorregir, 'entrega por corregir', 'entregas por corregir')}</strong>,
    dudas > 0 && <strong key="d" className="font-semibold text-info-soft-foreground">{plural(dudas, 'duda sin contestar', 'dudas sin contestar')}</strong>,
    desarrollar,
  ].filter(Boolean) as React.ReactNode[];
  return (
    <p className="text-[13px] text-foreground" data-testid="resumen-mi-campus" data-recorrido="mi-campus-resumen">
      Hoy tienes {enFrase(partes)}.
    </p>
  );
}

/**
 * La pestaña de administración (Diego, 25/11, gemela de CRM), con `tutores.campus_administracion`:
 * todo el campus. Con ella, la de la tutora se llama «Mis cursos en Moodle». Sin el permiso no
 * hay pestañas: la tutora y la redactora ven lo de siempre.
 */
type Vista = 'campus' | 'cursos' | 'administracion' | 'supervision';
/** Las dos pestañas de la tutora (#1392, como en el 360; Diego, 11/11: «Mis cursos», complemento dentro de Mi campus). */
const PESTANAS: Array<{ id: Vista; label: string; icono: React.ReactNode }> = [
  { id: 'campus', label: 'Por hacer en Moodle', icono: <ClipboardText size={15} aria-hidden /> },
  { id: 'cursos', label: 'Mis cursos y comisiones', icono: <Coins size={15} aria-hidden /> },
];
const PESTANA_ADMINISTRACION = { id: 'administracion' as Vista, label: 'Todo el campus (administración)', icono: <GraduationCap size={15} aria-hidden /> };
const PESTANA_SUPERVISION = { id: 'supervision' as Vista, label: 'Supervisión de tutores', icono: <Eye size={15} aria-hidden /> };

export default function MiCampusPage() {
  // La redactora no tiene comisiones: sin esa pestaña (Diego, 24/11/2026).
  const { user } = useAuth() as { user: { role?: string; roles_extra?: string[] } | null };
  const soloRedactora = soloEsTutorRedactor(user);
  const [params, setParams] = useSearchParams();
  const { can } = usePermission();
  const puedeAdministracion = can('tutores.campus_administracion');
  const puedeMios = can('tutores.mis_cursos');
  const puedeSupervisar = can('tutores.supervisar');
  // Administración con su propia cuenta enlazada (da clase): también ve «sus cursos».
  const [cuentaEnlazada, setCuentaEnlazada] = useState(false);
  const [leidoAdministracion, setLeidoAdministracion] = useState<string | null>(null);
  // Sin el permiso de administración, las dos pestañas de la tutora (la redactora, solo la
  // primera: sin pestañas). Con él, la suya se llama «Mis cursos en Moodle», para que se vea
  // cuál es cuál. Con «Supervisar tutores», su pestaña al final; quien solo supervisa, solo
  // esa: la misma regla con la que el menú le dice «Supervisar tutores» (CRM-ISEIE#885).
  const soloSupervisa = soloSupervisaTutores(can);
  const pestanas: Array<{ id: Vista; label: string; icono: React.ReactNode }> = [
    ...(soloSupervisa ? [] : !puedeAdministracion
      ? [...(soloRedactora ? PESTANAS.filter((t) => t.id !== 'cursos') : PESTANAS)]
      : [
        ...(puedeMios || cuentaEnlazada ? [{ ...PESTANAS[0], label: 'Mis cursos en Moodle' }] : []),
        PESTANA_ADMINISTRACION,
        ...(puedeMios && !soloRedactora ? [PESTANAS[1]] : []),
      ]),
    ...(puedeSupervisar ? [PESTANA_SUPERVISION] : []),
  ];
  const porDefecto: Vista = soloSupervisa ? 'supervision' : puedeAdministracion && !puedeMios ? 'administracion' : 'campus';
  const pedida = params.get('vista') as Vista | null;
  const vista: Vista = pedida && pestanas.some((t) => t.id === pedida) ? pedida : porDefecto;
  const irA = (v: Vista) => setParams(v === porDefecto ? {} : { vista: v }, { replace: true });
  const [datos, setDatos] = useState<MiCampus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);
  // Los cursos con algo que hacer empiezan abiertos, como antes (Diego, 24/11: «todo abierto
  // como antes, no minimizado»), aunque lo pendiente también esté arriba, todo junto.
  const [abiertos, setAbiertos] = useState<Set<string>>(new Set());
  // Con muchos cursos en un campus (llegan sin detalle), el buscador de la lista.
  const [buscaCurso, setBuscaCurso] = useState('');
  // Los campus que ve: [] = todos. Se recuerda en este navegador.
  const [elegidos, setElegidos] = useState<number[]>(leerCampusElegidos);
  const elegidosRef = useRef(elegidos);
  elegidosRef.current = elegidos;
  // Sus consultas abiertas, las de Consultas (no la copia de Moodle): se contestan aquí.
  const [consultas, setConsultas] = useState<ConsultaFila[] | null>(null);
  const [plazoHoras, setPlazoHoras] = useState(24);
  const [errorConsultas, setErrorConsultas] = useState<string | null>(null);

  const cargarConsultas = useCallback(async () => {
    try {
      const r = await consultasApi.mias({ estado: 'pendientes' });
      if (!Array.isArray(r?.data?.consultas)) throw new Error('Respuesta sin consultas');
      setConsultas(r.data.consultas.filter((c) => c.estado === 'abierta'));
      if (r?.data?.plazoHoras) setPlazoHoras(r.data.plazoHoras);
      setErrorConsultas(null);
    } catch {
      setErrorConsultas('No se han podido leer tus consultas.');
    }
  }, []);

  const cargar = useCallback(async (refrescar = false) => {
    setCargando(true);
    try {
      const r = await tutoresApi.miCampus(refrescar, elegidosRef.current);
      if (r.success && r.data) {
        setDatos(r.data); setError(null);
        // De entrada, abiertos los cursos con algo que hacer.
        if (!refrescar) {
          setAbiertos(new Set(r.data.campus.flatMap((c) => c.cursos
            .filter((k) => porCorregirDe(k) || k.dudas.length || mensajesDe(k).length).map((k) => `${c.projectId}-${k.id}`))));
        }
        // Lo guardado ya no es suyo (otro campus, otra persona en este navegador): todos.
        if (elegidosRef.current.length && r.data.elegidos === null) {
          setElegidos([]); guardarCampusElegidos([]);
        }
      }
    } catch (e) {
      const err = e as { data?: { error?: string }; message?: string };
      setError(err?.data?.error || err?.message || 'No se ha podido leer el campus.');
      if (refrescar) toast({ title: 'No se ha podido actualizar', variant: 'destructive' });
    } finally { setCargando(false); }
  }, []);
  // Se vuelve a leer al cambiar de campus.
  const claveCampus = elegidos.join(',');
  useEffect(() => { if (vista === 'campus') cargar(); }, [cargar, claveCampus, vista]);
  useEffect(() => { if (vista === 'campus') cargarConsultas(); }, [cargarConsultas, vista]);

  const elegirCampus = (ids: number[]) => { setElegidos(ids); guardarCampusElegidos(ids); };
  const actualizar = () => { cargar(true); cargarConsultas(); };

  // Lo que se ve: los campus elegidos (el servidor dice cuáles ha leído).
  const porResponder = useMemo(() => {
    if (consultas === null) return null;
    const filtro = datos?.elegidos?.length ? new Set(datos.elegidos) : null;
    return consultas.filter((c) => !filtro || filtro.has(Number(c.project_id)));
  }, [consultas, datos]);
  const porCorregir = useMemo(() => entregasPorCorregir(datos), [datos]);
  // Los campus con la cuenta de administración del sitio (excepción): responde y corrige en Moodle.
  const soloMoodle = useMemo(() => campusSoloDesdeMoodle(datos), [datos]);
  const respondida = (id: number) => {
    setConsultas((l) => (l || []).filter((c) => c.id !== id));
    // Y fuera también de su curso, sin esperar a la copia de Moodle.
    setDatos((d) => (d ? {
      ...d,
      campus: d.campus.map((c) => ({
        ...c,
        dudasSinCurso: c.dudasSinCurso.filter((x) => x.consultaId !== id),
        cursos: c.cursos.map((k) => ({ ...k, dudas: k.dudas.filter((x) => x.consultaId !== id) })),
      })),
    } : d));
  };

  const totales = useMemo(() => {
    const cursos = datos?.campus.flatMap((c) => c.cursos) || [];
    return {
      porCorregir: cursos.reduce((s, k) => s + porCorregirDe(k), 0),
      // Las dudas, las de Consultas en cuanto se han leído (las mismas que la lista de abajo).
      dudas: (porResponder !== null ? porResponder.length
        : cursos.reduce((s, k) => s + k.dudas.length, 0) + (datos?.campus.reduce((s, c) => s + c.dudasSinCurso.length, 0) || 0))
        // Y sus mensajes de Moodle sin responder, también los de antes de conectar el campus.
        + cursos.reduce((s, k) => s + mensajesDe(k).length, 0)
        + (datos?.campus.reduce((s, c) => s + (c.sinResponderSinCurso?.length ?? 0), 0) || 0),
    };
  }, [datos, porResponder]);
  const todosLosCampus = datos?.todosLosCampus || datos?.campus.map((c) => ({ projectId: c.projectId, campus: c.campus })) || [];

  const alternar = (clave: string) => setAbiertos((s) => {
    const n = new Set(s);
    if (n.has(clave)) n.delete(clave); else n.add(clave);
    return n;
  });

  const leido = datos ? new Date(datos.leidoAt).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }) : null;
  const leidoAdmin = leidoAdministracion ? new Date(leidoAdministracion).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }) : null;
  // Cada vista dice cuál es: la de administración (todo el campus) o la suya (sus cursos).
  const subtitulo = vista === 'supervision' ? 'Supervisión: lo que hacen los tutores de tus campus, solo lectura'
    : vista === 'cursos' ? 'Tus cursos y lo que te corresponde'
    : vista === 'administracion'
    ? `Administración: todo el campus en Moodle${leidoAdmin ? ` · leído a las ${leidoAdmin}` : ''}`
    : (leido ? `Tus cursos en Moodle · leído a las ${leido}` : 'Tus cursos en Moodle');

  // Las cifras de arriba (rediseño #1441), de lo leído: los mismos totales que el resumen.
  const cursosLeidos = datos?.campus.flatMap((c) => c.cursos) || [];
  const alumnosEnCursos = cursosLeidos.reduce((s, k) => s + k.alumnos.length, 0);
  const alumnosSinEntrar = cursosLeidos.reduce((s, k) => s + k.alumnos.filter((a) => sinEntrar(a.ultimoAcceso)).length, 0);
  const masAntigua = (porResponder || []).map((c) => c.espera_desde || c.entrada_at).filter(Boolean)
    .sort((a, b) => new Date(a as string).getTime() - new Date(b as string).getTime())[0] || null;
  // «Ir a Moodle» arriba, cuando no hay duda de a cuál: un solo campus con dirección.
  const conDireccion = (datos?.campus || []).filter((c) => c.url);
  const unSoloMoodle = conDireccion.length === 1 ? conDireccion[0].url : null;
  // Los avisos de cada campus, como franjas encima de la tabla.
  const banda = 'flex items-start gap-2 border-b border-border px-4 py-2 text-[13px] lg:px-6';

  return (
    // De borde a borde (rediseño #1441): se deshace el relleno del contenido; las demás
    // pestañas, que no son listas, lo recuperan dentro. El margen de scroll de lo que
    // señala el recorrido: que la barra fija no lo tape.
    <div className="-mx-4 -mt-4 lg:-mx-6 lg:-mt-6 [&_[data-recorrido]]:scroll-mt-40 max-sm:[&_[data-recorrido]]:scroll-mt-64">
      <PageHeader
        title={<span className="inline-flex flex-wrap items-center gap-2">Mi campus <EtiquetaEnPruebas /></span>}
        subtitle={subtitulo}
        actions={(
          <>
          {/* El recorrido (#611): solo con el botón (#681). En la pestaña de
              supervisión, el suyo (#885): el de «Mi campus» no la explica. */}
          {vista === 'supervision'
            ? <VerRecorrido id="supervision-tutores" compacto />
            : vista !== 'campus' && <VerRecorrido id="mi-campus" compacto />}
          {/* En su pestaña, «Actualizar» y el recorrido van en el «⋮»: arriba, solo «Ir a Moodle». */}
          {vista === 'campus' && (
            <MenuAcciones etiqueta="Más acciones de Mi campus">
              <OpcionMenu icono={<ArrowsClockwise size={16} className={cn(cargando && 'animate-spin')} aria-hidden />}
                onClick={actualizar} disabled={cargando} title="Vuelve a leer tus cursos en Moodle">
                {cargando ? 'Leyendo…' : 'Actualizar'}
              </OpcionMenu>
              <VerRecorrido id="mi-campus" listo={!cargando} comoOpcion />
            </MenuAcciones>
          )}
          {vista === 'campus' && unSoloMoodle && (
            <Button variant="outline" asChild>
              <a href={unSoloMoodle} target="_blank" rel="noopener noreferrer"><CaretRight size={14} aria-hidden /> Ir a Moodle</a>
            </Button>
          )}
          </>
        )}
      />

      {/* Las pestañas, subrayadas y de borde a borde (rediseño #1441). En el móvil la
          barra se desliza a lo ancho (QA de la gemela en ISEIE, CRM#1392). */}
      {pestanas.length > 1 && (
        <div data-recorrido="mi-campus-pestanas">
          <Pestanas<Vista> etiqueta="Mi campus" activa={vista} onCambiar={irA} className="px-4 lg:px-6"
            pestanas={pestanas.map((t) => ({ clave: t.id, texto: t.label }))} />
        </div>
      )}

      {vista !== 'campus' ? (
        <div className="space-y-5 px-4 pb-4 pt-4 lg:px-6 lg:pb-6 lg:pt-5">
          {vista === 'supervision' ? <SupervisionTutores /> : vista === 'cursos' ? <MisCursosPage incrustada /> : (
            <CampusAdministracion alLeer={({ leidoAt, tengoCuentaEnlazada }) => { setLeidoAdministracion(leidoAt); setCuentaEnlazada(tengoCuentaEnlazada); }} />
          )}
        </div>
      ) : (<>

      {error && !datos && (
        <div role="alert" className="border-b border-border bg-destructive-soft px-4 py-4 dark:bg-destructive/15 lg:px-6">
          <p className="text-normal font-semibold text-foreground">No se ha podido leer tu campus</p>
          <p className="mt-1 text-secundario text-muted-foreground">{error}</p>
          <Button size="sm" className="mt-3" onClick={() => cargar(true)}>Volver a intentarlo</Button>
        </div>
      )}

      {!datos && cargando && (
        <div className="space-y-3 px-4 py-4 lg:px-6" aria-busy="true" aria-label="Leyendo tu campus">
          <div className="h-16 animate-pulse rounded bg-muted" />
          <div className="h-6 w-2/3 animate-pulse rounded bg-muted" />
          <div className="h-56 animate-pulse rounded-lg bg-muted" />
        </div>
      )}

      {datos && (
        <>
          <FranjaCifras etiqueta="Tu campus en cifras">
            <CifraFranja titulo="Mis cursos" cifra={cursosLeidos.length}
              detalle={datos.campus.length > 1 ? `en ${datos.campus.length} campus` : 'como profesor'} />
            <CifraFranja titulo="Alumnos" cifra={alumnosEnCursos}
              detalle={`${alumnosSinEntrar} sin entrar +${DIAS_SIN_ENTRAR} días`}
              ayuda="Los matriculados en tus cursos (si uno está en dos, cuenta dos veces)." />
            <CifraFranja titulo="Consultas sin responder" cifra={totales.dudas}
              detalle={masAntigua ? `la más antigua, ${haceCuanto(masAntigua)}` : 'ninguna esperando'} />
            <CifraFranja titulo="Por corregir" cifra={totales.porCorregir} detalle="entregas" />
          </FranjaCifras>

          {/* El campus que se ve y la frase de lo que toca hoy. */}
          {(todosLosCampus.length > 1 || datos.campus.length > 0 || datos.pendientes.length > 0) && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border px-4 py-2.5 text-[13px] lg:px-6">
              {/* Uno o varios campus (Diego, 24/11): solo con más de uno. */}
              {todosLosCampus.length > 1 && (
                <SelectorCampus todos={todosLosCampus} elegidos={elegidos} cambiar={elegirCampus} cargando={cargando} />
              )}
              {/* Sin ningún campus conectado no se dice «estás al día»: no se sabe. */}
              <Resumen porCorregir={totales.porCorregir} dudas={totales.dudas} porDesarrollar={datos.pendientes.length} conCampus={datos.campus.length > 0} />
            </div>
          )}

          {(datos.sinConectar?.length ?? 0) > 0 && (
            <section aria-labelledby="sin-conectar" data-recorrido="mi-campus-sin-conectar" className="border-b border-border bg-warning-soft px-4 py-3 dark:bg-transparent lg:px-6">
              <h2 id="sin-conectar" className="flex items-center gap-2 text-[13px] font-semibold text-warning-soft-foreground">
                <Warning size={15} weight="bold" aria-hidden /> Campus en los que tu cuenta de Moodle no está conectada
              </h2>
              <ul className="mt-1.5 space-y-1">
                {datos.sinConectar!.map((s) => (
                  <li key={s.projectId} className="text-[13px] text-foreground">
                    <strong className="font-semibold">{s.campus}:</strong> {s.motivo}
                  </li>
                ))}
              </ul>
              <p className="mt-1.5 text-[13px] text-muted-foreground">
                Pide a coordinación que lo revise desde tu ficha de tutora (Tutores › tu nombre › Campus). Hasta entonces no verás ese campus aquí ni te llegarán sus consultas.
              </p>
            </section>
          )}

          {datos.campus.length === 0 && !(datos.sinConectar?.length) && (
            <div className="px-6 py-12 text-center">
              <GraduationCap size={24} className="mx-auto text-muted-foreground" aria-hidden />
              <p className="mt-2 text-normal font-semibold text-foreground">Todavía no estás en ningún campus</p>
              <p className="mx-auto mt-1 max-w-sm text-secundario text-muted-foreground">
                Cuando administración te dé de alta en el Moodle de un campus, aquí verás tus cursos, lo que tienes por corregir y tus alumnos.
              </p>
            </div>
          )}

          {/* Lo que hay que hacer, todo junto: primero las consultas, después «Mis cursos»
              y, debajo, cada entrega por corregir sin ir curso a curso. */}
          {(datos.campus.length > 0 || (porResponder?.length ?? 0) > 0) && (
            <section aria-label="Por responder" data-testid="bandeja-mi-campus">
              <PorResponder consultas={porResponder} plazoHoras={plazoHoras} error={errorConsultas} respondida={respondida} soloMoodle={soloMoodle} />
            </section>
          )}

          {datos.campus.length > 0 && (
            <section aria-labelledby="mi-campus-cursos">
              <h2 id="mi-campus-cursos" className="px-4 pb-1.5 pt-5 text-sm font-semibold text-foreground lg:px-6">Mis cursos</h2>

              {/* Lo que dice cada campus (error, cuenta, avisos), en una franja encima de la tabla. */}
              {datos.campus.map((c) => (
                <div key={`avisos-${c.projectId}`}>
                  {c.error && (
                    <p role="alert" className={cn(banda, 'bg-warning-soft text-warning-soft-foreground dark:bg-transparent')}>
                      <Warning size={14} weight="fill" className="mt-0.5 shrink-0" aria-hidden /> <span><strong className="font-semibold">{c.campus}:</strong> {c.error}</span>
                    </p>
                  )}
                  {c.soloDesdeMoodle && (
                    <p role="status" data-testid={`solo-desde-moodle-${c.projectId}`} className={cn(banda, 'bg-info-soft text-info-soft-foreground dark:bg-transparent')}>
                      <Warning size={14} weight="fill" className="mt-0.5 shrink-0" aria-hidden />
                      <span>
                        <strong className="font-semibold">{c.campus}:</strong> {SOLO_DESDE_MOODLE} Aquí ves tus cursos, tareas, entregas y dudas; para contestar o poner la nota, ábrelo en Moodle.
                        {c.url && (<> {' '}<a href={c.url} target="_blank" rel="noopener noreferrer" className="font-medium underline">Ir a Moodle</a></>)}
                      </span>
                    </p>
                  )}
                  {(c.aviso || c.avisoMensajes) && (
                    <p role="status" className={cn(banda, 'bg-warning-soft text-warning-soft-foreground dark:bg-transparent')}>
                      <Warning size={14} weight="fill" className="mt-0.5 shrink-0" aria-hidden /> <span><strong className="font-semibold">{c.campus}:</strong> {[c.aviso, c.avisoMensajes].filter(Boolean).join(' ')}</span>
                    </p>
                  )}
                  {!c.error && c.cursos.length === 0 && (
                    <p className={cn(banda, 'text-muted-foreground')}>{c.campus}: no figuras como profesora en ningún curso de este campus.</p>
                  )}
                  {(c.cursosSinDetalle ?? 0) > 0 && (
                    <div className={cn(banda, 'flex-col items-stretch')}>
                      <p role="status" data-testid={`cursos-sin-detalle-${c.projectId}`} className="flex items-start gap-2 text-info-soft-foreground">
                        <Info size={14} weight="fill" className="mt-0.5 shrink-0" aria-hidden />
                        <span>Tienes {c.cursosSinDetalle} cursos en {c.campus}. Para que la página cargue al momento, aquí sale la lista con un buscador: abre un curso para ver sus temas y todas sus actividades. Tus dudas abiertas salen arriba.</span>
                      </p>
                      <input type="search" value={buscaCurso} onChange={(e) => setBuscaCurso(e.target.value)} placeholder="Buscar un curso por su nombre"
                        aria-label="Buscar un curso por su nombre"
                        className="h-8 w-full max-w-md rounded-[7px] border border-border bg-card px-2.5 text-[13px] text-foreground placeholder:text-tenue focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40" />
                    </div>
                  )}
                </div>
              ))}

              {datos.campus.some((c) => c.cursos.length > 0) && (
                <Tabla>
                  <thead>
                    <tr>
                      <Th>Curso</Th>
                      <Th>Campus</Th>
                      <Th numero>Alumnos</Th>
                      <Th numero>Avance medio</Th>
                      <Th>Por hacer</Th>
                      <Th>Sin entrar +{DIAS_SIN_ENTRAR} días</Th>
                    </tr>
                  </thead>
                  {datos.campus.flatMap((c) => c.cursos
                    .filter((k) => !k.sinDetalle || !buscaCurso.trim() || sinTildes(k.nombre || '').includes(sinTildes(buscaCurso.trim())))
                    .map((k) => (
                      <Curso key={`${c.projectId}-${k.id}`} projectId={c.projectId} campus={c.campus} campusUrl={c.url} curso={k}
                        abierto={abiertos.has(`${c.projectId}-${k.id}`)} alternar={() => alternar(`${c.projectId}-${k.id}`)}
                        mensajeria={soloMoodle.has(c.projectId) ? soloMoodle.get(c.projectId) ?? null : undefined} />
                    )))}
                </Tabla>
              )}

              {/* Debajo de la tabla, lo de quien no está en sus cursos, campus a campus. */}
              {datos.campus.map((c) => (
                <div key={`fuera-${c.projectId}`}>
                  {(c.sinResponderSinCurso?.length ?? 0) > 0 && (
                    <div className="border-b border-border/60 px-4 py-1 lg:px-6">
                      <h3 className="py-1.5 text-tabla text-muted-foreground">Mensajes sin responder de quien no está en tus cursos <span className="text-tenue">· {c.campus}</span></h3>
                      <ul className="divide-y divide-border">
                        {c.sinResponderSinCurso!.map((m) => <MensajeSinResponder key={`m-${m.conversacionId}`} mensaje={m} />)}
                      </ul>
                    </div>
                  )}
                  {c.dudasSinCurso.length > 0 && (
                    <p className="border-b border-border/60 px-4 py-2.5 text-secundario text-muted-foreground lg:px-6">
                      {c.campus}: y {plural(c.dudasSinCurso.length, 'duda abierta', 'dudas abiertas')} de alumnos que no están en tus cursos ·{' '}
                      <Link to="/consultas" className="font-medium text-primary hover:underline">verlas en Consultas</Link>
                    </p>
                  )}
                </div>
              ))}
            </section>
          )}

          {datos.campus.length > 0 && (
            <section aria-label="Por corregir" className="pt-1">
              <PorCorregir entregas={porCorregir} />
            </section>
          )}

          <PorDesarrollar lista={datos.pendientes} />

          {/* Debajo, a todo el ancho. Solo se pinta si es redactora: lo decide el
              componente con lo que contesta el servidor. */}
          {SOLO_EN_PRUEBAS && <div className="px-4 py-4 lg:px-6"><RedaccionEnMoodle propia /></div>}
        </>
      )}
      </>)}
    </div>
  );
}
