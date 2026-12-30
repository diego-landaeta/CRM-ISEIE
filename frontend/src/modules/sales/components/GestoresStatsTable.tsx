import { useEffect, useState } from 'react';
import { PencilSimple, X, Check } from '@phosphor-icons/react';
import client from '@/shared/api/client';
import { toast } from '@/shared/hooks/useToast';
import { formatDate } from '@/shared/lib/format';
import { NOMBRE_ROL } from '@/shared/lib/rolesAsignables';

interface GestorRow {
  user_id: number;
  nombre: string;
  email: string;
  role: string;
  is_available: boolean;
  /** Puede traer media venta (3,5) cuando alguna esta repartida con otra gestora. */
  ventas: number;
  /** Cuantas de esas ventas comparte con alguien. Metrica suya, no de la empresa. */
  compartidas?: number;
  /** Lo vendido: importe total de las ventas del periodo. */
  vendido: number;
  /** Lo cobrado en el periodo, por la fecha del cobro. Manda en el ranking y en la meta. */
  cobrado: number;
  /** Recibe leads en el ambito: si sale sin esto es porque vendio en el periodo. */
  recibe_leads?: boolean;
  meta_ventas: number | null;
  meta_facturacion: number | null;
  meta_set_by?: string | null;
  progreso_ventas_pct: number | null;
  progreso_facturacion_pct: number | null;
}

interface Props {
  projectId?: number | null;
  className?: string;
  /** Si false, no muestra columna de acciones (modo solo lectura) */
  canEdit?: boolean;
  /** Mes (YYYY-MM) que manda desde la pantalla. */
  periodo?: string;
  /** Las fechas del filtro de la pantalla. Mandan sobre el mes. */
  from?: string | null;
  to?: string | null;
}

/**
 * El numero de ventas, con decimal SOLO cuando lo hay.
 *
 * Una venta repartida entre dos vale media para cada una, asi que aqui pueden
 * salir 3,5. Pero quien no comparte nada sigue viendo un 3 limpio: enseñar
 * «3,0» a todo el mundo por si acaso ensucia la columna entera.
 */
