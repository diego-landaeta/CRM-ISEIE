import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import PageHeader from '@/shared/components/ui/PageHeader';
import { rangoDe } from '@/shared/components/ui/RangoRapido';
import usePermission from '@/shared/hooks/usePermission';
import { useFuncionEncendida } from '@/shared/lib/funcionesDelServidor';
import { toast } from '@/shared/hooks/useToast';
import DetalleDelDia from '../components/DetalleDelDia';
import VerComoFunciona from '@/shared/components/ui/VerComoFunciona';
import { Pantalla } from '@/shared/components/ui/Seccion';
import Pestanas from '@/shared/components/ui/Pestanas';
import { Tabla, Th, Td, Fila } from '@/shared/components/ui/Tabla';
import { Button } from '@/shared/components/ui/button';
import Iniciales from '@/shared/components/ui/Iniciales';

// Rediseño #1441: los campos de las barras de filtros, de 32 px como los botones.
const CAMPO = 'h-8 rounded-[7px] border border-border bg-card px-2.5 text-sm';
const BARRA = 'fila-desliza flex flex-wrap items-center gap-2 border-b border-border px-4 py-2.5 lg:px-6';
import { CaretDown, CaretRight, WarningCircle, ArrowsClockwise } from '@phosphor-icons/react';
import {
  monitaskApi, errorDe, horasEscritas,
  type EstadoMonitask, type ActividadPersona, type DiaPersona, type Cotejo, type Personas,
} from '../api/monitask.api';
import SelectorPeriodo from '@/shared/components/ui/SelectorPeriodo';

/*
  EQUIPO › ACTIVIDAD (#236): qué hace cada colaborador según Monitask.

    Actividad   por persona y periodo: horas, horas activas, % de actividad y
                en qué proyectos; al abrir una persona, día a día con sus tareas.
    Cotejo      por colaborador y mes: horas facturadas · horas en Monitask ·
                diferencia (h y %), en rojo si pasa del margen. Quien no cobra
                por horas sale sin cotejo, solo con su actividad.
    Personas    con quién del CRM es cada usuario de Monitask (por correo, o a
                mano). Solo quien puede configurar Monitask.

  Solo admin y superadmin (el servidor recorta a las empresas de cada uno).
  Al abrir un día, sus tramos (inicio, fin y duración) y sus capturas: se piden a
  Monitask en ese momento y el CRM no las guarda (DetalleDelDia).
*/

type Vista = 'actividad' | 'cotejo' | 'personas';

const mesPasado = () => rangoDe('pasado').from.slice(0, 7);
const pct = (v: number | null) => (v === null || v === undefined ? '—' : `${v.toLocaleString('es-ES', { maximumFractionDigits: 1 })} %`);

/** El % de actividad con su barra: se compara a la gente sin leer cada número. */
function MedidorActividad({ valor }: { valor: number | null }) {
  if (valor === null || valor === undefined) return <>—</>;
  return (
    <span className="inline-flex items-center justify-end gap-2">
      <span className="h-1.5 w-14 overflow-hidden rounded-full bg-muted max-sm:hidden" aria-hidden="true">
        <span className="block h-full rounded-full bg-primary/60" style={{ width: `${Math.min(100, Math.max(0, valor))}%` }} />
      </span>
      {pct(valor)}
    </span>
  );
}
const fechaCorta = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('es-ES', { weekday: 'short', day: '2-digit', month: 'short' });

