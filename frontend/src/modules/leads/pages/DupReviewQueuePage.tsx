import { useEffect, useState, lazy, Suspense } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowsClockwise, CheckCircle, X, GitMerge, Warning, ArrowSquareOut } from '@phosphor-icons/react';
import { useAuth } from '@/contexts/AuthContext';
import { ambitoComoObjeto } from '@/shared/lib/ambitoInforme';
import client from '@/shared/api/client';
import { toast } from '@/shared/hooks/useToast';
// El recorrido guiado de la pantalla (#619, tanda G).
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import PageHeader from '@/shared/components/ui/PageHeader';
import { Pantalla } from '@/shared/components/ui/Seccion';
import Chip from '@/shared/components/ui/Chip';
import { Button } from '@/shared/components/ui/button';

const MergeLeadDialog = lazy(() => import('../components/MergeLeadDialog'));

interface QueueItem {
  id: number;
  lead_id: number;
  original_lead_id: number;
  project_id: number;
  match_by_email: boolean;
  match_by_phone: boolean;
  source: string;
  status: string;
  created_at: string;
  lead_nombre: string | null;
  lead_email: string | null;
  lead_telefono: string | null;
  lead_responsable_nombre: string | null;
  lead_status: string | null;
  lead_producto: string | null;
  reincidente: boolean;
  original_nombre: string | null;
  original_email: string | null;
  original_status: string | null;
  original_responsable_nombre: string | null;
}

