import Iniciales from '@/shared/components/ui/Iniciales';
import { useEffect, useState, useCallback } from 'react';
import client from '@/shared/api/client';
import { useProjectContext } from '@/contexts/ProjectContext';
import { useAuth } from '@/contexts/AuthContext';
import SelectorPeriodo from '@/shared/components/ui/SelectorPeriodo';
import PageHeader from '@/shared/components/ui/PageHeader';
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import { Pantalla } from '@/shared/components/ui/Seccion';
import { FranjaCifras, CifraFranja } from '@/shared/components/ui/FranjaCifras';
import BarraFiltros from '@/shared/components/ui/BarraFiltros';
import { Tabla, Th, Td, Fila } from '@/shared/components/ui/Tabla';
import { toast } from '@/shared/hooks/useToast';
import {
  CreditCard, ArrowsClockwise, WarningCircle, ArrowSquareOut,
  Link as LinkIcon,
} from '@phosphor-icons/react';
import usePermission from '@/shared/hooks/usePermission';

type Payment = {
  id: number;
  stripe_id: string;
  type: string;
  status: string;
  amount: number;
  currency: string;
  customer_email: string | null;
  customer_name: string | null;
  description: string | null;
  payment_method: string | null;
  disputed: boolean;
  dispute_id: string | null;
  dispute_status: string | null;
  dispute_reason: string | null;
  dispute_amount: number | null;
  dispute_evidence_due_by: string | null;
  dispute_my_decision: string | null;
  dispute_notes: string | null;
  refunded: boolean;
  refunded_amount: number | null;
  conversion_id: number | null;
  lead_id: number | null;
  lead_nombre: string | null;
  link_method: string | null;
  /** A qué pertenece el cobro: curso de la conversión y factura emitida por él. */
  producto_contratado?: string | null;
  factura_codigo?: string | null;
  stripe_created_at: string;
};

type Stats = {
  total: number; succeeded: number; failed: number; disputed: number; refunded: number; unlinked: number;
  total_cobrado: number; total_refunded: number;
  sync: { last_sync_at: string | null; total_imported: number; last_error: string | null } | null;
};

