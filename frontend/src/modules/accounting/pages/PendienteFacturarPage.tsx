// PendienteFacturarPage — lista de ventas creadas por el backfill (importe 0)
// o cualquier conversion con importe_total = 0, para que las gestoras las
// completen con el importe real.

import Dialogo from '@/shared/components/ui/Dialogo';
import Field from '@/shared/components/ui/Field';
import { inputClass } from '@/shared/lib/ui';
import { cn } from '@/shared/lib/utils';
import Persona from '@/shared/components/ui/Persona';
import { useState, useEffect, useCallback } from 'react';
import client from '@/shared/api/client';
import { formatDate } from '@/shared/lib/format';
import { useProjectContext } from '@/contexts/ProjectContext';
import PageHeader from '@/shared/components/ui/PageHeader';
// El recorrido guiado de la pantalla (CRM-ISEIE#619, gemela de CRM#941).
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import EmptyState from '@/shared/components/ui/EmptyState';
import { Pantalla } from '@/shared/components/ui/Seccion';
import SkeletonTable from '@/shared/components/ui/SkeletonTable';
import { toast } from '@/shared/hooks/useToast';
import { Receipt, PencilSimple } from '@phosphor-icons/react';
import { useNavigate } from 'react-router-dom';
import { rutaApp } from '@/shared/lib/rutaApp';

interface Conversion {
  id: number;
  lead_id: number;
  lead_nombre?: string;
  lead_email?: string;
  producto_contratado?: string | null;
  producto_contratado_id?: number | null;
  importe_total: number | string;
  importe_pagado: number | string;
  fecha_conversion?: string;
  metodo_pago?: string | null;
  notas_pago?: string | null;
  proyecto_nombre?: string;
}

const PAYMENT_METHODS = [
  { value: '', label: '— Sin especificar —' },
  { value: 'transferencia', label: 'Transferencia' },
  { value: 'tarjeta', label: 'Tarjeta' },
  { value: 'efectivo', label: 'Efectivo' },
  { value: 'paypal', label: 'PayPal' },
  { value: 'fraccionado', label: 'Fraccionado' },
];

function fmt(n: number | string): string {
  // Con centimos: es el importe exacto que va a ir en una factura.
  return new Intl.NumberFormat('es-ES', {
    style: 'currency', useGrouping: 'always' as unknown as boolean, currency: 'EUR',
    minimumFractionDigits: 2, maximumFractionDigits: 2,
  }).format(Number(n || 0));
}

// Las fechas de venta llegan como DATE («2026-10-12»): `new Date()` las lee
// en UTC y en Latinoamérica salían un día antes (#693). `formatDate` lee el día
// tal cual y, si trae hora, la respeta.
function fmtDate(d?: string | null): string {
  if (!d) return '—';
  return formatDate(d);
}

const PER_PAGE = 50;