function nVentas(n: number) {
  const v = Number(n) || 0;
  return Number.isInteger(v)
    ? String(v)
    : v.toLocaleString('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 2 });
}

function fmt(n: number) {
  return new Intl.NumberFormat('es-ES', { style: 'currency', useGrouping: 'always' as unknown as boolean, currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n || 0);
}

function currentPeriodo() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export default function GestoresStatsTable({ projectId, className = '', canEdit = true, periodo: periodoProp, from = null, to = null }: Props) {
  const [rows, setRows] = useState<GestorRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editVentas, setEditVentas] = useState('');
  const [editFact, setEditFact] = useState('');
  const [saving, setSaving] = useState(false);
  // El mes que diga el filtro de arriba; si no viene, el actual.
  const periodo = periodoProp || currentPeriodo();

  function load() {
    setLoading(true);
    const params: Record<string, string | number> = {};
    if (projectId) params.projectId = projectId;
    // El periodo NO se enviaba: la tabla pedia siempre el valor por defecto del
    // backend y salia todo a cero aunque arriba se estuviera mirando el año.
    if (periodo) params.periodo = periodo;
    // Las fechas van SIEMPRE que las haya: sin ellas la tabla contaba el mes
    // entero aunque arriba se estuviera mirando un solo dia.
    if (from && to) { params.from = from; params.to = to; }
    client.get<{ gestores: GestorRow[] }>('/ventas/gestores-stats', { params })
      .then((r) => { setRows(r?.data?.gestores || []); })
      .catch(() => setRows([]))
      .finally(() => setLoading(false));
  }

  useEffect(() => { load(); }, [projectId, periodo, from, to]); // eslint-disable-line react-hooks/exhaustive-deps

  function startEdit(row: GestorRow) {
    setEditingId(row.user_id);
    setEditVentas(String(row.meta_ventas ?? ''));
    setEditFact(String(row.meta_facturacion ?? ''));
  }

  async function saveEdit(row: GestorRow) {
    setSaving(true);
    try {
      await client.post('/ventas/goals', {
        user_id: row.user_id,
        project_id: projectId || null,
        periodo_yyyymm: periodo,
        meta_ventas: Number(editVentas) || 0,
        meta_facturacion: Number(editFact) || 0,
      });
      toast({ title: `Meta actualizada para ${row.nombre}` });
      setEditingId(null);
      load();
    } catch (err: unknown) {
      const e = err as { data?: { error?: string }; message?: string };
      toast({ title: 'Error', description: e?.data?.error || e?.message, variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className={`py-4 ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 mb-3">
        <h3 className="text-sm font-semibold">
          {/* El titulo dice lo que de verdad se esta contando. Decia el mes
              siempre, y con el filtro en un dia eso era mentira. */}
          Equipo de ventas — {from && to
            ? (from === to ? formatDate(from) : `${formatDate(from)} a ${formatDate(to)}`)
            : periodo === 'all' ? 'histórico' : periodo}
        </h3>
        <span className="text-xs text-muted-foreground whitespace-nowrap">{rows.length} {rows.length === 1 ? 'gestor' : 'gestores'}</span>
      </div>
      {loading ? (
        <div className="space-y-2">
          {Array.from({ length: 3 }).map((_, i) => <div key={i} className="h-10 bg-muted/40 rounded animate-pulse" />)}
        </div>
      ) : rows.length === 0 ? (
        <p className="text-xs text-muted-foreground text-center py-4">No hay gestores activos.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-muted-foreground border-b border-border">
              <tr>
                <th className="text-left py-2 font-medium">Gestor</th>
                <th className="text-right py-2 font-medium">Ventas / Meta</th>
                {/* LO COBRADO manda (12/11/2026): ordena la tabla y se mide
                    contra la meta. Antes la columna decía «Facturado» y era lo
                    vendido; y «Cobrado» era lo pagado de las ventas del mes, sin
                    las cuotas de ventas anteriores. */}
                <th className="text-right py-2 font-medium" title="Los cobros del periodo por su fecha de cobro, con las cuotas de ventas anteriores. Es la cifra del ranking.">Cobrado / Meta</th>
                <th className="text-right py-2 font-medium" title="El importe total de las ventas cerradas en el periodo.">Vendido</th>
                {canEdit && <th className="w-10"></th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const isEditing = editingId === r.user_id;
                const pctV = r.progreso_ventas_pct ?? 0;
                const pctF = r.progreso_facturacion_pct ?? 0;
                return (
                  <tr key={r.user_id} className="border-b last:border-0 border-border">
                    <td className="py-2.5 pr-2">
                      <p className="font-medium text-sm truncate" title={r.email}>{r.nombre}</p>
                      <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                        <span>{NOMBRE_ROL[r.role] || r.role}</span>
                        {r.recibe_leads === false && <span className="px-1.5 py-0.5 rounded bg-warning-soft text-warning-soft-foreground">No recibe leads</span>}
                      </p>
                    </td>
                    <td className="py-2.5 text-right tabular-nums">
                      {isEditing ? (
                        <input type="number" min="0" value={editVentas} onChange={(e) => setEditVentas(e.target.value)}
                          className="w-20 h-8 px-2 rounded border border-border bg-card text-right text-sm" />
                      ) : (
                        <>
                          <span className="font-semibold">{nVentas(r.ventas)}</span>
                          {/* Por que sale un 2,5: la venta compartida vale media
                              para cada una, y asi la suma de la tabla sigue
                              siendo el total real de la empresa. */}
                          {!!r.compartidas && (
                            <span
                              className="text-xs text-indigo-soft-foreground block"
                              title="Ventas atendidas a medias con otra gestora. Cada una suma su parte."
                            >
                              {r.compartidas === 1 ? '1 compartida' : `${r.compartidas} compartidas`}
                            </span>
                          )}
                          <span className="text-muted-foreground"> / {r.meta_ventas ?? '—'}</span>
                          {r.meta_ventas != null && r.meta_ventas > 0 && (
                            <div className="mt-1 h-1 rounded-full bg-muted overflow-hidden ml-auto" style={{ maxWidth: 100 }}>
                              <div className={`h-full ${pctV >= 100 ? 'bg-success' : pctV >= 50 ? 'bg-warning' : 'bg-destructive'}`} style={{ width: `${pctV}%` }} />
                            </div>
                          )}
                        </>
                      )}
                    </td>
                    <td className="py-2.5 text-right tabular-nums">
                      {isEditing ? (
                        <input type="number" min="0" step="0.01" value={editFact} onChange={(e) => setEditFact(e.target.value)}
                          className="w-24 h-8 px-2 rounded border border-border bg-card text-right text-sm" />
                      ) : (
                        <>
                          <span className="font-semibold text-success-soft-foreground">{fmt(r.cobrado)}</span>
                          <span className="text-muted-foreground text-xs block">{r.meta_facturacion != null ? `Meta ${fmt(r.meta_facturacion)}` : 'Sin meta'}</span>
                          {r.meta_facturacion != null && r.meta_facturacion > 0 && (
                            <div className="mt-1 h-1 rounded-full bg-muted overflow-hidden ml-auto" style={{ maxWidth: 100 }}>
                              <div className={`h-full ${pctF >= 100 ? 'bg-success' : pctF >= 50 ? 'bg-warning' : 'bg-destructive'}`} style={{ width: `${pctF}%` }} />
                            </div>
                          )}
                        </>
                      )}
                    </td>
                    <td className="py-2.5 text-right tabular-nums text-muted-foreground">{fmt(r.vendido)}</td>
                    {canEdit && (
                      <td className="py-2.5 text-right">
                        {isEditing ? (
                          <div className="flex gap-1 justify-end">
                            <button onClick={() => setEditingId(null)} disabled={saving} className="p-1.5 rounded hover:bg-muted text-muted-foreground"><X size={14} /></button>
                            <button onClick={() => saveEdit(r)} disabled={saving} className="p-1.5 rounded hover:bg-success-soft text-success-soft-foreground"><Check size={14} weight="bold" /></button>
                          </div>
                        ) : (
                          <button onClick={() => startEdit(r)} title="Establecer meta" className="p-1.5 rounded hover:bg-muted text-muted-foreground hover:text-primary">
                            <PencilSimple size={13} />
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
