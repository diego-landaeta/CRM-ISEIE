import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, MagnifyingGlass, Plus, Warning, X } from '@phosphor-icons/react';
import client from '@/shared/api/client';
import { Badge } from '@/shared/components/ui/badge';
import { buttonVariants } from '@/shared/components/ui/button';
import ElegirCampus from '@/shared/components/ui/ElegirCampus';
import EmptyState from '@/shared/components/ui/EmptyState';
import FilaFiltros from '@/shared/components/ui/FilaFiltros';
import { CifraFranja, FranjaCifras } from '@/shared/components/ui/FranjaCifras';
import PageHeader from '@/shared/components/ui/PageHeader';
// El recorrido guiado de la pantalla (#619, tanda O).
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import { Pantalla } from '@/shared/components/ui/Seccion';
import Segmentado from '@/shared/components/ui/Segmentado';
import { Fila, Tabla, Td, Th } from '@/shared/components/ui/Tabla';
import usePermission from '@/shared/hooks/usePermission';
import { useCampusDeLaPantalla } from '@/shared/hooks/useCampusDeLaPantalla';
import { casaPorTrozos } from '@/shared/lib/buscarPorTrozos';
import { rutaDeFormacion } from '../lib/rutasFormacion';
import { alumnosApi, type ResumenDelCampus } from '../api/alumnos.api';
import { formacionesApi } from '../api/formaciones.api';
import { textoDeLaMarca } from '../lib/moodleFormacion';
import { ordenarFormaciones, totalesDelCampus, type OrdenFormaciones } from '../lib/alumnosFormacion';
import AccesoAlumnosCampus from '../components/AccesoAlumnosCampus';
import ModulosFueraDeOrden from '../components/ModulosFueraDeOrden';
import { conMayuscula } from '@/shared/lib/fechas';
import { precioDe } from '../lib/precio';

/**
 * Productos › Formaciones (CRM-ISEIE#767, gemela de CRM#1113): las formaciones del catálogo de un campus,
 * para crear una nueva o abrir una y editarla entera —datos, módulos y tutoras—
 * en su ficha. Una formación ES un producto: la lista es el catálogo del campus.
 *
 * Con `products.alumnos`, cada formación lleva sus alumnos activos y cuántos de
 * ellos tienen un impago, y se puede ordenar por eso (CRM-ISEIE#767). Las cifras
 * vienen en una sola petición para todo el campus.
 */

const ORDENES: Array<{ clave: OrdenFormaciones; texto: string }> = [
  { clave: 'nombre', texto: 'Nombre' },
  { clave: 'activos', texto: 'Activos' },
  { clave: 'impago', texto: 'Con impago' },
];

type Formacion = {
  id: number;
  nombre: string;
  precio?: number | string | null;
  moneda?: string | null;
  horas?: string | null;
  modalidad?: string | null;
  num_modulos?: number | null;
};

