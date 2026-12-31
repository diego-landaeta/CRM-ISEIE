import { esAltaAutomatica, sinGestor } from '@/shared/lib/altaAutomatica';
import Persona from '@/shared/components/ui/Persona';
import { useEffect, useState, lazy, Suspense, useRef } from 'react';
import { rangoDe } from '@/shared/components/ui/RangoRapido';
import { Link, useNavigate } from 'react-router-dom';
import client from '@/shared/api/client';
import { useProjectContext } from '@/contexts/ProjectContext';
import usePermission from '@/shared/hooks/usePermission';
import PageHeader from '@/shared/components/ui/PageHeader';
import { Pantalla } from '@/shared/components/ui/Seccion';
import { FranjaCifras, CifraFranja } from '@/shared/components/ui/FranjaCifras';
import { Tabla, Th, Td, Fila } from '@/shared/components/ui/Tabla';
import EmptyState from '@/shared/components/ui/EmptyState';
import Iniciales from '@/shared/components/ui/Iniciales';
import { euros } from '@/modules/leads/components/lead-detail/fechasDeLaFicha';
import { Badge } from '@/shared/components/ui/badge';
import SkeletonTable from '@/shared/components/ui/SkeletonTable';
import { CurrencyEur, Plus, FunnelSimple, CaretRight } from '@phosphor-icons/react';
// El recorrido guiado de la pantalla (CRM-ISEIE#619): sustituye a «Tutoriales».
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import Chip from '@/shared/components/ui/Chip';
import SelectorPeriodo from '@/shared/components/ui/SelectorPeriodo';
import MenuAcciones, { OPCION } from '@/shared/components/ui/MenuAcciones';
import { formatDate } from '@/shared/lib/format';
// Los nombres de curso guardados antes del #234 llevan «&amp;»: se enseñan con la letra.
import { decodificarEntidades } from '@/shared/lib/entidadesHtml';
// Las metas son mensuales: el mes que toque segun el filtro de fechas.
import { mesDe } from '@/modules/sales/components/FiltroPeriodo';
import useUrlFilters from '@/shared/hooks/useUrlFilters';
import { enteroDeUrl, fechaDeUrl, repartoDeUrl } from '@/modules/sales/lib/filtrosEnUrl';

// Los filtros de la pantalla, en la dirección (#830, gemela de CRM#1194):
// recargar, volver atrás desde la ficha de una venta o pasar el enlace los
// conserva. Lo que vale lo de siempre no se escribe. Fuera del componente:
// `useUrlFilters` pide un objeto estable.
// Las fechas: sin `desde`/`hasta` en la dirección, este mes. Borrar una a mano
// es «sin fecha» y se escribe `SIN_FECHA`: si se quitara de la dirección
// volvería la de siempre.
const FILTROS = { desde: '', hasta: '', gestora: '', curso: '', reparto: 'todas' };
const SIN_FECHA = 'no';
const fechaDeLaDireccion = (valor: string, porDefecto: string) => (
  valor === SIN_FECHA ? '' : (fechaDeUrl(valor) || porDefecto)
);

const RegisterSaleDialog = lazy(() => import('@/modules/sales/components/RegisterSaleDialog'));
import AccionesCobroVenta from '@/modules/links-pago/components/AccionesCobroVenta';
const TopProductsCard = lazy(() => import('@/modules/sales/components/TopProductsCard'));
const MyGoalCard = lazy(() => import('@/modules/sales/components/MyGoalCard'));
const GestoresStatsTable = lazy(() => import('@/modules/sales/components/GestoresStatsTable'));

