import { lazy, Suspense, useState, useEffect } from 'react';
import { Plus, UsersThree, CaretDown, User, Users, Robot, GlobeHemisphereWest, Handshake } from '@phosphor-icons/react';
import { opcionesDePais } from '@/shared/lib/paises';
import usePermission from '@/shared/hooks/usePermission';
import { useProjectContext } from '@/contexts/ProjectContext';
import { useAuth } from '@/contexts/AuthContext';
import client from '@/shared/api/client';
import VerRecorrido from '@/shared/components/ui/VerRecorrido';

const RegisterSaleDialog = lazy(() => import('../components/RegisterSaleDialog'));
const CursosVendidosCard = lazy(() => import('../components/CursosVendidosCard'));
const MyGoalCard = lazy(() => import('../components/MyGoalCard'));
const GestoresStatsTable = lazy(() => import('../components/GestoresStatsTable'));
const DesgloseVentas = lazy(() => import('../components/DesgloseVentas'));
const ResumenVentas = lazy(() => import('../components/ResumenVentas'));
const EvolucionVentas = lazy(() => import('../components/EvolucionVentas'));
const VentasPorPais = lazy(() => import('../components/VentasPorPais'));
const ClientesVentas = lazy(() => import('../components/ClientesVentas'));
const PosiblesRepetidasCard = lazy(() => import('../components/PosiblesRepetidasCard'));
import FiltroPeriodo, { CLAVES_PERIODO, mesDe, useRango } from '../components/FiltroPeriodo';
import useUrlFilters from '@/shared/hooks/useUrlFilters';
import { enteroDeUrl, fechaDeUrl, repartoDeUrl } from '../lib/filtrosEnUrl';
import PageHeader from '@/shared/components/ui/PageHeader';
import { Pantalla } from '@/shared/components/ui/Seccion';

// Los filtros de la pantalla, en la dirección (#830, gemela de CRM#1194):
// recargar, volver atrás desde una venta o pasar el enlace los conserva. Lo que
// vale lo de siempre no se escribe. Fuera del componente: `useUrlFilters` pide
// un objeto estable.
// Arranca en el año en curso: un mes recién empezado sale en blanco —ISEIE
// no tiene ventas en agosto— y la pantalla parecía rota. «Mes» está a un clic.
const FILTROS = { periodo: 'ytd', desde: '', hasta: '', gestora: '', pais: '', reparto: 'todas' };