export default function FormacionesPage() {
  const campus = useCampusDeLaPantalla();
  const { can } = usePermission();
  const [filas, setFilas] = useState<Formacion[]>([]);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState(false);
  const [intento, setIntento] = useState(0);
  const [texto, setTexto] = useState('');
  const verAlumnos = can('products.alumnos');
  const [alumnos, setAlumnos] = useState<ResumenDelCampus | null>(null);
  const [orden, setOrden] = useState<OrdenFormaciones>('nombre');

  useEffect(() => {
    if (!campus.id) { setFilas([]); return undefined; }
    let vivo = true;
    setCargando(true);
    setError(false);
    client.get('/products', { params: { projectId: campus.id } })
      .then((r) => { if (vivo) setFilas((r.data as Formacion[]) ?? []); })
      .catch(() => { if (vivo) { setError(true); setFilas([]); } })
      .finally(() => { if (vivo) setCargando(false); });
    return () => { vivo = false; };
  }, [campus.id, intento]);

  // CRM#873: las formaciones con algún módulo con otros días de «se desbloquea» en Moodle, según
  // lo último leído (no pregunta a Moodle). Solo para quien puede llevarlas a Moodle; si falla, sin marca.
  const verMoodle = can('moodle.crear_cursos');
  const [desbloqueo, setDesbloqueo] = useState<Record<string, number>>({});
  useEffect(() => {
    setDesbloqueo({});
    if (!campus.id || !verMoodle) return undefined;
    let vivo = true;
    formacionesApi.desbloqueoDelCampus(campus.id)
      .then((r) => { if (vivo) setDesbloqueo(r.data ?? {}); })
      .catch(() => { if (vivo) setDesbloqueo({}); });
    return () => { vivo = false; };
  }, [campus.id, verMoodle]);

  // Los alumnos de cada formación (CRM#1113). Si falla, la lista sigue sin las cifras.
  useEffect(() => {
    setAlumnos(null);
    if (!campus.id || !verAlumnos) return undefined;
    let vivo = true;
    alumnosApi.delCampus(campus.id)
      .then((r) => { if (vivo) setAlumnos(r.data ?? null); })
      .catch(() => { if (vivo) setAlumnos(null); });
    return () => { vivo = false; };
  }, [campus.id, verAlumnos]);

  const cifras = alumnos?.por_producto ?? null;
  const totales = useMemo(() => totalesDelCampus(cifras), [cifras]);

  const visibles = useMemo(() => {
    const lista = texto.trim() ? filas.filter((f) => casaPorTrozos(texto, f.nombre)) : filas;
    return ordenarFormaciones(lista, cifras ? orden : 'nombre', cifras);
  }, [filas, texto, orden, cifras]);

  const lista = !cargando && visibles.length > 0;

  return (
    <Pantalla className="max-sm:[&_[data-recorrido]]:scroll-mt-64">
      <PageHeader
        title="Formaciones"
        subtitle="Cada formación con sus módulos (título, horas y temario), sus horas, precio, fechas y tutoras. Los módulos son los que imprime el diploma."
        detalle={campus.id && !cargando && !cifras ? String(filas.length) : null}
        actions={(
          <>
            <VerRecorrido id="formaciones" />
            {campus.id && can('products.create') && (
              <Link data-recorrido="formaciones-nueva" to={rutaDeFormacion('nueva', campus.id)} className={buttonVariants()}>
                <Plus size={16} aria-hidden="true" />
                Nueva formación
              </Link>
            )}
          </>
        )}
      />

      {/* CRM-ISEIE#876 (gemela de CRM#1258): de todos sus campus, no solo del elegido: va antes de elegir. */}
      <ModulosFueraDeOrden />

      {!campus.fijo && campus.opciones?.length > 0 && (
        <div className="border-b border-border bg-card px-4 py-2.5 lg:px-6"><ElegirCampus campus={campus} que="las formaciones" /></div>
      )}

      {!campus.id && !campus.fijo && campus.opciones?.length > 0 && (
        <EmptyState icon={BookOpen} title="Elige un campus" description="Las formaciones son de un campus: elige el suyo arriba." />
      )}

      {campus.id && (
        <>
          {cifras && (
            <FranjaCifras etiqueta="Alumnos de las formaciones" recorrido="formaciones-cifras">
              <CifraFranja titulo="Formaciones" cifra={cargando ? '…' : filas.length} detalle="En el catálogo" />
              <CifraFranja titulo="Alumnos activos" cifra={totales.activos} detalle={alumnos?.solo_lo_suyo ? 'De tus ventas' : 'En todas'} />
              <CifraFranja titulo="Con impago" cifra={totales.impago} tono={totales.impago > 0 ? 'peligro' : 'neutro'} detalle="De los activos" />
              <CifraFranja titulo="De baja" cifra={totales.baja} detalle={alumnos?.solo_lo_suyo ? 'De tus ventas' : 'En todas'} />
            </FranjaCifras>
          )}

          <FilaFiltros
            etiqueta="Filtros de formaciones"
            buscador={(
              <label className="flex h-8 w-full min-w-0 items-center gap-2 rounded-md border border-border bg-card px-2.5 focus-within:border-primary focus-within:ring-2 focus-within:ring-ring/40 sm:w-72">
                <MagnifyingGlass size={16} aria-hidden="true" className="shrink-0 text-tenue" />
                <input
                  value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Buscar formación"
                  aria-label="Buscar formación" className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-tenue"
                />
                {texto && (
                  <button type="button" onClick={() => setTexto('')} aria-label="Limpiar búsqueda" className="text-muted-foreground hover:text-foreground">
                    <X size={16} aria-hidden="true" />
                  </button>
                )}
              </label>
            )}
          >
            {cifras && (
              <div className="flex items-center gap-2 sm:ml-auto">
                <span className="text-xs text-muted-foreground" aria-hidden="true">Ordenar por</span>
                <Segmentado etiqueta="Ordenar por" opciones={ORDENES} valor={orden} onCambiar={(k) => setOrden(k as OrdenFormaciones)} />
              </div>
            )}
          </FilaFiltros>

          {alumnos && can('products.edit') && (
            <AccesoAlumnosCampus campusId={campus.id} regla={alumnos.regla}
              alGuardar={() => { alumnosApi.delCampus(campus.id!).then((r) => setAlumnos(r.data ?? null)).catch(() => {}); }} />
          )}

          {error && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border bg-destructive-soft px-4 py-2.5 text-sm text-destructive-soft-foreground lg:px-6" role="alert">
              <p className="min-w-0 flex-1">No se han podido cargar las formaciones. No es que no haya: el servidor no ha respondido.</p>
              <button type="button" onClick={() => setIntento((n) => n + 1)} className={buttonVariants({ variant: 'outline', size: 'sm' })}>Reintentar</button>
            </div>
          )}
          {cargando && <p className="px-4 py-4 text-sm text-muted-foreground lg:px-6">Cargando…</p>}
          {!cargando && !error && visibles.length === 0 && (
            <EmptyState icon={BookOpen}
              title={texto ? 'Ninguna formación con ese nombre.' : 'Este campus aún no tiene formaciones en el catálogo.'} />
          )}
          {lista && (
            <Tabla data-recorrido="formaciones-lista" className="border-b border-border bg-card">
              <thead>
                <tr>
                  <Th className="max-lg:pl-4">Formación</Th>
                  <Th className="max-md:hidden">Horas</Th>
                  <Th className="max-md:hidden">Módulos</Th>
                  <Th className="max-lg:hidden">Modalidad</Th>
                  {cifras && <Th numero className="max-md:hidden">Alumnos activos</Th>}
                  {cifras && <Th className="max-md:hidden">Incidencias</Th>}
                  <Th numero className="max-lg:pr-4 lg:pr-6">Precio</Th>
                </tr>
              </thead>
              <tbody>
                {visibles.map((f) => {
                  const c = cifras?.[String(f.id)];
                  const datos = [f.horas, f.num_modulos ? `${f.num_modulos} módulos` : null, f.modalidad].filter(Boolean).join(' · ');
                  return (
                    // La fila entera lleva a la ficha: el enlace la cubre.
                    <Fila key={f.id} className="relative">
                      <Td className="min-w-0 whitespace-normal py-2.5 max-lg:pl-4">
                        <Link to={rutaDeFormacion(f.id, campus.id!)}
                          className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium text-foreground after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring">
                          <span className="min-w-0 [overflow-wrap:anywhere]">{f.nombre}</span>
                          {desbloqueo[String(f.id)] > 0 && <MarcaDesbloqueo n={desbloqueo[String(f.id)]} />}
                        </Link>
                        {/* En el móvil, lo de las columnas va debajo del nombre. */}
                        {datos && <p className="mt-0.5 text-xs text-tenue md:hidden">{datos}</p>}
                        {cifras && (
                          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground md:hidden">
                            <span className="tabular-nums">{c?.activos ?? 0} activos</span>
                            <Incidencias impago={c?.impago} baja={c?.baja} />
                          </div>
                        )}
                      </Td>
                      <Td className="text-muted-foreground max-md:hidden">{f.horas || '—'}</Td>
                      <Td className="tabular-nums text-muted-foreground max-md:hidden">{f.num_modulos || '—'}</Td>
                      <Td className="text-muted-foreground max-lg:hidden">{conMayuscula(f.modalidad) || '—'}</Td>
                      {cifras && <Td numero className={`max-md:hidden ${c?.activos ? 'font-medium' : 'text-tenue'}`}>{c?.activos ?? 0}</Td>}
                      {cifras && (
                        <Td className="max-md:hidden">
                          <span className="flex items-center gap-1.5"><Incidencias impago={c?.impago} baja={c?.baja} /></span>
                        </Td>
                      )}
                      <Td numero className="font-medium max-lg:pr-4 lg:pr-6">
                        {f.precio != null && f.precio !== ''
                          ? precioDe(f)
                          : <span className="font-normal text-tenue">—</span>}
                      </Td>
                    </Fila>
                  );
                })}
              </tbody>
            </Tabla>
          )}
        </>
      )}
    </Pantalla>
  );
}

/** CRM#873: la formación tiene módulos con otros días de «se desbloquea» en Moodle. En el móvil, solo el icono. */
function MarcaDesbloqueo({ n }: { n: number }) {
  return (
    <span data-recorrido="formaciones-desbloqueo" className="inline-flex shrink-0 items-center gap-1 rounded-full bg-warning-soft px-2 py-px text-xs font-medium text-warning-soft-foreground"
      title={textoDeLaMarca(n)} aria-label={textoDeLaMarca(n)} data-testid="marca-desbloqueo">
      <Warning size={12} aria-hidden="true" />
      <span className="hidden sm:inline" aria-hidden="true">Otros días en Moodle</span>
    </span>
  );
}

/** Los alumnos con impago y de baja de una formación, en píldoras; sin ninguno, nada. */
function Incidencias({ impago = 0, baja = 0 }: { impago?: number; baja?: number }) {
  return (
    <>
      {impago > 0 && <Badge variant="destructive" title="Activos con impago">{impago} con impago</Badge>}
      {baja > 0 && <Badge variant="aviso" title="De baja">{baja} de baja</Badge>}
    </>
  );
}