function fmt(n) {
  return new Intl.NumberFormat('es-ES', { style: 'currency', useGrouping: 'always' as unknown as boolean, currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(n || 0));
}
const PER_PAGE = 50;

/*
  Los atajos de fecha.

  Los calcula `RangoRapido` y los pinta `SelectorPeriodo`, compartidos. Esta pantalla
  tenía su propia copia de los seis —con las mismas cuentas escritas otra vez—
  Y ADEMÁS el componente, así que salían dos filas de «Hoy · Ayer · …» (#234,
  igual que Ventas en el #223). Queda un solo desplegable de periodo.
*/



/*
  El estado de pago de una fila, calculado.

  `estado_pago` NO existe en el backend: la columna Estado salia como una
  pastilla naranja vacia. Se calcula de lo pagado contra el total, que es lo
  que significaba.
*/
function estadoDe(total: unknown, pagado: unknown): 'pagado' | 'parcial' | 'pendiente' {
  const t = Number(total || 0), p = Number(pagado || 0);
  if (t > 0 && p >= t - 0.005) return 'pagado';
  if (p > 0) return 'parcial';
  return 'pendiente';
}

/* La situación de una fila, con lo que falta por cobrar cuando se ha pagado una parte. */
function Situacion({ r }: { r: { estado: string; total: unknown; pagado: unknown } }) {
  if (r.estado === 'pagado') return <Badge variant="exito">Pagado</Badge>;
  if (r.estado === 'parcial') return <Badge variant="aviso">Faltan {euros(Number(r.total || 0) - Number(r.pagado || 0))}</Badge>;
  return <Badge variant="destructive">Sin cobrar</Badge>;
}

/* La etiqueta de cada fila de la lista: lo que es, no solo lo que vale. */
function Tipo({ tipo, compartida }: { tipo: string; compartida?: boolean }) {
  // Pastilla de la propuesta, sin mayúsculas ni 9 px (pasada 2); solo la cuota lleva color.
  const base = 'inline-block whitespace-nowrap rounded-full px-2 py-px text-xs font-medium';
  const etiqueta = tipo === 'cuota'
    ? <span className={`${base} bg-info-soft text-info-soft-foreground`}>Cuota</span>
    : tipo === 'parte'
      ? <span className={`${base} bg-muted text-muted-foreground`}>Misma venta</span>
      : <span className="text-sm text-muted-foreground">Venta</span>;
  if (!compartida) return etiqueta;
  // Atendida entre dos gestoras: cada una cuenta su parte. Se dice aqui para
  // que un 2,5 en el equipo no parezca un error de la pantalla.
  return (
    <span className="inline-flex items-center gap-1">
      {etiqueta}
      <span
        className={`${base} bg-primary/10 text-primary`}
        title="Venta repartida entre dos gestoras. Cada una suma su parte."
      >
        Compartida
      </span>
    </span>
  );
}

/** Una cifra del resumen de ventas: la de la franja (pasada 2), con su nota debajo; la
    nota que pide algo, en ámbar. `ayuda` es el texto que sale al pasar el ratón. */
function CifraVenta({ label, value, nota = null, notaAviso = false, ayuda }: { label: string; value: string; nota?: string | null; notaAviso?: boolean; ayuda?: string }) {
  return (
    <CifraFranja
      titulo={label}
      cifra={value}
      ayuda={ayuda}
      detalle={nota ? <span className={notaAviso ? 'font-medium text-warning-soft-foreground' : undefined}>{nota}</span> : undefined}
    />
  );
}

export default function IncomePage({ title = 'Ingresos', subtitlePrefix = 'Todas las ventas registradas' }) {
  const navigate = useNavigate();
  const { activeProject, activeIssuer = null, switchProject = (_id: number) => {} } = useProjectContext() as any;
  // La lista y el filtro de gestoras y el «Equipo de ventas»: por permiso y alcance
  // (25/11/2026), no por rol: soporte tiene Ingresos y no le salían.
  const { can: puedeEquipo, veGestoras } = usePermission();
  const isAdmin = veGestoras && puedeEquipo('ventas.view_equipo');
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [registerOpen, setRegisterOpen] = useState(false);
  const [verFiltros, setVerFiltros] = useState(false);
  // Escape cierra «Filtros» y deja el foco en su botón; pulsar fuera, también.
  const filtrosRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!verFiltros) return undefined;
    const fuera = (e: MouseEvent) => { if (!filtrosRef.current?.contains(e.target as Node)) setVerFiltros(false); };
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setVerFiltros(false);
      filtrosRef.current?.querySelector<HTMLElement>('button[aria-haspopup]')?.focus();
    };
    document.addEventListener('mousedown', fuera);
    document.addEventListener('keydown', tecla);
    return () => { document.removeEventListener('mousedown', fuera); document.removeEventListener('keydown', tecla); };
  }, [verFiltros]);
  const [reloadKey, setReloadKey] = useState(0);
  // Un valor de la dirección que no se entiende se ignora (`filtrosEnUrl`).
  const [filtros, setFiltros] = useUrlFilters(FILTROS);
  const [gestores, setGestores] = useState([]);
  const [gestoresCargadas, setGestoresCargadas] = useState(false);
  const [cursos, setCursos] = useState([]);
  const [cursosCargados, setCursosCargados] = useState(false);
  // La gestora de la dirección: solo para quien ve las del equipo, y solo si
  // está en su lista (cuando ya ha llegado). Aun así el servidor la recorta a
  // su alcance: una gestora nunca ve lo de otra aunque el enlace la nombre.
  const gestoraUrl = enteroDeUrl(filtros.gestora);
  const viewUserId = isAdmin && gestoraUrl
    && (!gestoresCargadas || gestores.some((g: { user_id: number }) => Number(g.user_id) === gestoraUrl))
    ? String(gestoraUrl) : 'all';
  const setViewUserId = (v: string) => setFiltros({ gestora: v === 'all' ? '' : v });
  // El curso, igual: si ya está la lista y no aparece, no se filtra por él.
  const filterCurso = filtros.curso && (!cursosCargados || (cursos as string[]).includes(filtros.curso))
    ? filtros.curso : 'all';
  const setFilterCurso = (v: string) => setFiltros({ curso: v === 'all' ? '' : v });
  // Todas · Solo compartidas · Solo enteras (#186, gemela de CRM#163): las ventas
  // atendidas entre dos gestoras, aparte. El servidor filtra; la parte de cada una no cambia.
  const filterCompartidas = repartoDeUrl(filtros.reparto);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totales, setTotales] = useState({
    importe: 0, pagado: 0, pendiente: 0, iva: 0,
    facturadas: 0, sinFactura: 0, noRequiereFactura: 0, pendientesDeFacturar: 0, facturasDeAntes: { n: 0, importe: 0 },
    facturadoEnPeriodo: { n: 0, importe: 0 },
    cobrosDelPeriodo: { matricula: { n: 0, importe: 0 }, cuotas: { n: 0, importe: 0 } }, facturasPorClase: { venta: { n: 0, importe: 0 }, cuota: { n: 0, importe: 0 }, parte: { n: 0, importe: 0 }, suelta: { n: 0, importe: 0 } }, porProyecto: [], cobradoDeMas: { n: 0, importe: 0 },
  });
  // Por defecto, ESTE MES. Diego: «por defecto es este mes». Sin fechas la
  // lista era el historico entero, y la etiqueta venta/cuota solo tiene sentido
  // con un periodo: asi la pantalla abre ya con la lista mezclada y etiquetada.
  const esteMes = rangoDe('mes');
  const rango = {
    from: fechaDeLaDireccion(filtros.desde, esteMes.from),
    to: fechaDeLaDireccion(filtros.hasta, esteMes.to),
  };
  // Lo que es igual al periodo de siempre no se escribe; una fecha borrada, sí.
  const enDireccion = (valor: string, porDefecto: string) => (valor === porDefecto ? '' : (valor || SIN_FECHA));
  const setRango = (r: { from: string; to: string }) => setFiltros({
    desde: enDireccion(r.from, esteMes.from),
    hasta: enDireccion(r.to, esteMes.to),
  });
  // La lista de abajo con fechas puestas: ventas + cuotas facturadas, cada una
  // con su etiqueta. Sin fechas, la lista sigue siendo la de ventas.
  const [filas, setFilas] = useState<any[]>([]);
  const [totalFilas, setTotalFilas] = useState(0);
  // El desglose de las cuotas: cuales son y con que factura. Se pide al abrirlo
  // y no al cargar la pantalla, porque casi nunca hace falta.
  const [cuotas, setCuotas] = useState([]);
  const [verCuotas, setVerCuotas] = useState(false);
  const [cargandoCuotas, setCargandoCuotas] = useState(false);
  const effectiveResponsableId = isAdmin ? (viewUserId === 'all' ? null : Number(viewUserId)) : null;

  useEffect(() => {
    if (!activeProject?.id || !isAdmin) return;
    client.get('/ventas/gestores-stats', { params: { projectId: activeProject.id, periodo: 'all' } })
      .then((r) => setGestores(r?.data?.gestores || []))
      .catch(() => setGestores([]))
      .finally(() => setGestoresCargadas(true));
  }, [activeProject?.id, isAdmin, reloadKey]);

  useEffect(() => {
    const params: Record<string, any> = {};
    if (activeProject?.id) params.projectId = activeProject.id;
    if (effectiveResponsableId) params.responsableId = effectiveResponsableId;
    client.get('/conversions/productos', { params })
      .then((r) => setCursos(r?.data || []))
      .catch(() => setCursos([]))
      .finally(() => setCursosCargados(true));
  }, [activeProject?.id, effectiveResponsableId, reloadKey]);

  // Al cambiar de fechas, el desglose de cuotas de antes ya no vale.
  useEffect(() => { setCuotas([]); setVerCuotas(false); },
    [activeProject?.id, effectiveResponsableId, filterCompartidas, rango.from, rango.to]);

  // Cualquier cambio de filtro devuelve a la primera pagina.
  useEffect(() => { setPage(1); }, [activeProject?.id, effectiveResponsableId, filterCurso, filterCompartidas, rango.from, rango.to]);

  useEffect(() => {
    // LA RESPUESTA VIEJA NO PISA A LA NUEVA. Dos peticiones seguidas (cambiar
    // de filtro) y la primera puede volver después: sin esto la pantalla
    // enseñaba el resultado del filtro ANTERIOR, con un número plausible.
    let cancelado = false;
    (async () => {
      setLoading(true);
      try {
        const params: Record<string, any> = { page, limit: PER_PAGE };
        if (activeProject?.id) params.projectId = activeProject.id;
        if (effectiveResponsableId) params.responsableId = effectiveResponsableId;
        if (filterCurso !== 'all') params.producto = filterCurso;
        if (filterCompartidas !== 'todas') params.compartidas = filterCompartidas;
        if (rango.from) params.from = rango.from;
        if (rango.to) params.to = rango.to;
        const res = await client.get('/conversions', { params });
        // Con fechas, la lista de abajo son ventas + cuotas facturadas del
        // periodo. Se pide aparte porque une dos tablas y pagina sobre la union.
        const conFechas = Boolean(rango.from && rango.to);
        // Aislada: si /filas falla, las tarjetas que /conversions ya trajo bien
        // se quedan; solo se vacia la lista. Antes un 500 aqui lo borraba todo.
        const resFilas = conFechas
          ? await client.get('/conversions/filas', { params }).catch(() => null) : null;
        if (cancelado) return;
        if (res.success) {
          setItems(res.data || []);
          setTotal(res.pagination?.total ?? (res.data || []).length);
          if (resFilas?.success) {
            const lista = resFilas.data || [];
            setFilas(lista);
            setTotalFilas(resFilas.pagination?.total ?? lista.length);
            // Pagina fuera de rango --se borro una fila y la lista bajo de 51 a 50
            // estando en la 2--: COUNT(*) OVER() da 0. Se vuelve a la primera.
            if (page > 1 && lista.length === 0) setPage(1);
          } else { setFilas([]); setTotalFilas(0); }
          // Los totales vienen del servidor sobre TODO el filtro; antes se
          // sumaban las filas cargadas y las tarjetas no cuadraban nunca.
          setTotales(res.totales || { importe: 0, pagado: 0, pendiente: 0, iva: 0, facturadas: 0, sinFactura: 0, noRequiereFactura: 0, pendientesDeFacturar: 0, facturasDeAntes: { n: 0, importe: 0 }, facturadoEnPeriodo: { n: 0, importe: 0 }, cobrosDelPeriodo: { matricula: { n: 0, importe: 0 }, cuotas: { n: 0, importe: 0 } }, facturasPorClase: { venta: { n: 0, importe: 0 }, cuota: { n: 0, importe: 0 }, parte: { n: 0, importe: 0 }, suelta: { n: 0, importe: 0 } }, porProyecto: [], cobradoDeMas: { n: 0, importe: 0 } });
        }
      } catch {
        if (cancelado) return;
        setItems([]); setTotal(0); setFilas([]); setTotalFilas(0); setTotales({ importe: 0, pagado: 0, pendiente: 0, iva: 0, facturadas: 0, sinFactura: 0, noRequiereFactura: 0, pendientesDeFacturar: 0, facturasDeAntes: { n: 0, importe: 0 }, facturadoEnPeriodo: { n: 0, importe: 0 }, cobrosDelPeriodo: { matricula: { n: 0, importe: 0 }, cuotas: { n: 0, importe: 0 } }, facturasPorClase: { venta: { n: 0, importe: 0 }, cuota: { n: 0, importe: 0 }, parte: { n: 0, importe: 0 }, suelta: { n: 0, importe: 0 } }, porProyecto: [], cobradoDeMas: { n: 0, importe: 0 } });
      } finally { if (!cancelado) setLoading(false); }
    })();
    return () => { cancelado = true; };
  }, [activeProject?.id, reloadKey, effectiveResponsableId, page, filterCurso, filterCompartidas, rango.from, rango.to]);

  async function abrirCuotas() {
    if (verCuotas) { setVerCuotas(false); return; }
    setVerCuotas(true);
    if (cuotas.length) return;
    setCargandoCuotas(true);
    try {
      const params: Record<string, any> = { from: rango.from, to: rango.to };
      if (activeProject?.id) params.projectId = activeProject.id;
      if (effectiveResponsableId) params.responsableId = effectiveResponsableId;
      // El mismo «Reparto» que la lista y las tarjetas.
      if (filterCompartidas !== 'todas') params.compartidas = filterCompartidas;
      const r = await client.get('/conversions/cuotas', { params });
      setCuotas(r?.success ? (r.data || []) : []);
    } catch { setCuotas([]); }
    finally { setCargandoCuotas(false); }
  }

  const conFechas = Boolean(rango.from && rango.to);
  // Una sola forma de fila, venga de la lista de ventas o de la mezclada.
  const visibleItems = conFechas
    ? filas.map((f: any) => ({
        clave: `${f.tipo}-${f.clave_id}`, tipo: f.tipo, fecha: f.fecha, fecha_de_la_venta: f.fecha_de_la_venta,
        lead_id: f.lead_id, venta_id: f.venta_id, cliente: f.cliente, producto: f.producto,
        total: f.total, pagado: f.pagado, factura: f.factura, factura_no_requerida: f.factura_no_requerida,
        alta_automatica: f.alta_automatica,
        compartida: Boolean(f.compartida),
        estado: f.tipo === 'venta' ? estadoDe(f.total, f.pagado) : (Number(f.pagado) > 0 ? 'pagado' : 'pendiente'),
      }))
    : items.map((r: any) => ({
        clave: `venta-${r.id}`, tipo: 'venta', fecha: r.fecha_conversion || r.fecha_compra, fecha_de_la_venta: r.fecha_conversion,
        lead_id: r.lead_id, venta_id: r.id, cliente: r.lead_nombre, producto: r.producto_contratado,
        total: r.importe_total, pagado: r.importe_pagado, factura: null, factura_no_requerida: false,
        // Estaba a false a mano: sin fechas puestas, una venta repartida entre
        // dos gestoras salia como cualquier otra y parecia que el reparto no se
        // habia guardado. Con fechas si se veia, porque /filas si lo trae.
        alta_automatica: r.alta_automatica,
        compartida: Boolean(r.compartida),
        estado: estadoDe(r.importe_total, r.importe_pagado),
      }));
  const totalLista = conFechas ? totalFilas : total;
  const totalPages = Math.max(1, Math.ceil(totalLista / PER_PAGE));

  return (
    // El recorrido trae cada parte a la vista: en el móvil, por debajo de la barra
    // fija de arriba (h-14), no escondida detrás (#619).
    <Pantalla className="max-sm:[&_[data-recorrido]]:scroll-mt-64">
        <PageHeader
          title={title}
          subtitle={`${subtitlePrefix}${activeProject ? ' en ' + activeProject.nombre : ''}`}
          actions={(
        <>
        {/* Como leer esta pantalla. Casi todas las dudas salen de comparar
            cifras que cuentan cosas distintas: el recorrido las señala una a
            una, encima de la propia pantalla (#619; antes, «Tutoriales»). */}
        <VerRecorrido id="ventas" listo={!loading} />
        {activeProject?.id && (
          <button
            type="button"
            onClick={() => setRegisterOpen(true)}
            data-recorrido="ventas-nueva"
            className="inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-[7px] bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90"
          >
            <Plus size={14} />
            Nueva venta
          </button>
        )}
        {/* Las otras vistas de las ventas (#41): a la vista solo queda «Nueva venta». */}
        <MenuAcciones etiqueta="Otras vistas de las ventas">
          <Link role="menuitem" to="/ventas/analisis" className={OPCION}>Análisis de ventas</Link>
          <Link role="menuitem" to="/ventas/sin-formacion" className={OPCION}>Ventas sin formación</Link>
        </MenuAcciones>
        </>
          )}
        />

      <Suspense fallback={null}>
        <RegisterSaleDialog
          open={registerOpen}
          project={activeProject}
          onClose={() => setRegisterOpen(false)}
          onSaved={() => setReloadKey((k) => k + 1)}
        />
      </Suspense>

      {(
        <div data-recorrido="ventas-filtros" className="flex flex-wrap items-center gap-2 border-b border-border bg-card px-4 py-2.5 lg:px-6">
          {/* Una sola fila: el periodo en un desplegable, «Filtros» con lo demás dentro
              y, por cada filtro puesto, su pastilla con «×». */}
          <SelectorPeriodo id="ingresos" valor={rango} alElegir={setRango} />
          <div ref={filtrosRef} className="relative">
            <Chip
              activo={verFiltros}
              className="max-sm:rounded-full"
              icono={<FunnelSimple size={14} aria-hidden="true" />}
              aria-haspopup="dialog"
              aria-expanded={verFiltros}
              onClick={() => setVerFiltros((v) => !v)}
            >
              Filtros
            </Chip>
            {/* El panel queda montado y oculto: los filtros siguen en la página (y en sus pruebas) aunque esté cerrado. */}
            <>
            <div hidden={!verFiltros}
              role="dialog"
              aria-label="Filtros de las ventas"
              className={`absolute left-0 z-20 mt-1 ${verFiltros ? 'flex' : 'hidden'} w-[min(22rem,calc(100vw-2rem))] flex-col gap-3 rounded-[10px] border border-border bg-card p-3 shadow-popover [&>span]:flex [&>span]:flex-col [&>span]:items-stretch [&>span]:gap-1 [&_label]:text-xs [&_label]:text-muted-foreground [&_select]:h-8 [&_select]:w-full [&_select]:max-w-none [&_input]:h-8 [&_input]:w-full`}
            >
          {isAdmin && gestores.length > 0 && (
            <span className="inline-flex items-center">
              <label htmlFor="ingresos-gestora">Ver ventas de:</label>
              <select
                id="ingresos-gestora"
                value={viewUserId}
                onChange={(e) => setViewUserId(e.target.value)}
                className="h-8 rounded-md border border-border bg-card px-2 text-sm"
              >
                <option value="all">Todas las gestoras</option>
                {gestores.map((g) => (
                  <option key={g.user_id} value={g.user_id}>
                    {g.nombre} · {g.role} ({g.ventas} venta{g.ventas === 1 ? '' : 's'})
                  </option>
                ))}
              </select>
            </span>
          )}
          {cursos.length > 1 && (
            <span className="inline-flex items-center">
              <label htmlFor="ingresos-curso">Curso:</label>
              <select
                id="ingresos-curso"
                value={filterCurso}
                onChange={(e) => setFilterCurso(e.target.value)}
                className="h-8 rounded-md border border-border bg-card px-2 text-sm"
              >
                <option value="all">Todos los cursos</option>
                {cursos.map((c) => <option key={c} value={c}>{decodificarEntidades(c)}</option>)}
              </select>
            </span>
          )}
          <span className="inline-flex items-center">
            <label htmlFor="filtro-compartidas">Reparto:</label>
            <select
              id="filtro-compartidas"
              value={filterCompartidas}
              onChange={(e) => setFiltros({ reparto: e.target.value })}
              className="h-8 rounded-md border border-border bg-card px-2 text-sm"
            >
              <option value="todas">Todas</option>
              <option value="solo">Solo compartidas</option>
              <option value="enteras">Solo de una gestora</option>
            </select>
          </span>
            </div>
            </>
          </div>
          {/* Lo puesto, a la vista: un filtro escondido se olvida puesto. */}
          {viewUserId !== 'all' && (
            <Chip activo onQuitar={() => setViewUserId('all')} quitarEtiqueta="Quitar el filtro de gestora" onClick={() => setVerFiltros(true)}>
              {gestores.find((g) => String(g.user_id) === String(viewUserId))?.nombre || 'Gestora'}
            </Chip>
          )}
          {filterCurso !== 'all' && (
            <Chip activo onQuitar={() => setFilterCurso('all')} quitarEtiqueta="Quitar el filtro de curso" onClick={() => setVerFiltros(true)}>
              {decodificarEntidades(filterCurso).length > 28 ? `${decodificarEntidades(filterCurso).slice(0, 27)}…` : decodificarEntidades(filterCurso)}
            </Chip>
          )}
          {filterCompartidas !== 'todas' && (
            <Chip activo onQuitar={() => setFiltros({ reparto: 'todas' })} quitarEtiqueta="Quitar el filtro de reparto" onClick={() => setVerFiltros(true)}>
              {filterCompartidas === 'solo' ? 'Solo compartidas' : 'Solo de una gestora'}
            </Chip>
          )}
          {(viewUserId !== 'all' || filterCurso !== 'all' || filterCompartidas !== 'todas' || rango.from !== esteMes.from || rango.to !== esteMes.to) && (
            // Limpia también la dirección.
            <button type="button" onClick={() => setFiltros.reset()} className="text-sm text-primary hover:underline">
              Quitar filtros
            </button>
          )}
        </div>
      )}

      {/* Seis en fila solo desde 1536 px: a 1280, con el menú abierto, las cifras
          («14.005,00 €») se cortaban (Diego, 03/12). Y en el móvil, una por fila:
          a 375 px, en dos columnas, «87.600,00 €» se salía de la tarjeta. */}
      {/* Las cifras en la franja de borde a borde, sin cajas ni iconos de colores; el IVA va debajo del importe: lo que
          pide algo (las ventas por facturar) va en ámbar debajo de su cifra. */}
      <FranjaCifras etiqueta="Resumen de las ventas" recorrido="ventas-tarjetas">
        <CifraVenta label="Ventas" value={String(total)} />
        {/* Las mensualidades: dinero que entra este mes de algo que YA estaba
            vendido, asi que no es una venta nueva y no puede sumarse con ellas.
            Solo con un periodo elegido: sin fechas no significa nada. */}
        {(rango.from && rango.to) && (
          <div data-recorrido="ventas-cuotas-facturadas">
            <CifraVenta
              ayuda="Facturas con etiqueta CUOTA emitidas en estas fechas: las mismas que se ven en Facturación con este filtro"
              label="Cuotas facturadas"
              value={fmt(totales.facturasPorClase.cuota.importe)}
              nota={totales.facturasPorClase.cuota.n > 0
                ? `${totales.facturasPorClase.cuota.n} ${totales.facturasPorClase.cuota.n === 1 ? 'cuota' : 'cuotas'}`
                : null}
            />
          </div>
        )}
        {/* Ventas por facturas: cuantas de estas ventas tienen factura.
            El detalle va en el texto que sale al pasar el raton, que es donde
            lo pidio Diego — la tarjeta enseña la proporcion de un vistazo. */}
        <div data-recorrido="ventas-por-facturar">
          <CifraVenta
            ayuda={`${totales.facturadas} ventas facturadas · ${totales.noRequiereFactura} no necesitan factura · ${totales.pendientesDeFacturar} pendientes de facturar`}
            label="Ventas por facturas"
            value={`${totales.facturadas} / ${total}`}
            /* El aviso solo cuando hay algo que HACER: contar tambien las
               marcadas «no requiere factura» tapaba la unica cifra que importa. */
            nota={totales.pendientesDeFacturar > 0
              ? `${totales.pendientesDeFacturar} por facturar` : null}
            notaAviso
          />
        </div>
        {/* Se llamaba «Facturado» y NO es lo facturado: es la suma del importe
            de las ventas del periodo. Por eso Ventas y Facturacion parecian
            contradecirse. Ahora dice lo que es. */}
        <CifraVenta label="Importe vendido" value={fmt(totales.importe)}
          nota={`IVA aprox. ${fmt(totales.iva)}`}
          ayuda="Suma del importe de las ventas de estas fechas. No es lo que se facturó: una venta a plazos se factura por cobros, mes a mes." />
        <CifraVenta label="Cobrado de esas ventas" value={fmt(totales.pagado)}
          ayuda="Lo pagado de esas ventas hasta hoy, no lo cobrado dentro de estas fechas. Una venta de julio que sigue pagando cuotas suma aquí entera." />
      </FranjaCifras>

      {/* Avisos de borde a borde, sin caja (gemela del 360). */}
      <div className="empty:hidden">

      {/* #692: «Cobrado» y «Pagado» salen ya de los pagos registrados, como en
          Análisis y en el ranking. Si alguna venta suma más pagos que su
          importe, se dice aquí en vez de dejar que se compense con otras. */}
      {(totales.cobradoDeMas?.n ?? 0) > 0 && (
        <p role="note" className="border-b border-border bg-warning-soft px-4 py-2.5 text-xs text-warning-soft-foreground lg:px-6">
          <strong>{totales.cobradoDeMas.n}</strong>{' '}
          {totales.cobradoDeMas.n === 1 ? 'venta de estas tiene' : 'ventas de estas tienen'} pagos por encima de su importe:{' '}
          <strong>{fmt(totales.cobradoDeMas.importe)}</strong> de más. Suele ser un cobro repetido o un importe mal puesto.
        </p>
      )}


      {/* Con una empresa elegida: en que campus hubo ventas y cuotas. La suma
          de cada columna es la tarjeta de arriba; si no, es un fallo. */}
      {activeIssuer && (totales.porProyecto || []).length > 0 && (
        <div data-recorrido="ventas-por-proyecto" className="border-b border-border bg-card overflow-hidden">
          <div className="px-4 py-3 border-b border-border flex items-center justify-between lg:px-6">
            <span className="text-sm font-semibold">Por proyecto · {activeIssuer.nombre}</span>
            <span className="text-xs text-muted-foreground">{totales.porProyecto.length} con movimiento</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 text-xs text-muted-foreground">
                <tr>
                  <th className="text-left px-4 py-2 font-semibold">Proyecto</th>
                  <th className="text-right px-4 py-2 font-semibold">Ventas</th>
                  <th className="text-right px-4 py-2 font-semibold">Importe vendido</th>
                  <th className="text-right px-4 py-2 font-semibold">Cuotas facturadas</th>
                  <th className="text-right px-4 py-2 font-semibold">Importe cuotas</th>
                </tr>
              </thead>
              <tbody>
                {totales.porProyecto.map((p: any) => (
                  <tr key={p.project_id} className="border-t border-border hover:bg-muted/30 cursor-pointer"
                    title="Ver solo este proyecto" onClick={() => switchProject(p.project_id)}>
                    <td className="px-4 py-2 font-medium">{p.nombre}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{p.ventas.n}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{fmt(p.ventas.importe)}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{p.cuotas.n}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{fmt(p.cuotas.importe)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-muted/30 text-xs font-semibold">
                <tr>
                  <td className="px-4 py-2">Total</td>
                  <td className="px-4 py-2 text-right tabular-nums">{totales.porProyecto.reduce((s: number, p: any) => s + p.ventas.n, 0)}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{fmt(totales.porProyecto.reduce((s: number, p: any) => s + p.ventas.importe, 0))}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{totales.porProyecto.reduce((s: number, p: any) => s + p.cuotas.n, 0)}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{fmt(totales.porProyecto.reduce((s: number, p: any) => s + p.cuotas.importe, 0))}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {/* Lo unico que hay que HACER: las ventas que esperan factura. */}
      {totales.pendientesDeFacturar > 0 && (
        <div data-recorrido="ventas-esperan-factura" className="border-b border-border bg-warning-soft px-4 py-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 lg:px-6">
          <p className="text-sm text-warning-soft-foreground"
            title={totales.noRequiereFactura > 0 ? `Otras ${totales.noRequiereFactura} sin factura están marcadas «no requiere factura»` : 'Las demás están facturadas'}>
            <strong>{totales.pendientesDeFacturar}</strong>{' '}
            {totales.pendientesDeFacturar === 1 ? 'venta de estas fechas espera factura' : 'ventas de estas fechas esperan factura'}.
          </p>
          <button type="button" onClick={() => navigate('/accounting/facturas')}
            className="ml-auto text-sm font-medium text-warning-soft-foreground underline underline-offset-2 hover:no-underline">
            Ir a facturarlas
          </button>
        </div>
      )}

      {/*
        Por que Facturacion enseña mas filas que esta pantalla en el mismo dia.

        Es la duda de Diego del 09/09 —«pongo ventas del 8 al 8 y sale 1»— y la
        respuesta era que esa pantalla contaba bien: ese dia hubo una venta nueva
        y dos facturas, porque la otra era una cuota de una venta de julio. Una
        venta a plazos emite una factura por cada cobro, y esas facturas caen en
        el mes en que se cobran, no en el que se vendio.

        Solo sale cuando de verdad hay descuadre que explicar.
      */}
      {totales.facturasDeAntes?.n > 0 && (
        <details data-recorrido="ventas-facturas-de-antes" className="group border-b border-border px-4 lg:px-6">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 py-2 text-sm [&::-webkit-details-marker]:hidden">
            <CaretRight size={14} aria-hidden="true" className="shrink-0 text-muted-foreground transition-transform group-open:rotate-90" />
            <span className="font-medium">Facturas que no son de estas ventas</span>
            <span className="tabular-nums text-muted-foreground">{totales.facturasDeAntes.n}</span>
            <span className="ml-auto whitespace-nowrap font-medium tabular-nums">{fmt(totales.facturasDeAntes.importe)}</span>
          </summary>
          <div className="pb-3">
          <p className="max-w-[70ch] text-sm text-muted-foreground">
            Una venta a plazos emite una factura por cada cobro, en el mes en que se cobra. Por eso
            Facturación enseña más filas que Ventas en las mismas fechas.
          </p>
          {/* El reparto de Facturacion, TAL CUAL: los mismos numeros que se ven
              alli con este filtro. Si no coinciden, es un fallo. */}
          {totales.facturadoEnPeriodo?.n > 0 && (
            <p className="mt-1 max-w-[70ch] text-sm text-muted-foreground">
              En estas fechas se emitieron <strong>{totales.facturadoEnPeriodo.n}</strong>{' '}
              {totales.facturadoEnPeriodo.n === 1 ? 'factura' : 'facturas'} por{' '}
              <strong>{fmt(totales.facturadoEnPeriodo.importe)}</strong>:{' '}
              <strong>{totales.facturasPorClase.venta.n}</strong> de venta nueva,{' '}
              <strong>{totales.facturasPorClase.cuota.n}</strong> {totales.facturasPorClase.cuota.n === 1 ? 'cuota' : 'cuotas'}
              {totales.facturasPorClase.parte.n > 0 && <>, <strong>{totales.facturasPorClase.parte.n}</strong> de la misma venta</>}
              {totales.facturasPorClase.suelta.n > 0 && <>, <strong>{totales.facturasPorClase.suelta.n}</strong> sin venta detrás</>}.
              {' '}Y se vendieron <strong>{total}</strong> {total === 1 ? 'venta' : 'ventas'} por{' '}
              <strong>{fmt(totales.importe)}</strong>.
              {totales.facturasPorClase.cuota.n > 0 && (
                <>
                  {' '}
                  <button type="button" onClick={abrirCuotas}
                    className="font-semibold text-primary hover:underline">
                    {verCuotas ? 'Ocultar las cuotas' : 'Ver las cuotas'}
                  </button>
                </>
              )}
            </p>
          )}

          {verCuotas && (
            <div className="mt-2 -mx-4 border-y border-border bg-card overflow-x-auto lg:-mx-6 [&_td:first-child]:pl-4 [&_th:first-child]:pl-4 lg:[&_td:first-child]:pl-6 lg:[&_th:first-child]:pl-6">
              {cargandoCuotas ? (
                <p className="p-3 text-xs text-muted-foreground">Cargando…</p>
              ) : cuotas.length === 0 ? (
                <p className="p-3 text-xs text-muted-foreground">No se pudo cargar el detalle.</p>
              ) : (
                <table className="w-full text-xs">
                  <thead className="bg-muted/40 text-muted-foreground">
                    <tr>
                      <th className="text-left font-medium px-3 py-2">Factura</th>
                      <th className="text-left font-medium px-3 py-2">Emitida</th>
                      <th className="text-left font-medium px-3 py-2">Cliente</th>
                      <th className="text-left font-medium px-3 py-2 hidden md:table-cell">Formación</th>
                      <th className="text-left font-medium px-3 py-2 whitespace-nowrap">Venta de</th>
                      <th className="text-right font-medium px-3 py-2">Importe</th>
                      <th className="text-left font-medium px-3 py-2 whitespace-nowrap">Cobrada</th>
                    </tr>
                  </thead>
                  <tbody>
                    {cuotas.map((q: any) => (
                      <tr key={q.factura_id} className="border-t border-border">
                        <td className="px-3 py-1.5 font-medium whitespace-nowrap">{q.factura}</td>
                        <td className="px-3 py-1.5 whitespace-nowrap">{formatDate(q.fecha)}</td>
                        <td className="px-3 py-1.5">{q.cliente || 'Sin nombre'}</td>
                        <td className="px-3 py-1.5 hidden md:table-cell max-w-[280px] truncate"
                          title={decodificarEntidades(q.producto) || ''}>{decodificarEntidades(q.producto) || '—'}</td>
                        <td className="px-3 py-1.5 whitespace-nowrap text-muted-foreground">
                          {formatDate(q.fecha_de_la_venta)}
                        </td>
                        <td className="px-3 py-1.5 text-right tabular-nums font-medium">{fmt(q.importe)}</td>
                        <td className="px-3 py-1.5 whitespace-nowrap text-muted-foreground">
                          {/* El dia del cobro solo si no es el de la factura: es
                              el dato que explica por que otra pantalla la
                              contaria otro dia. */}
                          {q.cobro_fecha
                            ? (String(q.cobro_fecha).slice(0, 10) === String(q.fecha).slice(0, 10)
                                ? 'el mismo día'
                                : formatDate(q.cobro_fecha))
                            : <span className="text-warning-soft-foreground font-semibold">Sin cobro apuntado</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}
          </div>
        </details>
      )}

      </div>

      {/* La lista, sin caja: de borde a borde, con la primera columna a 24 del borde. */}
      {loading ? (
        <div className="px-4 lg:px-6"><SkeletonTable rows={5} columns={6} /></div>
      ) : visibleItems.length === 0 ? (
        <div className="border-y border-border bg-card">
          <EmptyState icon={CurrencyEur} title={conFechas ? 'Sin ventas ni cuotas en estas fechas' : 'Sin ventas'} description={conFechas ? 'Ni se vendió ni se facturó ninguna cuota en el periodo elegido' : 'Las conversiones aparecerán aquí cuando un lead compre'} />
        </div>
      ) : (
        <div data-recorrido="ventas-lista" className="border-y border-border bg-card overflow-hidden lg:[&_td:first-child]:pl-6 lg:[&_th:first-child]:pl-6 lg:[&_td:last-child]:pr-6 lg:[&_th:last-child]:pr-6">
          {/* Desktop table */}
          <div className="hidden md:block overflow-x-auto">
            <Tabla envolver={false} className="tabla-cifras">
              <thead>
                <tr>
                  <Th>Cliente y programa</Th>
                  <Th>Fecha</Th>
                  {/* Que es cada fila. Diego: «ahi abajo debe de decirme cual
                      es cuota y cual es venta». */}
                  <Th>Tipo</Th>
                  <Th numero>Total</Th>
                  <Th numero>Pagado</Th>
                  <Th>Factura</Th>
                  <Th>Estado</Th>
                  <Th />
                </tr>
              </thead>
              <tbody>
                {/* La fila abre la VENTA (plan de cuotas, cobros, facturas), no el prospecto: había que
                    buscar una flechita para llegar (Diego, 03/12). Al prospecto se va desde la venta,
                    con «Ficha del cliente». */}
                {visibleItems.map((r: any) => (
                  <Fila key={r.clave} className="cursor-pointer" title={r.venta_id ? 'Abrir la venta' : 'Abrir la ficha del prospecto'}
                    onClick={() => navigate(r.venta_id ? `/ventas/${r.venta_id}` : `/leads/${r.lead_id}`)}>
                    <Td className="py-2">
                      <Persona nombre={r.cliente} debajo={decodificarEntidades(r.producto) || 'Sin programa'} anchoClassName="max-w-44 xl:max-w-48 2xl:max-w-96" />
                    </Td>
                    <Td className="text-muted-foreground">{formatDate(r.fecha)}</Td>
                    <Td>
                      <Tipo tipo={r.tipo} compartida={r.compartida} />
                      {esAltaAutomatica(r) && <div className="text-xs text-tenue">{sinGestor(r)}</div>}
                      {r.tipo !== 'venta' && r.fecha_de_la_venta && (
                        <div className="text-xs text-tenue whitespace-nowrap">Venta del {formatDate(r.fecha_de_la_venta)}</div>
                      )}
                    </Td>
                    <Td numero className="font-medium">{fmt(r.total)}</Td>
                    <Td numero>{fmt(r.pagado)}</Td>
                    <Td className="text-xs">
                      {r.factura
                        ? <span className="text-muted-foreground">{r.factura}</span>
                        : r.factura_no_requerida
                          ? <span className="text-tenue">No requiere</span>
                          : <span className="text-warning-soft-foreground">Sin factura</span>}
                    </Td>
                    <Td>
                      <Situacion r={r} />
                    </Td>
                    <Td className="text-right">
                      {/* «Crear link de pago» y «Generar plan de pago» en cada venta por cobrar (Diego, 19/11). */}
                      {r.venta_id && r.estado !== 'pagado' && (
                        <AccionesCobroVenta compacto leadId={r.lead_id} conversionId={r.venta_id} />
                      )}
                    </Td>
                  </Fila>
                ))}
              </tbody>
            </Tabla>
          </div>

          {/* Mobile cards */}
          <div className="md:hidden divide-y divide-border">
            {visibleItems.map((r: any) => (
              <button key={r.clave} type="button" onClick={() => navigate(r.venta_id ? `/ventas/${r.venta_id}` : `/leads/${r.lead_id}`)} className="grid w-full grid-cols-[32px_minmax(0,1fr)_auto] items-baseline gap-x-3 gap-y-0.5 px-4 py-3 text-left hover:bg-muted/30 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                  <Iniciales nombre={r.cliente} neutro className="row-span-3 self-start" />
                  <span className="min-w-0 text-sm font-medium break-words">{r.cliente || 'Sin nombre'}</span>
                  <span className="text-right text-sm font-semibold tabular-nums">{fmt(r.total)}</span>
                  <span className="truncate text-xs text-muted-foreground">{decodificarEntidades(r.producto) || '—'}</span>
                  <span className={`text-right text-xs ${r.estado === 'pagado' ? 'text-muted-foreground' : 'font-medium text-warning-soft-foreground'}`}>
                    {r.estado === 'pagado' ? 'Pagado' : r.estado === 'parcial' ? `Faltan ${euros(Number(r.total || 0) - Number(r.pagado || 0))}` : 'Sin cobrar'}
                  </span>
                  <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-xs text-tenue">
                    {formatDate(r.fecha)}{r.factura ? ` · ${r.factura}` : ''}
                    {/* Una venta es lo normal y no se dice; la cuota, la misma venta y la compartida, sí. */}
                    {(r.tipo !== 'venta' || r.compartida) && <Tipo tipo={r.tipo} compartida={r.compartida} />}
                    {esAltaAutomatica(r) && <span>{sinGestor(r)}</span>}
                  </span>
              </button>
            ))}
          </div>

          {totalPages > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-t border-border text-sm lg:px-6">
              <span className="text-muted-foreground whitespace-nowrap">
                {(page - 1) * PER_PAGE + 1}–{Math.min(page * PER_PAGE, totalLista)} de {totalLista}
              </span>
              <div className="flex items-center gap-2">
                <button type="button" disabled={page <= 1} onClick={() => setPage((v) => Math.max(1, v - 1))}
                  className="h-8 px-3 rounded-md border border-border disabled:opacity-40 hover:bg-muted">Anterior</button>
                <span className="text-muted-foreground tabular-nums whitespace-nowrap">{page} / {totalPages}</span>
                <button type="button" disabled={page >= totalPages} onClick={() => setPage((v) => Math.min(totalPages, v + 1))}
                  className="h-8 px-3 rounded-md border border-border disabled:opacity-40 hover:bg-muted">Siguiente</button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* La meta, los programas y el equipo, detrás de la lista: aquí se viene a ver las ventas. */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 px-4 py-6 lg:px-6">
        <Suspense fallback={null}>
          <MyGoalCard projectId={activeProject?.id} />
        </Suspense>
        <Suspense fallback={null}>
          <TopProductsCard projectId={activeProject?.id}
            from={rango.from || null} to={rango.to || null}
            responsableId={effectiveResponsableId} compartidas={filterCompartidas === 'todas' ? null : filterCompartidas} days={null} limit={5} title={effectiveResponsableId ? `Programas vendidos por ${gestores.find(g => g.user_id === effectiveResponsableId)?.nombre || 'gestor'}` : 'Programas más vendidos'} />
        </Suspense>
      </div>

      {isAdmin && (
        <div className="px-4 pb-6 lg:px-6">
        <Suspense fallback={null}>
          {/* El mes ES el del filtro de arriba. Sin pasarlo, la tabla cogia
              siempre el mes en curso: con el filtro en agosto decia
              «Equipo de ventas — 2026-09» y todos a cero (#100 · 4). */}
          <GestoresStatsTable projectId={activeProject?.id}
            periodo={mesDe(rango.from, rango.to)}
            from={rango.from || null} to={rango.to || null} canEdit={true} />
        </Suspense>
        </div>
      )}
    </Pantalla>
  );
}
