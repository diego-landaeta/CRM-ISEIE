import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { accountingApi } from '../api/accounting.api';
import client from '@/shared/api/client';
import { useProjectContext } from '@/contexts/ProjectContext';
import { toast } from '@/shared/hooks/useToast';
import useUrlFilters from '@/shared/hooks/useUrlFilters';
import PageHeader from '@/shared/components/ui/PageHeader';
import { FranjaCifras, CifraFranja } from '@/shared/components/ui/FranjaCifras';
import { Pantalla, Seccion, SeccionesLadoALado } from '@/shared/components/ui/Seccion';
import { Tabla, Th, Td, Fila } from '@/shared/components/ui/Tabla';
import { Button } from '@/shared/components/ui/button';
import EmptyState from '@/shared/components/ui/EmptyState';
import {
  CurrencyEur,
  WarningCircle,
  Receipt,
  ArrowRight,
  Plus,
} from '@phosphor-icons/react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, LineChart, Line, CartesianGrid, Legend } from 'recharts';
import { formatDate } from '@/shared/lib/format';
import { ambitoComoObjeto } from '@/shared/lib/ambitoInforme';
// El recorrido guiado de la pantalla (#619): señala, paso a paso, cada parte.
import SelectorPeriodo from '@/shared/components/ui/SelectorPeriodo';
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import { hoyEnMadrid } from '@/shared/lib/fechas';

// «1.800 €», como la propuesta (pasada 2): con el punto de los miles siempre (es-ES
// no lo pone a cuatro cifras: «6750 €») y los céntimos solo cuando los hay.
const EUR_0 = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', useGrouping: 'always', maximumFractionDigits: 0 } as unknown as Intl.NumberFormatOptions);
const EUR_2 = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', useGrouping: 'always', minimumFractionDigits: 2, maximumFractionDigits: 2 } as unknown as Intl.NumberFormatOptions);
function formatEuros(n: unknown) {
  const v = Number(n || 0);
  return Math.round(v * 100) % 100 === 0 ? EUR_0.format(v) : EUR_2.format(v);
}

// «1.800 €» (pasada 2): el punto de los miles siempre y los céntimos solo si los hay.
function fmt(n) {
  return formatEuros(n);
}


// Defaults para filtros persistidos en URL (refresh-safe + compartible)
// 1 de enero del año de Madrid, escrito tal cual: `new Date(año, 0, 1).toISOString()` en
// España daba el 31/12 del año anterior (medianoche local = 23:00 UTC). CRM-ISEIE#1060.
const DEFAULT_FROM = `${hoyEnMadrid().slice(0, 4)}-01-01`;
const DEFAULT_TO = hoyEnMadrid();

