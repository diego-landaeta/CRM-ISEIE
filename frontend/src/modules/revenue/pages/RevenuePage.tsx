import Persona from '@/shared/components/ui/Persona';
import { useState, useEffect, useMemo } from 'react';
import { useProjectContext } from '@/contexts/ProjectContext';
import client from '@/shared/api/client';
import PageHeader from '@/shared/components/ui/PageHeader';
import SkeletonTable from '@/shared/components/ui/SkeletonTable';
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { formatDate } from '@/shared/lib/format';
import { soloFecha } from '@/shared/lib/fechas';
// El recorrido guiado de la pantalla (CRM-ISEIE#619, gemela de CRM#941).
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import { Pantalla, Seccion } from '@/shared/components/ui/Seccion';
import { FranjaCifras, CifraFranja } from '@/shared/components/ui/FranjaCifras';
import { Tabla, Th, Td, Fila } from '@/shared/components/ui/Tabla';

type TipoPago = 'pago_completo' | 'abono_parcial' | string;

interface Conversion {
  id: number;
  lead_nombre?: string | null;
  lead?: string | null;
  producto_contratado?: string | null;
  importe_total: number | string;
  tipo_pago?: TipoPago | null;
  fecha_conversion: string;
}

interface MonthlyPoint {
  mes: string;
  ingresos: number;
}

const TIPO_STYLES: Record<string, string> = {
  pago_completo: 'bg-success-soft text-success-soft-foreground',
  abono_parcial: 'bg-warning-soft text-warning-soft-foreground',
};

// Con el punto de los miles siempre (es-ES no lo pone a cuatro cifras) y los
// céntimos, con sus dos cifras, solo cuando los hay: «8.900», «1.112,50».
function fmt(n: number | string | null | undefined): string {
  const v = Number(n || 0);
  const decimales = Math.round(v * 100) % 100 === 0 ? 0 : 2;
  return new Intl.NumberFormat('es-ES', {
    useGrouping: 'always', minimumFractionDigits: decimales, maximumFractionDigits: decimales,
  } as unknown as Intl.NumberFormatOptions).format(v);
}

// Las fechas de venta llegan como DATE («2026-10-12»): `new Date()` las lee
// en UTC y en Latinoamérica salían un día antes (#693). `formatDate` lee el día
// tal cual y, si trae hora, la respeta.
function fmtDate(d: string | null | undefined): string {
  if (!d) return '—';
  return formatDate(d);
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ value: number }>;
  label?: string;
}

function CustomTooltip({ active, payload, label }: CustomTooltipProps) {
  if (!active || !payload?.length) return null;
  return (
        <div className="rounded-lg border border-border bg-card px-3 py-2 text-xs font-semibold text-foreground shadow-lg">
      {label}: <span className="text-success">{fmt(payload[0].value)} €</span>
     </div>
  );
}