function fmtDate(d: string | null): string {
  if (!d) return '—';
  return new Date(d).toLocaleString('es-ES', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export default function DupReviewQueuePage() {
  const navigate = useNavigate();
  const { activeProject, activeIssuerId, projects } = useAuth() as {
    activeProject: { id?: number; nombre?: string } | null;
    activeIssuerId?: number | null;
    projects?: Array<{ id: number; nombre: string }>;
  };
  const projectId = activeProject?.id;
  // Un campus, una empresa o «Todos» (#218): el servidor recorta a los campus de
  // quien mira (`listaDelAmbito`, #620). Con varios, cada fila dice de cuál es.
  const ambito = ambitoComoObjeto({ activeIssuerId, activeProject });
  const varios = !(projectId && projectId > 0);
  const campusDe = (id: number) => projects?.find((p) => p.id === id)?.nombre;
  const [items, setItems] = useState<QueueItem[]>([]);
  const [counts, setCounts] = useState<{ pending: number; approved: number; merged: number; rejected: number }>({ pending: 0, approved: 0, merged: 0, rejected: 0 });
  const [statusFilter, setStatusFilter] = useState<'pending' | 'approved' | 'merged' | 'rejected'>('pending');
  const [loading, setLoading] = useState(true);
  const [mergeFor, setMergeFor] = useState<QueueItem | null>(null);
  const [rejectFor, setRejectFor] = useState<QueueItem | null>(null);
  const [rejectNotas, setRejectNotas] = useState('');
  const [busyId, setBusyId] = useState<number | null>(null);

  function load() {
    if (!projectId) return;
    setLoading(true);
    client.get<QueueItem[]>('/leads/review-queue', { params: { ...ambito, status: statusFilter } })
      .then((r: any) => { setItems(r?.data || []); setCounts(r?.counts || { pending: 0, approved: 0, merged: 0, rejected: 0 }); })
      .catch(() => { setItems([]); })
      .finally(() => setLoading(false));
  }

  useEffect(() => { load(); }, [projectId, activeIssuerId, statusFilter]); // eslint-disable-line react-hooks/exhaustive-deps

  async function approve(it: QueueItem) {
    console.log('[dup-review] approve click', { queueId: it.id, leadId: it.lead_id });
    setBusyId(it.id);
    try {
      const res = await client.post(`/leads/review-queue/${it.id}/decide`, { action: 'approve' });
      console.log('[dup-review] approve OK', res);
      toast({ title: 'Aprobado', description: `Lead #${it.lead_id} validado y queda activo.` });
      load();
    } catch (err: any) {
      console.error('[dup-review] approve ERR', err);
      toast({ title: 'Error al aprobar', description: err?.data?.error || err?.message || 'fallo desconocido', variant: 'destructive' });
    } finally { setBusyId(null); }
  }

  async function reject() {
    if (!rejectFor) { console.warn('[dup-review] reject sin rejectFor'); return; }
    console.log('[dup-review] reject click', { queueId: rejectFor.id, leadId: rejectFor.lead_id, notas: rejectNotas });
    setBusyId(rejectFor.id);
    try {
      const res = await client.post(`/leads/review-queue/${rejectFor.id}/decide`, { action: 'reject', notas: rejectNotas.trim() || null });
      console.log('[dup-review] reject OK', res);
      toast({ title: 'Descartado', description: `Lead #${rejectFor.lead_id} soft-deleted.` });
      setRejectFor(null); setRejectNotas('');
      load();
    } catch (err: any) {
      console.error('[dup-review] reject ERR', err);
      toast({ title: 'Error al descartar', description: err?.data?.error || err?.message || 'fallo desconocido', variant: 'destructive' });
    } finally { setBusyId(null); }
  }


  return (
    /* De borde a borde, sin tarjetas (rediseño CRM#1441). Pantalla ya pone el margen
       de scroll de lo que señala el recorrido (#619, tanda G); en el móvil, más. */
    <Pantalla className="max-sm:[&_[data-recorrido]]:scroll-mt-64">
      <PageHeader
        title="Revisión de duplicados"
        subtitle="Prospectos que llegaron por webhook con datos duplicados. El webhook nunca se bloqueó (Make recibió 200 OK). Decide si conservas, fusionas con el original o descartas."
        actions={<VerRecorrido id="revision-duplicados" listo={!loading} />}
      />

      {/* Un chip por estado, con su cuenta; a la derecha, refrescar. */}
      <div data-recorrido="revision-estados" className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2.5 lg:px-6">
        {([
          { key: 'pending', label: 'Pendientes', tone: 'amber', count: counts.pending },
          { key: 'approved', label: 'Aprobados', tone: 'emerald', count: counts.approved },
          { key: 'merged', label: 'Fusionados', tone: 'blue', count: counts.merged },
          { key: 'rejected', label: 'Descartados', tone: 'red', count: counts.rejected },
        ] as const).map((f) => (
          <Chip
            key={f.key}
            onClick={() => setStatusFilter(f.key)}
            activo={statusFilter === f.key}
            aria-pressed={statusFilter === f.key}
            cuenta={f.count}
          >
            {f.label}
          </Chip>
        ))}
        <Button variant="ghost" size="sm" onClick={load} className="ml-auto">
          <ArrowsClockwise size={14} aria-hidden="true" /> Refrescar
        </Button>
      </div>

      {loading ? (
        <div aria-busy="true" aria-label="Cargando los duplicados">
          {Array.from({ length: 3 }).map((_, i) => <div key={i} className="h-24 animate-pulse border-b border-border/60 bg-muted/40" />)}
        </div>
      ) : items.length === 0 ? (
        <div className="px-4 py-10 text-center text-muted-foreground lg:px-6">
          <CheckCircle size={40} weight="duotone" className="mx-auto mb-2 text-success" />
          <p className="text-sm font-semibold">Sin {statusFilter === 'pending' ? 'pendientes' : 'registros'}</p>
          <p className="mt-1 text-[12.5px]">Los duplicados que entren por webhook aparecerán aquí.</p>
        </div>
      ) : (
        // Un caso por fila, de borde a borde: el nuevo a la izquierda y el
        // original a la derecha (en el móvil, uno debajo de otro).
        <ul data-recorrido="revision-lista" className="bg-card">
          {items.map((it) => (
            <li key={it.id} className="border-b border-border/60 px-4 py-4 lg:px-6">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:gap-4">
                {/* Lado nuevo */}
                <div className="min-w-0 flex-1">
                  <div className="mb-2 flex flex-wrap items-center gap-2">
                    <Warning size={16} weight="regular" aria-hidden="true" className="text-warning" />
                    <h3 className="text-sm font-semibold">Lead nuevo #{it.lead_id}</h3>
                    {it.reincidente && <span className="rounded px-1.5 py-0.5 text-[11px] font-medium bg-destructive-soft text-destructive-soft-foreground">REINCIDENTE</span>}
                    <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">{it.source}</span>
                    {varios && campusDe(it.project_id) && (
                      <span className="rounded border border-border px-1.5 py-0.5 text-[11px] text-muted-foreground">{campusDe(it.project_id)}</span>
                    )}
                  </div>
                  <p className="text-sm font-medium">{it.lead_nombre || '— sin nombre —'}</p>
                  <p className="text-[12.5px] text-muted-foreground">{it.lead_email || it.lead_telefono || '—'}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Producto: <strong className="font-medium text-foreground">{it.lead_producto || '—'}</strong> · Gestor: {it.lead_responsable_nombre || 'sin asignar'} · Estado: {it.lead_status || '—'}
                  </p>
                  <p className="text-xs text-tenue">Llegó: {fmtDate(it.created_at)}</p>
                  <p className="mt-1 text-xs">
                    Match por: {it.match_by_email && <span className="font-semibold">email</span>}{it.match_by_email && it.match_by_phone ? ' + ' : ''}{it.match_by_phone && <span className="font-semibold">teléfono</span>}
                  </p>
                </div>

                {/* Flecha */}
                <div className="pt-6 text-2xl text-tenue max-sm:hidden" aria-hidden="true">≈</div>

                {/* Lado original */}
                <div className="min-w-0 flex-1 max-sm:border-t max-sm:border-border/60 max-sm:pt-3">
                  <div className="mb-2 flex items-center gap-2">
                    <CheckCircle size={16} weight="regular" aria-hidden="true" className="text-success" />
                    <h3 className="text-sm font-semibold">Original #{it.original_lead_id || '?'}</h3>
                    <button onClick={() => navigate(`/leads/${it.original_lead_id}`)} title="Abrir original"
                      className="grid h-6 w-6 place-items-center rounded-[7px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
                      <ArrowSquareOut size={13} />
                    </button>
                  </div>
                  <p className="text-sm font-medium">{it.original_nombre || '— sin nombre —'}</p>
                  <p className="text-[12.5px] text-muted-foreground">{it.original_email || '—'}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Gestor: {it.original_responsable_nombre || 'sin asignar'} · Estado: {it.original_status || '—'}
                  </p>
                </div>
              </div>

              {statusFilter === 'pending' && (
                <div data-recorrido="revision-decidir" className="mt-3 flex flex-wrap items-center gap-2 border-t border-border/60 pt-3">
                  <Button size="sm" onClick={() => approve(it)} disabled={busyId === it.id}>
                    <CheckCircle size={14} aria-hidden="true" /> Aprobar (queda activo)
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setMergeFor(it)} disabled={busyId === it.id}>
                    <GitMerge size={14} aria-hidden="true" /> Fusionar al original
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => { setRejectFor(it); setRejectNotas(''); }} disabled={busyId === it.id}
                    className="text-destructive hover:bg-destructive-soft hover:text-destructive">
                    <X size={14} aria-hidden="true" /> Descartar
                  </Button>
                  <button onClick={() => navigate(`/leads/${it.lead_id}`)} className="ml-auto text-[12.5px] font-medium text-primary hover:underline">
                    Ver ficha del nuevo →
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {/* Fusionar usa el dialog existente: el original es winner, este nuevo es loser */}
      <Suspense fallback={null}>
        {mergeFor && (
          <MergeLeadDialog
            open={!!mergeFor}
            winner={{ id: mergeFor.original_lead_id, nombre: mergeFor.original_nombre } as any}
            projectId={mergeFor.project_id}
            initialLoserId={mergeFor.lead_id}
            onClose={() => setMergeFor(null)}
            onMerged={() => { setMergeFor(null); load(); }}
          />
        )}
      </Suspense>

      {/* Dialog rechazar */}
      {rejectFor && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-black/40" onClick={() => setRejectFor(null)} />
          <div className="relative w-full max-w-md space-y-3 rounded-lg border border-border bg-card p-5 shadow-lg">
            <h3 className="font-semibold">Descartar lead #{rejectFor.lead_id}</h3>
            <p className="text-[12.5px] text-muted-foreground">El prospecto se marcará como eliminado (soft-delete). Si es un error puedes restaurarlo después desde Papelera.</p>
            <div>
              <label className="mb-1 block text-[12.5px] text-muted-foreground">Motivo (opcional)</label>
              <textarea value={rejectNotas} onChange={(e) => setRejectNotas(e.target.value)} rows={3}
                placeholder="Ej: claramente es spam / prospecto duplicado de prueba / etc."
                className="w-full resize-none rounded-[7px] border border-border bg-card px-3 py-2 text-[13px] placeholder:text-tenue focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40" />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setRejectFor(null)}>Cancelar</Button>
              <Button variant="destructive" onClick={reject} disabled={busyId === rejectFor.id}>
                {busyId === rejectFor.id ? 'Descartando…' : 'Descartar'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </Pantalla>
  );
}