/*
  Las tablas en el móvil (QA de /testeo, 25/11/2026). A 375 px la de Actividad
  ya se desplazaba dentro de su caja, pero nada lo decía y parecía cortada —no
  se veía «Proyectos»—; estrujada, cada fila ocupaba diez renglones. Y el
  «Nadie con horas…» iba en una celda del ancho de la tabla entera, centrado:
  la mitad se quedaba fuera.

  Ahora cada tabla tiene un ancho mínimo y se desliza sola dentro de su caja
  (la página no se ensancha), se avisa de que se desliza cuando de verdad no
  cabe, y los mensajes de «Cargando…» y «nadie» van fuera de la parte que se
  desliza, a lo ancho de la caja. Es el patrón de la tabla de Diplomas
  (TablaDesplazable).
*/
function TablaDesplazable({ etiqueta, aviso, recorrido, children }: {
  etiqueta: string;
  /** «Cargando…» o la tabla vacía: se lee entero, debajo de la cabecera. */
  aviso?: ReactNode;
  recorrido?: string;
  children: ReactNode;
}) {
  const caja = useRef<HTMLDivElement>(null);
  const [noCabe, setNoCabe] = useState(false);
  useEffect(() => {
    const el = caja.current;
    if (!el) return undefined;
    const medir = () => setNoCabe(el.scrollWidth > el.clientWidth + 1);
    medir();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => ro.disconnect();
  }, []);

  return (
    <div className="border-b border-border bg-card" data-recorrido={recorrido}>
      {noCabe && !aviso && (
        <p className="px-4 pt-2 text-xs text-tenue lg:px-6" data-testid="aviso-desliza">
          Desliza la tabla a los lados para ver todas las columnas →
        </p>
      )}
      <div ref={caja} className="overflow-x-auto [scrollbar-color:hsl(var(--border))_transparent] [scrollbar-width:thin]"
        tabIndex={0} role="region" aria-label={etiqueta}>
        {children}
      </div>
      {aviso && <p className="border-t border-border/60 px-4 py-6 text-center text-sm text-muted-foreground lg:px-6">{aviso}</p>}
    </div>
  );
}

