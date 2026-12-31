import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { CaretLeft, ArrowsClockwise, GearSix, GraduationCap, MagnifyingGlass, PlugsConnected, WarningCircle, X } from '@phosphor-icons/react';
import PageHeader from '@/shared/components/ui/PageHeader';
// El recorrido guiado de la pantalla (#619, tanda L).
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import { cn } from '@/shared/lib/utils';
import EmptyState from '@/shared/components/ui/EmptyState';
import SkeletonTable from '@/shared/components/ui/SkeletonTable';
import { Pantalla } from '@/shared/components/ui/Seccion';
import Select from '@/shared/components/ui/Select';
import Paginacion from '@/shared/components/ui/Paginacion';
import ConfirmDialog from '@/shared/components/ui/ConfirmDialog';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from '@/shared/hooks/useToast';
import {
  moodleApi, type CampusMoodle, type CategoriaMoodle, type CursoMoodle, type FiltroEstado, type ListaCursos, type OrdenCursos, type RespuestaCampus, type SentidoOrden,
} from '../api/moodle.api';
import ConectarMoodle from '../components/ConectarMoodle';
import AjustesConexion from '../components/AjustesConexion';
import EstadoDeCursos from '../components/EstadoDeCursos';
import TablaCursos from '../components/TablaCursos';
import DetalleCurso from '../components/DetalleCurso';
import ParaRevisar from '../components/ParaRevisar';

/**
 * Conexión → Moodle → un campus (#335): sus cursos.
 *
 *   volver · estado de los cursos (pestañas con su recuento) · «Para revisar» · buscador y
 *   categoría · tabla ordenable y paginada · detalle de un curso en un panel lateral.
 *
 * Lo que se está viendo (estado, búsqueda, categoría, orden, página y filas) vive en la
 * DIRECCIÓN: recargar, volver atrás o pasar el enlace a otra persona deja la pantalla como estaba.
 * Se llega desde la lista de campus (`/conexion/moodle`) y, con un campus elegido arriba,
 * sale directamente en «Moodle › Cursos y alumnos» (`CursosDelCampus`, Diego 25/11).
 */

const ESTADOS: FiltroEstado[] = ['activos', 'proximos', 'terminados', 'ocultos', 'todos'];
const ORDENES: OrdenCursos[] = ['nombre', 'categoria', 'inicio', 'fin'];
const FILAS = [10, 25, 50, 100];
/** Lo que NO se escribe en la dirección: es lo de siempre. */
const POR_DEFECTO: Record<string, string> = { estado: 'activos', orden: 'nombre', sentido: 'asc', filas: '25', pagina: '1' };

const hace = (s: number | undefined) => {
  if (s === undefined || s < 45) return 'Datos recién leídos de Moodle';
  const min = Math.round(s / 60);
  return `Datos de hace ${min} min`;
};

/** Integraciones › Moodle de ese campus: donde se conecta el Moodle que usa todo el CRM. */
export const enlaceIntegraciones = (id: number) => `/accounting/integrations?campus=${id}&seccion=moodle`;

function Volver() {
  return (
    <Link
      to="/conexion/moodle"
      className="-ml-2.5 inline-flex h-8 items-center gap-1.5 rounded-[7px] px-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
    >
      <CaretLeft size={16} /> Todos los campus
    </Link>
  );
}

export default function MoodleCampusPage() {
  const { campusId } = useParams();
  return <CursosDelCampus id={Number(campusId)} />;
}

/**
 * Los cursos de UN campus. `conVolver`: el botón «Todos los campus»; no sale cuando la
 * pantalla es la de «Moodle › Cursos y alumnos» con un campus elegido arriba (para ver
 * todos, se elige «Todos» en el selector).
 */
