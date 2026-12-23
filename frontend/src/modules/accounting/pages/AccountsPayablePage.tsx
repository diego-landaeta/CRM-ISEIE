import { lazy, Suspense, useEffect, useState } from 'react';
import { payableApi } from '../api/payable.api';
import { useProjectContext } from '@/contexts/ProjectContext';
import PageHeader from '@/shared/components/ui/PageHeader';
// El recorrido guiado de la pantalla (#941): señala, paso a paso, cada parte.
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import { Pantalla } from '@/shared/components/ui/Seccion';
import { FranjaCifras, CifraFranja } from '@/shared/components/ui/FranjaCifras';
import EmptyState from '@/shared/components/ui/EmptyState';
import SkeletonTable from '@/shared/components/ui/SkeletonTable';
import { toast } from '@/shared/hooks/useToast';
import { formatDate } from '@/shared/lib/format';
import {
  CurrencyEur,
  WarningCircle,
  Receipt,
  Plus,
  Trash,
} from '@phosphor-icons/react';

const ConfirmDialog = lazy(() => import('@/shared/components/ui/ConfirmDialog'));
const PayableDialog = lazy(() => import('../components/PayableDialog'));
const PaymentDialog = lazy(() => import('../components/PaymentDialog'));

const ESTADOS = [
  { v: '', label: 'Todas' },
  { v: 'pendiente', label: 'Pendientes' },
  { v: 'parcial', label: 'Parciales' },
  { v: 'pagado', label: 'Pagadas' },
  { v: 'cancelado', label: 'Canceladas' },
];