export default function SalesPage() {
  const { activeProject, projects } = useProjectContext() as {
    activeProject: { id: number; nombre?: string } | null;
    projects?: Array<{ id: number; paises_por_subdominio?: Record<string, string> | null }>;
  };
  const { user } = useAuth() as { user: { role?: string } | null };
  const isAdmin = user?.role === 'admin' || user?.role === 'superadmin';
  const [open, setOpen] = useState(false);
  // CON QUE TIPO SE ABRE. Diego, 25/09: «registrar venta automatica (sin
  // gestora) y venta propia como un desplegable dentro de ese boton», y luego
  // «para el caso del admin tambien: registrar venta de otra gestora».
  const [modoVenta, setModoVenta] = useState<'existing' | 'otra_gestora' | 'sin_gestora'>('existing');
  const [menuAbierto, setMenuAbierto] = useState(false);
  const { can, veGestoras } = usePermission();
  const puedeSinGestora = can('conversions.sin_gestora');
  // Registrar una venta a nombre de otra persona es reasignar dinero: lo mismo
  // que hace falta para reasignar prospectos.
  const puedeDeOtra = can('leads.assign');

  function abrirVenta(modo: 'existing' | 'otra_gestora' | 'sin_gestora') {
    setModoVenta(modo);
    setMenuAbierto(false);
    setOpen(true);
  }
  // -1 = "Todos los proyectos" del header. En ese caso pasamos null al backend
  // para que agregue cross-proyecto. Si NO hay proyecto activo, ni siquiera el
  // header está listo todavía.
  const hasActiveCtx = !!activeProject?.id;
  const allProjects = activeProject?.id === -1;
  const projectIdParam = hasActiveCtx && !allProjects ? activeProject!.id : null;

  // El periodo de la pantalla, elegido UNA vez: antes cada tarjeta traía el
  // suyo y en la misma vista convivían cuatro criterios distintos, así que los
  // números no se podían comparar entre sí.
  // Un valor de la dirección que no se entiende se ignora (`filtrosEnUrl`).
  const [filtros, setFiltros] = useUrlFilters(FILTROS);
  const periodo = CLAVES_PERIODO.includes(filtros.periodo) ? filtros.periodo : FILTROS.periodo;
  const desde = fechaDeUrl(filtros.desde);
  const hasta = fechaDeUrl(filtros.hasta);
  const rango = useRango(periodo, desde, hasta);
  const mes = mesDe(rango.from, rango.to);
  // Un botón de periodo quita las fechas a mano EN LA MISMA escritura: dos
  // cambios seguidos de la dirección se pisan y el segundo se lleva al primero.
  const setPeriodo = (k: string) => setFiltros({ periodo: k, desde: '', hasta: '' });
  const onFechas = (d: string, h: string) => setFiltros({ desde: d, hasta: h });

  // Filtro por gestora/vendedora (solo admin/superadmin). Las tarjetas ya
  // soportan responsableId; aquí solo lo elegimos.
  const [gestores, setGestores] = useState<Array<{ id: number; nombre: string }>>([]);
  const [gestoresCargadas, setGestoresCargadas] = useState(false);
  useEffect(() => {
    // Por permiso y alcance (Diego, 25/11/2026): también la líder de equipo, con su equipo.
    if (!veGestoras) return;
    const pid = projectIdParam ? `&projectId=${projectIdParam}` : '';
    // alcance=comercial: a quien lleva un equipo, solo su equipo (QA 09/11/2026).
    client.get(`/users?limit=100&alcance=comercial${pid}`)
      .then((r) => setGestores(r.success ? (r.data || []) : []))
      .catch(() => {})
      .finally(() => setGestoresCargadas(true));
  }, [veGestoras, projectIdParam]);
  // La gestora de la dirección: solo para quien puede elegirla, y solo si está
  // en su lista (cuando ya ha llegado). Aun así el servidor la recorta a su
  // alcance: una gestora nunca ve lo de otra aunque el enlace la nombre.
  const gestoraUrl = enteroDeUrl(filtros.gestora);
  const responsableId = veGestoras && gestoraUrl
    && (!gestoresCargadas || gestores.some((g) => g.id === gestoraUrl)) ? gestoraUrl : null;

  // País de entrada (#221): el del prospecto de cada venta. Solo sale si algún
  // campus de lo que se mira tiene tabla de países.
  const opcionesPais = opcionesDePais(
    projectIdParam ? (projects || []).filter((p) => p.id === projectIdParam) : projects,
  );
  const paisEntrada = opcionesPais.some((o) => o.valor === filtros.pais) ? filtros.pais : '';
  // Todas · Solo compartidas · Solo enteras (CRM-ISEIE#186 y CRM#1176): las
  // ventas atendidas entre dos gestoras, aparte. Lo filtra el servidor en cada
  // tarjeta; con una gestora elegida, la compartida le sigue contando la mitad.
  const repartoVentas = repartoDeUrl(filtros.reparto);
  const compartidas = repartoVentas === 'todas' ? null : repartoVentas;
  // «Quitar filtros» deja la pantalla como se abre, también en la dirección.
  const hayFiltros = !!responsableId || !!paisEntrada || repartoVentas !== 'todas'
    || periodo !== FILTROS.periodo || !!desde || !!hasta;

  return (
    // El margen de scroll, como en Ventas (#619): la barra fija de arriba no
    // tapa lo que señala el recorrido (#611).
    <Pantalla className="max-sm:[&_[data-recorrido]]:scroll-mt-64">
      <PageHeader
        title={allProjects ? 'Ventas · Todos los proyectos' : 'Ventas'}
        subtitle={allProjects
              ? 'Vista agregada de todos los proyectos. Para registrar una venta entra en un proyecto concreto.'
              : 'Registra ventas — del día o históricas. Crea cliente + conversión + pago en un solo paso. Por la fecha indicada se marca como histórica (anterior a hoy) o del día.'}
        actions={(
          <>
          {/* El recorrido de las ventas repetidas (#611): solo con el botón (#681). */}
          <VerRecorrido id="ventas-repetidas" />
          {(puedeSinGestora || puedeDeOtra) ? (
            <div className="relative">
              <button
                type="button"
                data-recorrido="ventas-repetidas-nueva"
                onClick={() => setMenuAbierto((v) => !v)}
                disabled={!hasActiveCtx || allProjects}
                aria-haspopup="menu"
                aria-expanded={menuAbierto}
                title={allProjects ? 'Selecciona un proyecto concreto para registrar una venta' : 'Por la fecha indicada se marca como histórica (anterior a hoy) o del día.'}
                className="inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-md bg-primary text-primary-foreground text-[13px] font-medium hover:bg-primary/90 disabled:opacity-50"
              >
                <Plus size={14} weight="bold" />
                Nueva venta
                <CaretDown size={12} weight="bold" className={menuAbierto ? 'rotate-180 transition-transform' : 'transition-transform'} />
              </button>
              {menuAbierto && (
                <>
                  {/* Pulsar fuera lo cierra. Sin esto el menu se queda abierto
                      encima de la tabla y hay que volver al boton. */}
                  <div className="fixed inset-0 z-10" onClick={() => setMenuAbierto(false)} aria-hidden="true" />
                                    {/* En movil el boton suele quedar pegado a la izquierda del
                      todo: con right-0 el menu (w-72) se salía de la pantalla
                      por la izquierda y cortaba el texto. Con left-0 se abre
                      hacia la derecha del boton, donde sí hay sitio. */}
                  <div role="menu" className="absolute left-0 sm:left-auto sm:right-0 z-20 mt-1 w-72 max-w-[calc(100vw-2rem)] overflow-hidden rounded-md border border-border bg-card shadow-lg">
                    <button
                      type="button" role="menuitem" onClick={() => abrirVenta('existing')}
                      className="flex w-full items-start gap-2.5 px-3 py-2.5 text-left hover:bg-muted"
                    >
                      <User size={16} className="mt-0.5 shrink-0 text-muted-foreground" />
                      <span>
                        <span className="block text-sm font-semibold">Venta propia</span>
                        <span className="block text-[11px] text-muted-foreground">La registras tú y cuenta para ti.</span>
                      </span>
                    </button>
                    {puedeDeOtra && (
                      <button
                        type="button" role="menuitem" onClick={() => abrirVenta('otra_gestora')}
                        className="flex w-full items-start gap-2.5 border-t border-border px-3 py-2.5 text-left hover:bg-muted"
                      >
                        <Users size={16} className="mt-0.5 shrink-0 text-muted-foreground" />
                        <span>
                          <span className="block text-sm font-semibold">Venta de otra gestora</span>
                          <span className="block text-[11px] text-muted-foreground">Eliges el prospecto y la venta queda de quien lo lleva.</span>
                        </span>
                      </button>
                    )}
                    {puedeSinGestora && (
                      <button
                        type="button" role="menuitem" onClick={() => abrirVenta('sin_gestora')}
                        className="flex w-full items-start gap-2.5 border-t border-border px-3 py-2.5 text-left hover:bg-muted"
                      >
                        <Robot size={16} className="mt-0.5 shrink-0 text-muted-foreground" />
                        <span>
                          <span className="block text-sm font-semibold">Venta automática (sin gestora)</span>
                          <span className="block text-[11px] text-muted-foreground">De cero y sin dueño: no cuenta para nadie.</span>
                        </span>
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          ) : (
            <button
              type="button"
              data-recorrido="ventas-repetidas-nueva"
              onClick={() => abrirVenta('existing')}
              disabled={!hasActiveCtx || allProjects}
              title={allProjects ? 'Selecciona un proyecto concreto para registrar una venta' : 'Por la fecha indicada se marca como histórica (anterior a hoy) o del día.'}
              className="inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-md bg-primary text-primary-foreground text-[13px] font-medium hover:bg-primary/90 disabled:opacity-50"
            >
              <Plus size={14} weight="bold" />
              Nueva venta
            </button>
          )}
          </>
        )}
      />

      {/* Los filtros, junto al periodo (#1390): en la cabecera, con las acciones,
          los botones caían en cuatro filas a 1280 px. */}
      <div role="group" aria-label="Filtros de las ventas" className="flex flex-wrap items-center gap-2 border-b border-border bg-card px-4 py-2.5 lg:px-6">
        {hasActiveCtx && !allProjects && (
          <FiltroPeriodo
            valor={periodo} onChange={setPeriodo}
            desde={desde} hasta={hasta} onFechas={onFechas}
          />
        )}
        <div className="flex flex-wrap items-center gap-1.5">
          {veGestoras && !allProjects && (
            <div className="flex h-7 items-center gap-1.5 rounded-md border border-border bg-card px-2.5 text-[13px] text-secundario">
              <UsersThree size={16} className="text-muted-foreground" />
              <select
                value={responsableId ?? ''}
                onChange={(e) => setFiltros({ gestora: e.target.value })}
                className="bg-transparent focus:outline-none max-w-[160px] self-stretch"
                title="Filtrar por gestora"
                aria-label="Gestora"
              >
                <option value="">Todas las gestoras</option>
                {gestores.map((g) => <option key={g.id} value={g.id}>{g.nombre}</option>)}
              </select>
            </div>
          )}
          {(opcionesPais.length > 0 || paisEntrada) && (
            <div className="flex h-7 items-center gap-1.5 rounded-md border border-border bg-card px-2.5 text-[13px] text-secundario">
              <GlobeHemisphereWest size={16} className="text-muted-foreground" />
              <select
                value={paisEntrada}
                onChange={(e) => setFiltros({ pais: e.target.value })}
                className="bg-transparent focus:outline-none max-w-[160px] self-stretch"
                title="País de entrada del prospecto de cada venta"
                aria-label="País de entrada"
              >
                <option value="">Todos los países</option>
                {opcionesPais.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}
              </select>
            </div>
          )}
          {/* La etiqueta, a la vista (UX 28/11, #1266): solo con el icono, «Todas
              las ventas» no decía que esto filtra las compartidas. */}
          <div className="flex h-7 items-center gap-1.5 rounded-md border border-border bg-card px-2.5 text-[13px] text-secundario">
            <Handshake size={16} className="text-muted-foreground" aria-hidden="true" />
            <label htmlFor="ventas-reparto" className="sr-only">Reparto</label>
            <select
              id="ventas-reparto"
              value={repartoVentas}
              onChange={(e) => setFiltros({ reparto: e.target.value })}
              className="bg-transparent focus:outline-none max-w-[160px] self-stretch"
              title="Ventas atendidas entre dos gestoras"
            >
              <option value="todas">Todo el reparto</option>
              <option value="solo">Solo compartidas</option>
              <option value="enteras">Solo de una gestora</option>
            </select>
          </div>
          {hayFiltros && (
            <button
              type="button"
              onClick={() => setFiltros.reset()}
              className="h-7 px-2 text-[13px] text-primary hover:underline whitespace-nowrap"
            >
              Quitar filtros
            </button>
          )}
        </div>
      </div>

      {/* Las cifras del periodo, en la franja de borde a borde (pasada 2), como en Hoy. */}
      {hasActiveCtx && (
        <Suspense fallback={null}>
          <ResumenVentas projectId={projectIdParam} from={rango.from} to={rango.to} responsableId={responsableId} paisEntrada={paisEntrada} compartidas={compartidas} />
        </Suspense>
      )}

      <div>
      {!hasActiveCtx ? (
        <div className="py-6 text-center text-sm text-muted-foreground">
          Cargando proyectos…
        </div>
      ) : (
        <>
          <Suspense fallback={null}>
            <CursosVendidosCard className="rounded-none border-0 border-b px-4 py-4 lg:px-6" projectId={projectIdParam} responsableId={responsableId} paisEntrada={paisEntrada} compartidas={compartidas} from={rango.from} to={rango.to} />
          </Suspense>

          <div className="border-b border-border bg-card px-4 empty:hidden lg:px-6">
            {/* «Mi meta» es de quien vende. Un admin o superadmin no tiene
                ventas propias y la tarjeta le salia siempre a cero. */}
            {!isAdmin && (
              <Suspense fallback={null}>
                <MyGoalCard projectId={projectIdParam} periodo={mes} />
              </Suspense>
            )}
          </div>

          {/* Cómo va contra el periodo anterior, y el año mes a mes. Lo ve
              también la gestora: el servidor le devuelve solo lo suyo. */}
          {!allProjects && (
            <Suspense fallback={null}>
              <EvolucionVentas projectId={projectIdParam} from={rango.from} to={rango.to} responsableId={responsableId} paisEntrada={paisEntrada} compartidas={compartidas} />
            </Suspense>
          )}

          {!allProjects && (
            <Suspense fallback={null}>
              <DesgloseVentas projectId={projectIdParam} from={rango.from} to={rango.to} responsableId={responsableId} paisEntrada={paisEntrada} compartidas={compartidas} />
            </Suspense>
          )}

          {!allProjects && (
            <Suspense fallback={null}>
              <VentasPorPais projectId={projectIdParam} from={rango.from} to={rango.to} responsableId={responsableId} paisEntrada={paisEntrada} compartidas={compartidas} />
            </Suspense>
          )}

          {!allProjects && (
            <Suspense fallback={null}>
              <ClientesVentas projectId={projectIdParam} from={rango.from} to={rango.to} responsableId={responsableId} paisEntrada={paisEntrada} compartidas={compartidas} />
            </Suspense>
          )}

          {/* Mismo alumno y programa con más de una venta, para revisar (CRM#898).
              Salía dos veces (se duplicó al traer main a staging); el recorrido
              de las ventas repetidas (#611) la señala, y con una basta. */}
          {can('conversions.edit') && (
            <Suspense fallback={null}>
              <PosiblesRepetidasCard projectId={projectIdParam} />
            </Suspense>
          )}

          {/* Las ventas por asesora: quien ve las del equipo (la líder, las de su equipo). */}
          {veGestoras && can('ventas.view_equipo') && (
            <Suspense fallback={null}>
              <GestoresStatsTable className="border-b border-border bg-card px-4 lg:px-6" projectId={projectIdParam} canEdit={!allProjects} periodo={mes} />
            </Suspense>
          )}

          {/* Pasada 1: fuera la tarjeta final «Pulsa + Nueva venta…», que repetía el
              subtítulo; lo de la fecha histórica va en el subtítulo y en el botón. */}

          {/* Los números de Análisis · Reportes, aquí abajo: se mira Ventas a
              diario y no debería hacer falta cambiar de sección para saber
              cómo va el mes. Son los mismos paneles, no una copia. */}
        </>
      )}
      </div>

      <Suspense fallback={null}>
        <RegisterSaleDialog
          open={open}
          modoInicial={modoVenta}
          project={activeProject}
          onClose={() => setOpen(false)}
          onSaved={() => setOpen(false)}
        />
      </Suspense>
    </Pantalla>
  );
}