export default function AccountingDashboardPage() {
  const navigate = useNavigate();
  const { activeProject, activeIssuerId } = useProjectContext();

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [range, setRange] = useUrlFilters({ from: DEFAULT_FROM, to: DEFAULT_TO });
  const [vend, setVend] = useState([]);

  useEffect(() => {
    const p = new URLSearchParams();
    if (activeProject?.id) p.set('projectId', String(activeProject.id));
    if (range.from) p.set('from', range.from);
    if (range.to) p.set('to', range.to);
    client.get(`/informes/ventas-vendedora?${p.toString()}`)
      .then((r) => setVend(r.success ? (r.data || []) : []))
      .catch(() => setVend([]));
  }, [activeProject?.id, range.from, range.to]);

  useEffect(() => {
    async function load() {
      setLoading(true);
      try {
        const res = await accountingApi.dashboard({
          // Con una sociedad puesta, sus campus sumados; con un campus, ese.
          // Antes se mandaba `activeProject.id` a secas, que con «todos» vale
          // -1 y el servidor contestaba «Number must be greater than 0»: el
          // panel se quedaba en blanco con un aviso rojo.
          ...ambitoComoObjeto({ activeIssuerId, activeProject }),
          from: range.from,
          to: range.to,
        });
        if (res.success) setData(res.data);
      } catch (err) {
        toast({ title: 'Error cargando dashboard', description: err?.data?.error || err.message, variant: 'destructive' });
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [activeProject?.id, activeIssuerId, range.from, range.to]);

  if (loading) {
    // Mientras carga, la forma de lo que viene: la franja de cifras, no cuatro tarjetas.
    return (
      <Pantalla>
        <PageHeader title="Contabilidad" subtitle="Cargando…" />
        <div role="status" aria-busy="true" className="grid grid-cols-2 border-b border-border motion-safe:animate-pulse lg:flex">
          <span className="sr-only">Cargando…</span>
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="min-w-0 flex-1 space-y-2 px-4 py-3.5 lg:px-6">
              <div className="h-3 w-24 rounded-md bg-muted" />
              <div className="h-5 w-20 rounded-md bg-muted" />
            </div>
          ))}
        </div>
      </Pantalla>
    );
  }

  if (!data) return null;

  const ingresos = data.ingresos || { total_cobrado: 0, total_pendiente: 0 };
  const egresos = data.egresos || { total: 0, por_categoria: [] };
  const balance = Number(data.balance || 0);
  const cuentas_por_cobrar = data.cuentas_por_cobrar || [];
  const trend = { ingresos: data.trend?.ingresos || [], egresos: data.trend?.egresos || [] };
  // Quien lleva un equipo comercial (QA del 09/11/2026): el servidor le
  // recorta las cifras a ella y su equipo y no le manda egresos ni balance,
  // que son de la empresa. Aquí no se pintan, y se dice por qué.
  const soloAdmin: string[] = Array.isArray(data.solo_administracion) ? data.solo_administracion : [];
  const sinEgresos = soloAdmin.includes('egresos');

  // Merge trend ingresos + egresos
  // El backend manda los totales reales; el listado viene con LIMIT 50.
  const cxc = data.cuentas_por_cobrar_resumen || {
    num: cuentas_por_cobrar.length,
    total: cuentas_por_cobrar.reduce((s, r) => s + Number(r.importe_pendiente || 0), 0),
    num_vencido: 0,
    total_vencido: 0,
  };

  const mesesSet = new Set([...trend.ingresos.map(x => x.mes), ...trend.egresos.map(x => x.mes)]);
  const meses = Array.from(mesesSet).sort();
  const trendData = meses.map(m => ({
    mes: m.slice(5),
    ingresos: trend.ingresos.find(x => x.mes === m)?.total || 0,
    egresos: trend.egresos.find(x => x.mes === m)?.total || 0,
  }));

  return (
    /* La forma nueva (pasada 2), la de Cobros en la propuesta: cabecera, franja de
       cifras de borde a borde, secciones sin caja y tablas de borde a borde. Nada
       se ha quitado. `Pantalla` pone el margen de scroll de lo que señala el
       recorrido (#619); en el móvil, la barra fija mide más. */
    <Pantalla className="max-sm:[&_[data-recorrido]]:scroll-mt-80">
      <PageHeader
        title="Contabilidad"
        subtitle={activeProject?.nombre || ''}
        actions={
          <>
            <VerRecorrido id="finanzas-dashboard" listo={!loading} />
            {!sinEgresos && (
              <Button onClick={() => navigate('/expenses')} aria-label="Nuevo egreso" className="whitespace-nowrap">
                <Plus size={16} /> <span className="hidden sm:inline">Egreso</span>
              </Button>
            )}
          </>
        }
      />

      {sinEgresos && (
        <p className="border-b border-border px-4 py-2.5 text-xs text-muted-foreground lg:px-6">
          Cifras de tu equipo comercial. Egresos y balance: solo para administración sin equipo.
        </p>
      )}

      {/* Las fechas, debajo: en la cabecera, en el móvil, ocupaban tres filas. */}
      <div data-recorrido="dashboard-fechas" className="flex flex-wrap items-center gap-2 border-b border-border bg-card px-4 py-3 lg:px-6">
        <SelectorPeriodo id="contabilidad" esteAno obligatorio valor={range} alElegir={(r) => setRange({ ...range, ...r })} />
      </div>

      {/* Las cifras en la franja, sin iconos ni colores de fondo: solo lo vencido y un
          balance negativo van en rojo. */}
      <FranjaCifras etiqueta="Resumen de la contabilidad" recorrido="dashboard-tarjetas">
        <CifraFranja titulo="Ingresos cobrados" cifra={fmt(ingresos.total_cobrado)} />
        <CifraFranja
          titulo="Facturado (emitido)"
          cifra={fmt(ingresos.total_emitido || 0)}
          detalle={ingresos.num_facturas ? `${ingresos.num_facturas} facturas` : undefined}
        />
        <CifraFranja
          titulo="Por cobrar"
          cifra={fmt(cxc.total)}
          detalle={cxc.num ? `${cxc.num} ventas` : undefined}
        />
        <CifraFranja
          titulo="Vencido"
          cifra={fmt(cxc.total_vencido)}
          detalle={cxc.num_vencido ? `${cxc.num_vencido} ventas · ver en Por cobrar` : undefined}
          tono={Number(cxc.total_vencido) > 0 ? 'peligro' : 'neutro'}
          onClick={() => navigate('/accounting/receivable?vencidas=1')}
        />
        {!sinEgresos && (<>
        <CifraFranja titulo="Egresos" cifra={fmt(egresos.total)} />
        <CifraFranja titulo="Balance neto" cifra={fmt(balance)} tono={balance < 0 ? 'peligro' : 'neutro'} />
        </>)}
      </FranjaCifras>

      {/* Graficas */}
      <SeccionesLadoALado>
        <Seccion titulo="Evolución mensual" detalle="Últimos 12 meses" data-recorrido="dashboard-evolucion">
          <ResponsiveContainer width="100%" height={220} minHeight={200}>
            <LineChart data={trendData} margin={{ top: 5, right: 12, left: 0, bottom: 5 }}>
              <CartesianGrid strokeDasharray="2 4" stroke="hsl(var(--border))" />
              <XAxis dataKey="mes" stroke="hsl(var(--muted-foreground))" fontSize={11} tickLine={false} axisLine={false} />
              <YAxis stroke="hsl(var(--muted-foreground))" fontSize={11} tickLine={false} axisLine={false} tickFormatter={(v) => v >= 1000 ? `${v/1000}k` : v} />
              <Tooltip formatter={(v) => fmt(v)} contentStyle={{ borderRadius: 6, border: '1px solid hsl(var(--border))', fontSize: 12 }} />
              <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />
              <Line type="monotone" dataKey="ingresos" stroke="#10b981" strokeWidth={2} name="Ingresos" dot={{ fill: '#10b981', r: 3 }} />
              {!sinEgresos && <Line type="monotone" dataKey="egresos" stroke="#ef4444" strokeWidth={2} name="Egresos" dot={{ fill: '#ef4444', r: 3 }} />}
            </LineChart>
          </ResponsiveContainer>
        </Seccion>

        {!sinEgresos && (
        <Seccion titulo="Egresos por categoría" data-recorrido="dashboard-egresos-categoria">
          {egresos.por_categoria.length === 0 ? (
            <EmptyState icon={Receipt} title="Sin egresos" description="No hay gastos registrados en este período" />
          ) : (
            <ResponsiveContainer width="100%" height={220} minHeight={200}>
              <BarChart data={egresos.por_categoria} layout="vertical" margin={{ top: 5, right: 12, left: 0, bottom: 5 }}>
                <CartesianGrid strokeDasharray="2 4" stroke="hsl(var(--border))" horizontal={false} />
                <XAxis type="number" stroke="hsl(var(--muted-foreground))" fontSize={11} tickLine={false} axisLine={false} tickFormatter={(v) => v >= 1000 ? `${v/1000}k` : v} />
                <YAxis type="category" dataKey="categoria" tickFormatter={(c) => { const t = String(c ?? '').replace(/_/g, ' '); return t.charAt(0).toUpperCase() + t.slice(1); }} stroke="hsl(var(--muted-foreground))" fontSize={12} width={100} tickLine={false} axisLine={false} />
                <Tooltip formatter={(v) => fmt(v)} cursor={{ fill: 'hsl(var(--muted))' }} contentStyle={{ borderRadius: 6, border: '1px solid hsl(var(--border))', fontSize: 12 }} />
                <Bar dataKey="total" fill="hsl(var(--muted-foreground))" fillOpacity={0.45} radius={[0, 4, 4, 0]} maxBarSize={20} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </Seccion>
        )}
      </SeccionesLadoALado>

      {/* Ventas por vendedora */}
      <Seccion titulo="Ventas por vendedora" sinRelleno data-recorrido="dashboard-vendedoras">
        {vend.length === 0 ? (
          <EmptyState icon={CurrencyEur} title="Sin ventas" description="No hay ventas en este período" />
        ) : (
          <Tabla className="tabla-cifras">
            <thead>
              <tr>
                <Th>Vendedora</Th>
                <Th numero>Ventas</Th>
                <Th numero>Clientes</Th>
                <Th numero>Cobrado</Th>
                <Th numero>Pendiente</Th>
              </tr>
            </thead>
            <tbody>
              {vend.map((v) => (
                <Fila key={v.vendedora}>
                  <Td className="font-medium">{v.vendedora}</Td>
                  <Td numero>{v.ventas}</Td>
                  <Td numero>{v.clientes}</Td>
                  <Td numero className="font-medium">{fmt(v.cobrado)}</Td>
                  <Td numero className="text-secundario">{fmt(v.pendiente)}</Td>
                </Fila>
              ))}
            </tbody>
          </Tabla>
        )}
      </Seccion>

      {/* Cuentas por cobrar */}
      <Seccion
        titulo={`Cuentas por cobrar (${cxc.num})`}
        sinRelleno
        data-recorrido="dashboard-por-cobrar"
        accion={cxc.num > 0 ? (
          <span className="text-muted-foreground">
            Total pendiente: <span className="font-semibold tabular-nums text-foreground">{fmt(cxc.total)}</span>
          </span>
        ) : undefined}
      >
        {cuentas_por_cobrar.length === 0 ? (
          <EmptyState icon={CurrencyEur} title="Todo cobrado" description="No hay cuentas pendientes en este momento" />
        ) : (
          <>
            {/* Desktop table */}
            <div className="hidden lg:block">
              <Tabla className="tabla-cifras">
                <thead>
                  <tr>
                    <Th>Prospecto</Th>
                    <Th>Producto</Th>
                    <Th>Proyecto</Th>
                    <Th numero>Total</Th>
                    <Th numero>Pagado</Th>
                    <Th numero>Pendiente</Th>
                    <Th>Vence</Th>
                    <Th />
                  </tr>
                </thead>
                <tbody>
                  {cuentas_por_cobrar.map(r => (
                    <Fila key={r.id} className="cursor-pointer" onClick={() => navigate(`/leads/${r.lead_id}`)}>
                      <Td className="py-2">
                        <div className="font-medium">{r.lead_nombre}</div>
                        <div className="text-xs text-muted-foreground">{r.lead_email}</div>
                      </Td>
                      <Td className="max-w-80 truncate text-secundario">{r.producto_contratado}</Td>
                      <Td className="text-secundario">{r.proyecto_nombre}</Td>
                      <Td numero>{fmt(r.importe_total)}</Td>
                      <Td numero>{fmt(r.importe_pagado)}</Td>
                      <Td numero className="font-medium">{fmt(r.importe_pendiente)}</Td>
                      <Td>
                        {r.vence ? (
                          r.vencido ? (
                            <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-destructive/10 px-2 text-xs font-medium text-destructive">
                              <WarningCircle size={12} weight="fill" aria-hidden="true" />
                              Vencida · {formatDate(r.vence)}
                            </span>
                          ) : formatDate(r.vence)
                        ) : (
                          <span className="text-muted-foreground">Sin fecha</span>
                        )}
                      </Td>
                      <Td className="text-right">
                        <ArrowRight size={16} className="inline text-muted-foreground" />
                      </Td>
                    </Fila>
                  ))}
                </tbody>
              </Tabla>
            </div>

            {/* Móvil: filas de borde a borde, a 16 del borde. */}
            <div className="divide-y divide-border/60 border-t border-border/60 lg:hidden">
              {cuentas_por_cobrar.map(r => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => navigate(`/leads/${r.lead_id}`)}
                  className="w-full space-y-1 px-4 py-3 text-left transition-colors hover:bg-muted/40 focus:outline-none focus:ring-2 focus:ring-primary/40"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium">{r.lead_nombre}</div>
                      <div className="truncate text-xs text-muted-foreground">{r.producto_contratado} · {r.proyecto_nombre}</div>
                    </div>
                    <span className="shrink-0 text-sm font-medium tabular-nums">{fmt(r.importe_pendiente)}</span>
                    {r.vence && (
                      <span className={`ml-2 shrink-0 text-xs ${r.vencido ? 'font-medium text-destructive' : 'text-muted-foreground'}`}>Vence {formatDate(r.vence)}</span>
                    )}
                  </div>
                  {r.fecha_compromiso_pago && (
                    <div className={`text-xs ${r.vencido ? 'font-medium text-destructive' : 'text-muted-foreground'}`}>
                      {r.vencido && <WarningCircle size={12} weight="fill" className="mr-1 inline align-[-2px]" />}
                      Vence {formatDate(r.fecha_compromiso_pago)}
                    </div>
                  )}
                </button>
              ))}
            </div>

            {cxc.num > cuentas_por_cobrar.length && (
              <p className="px-4 py-3 text-xs text-muted-foreground lg:px-6">
                Mostrando las {cuentas_por_cobrar.length} más próximas a vencer de {cxc.num}.{' '}
                <button type="button" onClick={() => navigate('/accounting/receivable')} className="text-primary hover:underline">Ver todas</button>
              </p>
            )}
          </>
        )}
      </Seccion>
    </Pantalla>
  );
}