export default function RevenuePage() {
  const { activeProject } = useProjectContext();
  const [conversions, setConversions] = useState<Conversion[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!activeProject?.id) return;
    setLoading(true);
    client.get(`/conversions?projectId=${activeProject.id}&limit=100`)
      .then(res => { if (res.success) setConversions((res.data as Conversion[]) || []); })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [activeProject?.id]);

  const stats = useMemo(() => {
    const now = new Date();
    const mesActual = now.getMonth();
    const anioActual = now.getFullYear();
    const estesMes = conversions.filter(c => {
      // Una venta del día 1 contaba en el mes anterior en Latinoamérica (#693).
      const d = soloFecha(c.fecha_conversion);
      if (!d) return false;
      return d.getMonth() === mesActual && d.getFullYear() === anioActual;
    });
    const ingresosMes = estesMes.reduce((s, c) => s + Number(c.importe_total || 0), 0);
    const convertidoMes = estesMes.length;
    const ticketMedio = convertidoMes > 0 ? ingresosMes / convertidoMes : 0;
    return { ingresosMes, convertidoMes, ticketMedio };
  }, [conversions]);

  const monthly = useMemo<MonthlyPoint[]>(() => {
    const map: Record<string, MonthlyPoint> = {};
    const now = new Date();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = d.toLocaleDateString('es-ES', { month: 'short', year: '2-digit' });
      map[key] = { mes: key, ingresos: 0 };
    }
    conversions.forEach(c => {
      const d = soloFecha(c.fecha_conversion);
      if (!d) return;
      const key = d.toLocaleDateString('es-ES', { month: 'short', year: '2-digit' });
      if (map[key]) map[key].ingresos += Number(c.importe_total || 0);
    });
    return Object.values(map);
  }, [conversions]);

  const recent = conversions.slice(0, 20);

  const tipoDe = (c, corto = false) => (
    <span className={`inline-flex h-[22px] items-center rounded-[6px] px-2 text-xs font-medium ${TIPO_STYLES[c.tipo_pago] || 'bg-muted text-muted-foreground'}`}>
      {c.tipo_pago === 'pago_completo' ? 'Completo' : corto || c.tipo_pago === 'abono_parcial' ? 'Parcial' : c.tipo_pago || '—'}
    </span>
  );

  return (
    /* Rediseño CRM#1441: de borde a borde, cifras en franja y la tabla de todas.
       Margen de scroll del recorrido (#619): lo pone Pantalla; en el móvil, más. */
    <Pantalla className="max-sm:[&_[data-recorrido]]:scroll-mt-64">
      <PageHeader
        title="Ingresos"
        subtitle={`Conversiones, pagos y evolución${activeProject?.nombre ? ' — ' + activeProject.nombre : ''}`}
        actions={<VerRecorrido id="conversiones" listo={!loading} />}
      />

      <div data-recorrido="conversiones-tarjetas">
        <FranjaCifras etiqueta="Las conversiones del mes">
          <CifraFranja titulo="Ingresos del mes" cifra={`${fmt(stats.ingresosMes)} €`} detalle="Este mes" />
          <CifraFranja titulo="Conversiones del mes" cifra={stats.convertidoMes} />
          <CifraFranja titulo="Ticket medio" cifra={`${fmt(stats.ticketMedio)} €`} />
        </FranjaCifras>
      </div>

      <Seccion titulo="Evolución de ingresos" detalle="Últimos 6 meses" data-recorrido="conversiones-evolucion">
        <ResponsiveContainer width="100%" height={240}>
          <AreaChart data={monthly}>
            <defs>
              <linearGradient id="colorIngresos" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="hsl(var(--success))" stopOpacity={0.15} />
                <stop offset="95%" stopColor="hsl(var(--success))" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
            <XAxis dataKey="mes" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: 'hsl(var(--muted-foreground))' }} />
            <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: 'hsl(var(--muted-foreground))' }} tickFormatter={(v) => v >= 1000 ? `${(v / 1000).toFixed(0)}k` : v} />
            <Tooltip content={<CustomTooltip />} />
            <Area type="monotone" dataKey="ingresos" stroke="hsl(var(--success))" strokeWidth={2} fill="url(#colorIngresos)" />
          </AreaChart>
        </ResponsiveContainer>
      </Seccion>

      <Seccion titulo="Conversiones recientes" detalle="Últimos pagos registrados" data-recorrido="conversiones-lista" sinRelleno>
        {loading ? (
          <div className="px-4 pb-4 lg:px-6"><SkeletonTable rows={4} columns={5} className="border-0 rounded-none" /></div>
        ) : recent.length === 0 ? (
          <p className="px-4 py-10 text-center text-sm text-muted-foreground lg:px-6">Aún no hay conversiones en este proyecto.</p>
        ) : (
          <>
            <div className="hidden md:block">
              <Tabla>
                <thead>
                  <tr>
                    <Th>Prospecto</Th>
                    <Th>Producto</Th>
                    <Th numero>Importe</Th>
                    <Th>Tipo</Th>
                    <Th>Fecha</Th>
                  </tr>
                </thead>
                <tbody>
                  {recent.map((c) => (
                    <tr key={c.id} className="border-b last:border-0 hover:bg-muted/50 transition-colors">
                      <td className="px-5 py-3"><Persona anchoClassName="max-w-52 2xl:max-w-80" nombre={c.lead_nombre || c.lead} /></td>
                      <td className="px-5 py-3 text-muted-foreground">{c.producto_contratado || '—'}</td>
                      <td className="px-5 py-3 text-right font-semibold tabular-nums">{fmt(c.importe_total)} &euro;</td>
                      <td className="px-5 py-3">
                        <span className={`px-2.5 py-1 rounded-full text-[11px] font-medium ${TIPO_STYLES[c.tipo_pago] || 'bg-muted text-muted-foreground'}`}>
                          {c.tipo_pago === 'pago_completo' ? 'Completo' : c.tipo_pago === 'abono_parcial' ? 'Parcial' : c.tipo_pago || '—'}
                        </span>
                      </td>
                      <td className="px-5 py-3 text-muted-foreground">{fmtDate(c.fecha_conversion)}</td>
                    </tr>
                  ))}
                </tbody>
              </Tabla>
            </div>
            <ul className="md:hidden">
              {recent.map((c) => (
                <li key={c.id} className="border-b border-border/60 px-4 py-3">
                  <div className="flex items-center justify-between gap-3">
                    <span className="truncate text-sm font-medium">{c.lead_nombre || '—'}</span>
                    <span className="flex-shrink-0 text-sm font-semibold tabular-nums">{fmt(c.importe_total)} &euro;</span>
                  </div>
                  <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                    <span className="min-w-0 truncate">{c.producto_contratado || '—'}</span>
                    <span className="ml-auto flex flex-shrink-0 items-center gap-2">{tipoDe(c, true)}<span className="text-tenue">{fmtDate(c.fecha_conversion)}</span></span>
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </Seccion>
    </Pantalla>
  );
}
