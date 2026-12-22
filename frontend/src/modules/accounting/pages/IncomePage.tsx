import { useEffect, useState, lazy, Suspense } from 'react';
import RangoRapido, { rangoDe } from '@/shared/components/ui/RangoRapido';
import { useNavigate } from 'react-router-dom';
import client from '@/shared/api/client';
import { useProjectContext } from '@/contexts/ProjectContext';
import usePermission from '@/shared/hooks/usePermission';
import PageHeader from '@/shared/components/ui/PageHeader';
import EmptyState from '@/shared/components/ui/EmptyState';
import SkeletonTable from '@/shared/components/ui/SkeletonTable';
import { CurrencyEur, Plus } from '@phosphor-icons/react';
// El recorrido guiado de la pantalla (CRM-ISEIE#619): sustituye a «Tutoriales».
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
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
  return new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(n || 0));
}
const PER_PAGE = 50;

/*
  Los atajos de fecha.

  Los pinta y los calcula `RangoRapido`, el componente compartido. Esta pantalla
  tenía su propia copia de los seis —con las mismas cuentas escritas otra vez—
  Y ADEMÁS el componente, así que salían dos filas de «Hoy · Ayer · …» (#234,
  igual que Ventas en el #223). Queda una, la del componente.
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

/* La etiqueta de cada fila de la lista: lo que es, no solo lo que vale. */
function Tipo({ tipo, compartida }: { tipo: string; compartida?: boolean }) {
  const base = 'inline-block px-1.5 py-0.5 rounded text-[9px] font-bold whitespace-nowrap';
  const etiqueta = tipo === 'cuota'
    ? <span className={`${base} bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300`}>CUOTA</span>
    : tipo === 'parte'
      ? <span className={`${base} bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300`}>MISMA VENTA</span>
      : <span className={`${base} bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300`}>VENTA</span>;
  if (!compartida) return etiqueta;
  // Atendida entre dos gestoras: cada una cuenta su parte. Se dice aqui para
  // que un 2,5 en el equipo no parezca un error de la pantalla.
  return (
    <span className="inline-flex items-center gap-1">
      {etiqueta}
      <span
        className={`${base} bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300`}
        title="Venta repartida entre dos gestoras. Cada una suma su parte."
      >
        COMPARTIDO
      </span>
    </span>
  );
}

/** Una cifra del resumen de ventas: nombre, cifra y, si hace falta, una nota debajo.
    Sin envoltorio propio: el grupo de cada cifra es el `div` que la lleva en la lista. */
