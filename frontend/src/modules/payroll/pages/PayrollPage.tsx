import { useEffect, useState, useCallback } from 'react';
import { useProjectContext } from '@/contexts/ProjectContext';
import { ponerAmbito } from '@/shared/lib/ambitoInforme';
import client from '@/shared/api/client';
import PageHeader from '@/shared/components/ui/PageHeader';
import Pestanas from '@/shared/components/ui/Pestanas';
import { Pantalla } from '@/shared/components/ui/Seccion';
// El recorrido guiado de la pantalla (CRM-ISEIE#619, gemela de CRM#941).
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import EmptyState from '@/shared/components/ui/EmptyState';
import SkeletonTable from '@/shared/components/ui/SkeletonTable';
import Select from '@/shared/components/ui/Select';
import { Coins, Plus, X, FloppyDisk, Calendar, Clock } from '@phosphor-icons/react';
import { toast } from '@/shared/hooks/useToast';
import ConfirmDialog from '@/shared/components/ui/ConfirmDialog';
import type { Project, User } from '@/shared/types';
import { hoyEnMadrid } from '@/shared/lib/fechas';

type TabId = 'plans' | 'periods' | 'hours';

interface PayrollPlan {
  id?: number;
  user_id: number;
  user_nombre?: string;
  user_email?: string;
  modo_fijo: number | null | '';
  modo_horas: number | null | '';
  modo_comisiones: boolean;
  active?: boolean;
  notas?: string;
}

type PeriodEstado = 'abierto' | 'cerrado' | 'pagado';

interface PayrollPeriod {
  id: number;
  user_id?: number;
  user_nombre: string;
  fijo: number | string;
  monto_horas: number | string;
  monto_comisiones: number | string;
  ajustes: number | string;
  total: number | string;
  estado: PeriodEstado;
}

interface PayrollHour {
  id: number;
  user_id?: number;
  user_nombre?: string;
  fecha: string;
  horas: number | string;
  notas?: string;
}

interface HoursForm {
  user_id: string;
  fecha: string;
  horas: string;
  notas: string;
}

const TABS: ReadonlyArray<{ id: TabId; label: string }> = [
  { id: 'plans', label: 'Planes' },
  { id: 'periods', label: 'Periodos' },
  { id: 'hours', label: 'Horas' },
];

/** El ambito como cadena de consulta: `issuerId=3` o `projectId=7`. */
function consulta(ambito: { activeIssuerId?: number | null; activeProject?: { id?: number | null } | null }) {
  return ponerAmbito(new URLSearchParams(), ambito).toString();
}

export default function PayrollPage() {
  const { activeProject, activeIssuerId } = useProjectContext();
  // El mismo ambito que en MultiCRM. Aqui hay una sola marca, asi que siempre
  // sale el proyecto; el camino de la empresa queda listo por si se anade.
  const ambito = { activeIssuerId, activeProject };
  const deUnCampus = Boolean(activeProject?.id && activeProject.id !== -1);
  const [tab, setTab] = useState<TabId>('plans');

  return (
    /* Rediseño CRM#1441: de borde a borde. Margen de scroll del recorrido (#619):
       lo pone Pantalla; en el móvil, más. */
    <Pantalla className="max-sm:[&_[data-recorrido]]:scroll-mt-64">
      <PageHeader
        title="Nominas"
        subtitle={`Plantilla y pagos en ${activeProject?.nombre || 'este proyecto'}`}
        actions={<VerRecorrido id="nominas" />}
      />
      <div data-recorrido="nominas-pestanas">
        <Pestanas<TabId> etiqueta="Nóminas" className="px-2 lg:px-4" activa={tab} onCambiar={setTab}
          pestanas={TABS.map((t) => ({ clave: t.id, texto: t.label }))} />
      </div>
      {tab === 'plans' && <PlansTab project={activeProject} ambito={ambito} deUnCampus={deUnCampus} />}
      {tab === 'periods' && <PeriodsTab project={activeProject} ambito={ambito} deUnCampus={deUnCampus} />}
      {tab === 'hours' && <HoursTab project={activeProject} ambito={ambito} deUnCampus={deUnCampus} />}
    </Pantalla>
  );
}

interface TabProps {
  project: Project | null | undefined;
  /** Un campus o una sociedad entera: es lo que se manda al leer. */
  ambito: { activeIssuerId?: number | null; activeProject?: { id?: number | null } | null };
  /** Con una sociedad puesta esto es falso: se puede mirar, pero no crear. */
  deUnCampus: boolean;
}