function fmt(n) {
  return new Intl.NumberFormat('es-ES', { style: 'currency', useGrouping: 'always' as unknown as boolean, currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(n || 0));
}

export default function AccountsPayablePage() {
  const { activeProject } = useProjectContext();
  const [items, setItems] = useState([]);
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [filterEstado, setFilterEstado] = useState('');
  const [rango, setRango] = useState({ from: '', to: '' });
  const [dialog, setDialog] = useState(null); // 'new' | { type: 'pay', payable }
  const [pendingDelete, setPendingDelete] = useState(null);
  const projId = activeProject?.id;

  async function load() {
    setLoading(true);
    try {
      const params: Record<string, string | number> = {};
      if (projId) params.projectId = projId;
      if (filterEstado) params.estado = filterEstado;
      if (rango.from) params.from = rango.from;
      if (rango.to) params.to = rango.to;
      // Las tarjetas de arriba respetan el mismo rango que el listado.
      const statsParams: Record<string, string | number> = {};
      if (projId) statsParams.projectId = projId;
      if (rango.from) statsParams.from = rango.from;
      if (rango.to) statsParams.to = rango.to;
      const [listRes, statsRes] = await Promise.all([
        payableApi.list(params),
        payableApi.stats(statsParams),
      ]);
      if (listRes.success) setItems(listRes.data);
      if (statsRes.success) setStats(statsRes.data);
    } catch (err) {
      toast({ title: 'Error cargando', description: err.message, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load();   }, [projId, filterEstado, rango.from, rango.to]);

  function handleDelete(id) { setPendingDelete(id); }
  async function doDelete() {
    try {
      await payableApi.remove(pendingDelete);
      toast({ title: 'Eliminada' });
      load();
    } catch (err) { toast({ title: 'Error', description: err.message, variant: 'destructive' }); }
    finally { setPendingDelete(null); }
  }

  return (
    /* Margen de scroll en lo que señala el recorrido (#941): la barra fija de
       arriba no tapa el principio al subir hasta ello. */
    <Pantalla>
      <PageHeader
        title="Cuentas por pagar"
        subtitle={`${activeProject ? activeProject.nombre + ' — ' : ''}Facturas y deudas con proveedores`}
        actions={
          <button
            onClick={() => setDialog('new')}
            aria-label="Nueva factura"
            className="inline-flex items-center gap-2 h-9 px-3 sm:px-4 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 focus:outline-none focus:ring-2 focus:ring-primary/40"
          >
            <Plus size={14} weight="bold" /> <span className="hidden sm:inline">Nueva factura</span>
          </button>
        }
      />

      {stats && (
        <FranjaCifras etiqueta="Lo que se debe a proveedores" recorrido="pagar-tarjetas">
          <CifraFranja titulo="Facturado" cifra={fmt(stats.total_facturado)} />
          <CifraFranja titulo="Pagado" cifra={fmt(stats.total_pagado)} />
          <CifraFranja titulo="Pendiente" cifra={fmt(stats.total_pendiente)} tono={Number(stats.total_pendiente) > 0 ? 'aviso' : 'neutro'} />
          <CifraFranja titulo="Vencidas" cifra={stats.vencidas} tono={stats.vencidas > 0 ? 'peligro' : 'neutro'} detalle="Sin pagar y con la fecha pasada" />
        </FranjaCifras>
      )}

      <div className="border-b border-border bg-card">
        <div data-recorrido="pagar-filtros" className="border-b border-border px-4 py-2.5 overflow-x-auto lg:px-6">
          <div className="flex items-center gap-2 w-max">
            {ESTADOS.map(e => (
              <button
                key={e.v}
                onClick={() => setFilterEstado(e.v)}
                aria-pressed={filterEstado === e.v}
                className={`h-8 px-3 rounded-md text-[13px] transition-colors whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${filterEstado === e.v ? 'bg-muted font-semibold text-foreground' : 'text-muted-foreground hover:text-foreground hover:bg-muted/60'}`}
              >
                {e.label}
              </button>
            ))}
            <span className="w-px h-6 bg-border mx-1" />
            <label className="text-[13px] text-muted-foreground whitespace-nowrap">Desde</label>
            <input type="date" value={rango.from} onChange={(e) => setRango((v) => ({ ...v, from: e.target.value }))}
              className="h-8 px-2 rounded-md border border-border bg-card text-[13px]" />
            <label className="text-[13px] text-muted-foreground whitespace-nowrap">Hasta</label>
            <input type="date" value={rango.to} onChange={(e) => setRango((v) => ({ ...v, to: e.target.value }))}
              className="h-8 px-2 rounded-md border border-border bg-card text-[13px]" />
            {(rango.from || rango.to) && (
              <button type="button" onClick={() => setRango({ from: '', to: '' })}
                className="text-[11px] text-primary hover:underline whitespace-nowrap">Quitar fechas</button>
            )}
          </div>
        </div>

        {loading ? (
          <div className="p-4">
            <SkeletonTable rows={5} columns={8} className="border-0" />
          </div>
        ) : items.length === 0 ? (
          <EmptyState icon={Receipt} title="Sin facturas" description="No hay cuentas por pagar registradas" />
        ) : (
          <>
            {/* Desktop table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="tabla-cifras w-full text-sm">
                <thead className="text-[12px] text-muted-foreground border-b border-border">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-medium">Proveedor</th>
                    <th className="text-left px-4 py-2.5 font-medium">Concepto</th>
                    <th className="text-left px-4 py-2.5 font-medium">Categoría</th>
                    <th className="text-right px-4 py-2.5 font-medium">Total</th>
                    <th className="text-right px-4 py-2.5 font-medium">Pagado</th>
                    <th className="text-right px-4 py-2.5 font-medium">Pendiente</th>
                    <th className="text-left px-4 py-2.5 font-medium">Vence</th>
                    <th className="text-left px-4 py-2.5 font-medium">Estado</th>
                    <th className="px-4 py-2.5"></th>
                  </tr>
                </thead>
                <tbody>
                  {items.map(r => (
                    <tr key={r.id} className="border-b last:border-0 hover:bg-muted/30">
                      <td className="px-4 py-3">
                        <div className="font-semibold">{r.proveedor}</div>
                        {r.proyecto_nombre && <div className="text-[10px] text-muted-foreground">{r.proyecto_nombre}</div>}
                      </td>
                      <td className="px-4 py-3">{r.concepto}</td>
                      <td className="px-4 py-3"><span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-muted">{r.categoria}</span></td>
                      <td className="px-4 py-3 text-right tabular-nums">{fmt(r.importe_total)}</td>
                      <td className="px-4 py-3 text-right tabular-nums text-green-600 dark:text-green-400">{fmt(r.importe_pagado)}</td>
                      <td className="px-4 py-3 text-right tabular-nums font-bold text-orange-600 dark:text-orange-400">{fmt(r.importe_pendiente)}</td>
                      <td className="px-4 py-3">
                        {r.fecha_compromiso_pago ? (
                          <span className={r.vencido ? 'text-red-600 dark:text-red-400 font-semibold' : ''}>
                            {r.vencido && <WarningCircle size={12} weight="fill" className="inline mr-1" />}
                            {formatDate(r.fecha_compromiso_pago)}
                          </span>
                        ) : <span className="text-muted-foreground">—</span>}
                      </td>
                      <td className="px-4 py-3">
                        <span className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                          r.estado === 'pagado' ? 'bg-success-soft text-success-soft-foreground' :
                          r.estado === 'parcial' ? 'bg-warning-soft text-warning-soft-foreground' :
                          r.estado === 'cancelado' ? 'bg-muted text-muted-foreground' :
                          'bg-orange-100 text-orange-700 dark:bg-orange-950/30 dark:text-orange-400'
                        }`}>{r.estado}</span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex items-center justify-end gap-1">
                          {r.estado !== 'pagado' && r.estado !== 'cancelado' && (
                            <button
                              onClick={() => setDialog({ type: 'pay', payable: r })}
                              aria-label="Registrar pago"
                              title="Registrar pago"
                              className="p-1.5 rounded hover:bg-green-50 dark:hover:bg-green-950/30 text-green-600 dark:text-green-400 focus:outline-none focus:ring-2 focus:ring-primary/40"
                            >
                              <CurrencyEur size={14} weight="bold" />
                            </button>
                          )}
                          <button
                            onClick={() => handleDelete(r.id)}
                            aria-label="Eliminar factura"
                            title="Eliminar"
                            className="p-1.5 rounded hover:bg-red-50 dark:hover:bg-red-950/30 text-red-500 dark:text-red-400 focus:outline-none focus:ring-2 focus:ring-primary/40"
                          >
                            <Trash size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile cards */}
            <div className="md:hidden divide-y divide-border">
              {items.map(r => (
                <div key={r.id} className="p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-semibold truncate">{r.proveedor}</div>
                      <div className="text-xs text-muted-foreground truncate">{r.concepto}</div>
                    </div>
                    <span className={`px-2 py-0.5 rounded-full text-[11px] font-medium flex-shrink-0 ${
                      r.estado === 'pagado' ? 'bg-success-soft text-success-soft-foreground' :
                      r.estado === 'parcial' ? 'bg-warning-soft text-warning-soft-foreground' :
                      r.estado === 'cancelado' ? 'bg-muted text-muted-foreground' :
                      'bg-orange-100 text-orange-700 dark:bg-orange-950/30 dark:text-orange-400'
                    }`}>{r.estado}</span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-sm">
                    <div>
                      <div className="text-xs text-muted-foreground">Total</div>
                      <div className="tabular-nums">{fmt(r.importe_total)}</div>
                    </div>
                    <div>
                      <div className="text-xs text-muted-foreground">Pagado</div>
                      <div className="tabular-nums text-green-600 dark:text-green-400">{fmt(r.importe_pagado)}</div>
                    </div>
                    <div>
                      <div className="text-xs text-muted-foreground">Pendiente</div>
                      <div className="tabular-nums font-semibold text-orange-600 dark:text-orange-400">{fmt(r.importe_pendiente)}</div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-xs pt-1">
                    <div className="flex items-center gap-2 text-muted-foreground min-w-0">
                      <span className="px-2 py-0.5 rounded bg-muted text-[10px] font-medium flex-shrink-0">{r.categoria}</span>
                      {r.fecha_compromiso_pago && (
                        <span className={r.vencido ? 'text-red-600 dark:text-red-400 font-semibold' : ''}>
                          {r.vencido && <WarningCircle size={12} weight="fill" className="inline mr-0.5" />}
                          Vence {formatDate(r.fecha_compromiso_pago)}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1 flex-shrink-0">
                      {r.estado !== 'pagado' && r.estado !== 'cancelado' && (
                        <button
                          onClick={() => setDialog({ type: 'pay', payable: r })}
                          aria-label="Registrar pago"
                          className="p-1.5 rounded hover:bg-green-50 dark:hover:bg-green-950/30 text-green-600 dark:text-green-400 focus:outline-none focus:ring-2 focus:ring-primary/40"
                        >
                          <CurrencyEur size={14} weight="bold" />
                        </button>
                      )}
                      <button
                        onClick={() => handleDelete(r.id)}
                        aria-label="Eliminar factura"
                        className="p-1.5 rounded hover:bg-red-50 dark:hover:bg-red-950/30 text-red-500 dark:text-red-400 focus:outline-none focus:ring-2 focus:ring-primary/40"
                      >
                        <Trash size={14} />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      <Suspense fallback={null}>
        {dialog === 'new' && <PayableDialog projectId={projId} onClose={() => setDialog(null)} onSaved={() => { setDialog(null); load(); }} />}
        {dialog?.type === 'pay' && <PaymentDialog payable={dialog.payable} onClose={() => setDialog(null)} onSaved={() => { setDialog(null); load(); }} />}
      </Suspense>
      {pendingDelete !== null && (
        <Suspense fallback={null}>
          <ConfirmDialog
            open={pendingDelete !== null}
            title="¿Eliminar factura?"
            message="Este registro será eliminado permanentemente."
            tone="destructive"
            confirmLabel="Eliminar"
            onConfirm={doDelete}
            onCancel={() => setPendingDelete(null)}
          />
        </Suspense>
      )}
    </Pantalla>
  );
}
