import Persona from '@/shared/components/ui/Persona';
import { lazy, Suspense, useEffect, useState } from 'react';
import { payableApi } from '../api/payable.api';
import { useProjectContext } from '@/contexts/ProjectContext';
import usePermission from '@/shared/hooks/usePermission';
import PageHeader from '@/shared/components/ui/PageHeader';
// El recorrido guiado de la pantalla (CRM-ISEIE#619, gemela de CRM#941).
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import { FranjaCifras, CifraFranja } from '@/shared/components/ui/FranjaCifras';
import { Pantalla } from '@/shared/components/ui/Seccion';
import EmptyState from '@/shared/components/ui/EmptyState';
import SkeletonTable from '@/shared/components/ui/SkeletonTable';
import { toast } from '@/shared/hooks/useToast';
import { conMayuscula } from '@/shared/lib/fechas';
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
function formatDate(d) { return d ? new Date(d).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' }) : '--'; }

export default function AccountsPayablePage() {
  // Cada acción, a quien el servidor se la deja hacer: a quien solo mira no se le ofrecen.
  const { can } = usePermission();
  const { activeProject } = useProjectContext();
  const [items, setItems] = useState([]);
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [filterEstado, setFilterEstado] = useState('');
  const [dialog, setDialog] = useState(null); // 'new' | { type: 'pay', payable }
  const [pendingDelete, setPendingDelete] = useState(null);
  const projId = activeProject?.id;

  async function load() {
    setLoading(true);
    try {
      const params: Record<string, string | number> = {};
      if (projId) params.projectId = projId;
      if (filterEstado) params.estado = filterEstado;
      const [listRes, statsRes] = await Promise.all([
        payableApi.list(params),
        payableApi.stats(projId ? { projectId: projId } : {}),
      ]);
      if (listRes.success) setItems(Array.isArray(listRes.data) ? listRes.data : []);
      if (statsRes.success) setStats(statsRes.data);
    } catch (err) {
      toast({ title: 'Error cargando', description: err.message, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load();   }, [projId, filterEstado]);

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
    <Pantalla>
      <PageHeader
        title="Cuentas por pagar"
        subtitle={`${activeProject ? activeProject.nombre + ' — ' : ''}Facturas y deudas con proveedores`}
        actions={
          <>
          <VerRecorrido id="por-pagar" listo={!loading} />
          {can('accounts_payable.create') && (<button
            onClick={() => setDialog('new')}
            data-recorrido="pagar-nueva"
            aria-label="Nueva factura"
            className="inline-flex items-center gap-2 h-8 px-3 rounded-md bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 focus:outline-none focus:ring-2 focus:ring-primary/40"
          >
            <Plus size={14} weight="bold" /> <span className="hidden sm:inline">Nueva factura</span>
          </button>)}
          </>
        }
      />

      {stats && (
        <FranjaCifras etiqueta="Lo que se debe a proveedores" recorrido="pagar-tarjetas">
          <CifraFranja titulo="Facturado" cifra={fmt(stats.total_facturado)} />
          <CifraFranja titulo="Pagado" cifra={fmt(stats.total_pagado)} />
          <CifraFranja titulo="Pendiente" cifra={fmt(stats.total_pendiente)} tono={Number(stats.total_pendiente) > 0 ? 'aviso' : 'neutro'} />
          <CifraFranja titulo="Vencidas" cifra={stats.vencidas} tono={stats.vencidas > 0 ? 'peligro' : 'neutro'} />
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
                className={`h-8 px-3 rounded-md text-sm transition-colors whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${filterEstado === e.v ? 'bg-muted font-semibold text-foreground' : 'text-muted-foreground hover:text-foreground hover:bg-muted/60'}`}
              >
                {e.label}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="p-4">
            <SkeletonTable rows={5} columns={8} className="border-0" />
          </div>
        ) : items.length === 0 ? (
          <EmptyState icon={Receipt} title="Sin facturas" description="No hay cuentas por pagar registradas" />
        ) : (
          // Envuelve la tabla (escritorio) y las tarjetas (móvil): el recorrido
          // señala la lista en los dos (#619).
          <div data-recorrido="pagar-lista">
            {/* Tabla escritorio */}
            <div className="hidden md:block overflow-x-auto">
              <table className="tabla-cifras w-full text-sm [&_td]:whitespace-nowrap [&_td:first-child]:pl-6 [&_th:first-child]:pl-6 [&_td:last-child]:pr-6 [&_th:last-child]:pr-6">
                <thead className="text-xs text-muted-foreground border-b border-border">
                  <tr>
                    <th className="text-left px-3 2xl:px-4 py-2.5 font-medium">Proveedor</th>
                    <th className="text-left px-3 2xl:px-4 py-2.5 font-medium">Concepto</th>
                    <th className="text-right px-3 2xl:px-4 py-2.5 font-medium">Total</th>
                    <th className="text-right px-3 2xl:px-4 py-2.5 font-medium">Pendiente</th>
                    <th className="text-left px-3 2xl:px-4 py-2.5 font-medium">Vence</th>
                    <th className="text-left px-3 2xl:px-4 py-2.5 font-medium">Estado</th>
                    <th className="px-3 2xl:px-4 py-2.5"></th>
                  </tr>
                </thead>
                <tbody>
                  {items.map(r => (
                    <tr key={r.id} className="border-b last:border-0 hover:bg-muted/30">
                      <td className="px-3 2xl:px-4 py-3">
                        <Persona nombre={r.proveedor} debajo={r.proyecto_nombre} anchoClassName="max-w-44 2xl:max-w-80"><span title={r.proveedor || undefined}>{r.proveedor || 'Sin nombre'}</span></Persona>
                      </td>
                      {/* El concepto en una línea, con la categoría debajo; lo ya pagado, debajo del total. Así caben el vencimiento y el estado. */}
                      <td className="px-3 2xl:px-4 py-3">
                        <div className="max-w-40 truncate 2xl:max-w-96" title={r.concepto || undefined}>{r.concepto}</div>
                        <div className="max-w-40 truncate text-xs text-tenue">{conMayuscula(r.categoria)}</div>
                      </td>
                      <td className="px-3 2xl:px-4 py-3 text-right tabular-nums">
                        {fmt(r.importe_total)}
                        {Number(r.importe_pagado) > 0 && <div className="text-xs text-tenue">Pagado {fmt(r.importe_pagado)}</div>}
                      </td>
                      <td className="px-3 2xl:px-4 py-3 text-right tabular-nums font-medium">{fmt(r.importe_pendiente)}</td>
                      <td className="px-3 2xl:px-4 py-3">
                        {r.fecha_compromiso_pago ? (
                          <span className={r.vencido ? 'text-destructive font-medium' : ''}>
                            {r.vencido && <WarningCircle size={12} weight="fill" className="inline mr-1" />}
                            {formatDate(r.fecha_compromiso_pago)}
                          </span>
                        ) : <span className="text-muted-foreground">—</span>}
                      </td>
                      <td className="px-3 2xl:px-4 py-3">
                        <span className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                          r.estado === 'pagado' ? 'bg-success-soft text-success-soft-foreground' :
                          r.estado === 'parcial' ? 'bg-warning-soft text-warning-soft-foreground' :
                          r.estado === 'cancelado' ? 'bg-muted text-muted-foreground' :
                          'bg-warning-soft text-warning-soft-foreground'
                        }`}>{conMayuscula(r.estado)}</span>
                      </td>
                      <td className="px-3 2xl:px-4 py-3 text-right">
                        <div className="flex items-center justify-end gap-1">
                          {can('accounts_payable.edit') && r.estado !== 'pagado' && r.estado !== 'cancelado' && (
                            <button
                              onClick={() => setDialog({ type: 'pay', payable: r })}
                              aria-label="Registrar pago"
                              title="Registrar pago"
                              className="p-1.5 rounded text-muted-foreground hover:bg-muted hover:text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                            >
                              <CurrencyEur size={14} weight="bold" />
                            </button>
                          )}
                          {can('accounts_payable.delete') && (<button
                            onClick={() => handleDelete(r.id)}
                            aria-label="Eliminar factura"
                            title="Eliminar"
                            className="p-1.5 rounded text-muted-foreground hover:bg-destructive-soft hover:text-destructive focus:outline-none focus:ring-2 focus:ring-primary/40"
                          >
                            <Trash size={14} />
                          </button>)}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Cards móvil */}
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
                      'bg-warning-soft text-warning-soft-foreground'
                    }`}>{conMayuscula(r.estado)}</span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-sm">
                    <div>
                      <div className="text-xs text-muted-foreground">Total</div>
                      <div className="tabular-nums">{fmt(r.importe_total)}</div>
                    </div>
                    <div>
                      <div className="text-xs text-muted-foreground">Pagado</div>
                      <div className="tabular-nums">{fmt(r.importe_pagado)}</div>
                    </div>
                    <div>
                      <div className="text-xs text-muted-foreground">Pendiente</div>
                      <div className="tabular-nums font-medium">{fmt(r.importe_pendiente)}</div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-xs pt-1">
                    <div className="flex items-center gap-2 text-muted-foreground min-w-0">
                      <span className="px-2 py-0.5 rounded-full bg-muted text-[11px] font-medium flex-shrink-0">{conMayuscula(r.categoria)}</span>
                      {r.fecha_compromiso_pago && (
                        <span className={r.vencido ? 'text-destructive font-medium' : ''}>
                          {r.vencido && <WarningCircle size={12} weight="fill" className="inline mr-0.5" />}
                          Vence {formatDate(r.fecha_compromiso_pago)}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1 flex-shrink-0">
                      {can('accounts_payable.edit') && r.estado !== 'pagado' && r.estado !== 'cancelado' && (
                        <button
                          onClick={() => setDialog({ type: 'pay', payable: r })}
                          aria-label="Registrar pago"
                          className="p-1.5 rounded text-muted-foreground hover:bg-muted hover:text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                        >
                          <CurrencyEur size={14} weight="bold" />
                        </button>
                      )}
                      {can('accounts_payable.delete') && (<button
                        onClick={() => handleDelete(r.id)}
                        aria-label="Eliminar factura"
                        className="p-1.5 rounded text-muted-foreground hover:bg-destructive-soft hover:text-destructive focus:outline-none focus:ring-2 focus:ring-primary/40"
                      >
                        <Trash size={14} />
                      </button>)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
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