export default function PendienteFacturarPage() {
  const { activeProject } = useProjectContext() as { activeProject: { id?: number | null; nombre?: string } };
  const navigate = useNavigate();
  const [items, setItems] = useState<Conversion[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<Conversion | null>(null);
  const [page, setPage] = useState(1);

  const load = useCallback(async () => {
    if (!activeProject?.id) return;
    setLoading(true);
    try {
      // Paginado: antes pedia 100 y el contador mentia en cuanto habia mas.
      const res = await client.get<Conversion[]>(
        `/conversions?projectId=${activeProject.id}&pendingBilling=true&page=${page}&limit=${PER_PAGE}`
      );
      if (res.success) {
        setItems(res.data || []);
        setTotal(((res as { pagination?: { total?: number } }).pagination?.total) ?? (res.data?.length || 0));
      }
    } catch (err) {
      const e = err as { message?: string };
      toast({ title: 'Error', description: e?.message || 'No se pudo cargar la lista', variant: 'destructive' });
    } finally { setLoading(false); }
  }, [activeProject?.id, page]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { setPage(1); }, [activeProject?.id]);

  const totalPages = Math.max(1, Math.ceil(total / PER_PAGE));

  return (
    /* Margen de scroll en lo que señala el recorrido (#941): la barra fija de
       arriba no tapa el principio al subir hasta ello. */
    <Pantalla>
      <PageHeader
        title="Pendientes de facturar"
        actions={<VerRecorrido id="pendientes-facturar" listo={!loading} />}
        subtitle={`Ventas registradas sin importe — completar para que aparezcan en facturación${activeProject?.nombre ? ` (${activeProject.nombre})` : ''}`}
      />

      <p data-recorrido="pendientes-aviso" className="border-b border-border px-4 py-3 text-sm text-muted-foreground lg:px-6">
        Se marcaron como convertidas sin poner el importe. Al completarlo, pasan a facturación.
      </p>

      {loading ? (
        <SkeletonTable rows={5} columns={6} />
      ) : items.length === 0 ? (
        <div className="border-b border-border bg-card">
          <EmptyState
            icon={Receipt}
            title="No hay ventas pendientes"
            description="Todas las conversiones tienen importe registrado. Cuando una venta nueva quede sin importe aparecerá aquí."
          />
        </div>
      ) : (
        <>
          <p data-recorrido="pendientes-cuantas" className="px-4 py-2.5 text-sm text-muted-foreground lg:px-6">
            <strong className="font-medium text-foreground">{total}</strong> {total === 1 ? 'venta' : 'ventas'} sin importe en este proyecto
          </p>

          {/* La tabla (PC) y las tarjetas (móvil) juntas: lo que señala el recorrido (#619). */}
          <div data-recorrido="pendientes-lista">
          {/* Tabla escritorio */}
          <div className="hidden lg:block border-y border-border bg-card overflow-hidden [&_td:first-child]:pl-6 [&_th:first-child]:pl-6 [&_td:last-child]:pr-6 [&_th:last-child]:pr-6">
            <table className="tabla-cifras w-full text-sm">
              <thead className="text-xs text-muted-foreground border-b border-border">
                <tr>
                  <th className="text-left px-4 py-2.5 font-medium">Cliente</th>
                  <th className="text-left px-4 py-2.5 font-medium">Programa</th>
                  <th className="text-left px-4 py-2.5 font-medium">Fecha conversión</th>
                  <th className="text-right px-4 py-2.5 font-medium">Importe actual</th>
                  <th className="text-right px-4 py-2.5 font-medium">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {items.map((c) => (
                  <tr key={c.id} className="border-b last:border-0 hover:bg-muted/30">
                    <td className="px-4 py-3">
                      <Persona anchoClassName="max-w-52 2xl:max-w-80" nombre={c.lead_nombre} debajo={c.lead_email}>
                        <button onClick={() => navigate(`/leads/${c.lead_id}`)} className="hover:underline underline-offset-4">
                          {c.lead_nombre || `Prospecto ${c.lead_id}`}
                        </button>
                      </Persona>
                    </td>
                    <td className="px-4 py-3">{c.producto_contratado || <span className="italic text-muted-foreground">Sin programa</span>}</td>
                    <td className="px-4 py-3 text-muted-foreground">{fmtDate(c.fecha_conversion)}</td>
                    <td className="px-4 py-3 text-right tabular-nums font-semibold">
                      {fmt(c.importe_total)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        onClick={() => setEditing(c)}
                        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-border bg-card text-xs font-medium hover:bg-muted"
                      >
                        <PencilSimple size={13} weight="bold" /> Completar
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Cards mobile */}
          <div className="lg:hidden divide-y divide-border border-y border-border text-sm">
            {items.map((c) => (
              <div key={c.id} className="flex items-center gap-3 bg-card px-4 py-2.5">
                <div className="min-w-0 flex-1">
                  <button onClick={() => navigate(`/leads/${c.lead_id}`)} className="block max-w-full truncate text-left font-medium hover:underline">
                    {c.lead_nombre || `Lead #${c.lead_id}`}
                  </button>
                  {c.lead_email && <p className="truncate text-xs text-muted-foreground">{c.lead_email}</p>}
                  <p className="text-xs text-muted-foreground">{c.producto_contratado || 'Sin programa'} · {fmtDate(c.fecha_conversion)}</p>
                </div>
                <div className="flex shrink-0 flex-col items-end">
                  <span className="font-semibold tabular-nums">{fmt(c.importe_total)}</span>
                  <button onClick={() => setEditing(c)} className="-mr-2 inline-flex h-8 items-center rounded-md px-2 font-medium text-primary hover:bg-muted">
                    Completar
                  </button>
                </div>
              </div>
            ))}
          </div>

          </div>

          {totalPages > 1 && (
            <div data-recorrido="pendientes-paginas" className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm lg:px-6">
              <span className="text-muted-foreground">
                {(page - 1) * PER_PAGE + 1}–{Math.min(page * PER_PAGE, total)} de {total}
              </span>
              <div className="flex items-center gap-2">
                <button type="button" disabled={page <= 1} onClick={() => setPage((v) => Math.max(1, v - 1))}
                  className="h-8 px-3 rounded-md border border-border disabled:opacity-40 hover:bg-muted">Anterior</button>
                <span className="text-muted-foreground tabular-nums">{page} / {totalPages}</span>
                <button type="button" disabled={page >= totalPages} onClick={() => setPage((v) => Math.min(totalPages, v + 1))}
                  className="h-8 px-3 rounded-md border border-border disabled:opacity-40 hover:bg-muted">Siguiente</button>
              </div>
            </div>
          )}
        </>
      )}

      {editing && (
        <EditDialog
          conversion={editing}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); load(); }}
        />
      )}
    </Pantalla>
  );
}

// ─── Dialog de edición ────────────────────────────────────────────────────
function EditDialog({ conversion, onClose, onSaved }: { conversion: Conversion; onClose: () => void; onSaved: () => void }) {
  const [importeTotal, setImporteTotal] = useState(String(conversion.importe_total || ''));
  const [importePagado, setImportePagado] = useState(String(conversion.importe_pagado || ''));
  const [metodo, setMetodo] = useState(conversion.metodo_pago || '');
  const [producto, setProducto] = useState(conversion.producto_contratado || '');
  const [saving, setSaving] = useState(false);

  async function save() {
    const total = parseFloat(importeTotal);
    const pagado = parseFloat(importePagado || '0');
    if (!isFinite(total) || total <= 0) {
      toast({ title: 'Importe inválido', description: 'El importe total debe ser > 0', variant: 'destructive' });
      return;
    }
    if (pagado > total) {
      toast({ title: 'Importe pagado inválido', description: 'No puede ser mayor que el total', variant: 'destructive' });
      return;
    }
    setSaving(true);
    try {
      const body: Record<string, unknown> = {
        importe_total: total,
        importe_pagado: pagado,
        producto_contratado: producto.trim() || conversion.producto_contratado || 'Sin programa',
      };
      if (metodo) body.metodo_pago = metodo;
      await client.patch(`/conversions/${conversion.id}`, body);
      toast({ title: 'Venta actualizada', description: 'Ya aparece en facturación' });
      onSaved();
    } catch (err) {
      const e = err as { data?: { error?: string }; message?: string };
      toast({ title: 'Error', description: e?.data?.error || e?.message, variant: 'destructive' });
    } finally { setSaving(false); }
  }

  return (
    <Dialogo
      open
      onClose={onClose}
      bloqueado={saving}
      titulo="Completar venta"
      ayuda={<>{conversion.lead_nombre} · {fmtDate(conversion.fecha_conversion)}</>}
      accion={{ texto: saving ? 'Guardando…' : 'Guardar', disabled: saving, onClick: save }}
    >
      <Field label="Programa contratado" htmlFor="completar-programa">
        <input id="completar-programa" value={producto} onChange={(e) => setProducto(e.target.value)} className={inputClass} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Importe total (€)" required htmlFor="completar-total">
          <input id="completar-total" type="number" min="0" step="0.01" value={importeTotal}
            onChange={(e) => setImporteTotal(e.target.value)} className={cn(inputClass, 'tabular-nums')} />
        </Field>
        <Field label="Importe pagado (€)" htmlFor="completar-pagado">
          <input id="completar-pagado" type="number" min="0" step="0.01" value={importePagado}
            onChange={(e) => setImportePagado(e.target.value)} placeholder="0" className={cn(inputClass, 'tabular-nums')} />
        </Field>
      </div>
      <Field label="Método de pago" htmlFor="completar-metodo">
        <select id="completar-metodo" value={metodo} onChange={(e) => setMetodo(e.target.value)} className={inputClass}>
          {PAYMENT_METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
        </select>
      </Field>
      <a href={rutaApp(`/leads/${conversion.lead_id}`)} className="inline-block text-xs text-primary hover:underline">
        Ver ficha del cliente
      </a>
    </Dialogo>
  );
}