const fmt = (n: number) => new Intl.NumberFormat('es-ES', { style: 'currency', useGrouping: 'always' as unknown as boolean, currency: 'EUR' }).format(Number(n || 0));
const fmtDate = (s: string | null) => s ? new Date(s).toLocaleString('es-ES', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';

export default function StripePaymentsPage() {
  const { user } = useAuth();
  // Asociar a mano mueve dinero y emite factura: solo admin y superadmin.
  // La gestora ve el correo del cobro, lo pone en la ficha del cliente y
  // sincroniza; el match se hace solo.
  // Lo que dice el servidor (#423): sale si salía antes Y tiene el permiso.
  const { can } = usePermission();
  const puedeAsociar = (user?.role === 'admin' || user?.role === 'superadmin') && can('stripe.edit');
  const { activeProject } = useProjectContext() as { activeProject: { id?: number | null; nombre?: string } };
  const pid = activeProject?.id;

  const [payments, setPayments] = useState<Payment[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [filters, setFilters] = useState({ status: '', linked: '', search: '', from: '', to: '' });
  const [linkDialog, setLinkDialog] = useState<Payment | null>(null);
  const [disputeDialog, setDisputeDialog] = useState<Payment | null>(null);

  const load = useCallback(async () => {
    if (!pid) return;
    setLoading(true);
    try {
      const qs = new URLSearchParams({ projectId: String(pid), limit: '100' });
      if (filters.status) qs.set('status', filters.status);
      if (filters.linked) qs.set('linked', filters.linked);
      if (filters.search) qs.set('search', filters.search);
      if (filters.from) qs.set('from', new Date(filters.from).toISOString());
      if (filters.to) qs.set('to', new Date(filters.to + 'T23:59:59').toISOString());
      // Las cifras de arriba salen del MISMO filtro que la tabla de abajo: si se
      // acota un rango de fechas, el cobrado es el de ese rango. Antes la
      // cabecera pedia siempre el historico entero y no cuadraba con la lista.
      const [r1, r2] = await Promise.all([
        client.get<Payment[]>(`/stripe-payments?${qs}`),
        client.get<Stats>(`/stripe-payments/stats?${qs}`),
      ]);
      if (r1.success) setPayments(r1.data || []);
      if (r2.success) setStats(r2.data || null);
    } finally { setLoading(false); }
  }, [pid, filters]);

  useEffect(() => { load(); }, [load]);

  async function syncNow(fullHistory = false) {
    if (!pid) return;
    setSyncing(true);
    try {
      const res = await client.post<{ imported: number; pages: number }>(`/stripe-payments/sync`, { projectId: pid, fullHistory });
      if (res.success) {
        toast({ title: 'Sincronizado', description: `${res.data?.imported} pagos importados (${res.data?.pages} páginas)` });
        await load();
      } else {
        toast({ title: 'Error', description: (res as { error?: string }).error || 'Sync falló', variant: 'destructive' });
      }
    } catch (e: unknown) {
      const err = e as { data?: { error?: string }; message?: string };
      toast({ title: 'Error', description: err?.data?.error || err?.message || 'Error de red', variant: 'destructive' });
    } finally { setSyncing(false); }
  }

  if (!pid) {
    return <div className="p-8 text-muted-foreground">Selecciona un proyecto.</div>;
  }

  /** Si hay algún filtro puesto: la barra se enseña aunque no salga nada. */
  const hayFiltro = Boolean(filters.search || filters.from || filters.to || filters.status || filters.linked);

  return (
    <Pantalla>
      <PageHeader
        title="Pagos Stripe"
        subtitle={stats?.sync
          ? `${activeProject?.nombre ? activeProject.nombre + ' · ' : ''}Última sincronización: ${fmtDate(stats.sync.last_sync_at)} · ${stats.sync.total_imported} importados`
          : `Histórico de pagos sincronizados desde Stripe${activeProject?.nombre ? ' · ' + activeProject.nombre : ''}`}
        actions={(
          <div className="flex flex-wrap gap-2">
            {/* El recorrido de la pantalla (18/11). */}
            <VerRecorrido id="pagos-stripe" listo={!loading} />
            <button onClick={() => syncNow(false)} disabled={syncing} data-recorrido="stripe-sincronizar" aria-label={syncing ? 'Sincronizando…' : 'Sincronizar'}
              title="Trae los últimos 30 días"
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-card px-2 text-[13px] font-medium hover:bg-muted disabled:opacity-50 max-sm:border-transparent max-sm:bg-transparent max-sm:text-muted-foreground sm:px-3">
              <ArrowsClockwise size={14} className={syncing ? 'animate-spin' : ''} /> <span className="max-sm:hidden">{syncing ? 'Sincronizando…' : 'Sincronizar'}</span>
            </button>
            <button onClick={() => syncNow(true)} disabled={syncing} aria-label="Importar histórico completo"
              title="Trae TODO el histórico desde Stripe (puede tardar varios minutos)"
              className="inline-flex h-8 items-center rounded-md bg-primary px-3 text-[13px] font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50">
              Importar<span className="max-sm:hidden">&nbsp;histórico completo</span>
            </button>
          </div>
        )}
      />

      {/* Las cifras en una franja. Fallidos y Sin asociar filtran la lista. */}
      {stats && (
        <FranjaCifras etiqueta="Los cobros de Stripe" recorrido="stripe-cifras">
          {/* El importe global de la pasarela es informacion de direccion:
              la gestora ve sus cobros en la ficha de cada cliente, no el total. */}
          {puedeAsociar && (
            <CifraFranja titulo="Cobrado" cifra={fmt(Number(stats.total_cobrado))} ayuda="Lo que ha entrado por Stripe" />
          )}
          <CifraFranja titulo="Fallidos" cifra={stats.failed} ayuda="Cobros que no pasaron"
            tono={stats.failed > 0 ? 'peligro' : 'neutro'} onClick={() => setFilters(f => ({ ...f, status: 'failed' }))} activo={filters.status === 'failed'} />
          <CifraFranja titulo="Disputas activas" cifra={stats.disputed} ayuda={stats.disputed > 0 ? 'Pulsa «Disputa» en su fila para ver el detalle' : 'Ninguna abierta'}
            tono={stats.disputed > 0 ? 'aviso' : 'neutro'} />
          <CifraFranja titulo="Sin asociar" cifra={stats.unlinked} ayuda={stats.unlinked > 0 ? 'Sin su venta no se facturan' : 'Todo asociado'}
            tono={stats.unlinked > 0 ? 'aviso' : 'neutro'} onClick={() => setFilters(f => ({ ...f, linked: 'no' }))} activo={filters.linked === 'no'} />
        </FranjaCifras>
      )}

      {stats?.sync?.last_error && (
        <p className="border-b border-border bg-destructive-soft px-4 py-2 text-[13px] text-destructive-soft-foreground lg:px-6">
          El último intento de sincronizar falló: {stats.sync.last_error}
        </p>
      )}

      {/* Filtros: una sola fila. */}
      <div className="border-b border-border bg-card px-4 py-2.5 lg:px-6" data-recorrido="stripe-filtros">
        <BarraFiltros
          enUnaFila
          busqueda={filters.search}
          onBusqueda={(v) => setFilters(f => ({ ...f, search: v }))}
          placeholder="Correo, nombre, id de Stripe o de ficha"
          desplegables={[
            { nombre: 'Estado del pago', valor: filters.status, onChange: (v) => setFilters(f => ({ ...f, status: v })),
              opciones: [{ value: '', label: 'Todos los estados' }, { value: 'succeeded', label: 'Cobrados' }, { value: 'failed', label: 'Fallidos' }, { value: 'pending', label: 'Pendientes' }] },
            { nombre: 'Asociado a una venta o sin asociar', valor: filters.linked, onChange: (v) => setFilters(f => ({ ...f, linked: v })),
              opciones: [{ value: '', label: 'Con y sin venta' }, { value: 'yes', label: 'Asociados' }, { value: 'no', label: 'Sin asociar' }] },
          ]}
          extra={(
            <SelectorPeriodo id="stripe" valor={{ from: filters.from, to: filters.to }}
              alElegir={(r) => setFilters((f) => ({ ...f, from: r.from, to: r.to }))} />
          )}
          hayFiltros={hayFiltro}
          onLimpiar={() => setFilters(f => ({ ...f, search: '', status: '', linked: '', from: '', to: '' }))}
        />
      </div>

      {/* La tabla, de borde a borde. */}
      <div className="border-b border-border bg-card">
        {loading ? (
          <div className="p-8 text-center text-muted-foreground text-sm">Cargando…</div>
        ) : payments.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <CreditCard size={32} className="text-muted-foreground mx-auto" weight="duotone" />
            <p className="font-semibold text-sm">Sin pagos sincronizados</p>
            <p className="mx-auto max-w-md text-xs text-muted-foreground">
              Pulsa <strong>Sincronizar</strong> para traer los últimos 30 días o <strong>Importar histórico completo</strong> para todo.
              Requiere tener la clave de Stripe guardada en <a href={`${(import.meta.env.BASE_URL || '/').replace(/\/$/, '')}/finanzas/integraciones`} className="text-primary hover:underline">Integraciones</a>.
            </p>
          </div>
        ) : (
          <Tabla className="tabla-cifras">
            <thead className="max-sm:hidden">
              <tr>
                <Th>Fecha</Th>
                <Th>Cliente</Th>
                <Th numero>Importe</Th>
                <Th>Estado</Th>
                <Th>Asociado a</Th>
                <Th>Stripe</Th>
              </tr>
            </thead>
            <tbody>
              {payments.map((p) => (
                <Fila key={p.id} className="max-sm:grid max-sm:grid-cols-[minmax(0,1fr)_auto_1.25rem] max-sm:items-baseline max-sm:gap-x-3 max-sm:gap-y-0.5 max-sm:border-b max-sm:border-border max-sm:px-4 max-sm:py-3 max-sm:[&>td]:!h-auto max-sm:[&>td]:!border-0 max-sm:[&>td]:!p-0">
                  <Td className="py-2 max-sm:col-start-1 max-sm:row-start-3 max-sm:text-xs max-sm:text-muted-foreground">
                    {fmtDate(p.stripe_created_at)}
                  </Td>
                  <Td className="py-2 max-sm:contents">
                    <div className="flex min-w-0 items-center gap-2.5 max-sm:contents">
                      <Iniciales nombre={p.customer_name || p.customer_email} neutro className="max-sm:hidden" />
                      <div className="min-w-0 max-sm:contents">
                        <div className="truncate font-medium max-sm:col-start-1 max-sm:row-start-1">{p.customer_name || '—'}</div>
                        <div className="truncate text-xs text-muted-foreground max-sm:col-start-1 max-sm:row-start-2">{p.customer_email || '—'}</div>
                      </div>
                    </div>
                  </Td>
                  <Td numero className="py-2 font-semibold max-sm:col-start-2 max-sm:row-start-1">
                    {fmt(p.amount)}
                    {p.refunded && <div className="text-[11.5px] font-normal text-destructive">Reembolsado {p.refunded_amount ? fmt(p.refunded_amount) : ''}</div>}
                  </Td>
                  <Td className="py-2 max-sm:col-start-2 max-sm:row-start-2 max-sm:text-right">
                    {p.disputed ? (
                      <button onClick={() => setDisputeDialog(p)} data-recorrido="stripe-disputa"
                        className="rounded-full bg-warning-soft px-2 py-px text-xs font-medium text-warning-soft-foreground hover:bg-warning-soft/70 max-sm:bg-transparent max-sm:p-0 max-sm:underline max-sm:underline-offset-2"
                        title="Ver detalle de disputa">
                        Disputa
                      </button>
                    ) : (
                      <StatusBadge status={p.status} disputed={false} refunded={p.refunded} />
                    )}
                  </Td>
                  <Td className={`py-2 whitespace-normal ${p.conversion_id ? 'max-sm:col-span-3 max-sm:row-start-4' : 'max-sm:col-start-2 max-sm:row-start-3 max-sm:text-right'}`}>
                    {p.conversion_id ? (
                      <div className="text-[12.5px] leading-tight">
                        <span className="inline-flex items-center gap-1 font-medium">
                          <LinkIcon size={11} weight="bold" /> {p.lead_nombre || `Conv #${p.conversion_id}`}
                          <span className="text-muted-foreground">({p.link_method?.startsWith('auto') ? 'auto' : 'manual'})</span>
                        </span>
                        {/* A qué pertenece: concepto/curso y su factura si ya se emitió */}
                        {(p.producto_contratado || p.description) && (
                          <div className="text-muted-foreground truncate max-w-[220px]" title={p.producto_contratado || p.description || ''}>
                            {p.producto_contratado || p.description}
                          </div>
                        )}
                        {p.factura_codigo && (
                          <div className="text-[11.5px] text-primary font-medium">Factura {p.factura_codigo}</div>
                        )}
                      </div>
                    ) : (
                      puedeAsociar ? (
                      <button onClick={() => setLinkDialog(p)} data-recorrido="stripe-asociar"
                        title="Este cobro no está asociado a ningún cliente: asócialo para que genere su factura"
                        className="text-xs hover:underline">
                        <span className={`max-sm:sr-only ${p.status === 'succeeded' ? 'text-destructive' : 'text-muted-foreground'}`}>Sin asociar · </span>
                        <span className="font-medium text-primary">Asociar</span>
                      </button>
                      ) : (
                      <span data-recorrido="stripe-sin-asociar"
                        title={`Pon el correo ${p.customer_email || 'del cobro'} en la ficha del cliente y pulsa Sincronizar: se asocia solo`}
                        className="text-xs text-muted-foreground">
                        <span className={p.status === 'succeeded' ? 'text-destructive' : ''}>Sin asociar</span><span className="max-sm:hidden"> · pon el correo en la ficha y sincroniza</span>
                      </span>
                      )
                    )}
                  </Td>
                  <Td className="py-2 max-sm:col-start-3 max-sm:row-start-1 max-sm:justify-self-end">
                    <a href={`https://dashboard.stripe.com/payments/${p.stripe_id}`} target="_blank" rel="noopener noreferrer" aria-label={`Abrir en Stripe el cobro ${p.stripe_id}`} title="Abrir en Stripe"
                      className="text-[12.5px] text-muted-foreground hover:text-primary inline-flex items-center gap-1">
                      <span className="max-sm:hidden">{p.stripe_id.slice(0, 12)}…</span> <ArrowSquareOut className="h-3 w-3 max-sm:h-4 max-sm:w-4" />
                    </a>
                  </Td>
                </Fila>
              ))}
            </tbody>
          </Tabla>
        )}
      </div>

      {linkDialog && (
        <LinkDialog payment={linkDialog} projectId={pid} onClose={() => setLinkDialog(null)} onLinked={() => { setLinkDialog(null); load(); }} />
      )}
      {disputeDialog && (
        <DisputeDialog payment={disputeDialog} onClose={() => setDisputeDialog(null)} onUpdated={() => { setDisputeDialog(null); load(); }} />
      )}
    </Pantalla>
  );
}

const DISPUTE_REASON_LABELS: Record<string, string> = {
  fraudulent: 'Fraude (cliente dice no autorizar)',
  duplicate: 'Cargo duplicado',
  product_not_received: 'Producto no recibido',
  product_unacceptable: 'Producto no aceptable',
  subscription_canceled: 'Suscripción cancelada',
  unrecognized: 'No reconoce el cargo',
  credit_not_processed: 'Reembolso no procesado',
  general: 'General',
  incorrect_account_details: 'Datos de cuenta incorrectos',
  insufficient_funds: 'Fondos insuficientes',
  bank_cannot_process: 'Banco no puede procesar',
  debit_not_authorized: 'Débito no autorizado',
  customer_initiated: 'Iniciada por cliente',
};

const DISPUTE_STATUS_LABELS: Record<string, string> = {
  warning_needs_response: 'Aviso — necesita respuesta',
  warning_under_review: 'Aviso — en revisión',
  warning_closed: 'Aviso — cerrado',
  needs_response: 'Necesita respuesta',
  under_review: 'En revisión Stripe',
  charge_refunded: 'Reembolsado (caso cerrado)',
  won: 'Ganada',
  lost: 'Perdida',
};

const MY_DECISION_OPTIONS = [
  { value: 'pending', label: 'Pendiente de revisión', color: 'bg-warning-soft text-warning-soft-foreground' },
  { value: 'contest', label: 'Vamos a impugnarla (es inválida)', color: 'bg-info-soft text-info-soft-foreground' },
  { value: 'accept_refund', label: 'Aceptamos / reembolsamos', color: 'bg-indigo-soft text-indigo-soft-foreground' },
  { value: 'won', label: 'Ganada', color: 'bg-success-soft text-success-soft-foreground' },
  { value: 'lost', label: 'Perdida', color: 'bg-destructive-soft text-destructive-soft-foreground' },
  { value: 'closed', label: 'Cerrada', color: 'bg-zinc-200 text-zinc-700' },
];

function DisputeDialog({ payment, onClose, onUpdated }: { payment: Payment; onClose: () => void; onUpdated: () => void }) {
  const [decision, setDecision] = useState(payment.dispute_my_decision || 'pending');
  const [notes, setNotes] = useState(payment.dispute_notes || '');
  const [saving, setSaving] = useState(false);

  const dueBy = payment.dispute_evidence_due_by ? new Date(payment.dispute_evidence_due_by) : null;
  const hoursLeft = dueBy ? Math.max(0, Math.floor((dueBy.getTime() - Date.now()) / 3600000)) : null;
  const daysLeft = hoursLeft != null ? Math.floor(hoursLeft / 24) : null;
  const overdue = dueBy && dueBy.getTime() < Date.now();

  async function save() {
    setSaving(true);
    try {
      const res = await client.patch(`/stripe-payments/${payment.id}/dispute`, { decision, notes });
      if (res.success) {
        toast({ title: 'Decisión guardada' });
        onUpdated();
      } else {
        toast({ title: 'Error', description: (res as { error?: string }).error, variant: 'destructive' });
      }
    } catch (e: unknown) {
      const err = e as { data?: { error?: string }; message?: string };
      toast({ title: 'Error', description: err?.data?.error || err?.message, variant: 'destructive' });
    } finally { setSaving(false); }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto" onClick={onClose}>
      <div className="bg-card rounded-lg shadow-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="p-4 border-b border-border flex items-start gap-3">
          <div className="w-10 h-10 rounded-lg bg-warning-soft text-warning-soft-foreground flex items-center justify-center flex-shrink-0">
            <WarningCircle size={22} weight="duotone" />
          </div>
          <div className="flex-1">
            <h3 className="font-semibold text-base">Disputa — {fmt(payment.dispute_amount || payment.amount)}</h3>
            <p className="text-xs text-muted-foreground">
              {payment.customer_name || payment.customer_email} · Cobro original {fmt(payment.amount)} · {fmtDate(payment.stripe_created_at)}
            </p>
          </div>
        </div>

        <div className="p-4 space-y-4 text-sm">
          {/* Banner deadline */}
          {dueBy && (
            <div className={`p-3 rounded-lg border ${overdue ? 'bg-destructive-soft border-destructive/30 text-destructive-soft-foreground' : daysLeft! <= 2 ? 'bg-warning-soft border-warning/30 text-warning-soft-foreground' : 'bg-info-soft border-info/30 text-info-soft-foreground'}`}>
              <p className="font-semibold text-xs">Fecha límite para responder a Stripe:</p>
              <p className="text-lg font-bold tabular-nums">{fmtDate(payment.dispute_evidence_due_by)}</p>
              <p className="text-xs">{overdue ? 'VENCIDO — Stripe ya decidió o pronto lo hará' : `Quedan ${daysLeft} días (${hoursLeft}h)`}</p>
            </div>
          )}

          {/* Info Stripe */}
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <p className="text-muted-foreground">Razón Stripe</p>
              <p className="font-semibold">{DISPUTE_REASON_LABELS[payment.dispute_reason || ''] || payment.dispute_reason || '—'}</p>
            </div>
            <div>
              <p className="text-muted-foreground">Estado en Stripe</p>
              <p className="font-semibold">{DISPUTE_STATUS_LABELS[payment.dispute_status || ''] || payment.dispute_status || '—'}</p>
            </div>
            <div>
              <p className="text-muted-foreground">Email cliente</p>
              <p className="font-mono text-[11px]">{payment.customer_email || '—'}</p>
            </div>
            <div>
              <p className="text-muted-foreground">Asociado a lead</p>
              <p>{payment.lead_nombre || <span className="text-warning-soft-foreground">Sin asociar</span>}</p>
            </div>
          </div>

          {/* Tu decisión */}
          <div className="border-t border-border pt-3">
            <label className="text-xs font-semibold uppercase text-muted-foreground">Tu decisión interna</label>
            <div className="grid grid-cols-2 gap-2 mt-2">
              {MY_DECISION_OPTIONS.map(opt => (
                <button key={opt.value} onClick={() => setDecision(opt.value)}
                  className={`text-left p-2 rounded-md border text-xs ${decision === opt.value ? 'border-primary ring-2 ring-primary/20 ' + opt.color : 'border-border bg-card hover:bg-muted/30'}`}>
                  <div className="font-semibold">{opt.label}</div>
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold uppercase text-muted-foreground">Notas internas</label>
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3}
              placeholder="Por qué decidiste eso, evidencia que vas a usar, etc."
              className="w-full mt-1 px-3 py-2 rounded-md border border-border bg-background text-sm" />
          </div>
        </div>

        <div className="p-3 border-t border-border flex flex-wrap justify-between gap-2 bg-muted/20">
          {payment.dispute_id && (
            <a href={`https://dashboard.stripe.com/disputes/${payment.dispute_id}`} target="_blank" rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md border border-border bg-card text-sm font-semibold hover:bg-muted">
              <ArrowSquareOut size={14} weight="bold" /> Responder en Stripe Dashboard
            </a>
          )}
          <div className="flex gap-2 ml-auto">
            <button onClick={onClose} className="h-9 px-3 rounded-md border border-border bg-card text-sm hover:bg-muted">Cerrar</button>
            <button onClick={save} disabled={saving}
              className="h-9 px-3 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 disabled:opacity-50">
              {saving ? 'Guardando…' : 'Guardar decisión'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

const ESTADOS_PAGO: Record<string, string> = {
  succeeded: 'Cobrado',
  failed: 'Fallido',
  pending: 'Pendiente',
  canceled: 'Cancelado',
};

function StatusBadge({ status, disputed, refunded }: { status: string; disputed: boolean; refunded: boolean }) {
  if (disputed) return <span className="text-xs font-medium px-2 py-px rounded-full bg-warning-soft text-warning-soft-foreground">Disputa</span>;
  if (refunded) return <span className="text-xs font-medium px-2 py-px rounded-full bg-primary/10 text-primary">Reembolso</span>;
  const map: Record<string, string> = {
    succeeded: 'bg-success-soft text-success-soft-foreground',
    failed: 'bg-destructive-soft text-destructive-soft-foreground',
    pending: 'bg-info-soft text-info-soft-foreground',
  };
  return (
    <span className={`max-sm:bg-transparent max-sm:p-0 text-xs font-medium px-2 py-px rounded-full ${status === 'succeeded' ? 'max-sm:text-muted-foreground' : ''} ${map[status] || 'bg-muted text-muted-foreground'}`}>
      {ESTADOS_PAGO[status] || status}
    </span>
  );
}

interface LinkLead { id: number; nombre: string; email: string; status: string }
interface LinkVenta {
  id: number; producto_contratado: string | null; importe_total: number | string | null;
  importe_pagado: number | string | null; fecha_conversion: string | null;
}

// Asociar un cobro de Stripe a un cliente/prospecto y, sobre todo, A QUÉ VENTA.
// Paso 1: buscar (incluye clientes convertidos, no solo prospectos).
// Paso 2: elegir la venta concreta — antes cogía siempre la más reciente a ciegas.
function LinkDialog({ payment, projectId, onClose, onLinked }: { payment: Payment; projectId: number; onClose: () => void; onLinked: () => void }) {
  const [search, setSearch] = useState(payment.customer_email || '');
  const [results, setResults] = useState<LinkLead[]>([]);
  const [sel, setSel] = useState<LinkLead | null>(null);
  const [ventas, setVentas] = useState<LinkVenta[]>([]);
  const [loadingVentas, setLoadingVentas] = useState(false);
  const [linking, setLinking] = useState<number | null>(null);

  useEffect(() => {
    if (!search || sel) { if (!search) setResults([]); return; }
    const timer = setTimeout(async () => {
      // includeConverted: sin esto el backend filtra status <> 'convertido' y los CLIENTES
      // no aparecían nunca — solo prospectos.
      const res = await client.get<LinkLead[]>(
        `/leads?projectId=${projectId}&search=${encodeURIComponent(search)}&includeConverted=true&limit=10&page=1`
      );
      if (res.success) setResults(res.data || []);
    }, 300);
    return () => clearTimeout(timer);
  }, [search, projectId, sel]);

  async function elegirLead(lead: LinkLead) {
    setSel(lead); setLoadingVentas(true); setVentas([]);
    try {
      const res = await client.get<LinkVenta[]>(`/conversions/by-lead/${lead.id}`);
      if (res.success) setVentas(res.data || []);
    } catch { /* noop */ } finally { setLoadingVentas(false); }
  }

  async function link(conversionId?: number) {
    if (!sel) return;
    setLinking(conversionId || -1);
    try {
      const res = await client.post(`/stripe-payments/${payment.id}/link`, { projectId, leadId: sel.id, conversionId: conversionId || undefined });
      if (res.success) {
        toast({ title: 'Asociado', description: `Pago ${fmt(payment.amount)} asociado a ${sel.nombre}` });
        onLinked();
      } else {
        toast({ title: 'Error', description: (res as { error?: string }).error, variant: 'destructive' });
      }
    } catch (e: unknown) {
      const err = e as { data?: { error?: string }; message?: string };
      toast({ title: 'Error', description: err?.data?.error || err?.message, variant: 'destructive' });
    } finally { setLinking(null); }
  }

  const num = (v: number | string | null) => Number(v || 0);

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-card rounded-lg shadow-xl w-full max-w-lg" onClick={(e) => e.stopPropagation()}>
        <div className="p-4 border-b border-border">
          <h3 className="font-semibold">{sel ? '¿A qué venta se asocia?' : 'Asociar pago a un cliente o prospecto'}</h3>
          <p className="text-xs text-muted-foreground">
            {fmt(payment.amount)} de {payment.customer_email || 'cliente sin email'} — Stripe {payment.stripe_id.slice(0, 14)}…
          </p>
        </div>

        {!sel ? (
          <div className="p-4 space-y-3">
            <input value={search} onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar cliente o prospecto por nombre, email, teléfono o ID de ficha…"
              className="w-full h-10 px-3 rounded-md border border-border bg-background text-sm" autoFocus />
            <div className="max-h-72 overflow-y-auto space-y-1">
              {results.length === 0 ? (
                <p className="text-xs text-muted-foreground text-center py-4">{search ? 'Sin coincidencias' : 'Empezá a escribir…'}</p>
              ) : results.map(l => (
                <button key={l.id} onClick={() => elegirLead(l)}
                  className="w-full text-left p-2 rounded-md hover:bg-muted/50 flex items-center justify-between">
                  <div className="min-w-0">
                    <div className="text-sm font-medium truncate">{l.nombre}</div>
                    <div className="text-xs text-muted-foreground truncate">{l.email || 'sin email'}</div>
                  </div>
                  <span className={`text-[10px] px-1.5 py-0.5 rounded font-semibold shrink-0 ml-2 ${l.status === 'convertido' ? 'bg-success/15 text-success-soft-foreground' : 'bg-muted text-muted-foreground'}`}>
                    {l.status === 'convertido' ? 'CLIENTE' : 'PROSPECTO'}
                  </span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="p-4 space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium truncate">{sel.nombre}</p>
              <button onClick={() => { setSel(null); setVentas([]); }} className="text-[11px] text-primary shrink-0 ml-2">← Cambiar</button>
            </div>
            {loadingVentas ? <p className="text-xs text-muted-foreground py-3">Cargando ventas…</p>
              : ventas.length === 0 ? (
                <div className="space-y-2">
                  <p className="text-xs text-warning-soft-foreground">Este cliente no tiene ventas registradas. Se puede asociar solo al cliente (sin importe ni factura).</p>
                  <button onClick={() => link(undefined)} disabled={linking !== null}
                    className="w-full h-9 rounded-md border border-border text-sm hover:bg-muted disabled:opacity-50">
                    {linking !== null ? 'Asociando…' : 'Asociar solo al cliente'}
                  </button>
                </div>
              ) : (
                <div className="max-h-72 overflow-y-auto space-y-1">
                  {ventas.map(v => {
                    const pend = num(v.importe_total) - num(v.importe_pagado);
                    return (
                      <button key={v.id} onClick={() => link(v.id)} disabled={linking !== null}
                        className="w-full text-left p-2 rounded-md border border-border hover:bg-muted/50 disabled:opacity-50">
                        <div className="text-sm font-medium truncate">{v.producto_contratado || 'Venta'}</div>
                        <div className="text-[11px] text-muted-foreground">
                          {fmt(num(v.importe_total))} · cobrado {fmt(num(v.importe_pagado))} ·{' '}
                          <span className={pend > 0.01 ? 'text-warning-soft-foreground font-semibold' : 'text-success-soft-foreground'}>
                            {pend > 0.01 ? `pendiente ${fmt(pend)}` : 'saldada'}
                          </span>
                          {v.fecha_conversion ? ` · ${String(v.fecha_conversion).slice(0, 10)}` : ''}
                        </div>
                        <div className="text-[11px] text-primary mt-0.5">{linking === v.id ? 'Asociando…' : 'Asociar a esta venta'}</div>
                      </button>
                    );
                  })}
                  <p className="text-[10px] text-muted-foreground pt-1">
                    Si ese cobro ya estaba registrado o ya tiene factura, se vincula sin volver a sumarlo.
                  </p>
                </div>
              )}
          </div>
        )}

        <div className="p-3 border-t border-border flex justify-end">
          <button onClick={onClose} className="h-9 px-3 rounded-md border border-border bg-card text-sm hover:bg-muted">Cerrar</button>
        </div>
      </div>
    </div>
  );
}