export default function MonitaskActividadPage() {
  const { can } = usePermission();
  const puedeConfigurar = can('monitask.configurar');
  const [params, setParams] = useSearchParams();
  const vista = (['actividad', 'cotejo', 'personas'].includes(params.get('vista') || '') ? params.get('vista') : 'actividad') as Vista;
  const [estado, setEstado] = useState<EstadoMonitask | null | 'apagado'>(null);

  const encendido = useFuncionEncendida('monitask');

  useEffect(() => {
    // Apagado en el servidor (MONITASK_ACTIVO): se dice sin preguntar (contestaría 404).
    if (!encendido) { setEstado('apagado'); return; }
    monitaskApi.estado().then((r) => setEstado(r.data || 'apagado')).catch(() => setEstado('apagado'));
  }, [encendido]);

  const cambiarVista = (v: Vista) => {
    const qs = new URLSearchParams(params);
    qs.set('vista', v);
    setParams(qs, { replace: true });
  };

  const pestanas: Array<{ clave: Vista; texto: string }> = [
    { clave: 'actividad', texto: 'Actividad' },
    { clave: 'cotejo', texto: 'Cotejo con facturas' },
    ...(puedeConfigurar ? [{ clave: 'personas' as Vista, texto: 'Personas' }] : []),
  ];

  return (
    // Rediseño #1441: de borde a borde. Pestañas bajo la cabecera, filtros en una
    // barra y cada tabla de borde a borde.
    <Pantalla>
      <PageHeader
        title={"Actividad del equipo"}
        subtitle="Lo que registra Monitask de cada persona —horas, % de actividad, proyectos y tareas— y el cotejo con las horas de sus facturas."
        actions={estado !== null && (
          // El recorrido para probarla (CRM-ISEIE#522). Empieza en «Actividad».
          <VerComoFunciona id="monitask" apagada={estado === 'apagado'} alAbrir={() => cambiarVista('actividad')} />
        )}
      />

      {estado === null && <p className="px-4 py-4 text-sm text-muted-foreground lg:px-6">Cargando…</p>}
      {estado === 'apagado' && (
        <div className="border-b border-border bg-card px-4 py-6 text-sm text-muted-foreground lg:px-6" data-recorrido="monitask-apagado">
          Monitask no está encendido en este servidor (MONITASK_ACTIVO).
        </div>
      )}
      {estado && estado !== 'apagado' && (
        <>
          {!estado.conectada && (
            <div className="flex items-start gap-2 border-b border-border bg-warning-soft px-4 py-2.5 text-sm text-warning-soft-foreground lg:px-6" data-recorrido="monitask-sin-conectar">
              <WarningCircle size={16} weight="bold" className="mt-0.5 flex-shrink-0" />
              <span>
                Monitask no está conectado: lo que se ve es lo último que se trajo.
                {puedeConfigurar && <> Se conecta en <Link to="/accounting/integrations" className="underline">Integraciones</Link>.</>}
              </span>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-x-3 border-b border-border bg-card px-4 lg:px-6" data-recorrido="monitask-pestanas">
            <Pestanas pestanas={pestanas} activa={vista} onCambiar={cambiarVista} etiqueta="Vistas de la actividad" className="border-b-0" />
            <span className="ml-auto py-2 text-xs text-tenue" data-recorrido="monitask-sincronizacion">
              Última sincronización: {estado.ultima_sync_at ? new Date(estado.ultima_sync_at).toLocaleString('es-ES', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'nunca'}
            </span>
          </div>
          {vista === 'actividad' && <VistaActividad />}
          {vista === 'cotejo' && <VistaCotejo mesInicial={params.get('mes') || mesPasado()} />}
          {vista === 'personas' && puedeConfigurar && <VistaPersonas conectada={estado.conectada} />}
        </>
      )}
    </Pantalla>
  );
}

// ─── Actividad ──────────────────────────────────────────────────────────────

function VistaActividad() {
  const [rango, setRango] = useState(rangoDe('mes'));
  const [proyecto, setProyecto] = useState('');
  const [persona, setPersona] = useState('');
  const [filas, setFilas] = useState<ActividadPersona[] | null>(null);
  const [empresa, setEmpresa] = useState('');
  const [abierta, setAbierta] = useState<number | null>(null);
  const [dias, setDias] = useState<DiaPersona[] | null>(null);

  const cargar = useCallback(async () => {
    if (!rango.from || !rango.to) return;
    setFilas(null);
    try {
      const qs = new URLSearchParams({ desde: rango.from, hasta: rango.to });
      if (proyecto.trim()) qs.set('proyecto', proyecto.trim());
      const r = await monitaskApi.actividad(qs);
      setFilas(r.data || []);
    } catch (e) {
      toast({ title: 'No se pudo cargar la actividad', description: errorDe(e), variant: 'destructive' });
      setFilas([]);
    }
  }, [rango.from, rango.to, proyecto]);

  useEffect(() => { const t = setTimeout(cargar, 250); return () => clearTimeout(t); }, [cargar]);

  const [diaAbierto, setDiaAbierto] = useState<string | null>(null);
  async function abrir(id: number) {
    if (abierta === id) { setAbierta(null); return; }
    setAbierta(id); setDias(null); setDiaAbierto(null);
    try {
      const r = await monitaskApi.dias(id, new URLSearchParams({ desde: rango.from, hasta: rango.to }));
      setDias(r.data?.dias || []);
    } catch (e) {
      toast({ title: 'No se pudieron cargar los días', description: errorDe(e), variant: 'destructive' });
      setDias([]);
    }
  }

  const visibles = useMemo(() => {
    const q = persona.trim().toLowerCase();
    return (filas || []).filter((f) => (!empresa || String(f.conexion_id) === empresa) && (!q || [f.nombre, f.correo, f.colaborador_nombre, f.usuario_nombre]
      .some((v) => (v || '').toLowerCase().includes(q))));
  }, [filas, persona, empresa]);
  // Una cuenta de Monitask por sociedad: con más de una, se elige y se dice de cuál es cada persona.
  const empresas = useMemo(() => {
    const m = new Map<string, string>();
    (filas || []).forEach((f) => { if (f.conexion_id != null) m.set(String(f.conexion_id), f.empresa || `Cuenta ${f.conexion_id}`); });
    return [...m.entries()];
  }, [filas]);
  const total = visibles.reduce((s, f) => s + f.horas, 0);

  return (
    <div>
      <div className={BARRA} data-recorrido="monitask-filtros">
        <SelectorPeriodo id="monitask" valor={rango} alElegir={setRango} obligatorio />
        {(empresas.length > 1 || empresa) && (
          <select value={empresa} onChange={(e) => setEmpresa(e.target.value)} aria-label="Empresa"
            className={`${CAMPO} min-w-0 flex-[1_1_7rem] sm:max-w-56`}>
            <option value="">Todas las empresas</option>
            {empresas.map(([id, nombre]) => <option key={id} value={id}>{nombre}</option>)}
          </select>
        )}
        <input value={persona} onChange={(e) => setPersona(e.target.value)} placeholder="Persona"
          className={`${CAMPO} min-w-0 flex-[1_1_6rem] sm:max-w-44`} />
        <input value={proyecto} onChange={(e) => setProyecto(e.target.value)} placeholder="Proyecto o web"
          className={`${CAMPO} min-w-0 flex-[1_1_6rem] sm:max-w-44`} />
      </div>

      <TablaDesplazable etiqueta="Actividad por persona" recorrido="monitask-tabla"
        aviso={filas === null ? 'Cargando…' : visibles.length === 0 ? 'Nadie con horas en Monitask en estas fechas.' : null}>
        <Tabla envolver={false} className="sm:min-w-[720px]">
          <thead>
            <tr>
              <Th>Persona</Th>
              <Th numero>Horas</Th>
              <Th numero className="max-sm:hidden">Activas</Th>
              <Th numero>Actividad</Th>
              <Th numero className="max-sm:hidden">Días</Th>
              <Th className="max-sm:hidden">Proyectos</Th>
            </tr>
          </thead>
          <tbody>
            {visibles.map((f) => (
              <Fragment key={f.monitask_id}>
                <Fila className="cursor-pointer" onClick={() => abrir(f.monitask_id)}>
                  <Td className="h-12">
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="flex-shrink-0 text-tenue">{abierta === f.monitask_id ? <CaretDown size={12} /> : <CaretRight size={12} />}</span>
                      <Iniciales nombre={f.nombre} neutro className="max-sm:hidden" />
                      <span className="min-w-0 max-sm:max-w-[42vw]">
                        <span className="block truncate font-medium">{f.nombre}</span>
                        <span className="block truncate text-xs text-muted-foreground">
                      {f.colaborador_nombre ? `Colaborador: ${f.colaborador_nombre}` : f.usuario_nombre ? `Usuario: ${f.usuario_nombre}` : 'Sin emparejar'}
                      {empresas.length > 1 && f.empresa ? ` · ${f.empresa}` : ''}
                        </span>
                        {/* En el móvil, lo que en el PC va en sus columnas. */}
                        <span className="block truncate text-xs text-muted-foreground sm:hidden" aria-hidden="true">
                          {f.dias === 1 ? '1 día' : `${f.dias} días`}{f.proyectos.length > 0 && ` · ${f.proyectos.slice(0, 2).map((p) => p.nombre).join(', ')}`}
                        </span>
                      </span>
                    </span>
                  </Td>
                  <Td numero className="font-medium">{horasEscritas(f.horas)}</Td>
                  <Td numero className="max-sm:hidden">{horasEscritas(f.horas_activas)}</Td>
                  <Td numero><MedidorActividad valor={f.actividad_pct} /></Td>
                  <Td numero className="max-sm:hidden">{f.dias}</Td>
                  <Td className="max-sm:hidden whitespace-normal text-xs text-muted-foreground">
                    {f.proyectos.slice(0, 4).map((p) => `${p.nombre} (${horasEscritas(p.horas)})`).join(' · ') || '—'}
                  </Td>
                </Fila>
                {abierta === f.monitask_id && (
                  <tr className="bg-muted/20">
                    <td colSpan={6} className="border-b border-border/60 px-4 py-3 sm:px-6 lg:pl-10">
                      {dias === null ? <p className="text-xs text-muted-foreground">Cargando…</p> : dias.length === 0 ? (
                        <p className="text-xs text-muted-foreground">Sin días con horas.</p>
                      ) : (
                        <table className="w-full text-xs">
                          <tbody>
                            {dias.map((d) => (
                              <Fragment key={d.dia}>
                              <tr className="border-t border-border/60 align-top">
                                <td className="py-1.5 pr-3 whitespace-nowrap">
                                  <button type="button" onClick={() => setDiaAbierto(diaAbierto === d.dia ? null : d.dia)}
                                    aria-expanded={diaAbierto === d.dia} title="Ver sus tramos y capturas"
                                    className="inline-flex items-center gap-1 capitalize text-primary hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded">
                                    {diaAbierto === d.dia ? <CaretDown size={11} /> : <CaretRight size={11} />} {fechaCorta(d.dia)}
                                  </button>
                                </td>
                                <td className="py-1.5 pr-3 text-right tabular-nums whitespace-nowrap font-semibold">{horasEscritas(d.horas)}</td>
                                <td className="py-1.5 pr-3 text-right tabular-nums whitespace-nowrap">{pct(d.actividad_pct)}</td>
                                <td className="py-1.5 text-muted-foreground">
                                  {d.proyectos.map((p) => `${p.nombre} ${horasEscritas(p.horas)}`).join(' · ')}
                                  {d.tareas.length > 0 && (
                                    <span className="block">Tareas: {d.tareas.map((t) => `${t.nombre} (${horasEscritas(t.horas)})`).join(' · ')}</span>
                                  )}
                                </td>
                              </tr>
                              {diaAbierto === d.dia && (
                                <tr><td colSpan={4}><DetalleDelDia persona={f.monitask_id} nombre={f.nombre} dia={d.dia} /></td></tr>
                              )}
                              </Fragment>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
          {visibles.length > 0 && (
            <tfoot className="font-semibold">
              <tr>
                <Td className="border-b-0">Total ({visibles.length})</Td>
                <Td numero className="border-b-0">{horasEscritas(Math.round(total * 100) / 100)}</Td>
                <td colSpan={4} />
              </tr>
            </tfoot>
          )}
        </Tabla>
      </TablaDesplazable>
    </div>
  );
}

// ─── Cotejo ─────────────────────────────────────────────────────────────────

function VistaCotejo({ mesInicial }: { mesInicial: string }) {
  const [mes, setMes] = useState(mesInicial);
  const [datos, setDatos] = useState<Cotejo | null>(null);

  useEffect(() => {
    if (!/^\d{4}-\d{2}$/.test(mes)) return;
    setDatos(null);
    monitaskApi.cotejo(mes).then((r) => setDatos(r.data || null)).catch((e) => {
      toast({ title: 'No se pudo cargar el cotejo', description: errorDe(e), variant: 'destructive' });
    });
  }, [mes]);

  const filas = datos?.filas || [];
  const deMas = filas.filter((f) => datos?.resumen.factura_de_mas.includes(f.colaborador_id));
  const deMenos = filas.filter((f) => datos?.resumen.factura_de_menos.includes(f.colaborador_id));

  return (
    <div>
      <div className={BARRA}>
        <label className="text-xs text-muted-foreground">Mes de la factura
          <input type="month" value={mes} onChange={(e) => setMes(e.target.value)}
            className={`block ${CAMPO}`} />
        </label>
        {datos && (
          <p className="pb-1.5 text-xs text-muted-foreground">
            En rojo, si la diferencia pasa del <strong>{datos.margen_pct.toLocaleString('es-ES')} %</strong> (se cambia en Integraciones).
            La diferencia se cuenta sobre las horas registradas.
          </p>
        )}
      </div>

      {datos && (deMas.length > 0 || deMenos.length > 0) && (
        <div className="grid grid-cols-1 border-b border-border md:grid-cols-2">
          <div className="bg-destructive-soft px-4 py-2.5 text-sm text-destructive-soft-foreground max-md:border-b max-md:border-border md:border-r md:border-border lg:px-6">
            <p className="font-semibold mb-1">Facturan más de lo que registra Monitask</p>
            {deMas.length ? deMas.map((f) => <p key={f.colaborador_id}>{f.nombre}: {f.diferencia_horas! > 0 ? '+' : ''}{horasEscritas(f.diferencia_horas)} ({f.diferencia_pct === null ? 'Sin horas registradas' : pct(f.diferencia_pct)})</p>) : <p>Nadie.</p>}
          </div>
          <div className="bg-warning-soft px-4 py-2.5 text-sm text-warning-soft-foreground lg:px-6">
            <p className="font-semibold mb-1">Facturan menos de lo que registra Monitask</p>
            {deMenos.length ? deMenos.map((f) => <p key={f.colaborador_id}>{f.nombre}: {horasEscritas(f.diferencia_horas)} ({pct(f.diferencia_pct)})</p>) : <p>Nadie.</p>}
          </div>
        </div>
      )}

      <TablaDesplazable etiqueta="Cotejo con facturas"
        aviso={!datos ? 'Cargando…' : filas.length === 0 ? 'Ningún colaborador con factura o con Monitask ese mes.' : null}>
        <Tabla envolver={false} className="sm:min-w-[760px]">
          <thead>
            <tr>
              <Th>Colaborador</Th>
              <Th numero>Facturadas</Th>
              <Th numero>{filas.some((f) => f.con_contador) ? 'Registradas' : 'Monitask'}</Th>
              <Th numero>Diferencia</Th>
              <Th numero className="max-sm:hidden">Actividad</Th>
              <Th className="max-sm:hidden">Facturas</Th>
            </tr>
          </thead>
          <tbody>
            {filas.map((f) => (
              <Fila key={f.colaborador_id} className={f.fuera_de_margen ? 'bg-destructive-soft/60' : ''}>
                <Td className="h-12 whitespace-normal">
                  <span className="font-medium">{f.nombre}</span>
                  {!f.con_monitask && !f.con_contador && <span className="block text-xs text-muted-foreground">Sin persona de Monitask emparejada</span>}
                  {f.sin_cotejo && (f.con_monitask || f.con_contador) && <span className="block text-xs text-muted-foreground">No factura por horas: solo actividad</span>}
                </Td>
                <Td numero>
                  {horasEscritas(f.horas_facturadas)}
                  {f.horas_otras_empresas > 0 && <span className="block text-xs text-muted-foreground">{horasEscritas(f.horas_otras_empresas)} a otras empresas</span>}
                </Td>
                <Td numero>
                  {horasEscritas(f.horas_registradas)}
                  {f.con_contador && (
                    <span className="block text-xs text-muted-foreground">
                      {f.con_monitask && <>Monitask {horasEscritas(f.horas_monitask)} · </>}Contador {horasEscritas(f.horas_contador ?? 0)}
                    </span>
                  )}
                </Td>
                <Td numero className={`font-medium ${f.fuera_de_margen ? 'text-destructive' : ''}`}>
                  {f.sin_cotejo ? '—' : (
                    <>
                      {(f.diferencia_horas ?? 0) > 0 ? '+' : ''}{horasEscritas(f.diferencia_horas)}
                      <span className="block text-xs font-normal">
                        {f.diferencia_pct === null ? 'Sin horas registradas' : `${f.diferencia_pct > 0 ? '+' : ''}${pct(f.diferencia_pct)}`}
                      </span>
                    </>
                  )}
                </Td>
                <Td numero className="max-sm:hidden">{pct(f.actividad_pct)}</Td>
                <Td className="max-sm:hidden whitespace-normal text-xs text-muted-foreground">
                  {f.sin_factura ? 'Sin factura subida' : f.facturas.map((x) => (
                    <span key={x.id} className="block">
                      {x.empresa}: {x.horas === null ? (x.modalidad === 'fijo' ? 'fijo' : 'sin horas') : horasEscritas(x.horas)}
                      {x.pagada ? ' · pagada' : ' · por pagar'}
                    </span>
                  ))}
                </Td>
              </Fila>
            ))}
          </tbody>
        </Tabla>
      </TablaDesplazable>
    </div>
  );
}

// ─── Personas ───────────────────────────────────────────────────────────────

function VistaPersonas({ conectada }: { conectada: boolean }) {
  const [datos, setDatos] = useState<Personas | null>(null);
  const [guardando, setGuardando] = useState<number | null>(null);

  const cargar = useCallback(() => {
    monitaskApi.personas().then((r) => setDatos(r.data || null)).catch((e) => {
      toast({ title: 'No se pudieron cargar las personas', description: errorDe(e), variant: 'destructive' });
    });
  }, []);
  useEffect(() => { cargar(); }, [cargar]);

  async function cambiar(id: number, valor: string) {
    setGuardando(id);
    try {
      const body = valor === 'ninguno' ? { ninguno: true }
        : valor.startsWith('c:') ? { colaborador_id: Number(valor.slice(2)) }
          : valor.startsWith('u:') ? { user_id: Number(valor.slice(2)) }
            : { colaborador_id: null, user_id: null };
      const r = await monitaskApi.emparejar(id, body);
      setDatos(r.data || null);
      toast({ title: 'Guardado' });
    } catch (e) {
      toast({ title: 'No se pudo guardar', description: errorDe(e), variant: 'destructive' });
    } finally { setGuardando(null); }
  }

  async function sincronizar() {
    try {
      await monitaskApi.sincronizar();
      toast({ title: 'Sincronizando con Monitask', description: 'Vuelve a abrir esta pestaña en un momento.' });
    } catch (e) {
      toast({ title: 'No se pudo sincronizar', description: errorDe(e), variant: 'destructive' });
    }
  }

  if (!datos) return <p className="px-4 py-4 text-sm text-muted-foreground lg:px-6">Cargando…</p>;
  const valorDe = (p: Personas['personas'][number]) => (p.emparejado === 'ninguno' ? 'ninguno'
    : p.colaborador_id ? `c:${p.colaborador_id}` : p.user_id ? `u:${p.user_id}` : '');

  return (
    <div>
      <div className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-2.5 lg:px-6">
        <p className="flex-1 text-xs text-muted-foreground">
          Cada persona de Monitask se une sola, por el correo, con su ficha de colaborador (o con su usuario del CRM).
          Lo que se cambie aquí a mano no lo vuelve a tocar la sincronización. El cotejo con las facturas necesita la ficha de colaborador.
        </p>
        <Button variant="outline" onClick={sincronizar} disabled={!conectada}>
          <ArrowsClockwise size={13} weight="bold" /> Sincronizar ahora
        </Button>
      </div>
      <TablaDesplazable etiqueta="Personas de Monitask" aviso={datos.personas.length === 0 ? 'Todavía no se ha traído a nadie de Monitask.' : null}>
        <Tabla envolver={false} className="sm:min-w-[600px]">
          <thead>
            <tr>
              <Th>En Monitask</Th>
              <Th>En el CRM</Th>
              <Th className="max-sm:hidden">Cómo</Th>
            </tr>
          </thead>
          <tbody>
            {datos.personas.map((p) => (
              <Fila key={p.monitask_id}>
                <Td className="h-12 whitespace-normal py-1.5">
                  <span className="font-medium">{p.nombre}</span>
                  <span className="block break-all text-xs text-muted-foreground">{p.correo || 'Sin correo'}</span>
                  {/* Con varias cuentas (una por sociedad), de cuál viene. */}
                  {p.conexion_nombre && <span className="block text-xs text-muted-foreground">Cuenta: {p.conexion_nombre}</span>}
                </Td>
                <Td>
                  <select value={valorDe(p)} disabled={guardando === p.monitask_id} onChange={(e) => cambiar(p.monitask_id, e.target.value)}
                    className={`${CAMPO} w-full max-w-xs`}>
                    <option value="">Sin emparejar</option>
                    <option value="ninguno">No es nadie del CRM</option>
                    <optgroup label="Fichas de colaborador">
                      {datos.colaboradores.map((c) => (
                        <option key={`c${c.id}`} value={`c:${c.id}`}>{c.nombre} · {c.email}{c.activo ? '' : ' (de baja)'}</option>
                      ))}
                    </optgroup>
                    <optgroup label="Usuarios del CRM">
                      {datos.usuarios.map((u) => (
                        <option key={`u${u.id}`} value={`u:${u.id}`}>{u.nombre} · {u.email}</option>
                      ))}
                    </optgroup>
                  </select>
                </Td>
                <Td className="max-sm:hidden text-xs text-muted-foreground">
                  {p.emparejado === 'correo' ? 'Por el correo' : p.emparejado === 'manual' ? `A mano${p.emparejado_por_nombre ? ` (${p.emparejado_por_nombre})` : ''}`
                    : p.emparejado === 'ninguno' ? 'Descartada a mano' : '—'}
                </Td>
              </Fila>
            ))}
          </tbody>
        </Tabla>
      </TablaDesplazable>
    </div>
  );
}