function CifraVenta({ label, value, nota = null, notaAviso = false }: { label: string; value: string; nota?: string | null; notaAviso?: boolean }) {
  return (
    <>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-xl font-semibold tabular-nums break-words">{value}</dd>
      {nota && (
        <dd className={`text-xs font-medium ${notaAviso ? 'text-warning-soft-foreground' : 'text-muted-foreground'}`}>{nota}</dd>
      )}
    </>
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
        compartida: Boolean(r.compartida),
        estado: estadoDe(r.importe_total, r.importe_pagado),
      }));
  const totalLista = conFechas ? totalFilas : total;
  const totalPages = Math.max(1, Math.ceil(totalLista / PER_PAGE));

  return (
    // El recorrido trae cada parte a la vista: en el móvil, por debajo de la barra
    // fija de arriba (h-14), no escondida detrás (#619).
    <div className="space-y-5 pb-8 [&_[data-recorrido]]:scroll-mt-20 lg:[&_[data-recorrido]]:scroll-mt-4">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <PageHeader
          title={title}
          subtitle={`${subtitlePrefix}${activeProject ? ' en ' + activeProject.nombre : ''}`}
        />
        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
        {/* Como leer esta pantalla. Casi todas las dudas salen de comparar
            cifras que cuentan cosas distintas: el recorrido las señala una a
            una, encima de la propia pantalla (#619; antes, «Tutoriales»). */}
        <VerRecorrido id="ventas" listo={!loading} />
        <button
          type="button"
          onClick={() => navigate('/ventas/analisis')}
          className="inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-md border border-border text-sm font-semibold hover:bg-muted"
        >
          Análisis
        </button>
        {/* «Sin formación» (#41): las ventas que no dicen de qué formación son. */}
        <button
          type="button"
          onClick={() => navigate('/ventas/sin-formacion')}
          className="inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-md border border-border text-sm font-semibold hover:bg-muted"
        >
          Sin formación
        </button>
        {activeProject?.id && (
          <button
            type="button"
            onClick={() => setRegisterOpen(true)}
            data-recorrido="ventas-nueva"
            className="inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 self-start sm:self-auto"
          >
            <Plus size={14} weight="bold" />
            Nueva venta
          </button>
        )}
        </div>
      </div>

      <Suspense fallback={null}>
        <RegisterSaleDialog
          open={registerOpen}
          project={activeProject}
          onClose={() => setRegisterOpen(false)}
          onSaved={() => setReloadKey((k) => k + 1)}
        />
      </Suspense>

      {(
        <div data-recorrido="ventas-filtros" className="bg-card border border-border rounded-lg p-3 flex items-center gap-3 flex-wrap">
          {isAdmin && gestores.length > 0 && (
            <span className="inline-flex flex-wrap items-center gap-2">
              <label className="text-xs font-semibold text-muted-foreground">Ver ventas de:</label>
              <select
                value={viewUserId}
                onChange={(e) => setViewUserId(e.target.value)}
                className="h-9 px-3 rounded-md border border-border bg-card text-sm font-medium min-w-[200px]"
              >
                <option value="all">— Todas (vista general) —</option>
                {gestores.map((g) => (
                  <option key={g.user_id} value={g.user_id}>
                    {g.nombre} · {g.role} ({g.ventas} venta{g.ventas === 1 ? '' : 's'})
                  </option>
                ))}
              </select>
            </span>
          )}
          {cursos.length > 1 && (
            <span className="inline-flex flex-wrap items-center gap-2">
              <label className="text-xs font-semibold text-muted-foreground">Curso:</label>
              <select
                value={filterCurso}
                onChange={(e) => setFilterCurso(e.target.value)}
                className="h-9 px-3 rounded-md border border-border bg-card text-sm font-medium min-w-[200px] max-w-[320px]"
              >
                <option value="all">— Todos los cursos —</option>
                {cursos.map((c) => <option key={c} value={c}>{decodificarEntidades(c)}</option>)}
              </select>
            </span>
          )}
          {/* Etiqueta y desplegable juntos (UX 28/11, #886): sueltos, al
              partirse la fila «Reparto:» se quedaba al final de una y el
              desplegable saltaba a la siguiente. */}
          <span className="inline-flex items-center gap-2">
            <label className="text-xs font-semibold text-muted-foreground" htmlFor="filtro-compartidas">Reparto:</label>
            <select
              id="filtro-compartidas"
              value={filterCompartidas}
              onChange={(e) => setFiltros({ reparto: e.target.value })}
              className="h-9 px-3 rounded-md border border-border bg-card text-sm font-medium"
            >
              <option value="todas">Todas</option>
              <option value="solo">Solo compartidas</option>
              <option value="enteras">Solo de una gestora</option>
            </select>
          </span>
          {/* Igual que «Reparto:» (#886): cada etiqueta con su control. Sueltas, en
              el móvil «Ver ventas de:» y «Desde:» se quedaban al final de una fila
              y su desplegable o su fecha saltaban a la siguiente (QA de CRM#1240). */}
          <span className="inline-flex items-center gap-2">
            <label className="text-xs font-semibold text-muted-foreground">Desde:</label>
            <input type="date" value={rango.from} onChange={(e) => setRango({ ...rango, from: e.target.value })}
              className="h-9 px-2 rounded-md border border-border bg-card text-sm" />
          </span>
          <span className="inline-flex items-center gap-2">
            <label className="text-xs font-semibold text-muted-foreground">Hasta:</label>
            <input type="date" value={rango.to} onChange={(e) => setRango({ ...rango, to: e.target.value })}
              className="h-9 px-2 rounded-md border border-border bg-card text-sm" />
          </span>
          {(viewUserId !== 'all' || filterCurso !== 'all' || filterCompartidas !== 'todas' || rango.from !== esteMes.from || rango.to !== esteMes.to) && (
            // Limpia también la dirección.
            <button type="button" onClick={() => setFiltros.reset()} className="text-[11px] text-primary hover:underline">
              Quitar filtros
            </button>
          )}

          {/* Atajos. Van en su propia fila y ocupando el ancho para que no
              queden escondidos al final de una fila larga de filtros. */}
          <div className="basis-full flex flex-wrap items-center gap-1.5 pt-1">
            <span className="text-xs font-semibold text-muted-foreground mr-0.5">Rápido:</span>
            {/* Una sola fila de atajos: la del componente compartido, que ya dice
                al pasar por encima el periodo exacto que coge. */}
            <RangoRapido valor={rango} alElegir={setRango} />
          </div>
        </div>
      )}

      {/* Seis en fila solo desde 1536 px: a 1280, con el menú abierto, las cifras
          («14.005,00 €») se cortaban (Diego, 03/12). Y en el móvil, una por fila:
          a 375 px, en dos columnas, «87.600,00 €» se salía de la tarjeta. */}
      {/* Las seis cifras en un solo panel, sin seis cajas con iconos de colores: lo que
          pide algo (las ventas por facturar) va en ámbar debajo de su cifra. */}
      <dl data-recorrido="ventas-tarjetas" className="grid grid-cols-1 min-[420px]:grid-cols-2 md:grid-cols-3 2xl:grid-cols-6 gap-x-8 gap-y-5 rounded-lg border border-border bg-card px-5 py-4">
        <div><CifraVenta label="Ventas" value={String(total)} /></div>
        {/* Las mensualidades: dinero que entra este mes de algo que YA estaba
            vendido, asi que no es una venta nueva y no puede sumarse con ellas.
            Solo con un periodo elegido: sin fechas no significa nada. */}
        {(rango.from && rango.to) && (
          <div data-recorrido="ventas-cuotas-facturadas" title={`Facturas con etiqueta CUOTA emitidas en estas fechas: las mismas que se ven en Facturación con este filtro`}>
            <CifraVenta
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
        <div data-recorrido="ventas-por-facturar" title={`${totales.facturadas} ventas facturadas · ${totales.noRequiereFactura} no necesitan factura · ${totales.pendientesDeFacturar} pendientes de facturar`}>
          <CifraVenta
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
            de las ventas del periodo. El 8/9 en ISEIH decia 200 € cuando ese
            dia se emitieron 317,50 € en facturas, y por eso Ventas y
            Facturacion parecian contradecirse. Ahora dice lo que es. */}
        <CifraVenta label="Importe vendido" value={fmt(totales.importe)}
          nota={!esIA ? `IVA aprox. ${fmt(totales.iva)}` : null}
          ayuda="Suma del importe de las ventas de estas fechas. No es lo que se facturó: una venta a plazos se factura por cobros, mes a mes." />
        <CifraVenta label="Cobrado de esas ventas" value={fmt(totales.pagado)}
          ayuda="Lo pagado de esas ventas hasta hoy, no lo cobrado dentro de estas fechas. Una venta de julio que sigue pagando cuotas suma aquí entera." />
        {/* El IVA de una suscripcion de 9,99 EUR no se mira a diario: esta
            en Facturacion cuando haga falta. */}
      </FranjaCifras>

      {/* Avisos, metas y equipo: con el borde de la página y 24 entre bloques (pasada 2). */}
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
            <span className="text-[11px] text-muted-foreground">{totales.porProyecto.length} con movimiento</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 text-[11px] text-muted-foreground">
                <tr>
                  <th className="text-left px-4 py-2 font-bold">Proyecto</th>
                  <th className="text-right px-4 py-2 font-bold">Ventas</th>
                  <th className="text-right px-4 py-2 font-bold">Importe vendido</th>
                  <th className="text-right px-4 py-2 font-bold">Cuotas facturadas</th>
                  <th className="text-right px-4 py-2 font-bold">Importe cuotas</th>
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

      {/* Lo unico que hay que HACER: las ventas que esperan factura. Lleva a la
          pantalla donde se emiten, que cuenta exactamente lo mismo. */}
      {!esIA && totales.pendientesDeFacturar > 0 && (
        <div data-recorrido="ventas-esperan-factura" className="border-b border-border bg-warning-soft px-4 py-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 lg:px-6">
          <p className="text-sm text-warning-soft-foreground">
            <strong>{totales.pendientesDeFacturar}</strong>{' '}
            {totales.pendientesDeFacturar === 1 ? 'venta de estas fechas espera factura' : 'ventas de estas fechas esperan factura'}.
          </p>
          <p className="text-xs text-amber-800 dark:text-amber-300">
            Las {totales.noRequiereFactura > 0 ? `otras ${totales.noRequiereFactura} sin factura están marcadas «no requiere factura»` : 'demás están facturadas'}.
          </p>
          <button type="button" onClick={() => navigate('/accounting/facturas')}
            className="ml-auto text-xs font-semibold text-amber-900 dark:text-amber-200 underline hover:no-underline">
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
        <div data-recorrido="ventas-facturas-de-antes" className="border-b border-border px-4 py-3 lg:px-6">
          <p className="text-sm">
            <strong>{totales.facturasDeAntes.n}</strong>{' '}
            {totales.facturasDeAntes.n === 1 ? 'factura de este periodo no es de una venta de este periodo' : 'facturas de este periodo no son de ventas de este periodo'}
            {' '}({fmt(totales.facturasDeAntes.importe)}).
          </p>
          <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed max-w-[90ch]">
            Son cuotas de ventas anteriores: una venta a plazos emite una factura por
            cada cobro, y esa factura cae en el mes en que se cobra. Por eso Facturación
            enseña más filas que Ventas en las mismas fechas — aquí se cuentan
            <strong> ventas</strong>, allí <strong>facturas</strong>. Las dos cifras son correctas.
          </p>
          {/* El reparto de Facturacion, TAL CUAL: los mismos numeros que se ven
              alli con este filtro. Si no coinciden, es un fallo. */}
          {totales.facturadoEnPeriodo?.n > 0 && (
            <p className="text-xs text-muted-foreground mt-1">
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
                <p className="p-3 text-xs text-muted-foreground">cargando…</p>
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
                            : <span className="text-amber-700 dark:text-amber-400 font-semibold">sin cobro apuntado</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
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
        <Suspense fallback={null}>
          {/* El mes ES el del filtro de arriba. Sin pasarlo, la tabla cogia
              siempre el mes en curso: con el filtro en agosto decia
              «Equipo de ventas — 2026-09» y todos a cero (#100 · 4). */}
          <GestoresStatsTable projectId={activeProject?.id}
            periodo={mesDe(rango.from, rango.to)}
            from={rango.from || null} to={rango.to || null} canEdit={true} />
        </Suspense>
      )}

      {loading ? (
        <SkeletonTable rows={5} columns={6} />
      ) : visibleItems.length === 0 ? (
        <div className="bg-card border border-border rounded-lg overflow-hidden">
          <EmptyState icon={CurrencyEur} title={conFechas ? 'Sin ventas ni cuotas en estas fechas' : 'Sin ventas'} description={conFechas ? 'Ni se vendió ni se facturó ninguna cuota en el periodo elegido' : 'Las conversiones aparecerán aquí cuando un lead compre'} />
        </div>
      ) : (
        <div data-recorrido="ventas-lista" className="bg-card border border-border rounded-lg overflow-hidden">
          {/* Desktop table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="tabla-cifras w-full text-sm">
              <thead className="bg-muted/50 text-[11px] text-muted-foreground">
                <tr>
                  <th className="text-left px-4 py-2.5 font-bold">Fecha</th>
                  {/* Que es cada fila. Diego: «ahi abajo debe de decirme cual
                      es cuota y cual es venta». */}
                  <th className="text-left px-4 py-2.5 font-bold">Tipo</th>
                  <th className="text-left px-4 py-2.5 font-bold">Cliente</th>
                  <th className="text-left px-4 py-2.5 font-bold">Producto</th>
                  <th className="text-right px-4 py-2.5 font-bold">Total</th>
                  <th className="text-right px-4 py-2.5 font-bold">Pagado</th>
                  <th className="text-left px-4 py-2.5 font-bold">Factura</th>
                  <th className="text-left px-4 py-2.5 font-bold">Estado</th>
                  <th className="px-4 py-2.5"></th>
                </tr>
              </thead>
              <tbody>
                {/* La fila abre la VENTA (plan de cuotas, cobros, facturas), no el prospecto: había que
                    buscar una flechita para llegar (Diego, 03/12). Al prospecto se va desde la venta,
                    con «Ficha del cliente». */}
                {visibleItems.map((r: any) => (
                  <tr key={r.clave} className="border-b last:border-0 hover:bg-muted/30 cursor-pointer" title={r.venta_id ? 'Abrir la venta' : 'Abrir la ficha del prospecto'}
                    onClick={() => navigate(r.venta_id ? `/ventas/${r.venta_id}` : `/leads/${r.lead_id}`)}>
                    <td className="px-4 py-3 text-muted-foreground whitespace-nowrap">{formatDate(r.fecha)}</td>
                    <td className="px-4 py-3">
                      <Tipo tipo={r.tipo} compartida={r.compartida} />
                      {r.tipo !== 'venta' && r.fecha_de_la_venta && (
                        <div className="text-[10px] text-muted-foreground whitespace-nowrap">venta del {formatDate(r.fecha_de_la_venta)}</div>
                      )}
                    </td>
                    <td className="px-4 py-3 font-semibold">{r.cliente || 'Sin nombre'}</td>
                    <td className="px-4 py-3">{decodificarEntidades(r.producto) || '—'}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{fmt(r.total)}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-green-600 dark:text-green-400">{fmt(r.pagado)}</td>
                    <td className="px-4 py-3 text-xs whitespace-nowrap">
                      {r.factura
                        ? <span className="font-mono">{r.factura}</span>
                        : r.factura_no_requerida
                          ? <span className="text-muted-foreground">no requiere</span>
                          : <span className="text-amber-700 dark:text-amber-400 font-semibold">sin factura</span>}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-medium ${
                        r.estado === 'pagado' ? 'bg-green-100 text-green-700 dark:bg-green-950/30 dark:text-green-400' :
                        r.estado === 'parcial' ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/30 dark:text-amber-400' :
                        'bg-orange-100 text-orange-700 dark:bg-orange-950/30 dark:text-orange-400'
                      }`}>{r.estado}</span>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      {/* «Crear link de pago» y «Generar plan de pago» en cada venta por cobrar (Diego, 19/11). */}
                      {r.venta_id && r.estado !== 'pagado' && (
                        <AccionesCobroVenta compacto leadId={r.lead_id} conversionId={r.venta_id} />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile cards */}
          <div className="md:hidden divide-y divide-border">
            {visibleItems.map((r: any) => (
              <button key={r.clave} type="button" onClick={() => navigate(r.venta_id ? `/ventas/${r.venta_id}` : `/leads/${r.lead_id}`)} className="w-full text-left p-4 space-y-2 hover:bg-muted/30 transition-colors focus:outline-none focus:ring-2 focus:ring-primary/40">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2"><Tipo tipo={r.tipo} compartida={r.compartida} /><span className="font-semibold truncate">{r.cliente || 'Sin nombre'}</span></div>
                    <div className="text-xs text-muted-foreground truncate">{decodificarEntidades(r.producto) || '—'}</div>
                  </div>
                  <span className={`px-2 py-0.5 rounded text-[10px] font-medium flex-shrink-0 ${
                    r.estado === 'pagado' ? 'bg-green-100 text-green-700 dark:bg-green-950/30 dark:text-green-400' :
                    r.estado === 'parcial' ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/30 dark:text-amber-400' :
                    'bg-orange-100 text-orange-700 dark:bg-orange-950/30 dark:text-orange-400'
                  }`}>{r.estado}</span>
                </div>
                <div className="flex items-center justify-between text-sm">
                  <div className="text-xs text-muted-foreground">{formatDate(r.fecha)}{r.factura ? ` · ${r.factura}` : ''}</div>
                  <div className="flex items-center gap-3">
                    <span className="tabular-nums text-green-600 dark:text-green-400">{fmt(r.pagado)}</span>
                    <span className="text-muted-foreground">/</span>
                    <span className="tabular-nums">{fmt(r.total)}</span>
                  </div>
                </div>
              </button>
            ))}
          </div>

          {totalPages > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-t border-border text-sm">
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
    </div>
  );
}