export function CursosDelCampus({ id, conVolver = true }: { id: number; conVolver?: boolean }) {
  const { user } = useAuth() as { user: { role?: string } | null };

  const [campus, setCampus] = useState<CampusMoodle | null | undefined>(undefined); // undefined = cargando; null = no existe
  const [params, setParams] = useSearchParams();
  const estadoUrl = params.get('estado') as FiltroEstado;
  const estado: FiltroEstado = ESTADOS.includes(estadoUrl) ? estadoUrl : 'activos';
  const busqueda = params.get('q') ?? '';
  const categoria = Number(params.get('cat')) > 0 ? Number(params.get('cat')) : null;
  const pagina = Math.max(1, Number(params.get('pagina')) || 1);
  const limiteUrl = Number(params.get('filas'));
  const limite = FILAS.includes(limiteUrl) ? limiteUrl : 25;
  const ordenUrl = params.get('orden') as OrdenCursos;
  const orden: OrdenCursos = ORDENES.includes(ordenUrl) ? ordenUrl : 'nombre';
  const sentido: SentidoOrden = params.get('sentido') === 'desc' ? 'desc' : 'asc';
  /** Cambia lo que se ve: lo escribe en la dirección (sin añadir una entrada al historial por cada tecla). */
  const cambiar = useCallback((cambios: Record<string, string | number | null>) => {
    setParams((previos) => {
      const nuevos = new URLSearchParams(previos);
      for (const [k, v] of Object.entries(cambios)) {
        if (v === null || v === '' || String(v) === POR_DEFECTO[k]) nuevos.delete(k);
        else nuevos.set(k, String(v));
      }
      return nuevos;
    }, { replace: true });
  }, [setParams]);
  const [texto, setTexto] = useState(busqueda);
  const [categorias, setCategorias] = useState<CategoriaMoodle[]>([]);
  const [version, setVersion] = useState(0);
  const [lista, setLista] = useState<ListaCursos | null>(null);
  const [cargando, setCargando] = useState(false);
  const [errorMoodle, setErrorMoodle] = useState<string | null>(null);
  const [errorCampus, setErrorCampus] = useState<string | null>(null);
  const [curso, setCurso] = useState<CursoMoodle | null>(null);
  const [funciones, setFunciones] = useState<string[]>([]);
  const [ajustes, setAjustes] = useState(false);
  const [confirmarBaja, setConfirmarBaja] = useState(false);
  const [dandoDeBaja, setDandoDeBaja] = useState(false);
  const puedeConectar = user?.role === 'superadmin';

  const cargarCampus = useCallback(async (refrescar = false) => {
    try {
      const r = await moodleApi.campus({ proyectoId: id, refrescar });
      const d = r.data as RespuestaCampus;
      setCampus(d.campus[0] ?? null);
      setFunciones(d.funciones ?? []);
    } catch (e) {
      // 403: el campus no es suyo (o no existe). No se distingue: no se le dice cuáles hay.
      // Cualquier otro motivo (falta un permiso, la red) se dice en la propia pantalla, no en un
      // aviso aparte que contradecía a «no existe o no tienes acceso» (QA de CRM#1393).
      setCampus(null);
      const msg = (e as Error).message;
      setErrorCampus(msg && !/acceso/i.test(msg) ? msg : null);
    }
  }, [id]);
  useEffect(() => { setCampus(undefined); setErrorCampus(null); cargarCampus(); }, [cargarCampus]);

  // Medio segundo después de dejar de escribir, la búsqueda pasa a la dirección.
  useEffect(() => {
    if (texto.trim() === busqueda) return undefined;
    const t = setTimeout(() => cambiar({ q: texto.trim(), pagina: null }), 400);
    return () => clearTimeout(t);
  }, [texto, busqueda, cambiar]);

  const conectado = !!campus?.configurado;
  // Conectado en Integraciones › Moodle (la conexión de todo el CRM): se cambia allí, no aquí.
  const deIntegraciones = campus?.conexion === 'integraciones';

  useEffect(() => {
    setCategorias([]); setCurso(null); setLista(null); setErrorMoodle(null);
    if (!conectado) return;
    moodleApi.categorias(id)
      .then((r) => setCategorias((r.data as { categorias: CategoriaMoodle[] }).categorias))
      .catch(() => { /* sin categorías el filtro no sale; la tabla avisa si el Moodle no responde */ });
  }, [id, conectado]);

  const cargarCursos = useCallback(async (refrescar = false) => {
    if (!conectado) return;
    setCargando(true);
    setErrorMoodle(null);
    try {
      const r = await moodleApi.cursos({ proyectoId: id, estado, texto: busqueda, categoriaId: categoria, pagina, limite, orden, sentido, refrescar });
      setLista(r.data as ListaCursos);
    } catch (e) {
      setLista(null);
      setErrorMoodle((e as Error).message || 'El Moodle de este campus no responde');
    } finally { setCargando(false); }
  }, [id, conectado, estado, busqueda, categoria, pagina, limite, orden, sentido]);
  useEffect(() => { cargarCursos(); }, [cargarCursos]);

  const opcionesCategoria = useMemo(() => [
    { value: null as number | null, label: 'Todas las categorías' },
    ...categorias.map((c) => ({ value: c.id as number | null, label: `${'· '.repeat(Math.max(0, c.profundidad - 1))}${c.nombre} (${c.cursos})` })),
  ], [categorias]);

  const hayFiltros = texto !== '' || categoria !== null;
  const limpiar = () => { setTexto(''); cambiar({ q: null, cat: null, pagina: null }); };
  const actualizar = async () => { setVersion((v) => v + 1); await cargarCampus(true); await cargarCursos(true); };
  /** Pulsar la cabecera ordenada la invierte; pulsar otra, la ordena de la A a la Z. */
  const ordenarPor = (campo: OrdenCursos) => cambiar({ orden: campo, sentido: campo === orden && sentido === 'asc' ? 'desc' : 'asc', pagina: null });

  const desconectar = async () => {
    setDandoDeBaja(true);
    try {
      await moodleApi.desconectar(id);
      toast({ title: 'Moodle desconectado', description: 'Este campus vuelve a estar pendiente de conectar.' });
      setConfirmarBaja(false);
      setAjustes(false);
      await cargarCampus(true);
    } catch (e) {
      toast({ title: 'No se pudo desconectar', description: (e as Error).message, variant: 'destructive' });
    } finally { setDandoDeBaja(false); }
  };
  const tras = async () => { setAjustes(false); setVersion((v) => v + 1); await cargarCampus(true); await cargarCursos(true); };
  const pedirBaja = () => { setAjustes(false); setConfirmarBaja(true); };

  /** Conexión y Actualizar. En el móvil la barra de arriba no tiene sitio para ellos: salen en la pantalla. */
  const acciones = (clase: string) => (
    <>
      {deIntegraciones ? (
        <Link to={enlaceIntegraciones(id)} className={cn('h-8 items-center gap-1.5 rounded-[7px] px-2.5 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground', clase)}>
          <PlugsConnected size={15} /> Conexión
        </Link>
      ) : puedeConectar && (
        <button type="button" onClick={() => setAjustes((a) => !a)} aria-expanded={ajustes} className={cn('h-8 items-center gap-1.5 rounded-[7px] px-2.5 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground', clase)}>
          <GearSix size={15} /> Conexión
        </button>
      )}
      <button type="button" onClick={actualizar} className={cn('h-8 items-center gap-1.5 rounded-[7px] px-2.5 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground', clase)}>
        <ArrowsClockwise size={15} /> Actualizar
      </button>
    </>
  );

  const cabecera = (
    <PageHeader
      title={campus?.nombre ?? 'Moodle'}
      subtitle="Cursos de su Moodle · solo lectura"
      // «Ver recorrido», solo con su Moodle conectado: sin él no hay nada que enseñar.
      actions={conectado && (
        <>
          <VerRecorrido id="moodle" listo={!!lista} />
          {acciones('hidden sm:inline-flex')}
        </>
      )}
    />
  );

  const volver = conVolver ? <Volver /> : null;
  const franjaVolver = volver && <div className="border-b border-border bg-card px-4 py-1.5 lg:px-6">{volver}</div>;

  if (campus === undefined) return <Pantalla>{cabecera}{franjaVolver}<div className="px-4 py-4 lg:px-6"><SkeletonTable rows={6} columns={5} /></div></Pantalla>;

  if (campus === null || !Number.isInteger(id)) {
    return (
      <Pantalla>
        {cabecera}
        {franjaVolver}
        <div className="border-b border-border bg-card">
          {errorCampus
            ? <EmptyState icon={GraduationCap} title="No se ha podido abrir el campus" description={errorCampus} />
            : <EmptyState icon={GraduationCap} title="Este campus no existe o no tienes acceso" description={conVolver ? 'Elige uno de la lista de campus.' : 'Elige otro campus arriba, o «Todos» para ver la lista.'} />}
        </div>
      </Pantalla>
    );
  }

  if (!campus.configurado) {
    // Sin Moodle: se dice y se manda a Integraciones › Moodle, donde se conecta el Moodle
    // que usa todo el CRM (Diego, 25/11). El super admin puede además conectar aquí un
    // token de solo lectura, solo para este panel y para Claude, como hasta ahora.
    return (
      <Pantalla>
        {cabecera}
        {franjaVolver}
        <div className="border-b border-border bg-card px-4 pb-5 lg:px-6">
          <EmptyState
            icon={GraduationCap}
            title="Este campus no tiene Moodle conectado"
            description={`${campus.nombre} no tiene su Moodle conectado. Se conecta en Integraciones › Moodle, con la dirección del campus y su token.`}
            action={(
              <Link to={enlaceIntegraciones(id)} className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3.5 text-sm font-semibold text-primary-foreground hover:bg-primary/90">
                <PlugsConnected size={15} weight="bold" /> Ir a Integraciones › Moodle
              </Link>
            )}
          />
          {puedeConectar && (
            <details className="mt-4 border-t border-border pt-4">
              <summary className="cursor-pointer text-sm font-medium text-muted-foreground hover:text-foreground">O conectarlo solo para este panel y para Claude, con un token de solo lectura</summary>
              <div className="mt-4"><ConectarMoodle campus={campus} funciones={funciones} onConectado={tras} /></div>
            </details>
          )}
        </div>
      </Pantalla>
    );
  }

  return (
    <Pantalla className="max-sm:[&_[data-recorrido]]:scroll-mt-64">
      {cabecera}

      <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-border bg-card px-4 py-1.5 lg:px-6">
        {volver}
        <div className="flex items-center gap-2 sm:hidden">{acciones('inline-flex')}</div>
        {lista && <p className="text-xs text-muted-foreground">{hace(lista.resumen.de_cache ? lista.resumen.actualizado_hace_s : 0)}</p>}
      </div>

      <div data-recorrido="moodle-estado">
        <EstadoDeCursos valor={estado} cursos={campus.cursos} onChange={(e) => cambiar({ estado: e, pagina: null })} />
      </div>

      <div data-recorrido="moodle-revisar">
        <ParaRevisar proyectoId={id} version={version} onVer={setCurso} />
      </div>

      <div className="border-b border-border bg-card">
        <div className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-2.5 lg:px-6" data-recorrido="moodle-buscar">
          <div className="relative min-w-[16rem] flex-1">
            <MagnifyingGlass size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              placeholder="Buscar un curso por su nombre…"
              aria-label="Buscar un curso"
              className="h-8 w-full rounded-[7px] border border-border bg-card pl-9 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary/40"
            />
          </div>
          {categorias.length > 0 && (
            <Select<number | null> ariaLabel="Categoría" size="sm" value={categoria} onChange={(v) => cambiar({ cat: v, pagina: null })} options={opcionesCategoria} />
          )}
          {hayFiltros && (
            <button type="button" onClick={limpiar} className="inline-flex h-8 items-center gap-1.5 rounded-[7px] px-2.5 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground">
              <X size={14} weight="bold" /> Limpiar
            </button>
          )}
          {lista && <Paginacion variante="compacta" pagina={lista.pagina} limite={lista.limite} total={lista.total} unidad="cursos" onPagina={(n) => cambiar({ pagina: n })} className="ml-auto" />}
        </div>

        {errorMoodle ? (
          <div role="alert" className="flex items-start gap-3 bg-warning-soft px-4 py-3 text-sm lg:px-6 text-warning-soft-foreground">
            <WarningCircle size={20} weight="fill" className="mt-0.5 shrink-0" />
            <div>
              <p className="font-semibold">El Moodle de {campus.nombre} no ha respondido</p>
              <p className="mt-0.5 text-xs">{errorMoodle}</p>
              <button type="button" onClick={() => cargarCursos(true)} className="mt-2 text-xs font-semibold underline">Reintentar</button>
            </div>
          </div>
        ) : cargando && !lista ? (
          <SkeletonTable rows={6} columns={5} className="border-0" />
        ) : lista && lista.total === 0 ? (
          <EmptyState
            icon={GraduationCap}
            title="Ningún curso con ese filtro"
            description="Cambia el estado, la categoría o la búsqueda."
            action={hayFiltros ? <button type="button" onClick={limpiar} className="text-sm font-semibold text-primary hover:underline">Limpiar los filtros</button> : null}
          />
        ) : lista ? (
          <div className={cargando ? 'opacity-60 transition-opacity' : undefined} data-recorrido="moodle-cursos">
            <TablaCursos cursos={lista.cursos} elegido={curso?.curso_id ?? null} onElegir={setCurso} orden={orden} sentido={sentido} onOrden={ordenarPor} />
            <Paginacion
              className="border-t border-border lg:px-6"
              pagina={lista.pagina}
              limite={lista.limite}
              total={lista.total}
              unidad="cursos"
              onPagina={(n) => cambiar({ pagina: n })}
              onLimite={(n) => cambiar({ filas: n, pagina: null })}
            />
          </div>
        ) : null}
      </div>

      {curso && <DetalleCurso curso={curso} proyectoId={id} onCerrar={() => setCurso(null)} />}

      {ajustes && puedeConectar && !deIntegraciones && (
        <AjustesConexion campus={campus} funciones={funciones} onCerrar={() => setAjustes(false)} onCambiado={tras} onDesconectar={pedirBaja} />
      )}

      <ConfirmDialog
        open={confirmarBaja}
        tone="destructive"
        title={`Desconectar el Moodle de ${campus.nombre}`}
        message="Se borra el token guardado: dejarán de verse sus cursos aquí y Claude no podrá consultarlos. El Moodle no se toca, y se puede volver a conectar cuando quieras."
        confirmLabel="Desconectar"
        loading={dandoDeBaja}
        onConfirm={desconectar}
        onCancel={() => setConfirmarBaja(false)}
      />
    </Pantalla>
  );
}