function PlansTab({ project, ambito, deUnCampus }: TabProps) {
  const [plans, setPlans] = useState<PayrollPlan[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<PayrollPlan | null>(null);
  const [pendingDelete, setPendingDelete] = useState<PayrollPlan | null>(null);

  const load = useCallback(async () => {
    if (!project?.id) return;
    setLoading(true);
    try {
      const [pl, us] = await Promise.all([
        client.get(`/payroll/plans?${consulta(ambito)}`),
        // Sin `limit` el servidor da 20 y faltaban personas (25/11/2026).
        client.get(`/users?incluirTodos=true&limit=100`),
      ]);
      if (pl.success) setPlans(Array.isArray(pl.data) ? (pl.data as PayrollPlan[]) : []);
      if (us.success) setUsers(Array.isArray(us.data) ? (us.data as User[]) : []);
    } finally { setLoading(false); }
  }, [project?.id]);

  useEffect(() => { load(); }, [load]);

  async function handleSave(p: PayrollPlan): Promise<void> {
    if (!project?.id) return;
    try {
      await client.put('/payroll/plans', { ...p, project_id: project.id });
      toast({ title: 'Plan guardado' });
      setEditing(null); load();
    } catch (err: any) { toast({ title: 'Error', description: err?.data?.error, variant: 'destructive' }); }
  }
  function handleDelete(p: PayrollPlan): void { setPendingDelete(p); }
  async function doDelete(): Promise<void> {
    if (!pendingDelete) return;
    try { await client.delete(`/payroll/plans/${pendingDelete.id}`); load(); }
    catch (err: any) { toast({ title: 'Error', description: err?.data?.error, variant: 'destructive' }); }
    finally { setPendingDelete(null); }
  }

  const usersWithoutPlan = users.filter(u => !plans.find(p => p.user_id === u.id));

  return (
    <div>
      <div className="flex justify-end gap-2 border-b border-border px-4 py-2.5 empty:hidden lg:px-6">
        {usersWithoutPlan.length > 0 && (
          <div data-recorrido="nominas-anadir">
          <Select<string>
            value=""
            onChange={(v) => { if (v) setEditing({ user_id: parseInt(v), modo_fijo: '', modo_horas: '', modo_comisiones: false, active: true }); }}
            options={[
              { value: '', label: 'Añadir plan a usuario...' },
              ...usersWithoutPlan.map(u => ({ value: String(u.id), label: u.nombre })),
            ]}
            ariaLabel="Añadir plan a usuario"
            className="w-56"
          />
          </div>
        )}
      </div>

      {loading ? <div className="px-4 py-4 lg:px-6"><SkeletonTable rows={4} columns={5} className="border-0" /></div> : plans.length === 0 ? (
        <EmptyState icon={Coins} title="Sin planes" description="Configura cuanto cobra cada usuario" />
      ) : (
        // Envuelve la tabla (escritorio) y las tarjetas (móvil): el recorrido
        // señala los planes en los dos (#619).
        <div data-recorrido="nominas-planes">
          {/* Desktop table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full border-collapse text-[13.5px]">
              <thead><tr>
                <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6 text-left">Usuario</th>
                <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6 text-right">Fijo €/mes</th>
                <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6 text-right">€/hora</th>
                <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6 text-center">Comisiones</th>
                <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6"></th>
              </tr></thead>
              <tbody>
                {plans.map(p => (
                  <tr key={p.id} className="transition-colors hover:bg-muted/40">
                    <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6"><div className="font-semibold">{p.user_nombre}</div><div className="text-xs text-muted-foreground">{p.user_email}</div></td>
                    <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6 text-right tabular-nums">{p.modo_fijo != null && p.modo_fijo !== '' ? Number(p.modo_fijo).toFixed(2) : '—'}</td>
                    <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6 text-right tabular-nums">{p.modo_horas != null && p.modo_horas !== '' ? Number(p.modo_horas).toFixed(2) : '—'}</td>
                    <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6 text-center">{p.modo_comisiones ? '✓' : '—'}</td>
                    <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6 text-right">
                      <button onClick={() => setEditing(p)} className="inline-flex bg-muted mr-1 items-center justify-center gap-[7px] h-7 px-2.5 rounded-[7px] text-[13px] font-medium">Editar</button>
                      <button onClick={() => handleDelete(p)} className="inline-flex text-destructive hover:bg-destructive-soft items-center justify-center gap-[7px] h-7 px-2.5 rounded-[7px] text-[13px] font-medium">Eliminar</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile cards */}
          <div className="md:hidden">
            {plans.map(p => (
              <div key={p.id} className="flex items-start gap-3 border-b border-border/60 py-3 px-4 lg:px-6">
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold truncate">{p.user_nombre}</p>
                  <p className="text-[12px] text-muted-foreground truncate">{p.user_email}</p>
                  <div className="flex flex-wrap gap-x-3 gap-y-0.5 mt-1.5 text-[12px]">
                    <span><span className="text-muted-foreground">Fijo:</span> <span className="tabular-nums font-semibold">{p.modo_fijo != null && p.modo_fijo !== '' ? Number(p.modo_fijo).toFixed(2) + ' €' : '—'}</span></span>
                    <span><span className="text-muted-foreground">€/h:</span> <span className="tabular-nums font-semibold">{p.modo_horas != null && p.modo_horas !== '' ? Number(p.modo_horas).toFixed(2) : '—'}</span></span>
                    <span><span className="text-muted-foreground">Comis:</span> <span className="font-semibold">{p.modo_comisiones ? '✓' : '—'}</span></span>
                  </div>
                </div>
                <div className="flex flex-col items-end gap-1 flex-shrink-0">
                  <button onClick={() => setEditing(p)} className="inline-flex bg-muted w-full items-center justify-center gap-[7px] h-7 px-2.5 rounded-[7px] text-[13px] font-medium">Editar</button>
                  <button onClick={() => handleDelete(p)} className="inline-flex text-destructive hover:bg-destructive-soft w-full items-center justify-center gap-[7px] h-7 px-2.5 rounded-[7px] text-[13px] font-medium">Eliminar</button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {editing && <PlanEditor plan={editing} users={users} onSave={handleSave} onClose={() => setEditing(null)} />}
      <ConfirmDialog open={pendingDelete !== null} title="¿Eliminar plan?" message="Se eliminará el plan de nómina de este usuario." onConfirm={doDelete} onCancel={() => setPendingDelete(null)} />
    </div>
  );
}

interface PlanEditorProps {
  plan: PayrollPlan;
  users: User[];
  onSave: (p: PayrollPlan) => void | Promise<void>;
  onClose: () => void;
}

function PlanEditor({ plan, users, onSave, onClose }: PlanEditorProps) {
  const [p, setP] = useState<PayrollPlan>(plan);
  const usr = users.find(u => u.id === p.user_id);
  return (
    <div className="fixed inset-0 !m-0 z-50 flex items-center justify-center p-4 bg-black/50" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="plan-editor-title" className="bg-card rounded-2xl border border-border max-w-md w-full" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between p-4 border-b border-border">
          <h3 id="plan-editor-title" className="font-extrabold">Plan: {usr?.nombre}</h3>
          <button onClick={onClose} aria-label="Cerrar" className="p-1.5 rounded hover:bg-muted"><X size={18} /></button>
        </div>
        <div className="p-5 space-y-3">
          <label className="block text-xs">
            <span className="font-medium text-muted-foreground">Fijo €/mes (opcional)</span>
            <input type="number" step="0.01" value={p.modo_fijo ?? ''} onChange={e => setP({ ...p, modo_fijo: e.target.value === '' ? null : Number(e.target.value) })} className="h-8 rounded-[7px] bg-card px-2.5 text-[13px] mt-1 w-full border border-border" />
          </label>
          <label className="block text-xs">
            <span className="font-medium text-muted-foreground">€/hora (opcional)</span>
            <input type="number" step="0.01" value={p.modo_horas ?? ''} onChange={e => setP({ ...p, modo_horas: e.target.value === '' ? null : Number(e.target.value) })} className="h-8 rounded-[7px] bg-card px-2.5 text-[13px] mt-1 w-full border border-border" />
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={!!p.modo_comisiones} onChange={e => setP({ ...p, modo_comisiones: e.target.checked })} />
            Cobra comisiones (calculadas en modulo de comisiones)
          </label>
          {p.modo_fijo != null && p.modo_fijo !== '' && p.modo_horas != null && p.modo_horas !== '' && (
          <p className="text-xs text-warning bg-warning-soft p-2 rounded">Combinacion fijo+horas es poco comun, asegurate de que es lo que quieres</p>
          )}
          <label className="block text-xs">
            <span className="font-medium text-muted-foreground">Notas</span>
            <textarea value={p.notas || ''} onChange={e => setP({ ...p, notas: e.target.value })} rows={2} className="rounded-[7px] bg-card px-2.5 text-[13px] mt-1 w-full py-2 border border-border" />
          </label>
          <div className="flex justify-end gap-2 pt-3 border-t border-border">
            <button onClick={onClose} className="inline-flex items-center justify-center gap-[7px] h-8 px-3 rounded-[7px] text-[13px] font-medium">Cancelar</button>
            <button onClick={() => onSave(p)} className="flex items-center gap-1 bg-primary text-primary-foreground justify-center h-8 px-3 rounded-[7px] text-[13px] font-medium"><FloppyDisk size={14} weight="bold" /> Guardar</button>
          </div>
        </div>
      </div>
    </div>
  );
}

function PeriodsTab({ project, ambito, deUnCampus }: TabProps) {
  const today = new Date();
  const [year, setYear] = useState(today.getFullYear());
  const [month, setMonth] = useState(today.getMonth() + 1);
  const [periods, setPeriods] = useState<PayrollPeriod[]>([]);
  const [users, setUsers] = useState<PayrollPlan[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!project?.id) return;
    setLoading(true);
    try {
      const [p, u] = await Promise.all([
        client.get(`/payroll/periods?${consulta(ambito)}&year=${year}&month=${month}`),
        client.get(`/payroll/plans?${consulta(ambito)}`),
      ]);
      if (p.success) setPeriods(Array.isArray(p.data) ? (p.data as PayrollPeriod[]) : []);
      if (u.success) setUsers(Array.isArray(u.data) ? (u.data as PayrollPlan[]) : []);
    } finally { setLoading(false); }
  }, [project?.id, year, month]);

  useEffect(() => { load(); }, [load]);

  async function generateAll(): Promise<void> {
    if (!project?.id) return;
    for (const u of users) {
      try { await client.post('/payroll/periods/generate', { project_id: project.id, user_id: u.user_id, year, month }); }
      catch { /* skip usuario si ya tiene periodo generado */ }
    }
    toast({ title: 'Periodos generados' });
    load();
  }
  async function close(p: PayrollPeriod): Promise<void> { await client.post(`/payroll/periods/${p.id}/close`); load(); }
  async function pay(p: PayrollPeriod): Promise<void> { await client.post(`/payroll/periods/${p.id}/pay`, { fecha_pago: hoyEnMadrid() }); load(); }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2.5 lg:px-6">
        <input type="number" value={year} onChange={e => setYear(Number(e.target.value))} className="h-8 rounded-[7px] bg-card px-2.5 text-[13px] w-24 border border-border" />
        <Select<number>
          value={month}
          onChange={setMonth}
          options={Array.from({ length: 12 }, (_, i) => ({ value: i + 1, label: String(i + 1) }))}
          ariaLabel="Mes"
          className="w-20"
        />
        <button onClick={generateAll} className="inline-flex ml-auto bg-primary text-primary-foreground items-center justify-center gap-[7px] h-8 px-3 rounded-[7px] text-[13px] font-medium">Generar/recalcular periodos</button>
      </div>
      {loading ? <div className="px-4 py-4 lg:px-6"><SkeletonTable rows={4} columns={8} className="border-0" /></div> : periods.length === 0 ? (
        <EmptyState icon={Calendar} title="Sin periodos" description="Genera los periodos del mes" />
      ) : (
        <>
          {/* Desktop table */}
          <div className="hidden lg:block overflow-x-auto">
            <table className="w-full border-collapse text-[13.5px]">
              <thead><tr>
                <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6 text-left">Usuario</th>
                <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6 text-right">Fijo</th>
                <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6 text-right">Horas</th>
                <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6 text-right">Comisiones</th>
                <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6 text-right">Ajustes</th>
                <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6 text-right">Total</th>
                <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6 text-center">Estado</th>
                <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6"></th>
              </tr></thead>
              <tbody>
                {periods.map(p => (
                  <tr key={p.id} className="transition-colors hover:bg-muted/40">
                    <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6 font-semibold">{p.user_nombre}</td>
                    <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6 text-right tabular-nums">{Number(p.fijo).toFixed(2)}</td>
                    <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6 text-right tabular-nums">{Number(p.monto_horas).toFixed(2)}</td>
                    <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6 text-right tabular-nums">{Number(p.monto_comisiones).toFixed(2)}</td>
                    <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6 text-right tabular-nums">{Number(p.ajustes).toFixed(2)}</td>
                    <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6 text-right tabular-nums font-semibold">{Number(p.total).toFixed(2)} €</td>
                    <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6 text-center"> 
                    <span className={`inline-flex h-[22px] items-center rounded-[6px] px-2 text-[12px] font-medium ${p.estado === 'pagado' ? 'bg-success-soft text-success-soft-foreground' : p.estado === 'cerrado' ? 'bg-info-soft text-info-soft-foreground' : 'bg-warning-soft text-warning-soft-foreground'}`}>{p.estado}</span>
                    </td>
                    <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6 text-right">
                      {p.estado === 'abierto' && <button onClick={() => close(p)} className="inline-flex bg-info text-info-foreground mr-1 items-center justify-center gap-[7px] h-7 px-2.5 rounded-[7px] text-[13px] font-medium">Cerrar</button>}
                      {p.estado === 'cerrado' && <button onClick={() => pay(p)} className="inline-flex bg-success text-success-foreground items-center justify-center gap-[7px] h-7 px-2.5 rounded-[7px] text-[13px] font-medium">Pagar</button>} </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile cards */}
          <div className="lg:hidden">
            {periods.map(p => (
              <div key={p.id} className="flex items-start gap-3 border-b border-border/60 py-3 px-4 lg:px-6">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1 flex-wrap">
                    <span className={`inline-flex h-[22px] items-center rounded-[6px] px-2 text-[12px] font-medium ${p.estado === 'pagado' ? 'bg-success-soft text-success-soft-foreground' : p.estado === 'cerrado' ? 'bg-info-soft text-info-soft-foreground' : 'bg-warning-soft text-warning-soft-foreground'}`}>{p.estado}</span>
                    <span className="text-sm font-semibold truncate">{p.user_nombre}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-[12px] mt-1">
                    <span><span className="text-muted-foreground">Fijo:</span> <span className="tabular-nums font-semibold">{Number(p.fijo).toFixed(2)}</span></span>
                    <span><span className="text-muted-foreground">Horas:</span> <span className="tabular-nums font-semibold">{Number(p.monto_horas).toFixed(2)}</span></span>
                    <span><span className="text-muted-foreground">Comis:</span> <span className="tabular-nums font-semibold">{Number(p.monto_comisiones).toFixed(2)}</span></span>
                    <span><span className="text-muted-foreground">Ajustes:</span> <span className="tabular-nums font-semibold">{Number(p.ajustes).toFixed(2)}</span></span>
                  </div>
                </div>
                <div className="flex flex-col items-end gap-1 flex-shrink-0">
                  <span className="text-sm font-semibold tabular-nums">{Number(p.total).toFixed(2)} €</span>
                  {p.estado === 'abierto' && <button onClick={() => close(p)} className="inline-flex bg-info text-info-foreground w-full items-center justify-center gap-[7px] h-7 px-2.5 rounded-[7px] text-[13px] font-medium">Cerrar</button>}
                  {p.estado === 'cerrado' && <button onClick={() => pay(p)} className="inline-flex bg-success text-success-foreground w-full items-center justify-center gap-[7px] h-7 px-2.5 rounded-[7px] text-[13px] font-medium">Pagar</button>}
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function HoursTab({ project, ambito, deUnCampus }: TabProps) {
  const [hours, setHours] = useState<PayrollHour[]>([]);
  const [users, setUsers] = useState<PayrollPlan[]>([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState<HoursForm>({ user_id: '', fecha: hoyEnMadrid(), horas: '', notas: '' });

  const load = useCallback(async () => {
    if (!project?.id) return;
    setLoading(true);
    try {
      const [h, p] = await Promise.all([
        client.get(`/payroll/hours?${consulta(ambito)}`),
        client.get(`/payroll/plans?${consulta(ambito)}`),
      ]);
      if (h.success) setHours(Array.isArray(h.data) ? (h.data as PayrollHour[]) : []);
      if (p.success) setUsers(Array.isArray(p.data) ? (p.data as PayrollPlan[]).filter(x => x.modo_horas != null && x.modo_horas !== '') : []);
    } finally { setLoading(false); }
  }, [project?.id]);

  useEffect(() => { load(); }, [load]);

  async function add(): Promise<void> {
    if (!project?.id) return;
    if (!form.user_id || !form.horas) { toast({ title: 'Usuario y horas requeridos', variant: 'destructive' }); return; }
    try {
      await client.post('/payroll/hours', { project_id: project.id, user_id: parseInt(form.user_id), fecha: form.fecha, horas: parseFloat(form.horas), notas: form.notas });
      toast({ title: 'Registrado' });
      setForm({ user_id: '', fecha: hoyEnMadrid(), horas: '', notas: '' });
      load();
    } catch (err: any) { toast({ title: 'Error', description: err?.data?.error, variant: 'destructive' }); }
  }
  async function del(h: PayrollHour): Promise<void> { await client.delete(`/payroll/hours/${h.id}`); load(); }

  return (
    <div>
      <div className="grid grid-cols-1 md:grid-cols-5 gap-2 border-b border-border py-4 px-4 lg:px-6">
        <Select<string>
          value={form.user_id}
          onChange={(v) => setForm({ ...form, user_id: v })}
          options={[
            { value: '', label: 'Usuario' },
            ...users.map(u => ({ value: String(u.user_id), label: u.user_nombre })),
          ]}
          ariaLabel="Usuario"
        />
        <input type="date" value={form.fecha} onChange={e => setForm({ ...form, fecha: e.target.value })} className="h-8 rounded-[7px] bg-card px-2.5 text-[13px] border border-border" />
        <input type="number" step="0.25" placeholder="Horas" value={form.horas} onChange={e => setForm({ ...form, horas: e.target.value })} className="h-8 rounded-[7px] bg-card px-2.5 text-[13px] border border-border" />
        <input placeholder="Notas" value={form.notas} onChange={e => setForm({ ...form, notas: e.target.value })} className="h-8 rounded-[7px] bg-card px-2.5 text-[13px] border border-border md:col-span-1" />
        <button onClick={add} className="bg-primary text-primary-foreground flex items-center justify-center gap-1 h-8 px-3 rounded-[7px] text-[13px] font-medium"><Plus size={14} weight="bold" /> Registrar</button>
      </div>

      {loading ? <div className="px-4 py-4 lg:px-6"><SkeletonTable rows={4} columns={5} className="border-0" /></div> : hours.length === 0 ? (
        <EmptyState icon={Clock} title="Sin horas registradas" description="Registra horas trabajadas para los usuarios con plan por hora" />
      ) : (
        <>
          {/* Desktop table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full border-collapse text-[13.5px]">
              <thead><tr>
                <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6 text-left">Fecha</th>
                <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6 text-left">Usuario</th>
                <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6 text-right">Horas</th>
                <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6 text-left">Notas</th>
                <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6"></th>
              </tr></thead>
              <tbody>
                {hours.map(h => (
                  <tr key={h.id} className="transition-colors hover:bg-muted/40">
                    <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6">{h.fecha}</td>
                    <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6 font-semibold">{h.user_nombre}</td>
                    <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6 text-right tabular-nums">{Number(h.horas).toFixed(2)}</td>
                    <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6 text-xs text-muted-foreground">{h.notas || ''}</td>
                    <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6 text-right"><button onClick={() => del(h)} className="inline-flex text-destructive hover:bg-destructive-soft items-center justify-center gap-[7px] h-7 px-2.5 rounded-[7px] text-[13px] font-medium">Eliminar</button></td>
                    </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile cards */}
          <div className="md:hidden">
            {hours.map(h => (
              <div key={h.id} className="flex items-start gap-3 border-b border-border/60 py-3 px-4 lg:px-6">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1 flex-wrap">
                    <span className="text-[12px] text-muted-foreground">{h.fecha}</span>
                    <span className="text-sm font-semibold truncate">{h.user_nombre}</span>
                  </div>
                  {h.notas && <p className="text-[12px] text-muted-foreground truncate">{h.notas}</p>}
                </div>
                <div className="flex flex-col items-end gap-1 flex-shrink-0">
                  <span className="text-sm font-semibold tabular-nums">{Number(h.horas).toFixed(2)} h</span>
                  <button onClick={() => del(h)} className="inline-flex text-destructive hover:bg-destructive-soft items-center justify-center gap-[7px] h-7 px-2.5 rounded-[7px] text-[13px] font-medium">Eliminar</button>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
