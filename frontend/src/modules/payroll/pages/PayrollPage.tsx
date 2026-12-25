import { useEffect, useState, useCallback } from 'react';
import { useProjectContext } from '@/contexts/ProjectContext';
import usePermission from '@/shared/hooks/usePermission';
import { ponerAmbito } from '@/shared/lib/ambitoInforme';
import client from '@/shared/api/client';
import PageHeader from '@/shared/components/ui/PageHeader';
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
import { formatDate } from '@/shared/lib/format';
import { buttonVariants } from '@/shared/components/ui/button';
import { conMayuscula } from '@/shared/lib/fechas';

/** El dinero, como en el resto del CRM: «1.200,00 €». */
const euros = (n: number | string | null | undefined): string => Number(n || 0).toLocaleString('es-ES', { style: 'currency', currency: 'EUR', useGrouping: 'always' as unknown as boolean });
const MESES = Array.from({ length: 12 }, (_, i) => ({ value: i + 1, label: conMayuscula(new Date(2026, i, 1).toLocaleDateString('es-ES', { month: 'long' })) }));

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
    <Pantalla>
      <PageHeader
        title="Nóminas"
        subtitle={`Plantilla y pagos en ${activeProject?.nombre || 'este proyecto'}`}
        actions={<VerRecorrido id="nominas" />}
      />
      <div data-recorrido="nominas-pestanas" className="flex border-b border-border bg-card overflow-x-auto px-4 lg:px-6">
        {TABS.map(t => (
          <button key={t.id} type="button" onClick={() => setTab(t.id)} className={`-mb-px h-11 px-3 text-sm font-medium border-b-2 whitespace-nowrap ${tab === t.id ? 'border-foreground text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>
            {t.label}
          </button>
        ))}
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
  const { can } = usePermission();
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
      <div className="flex justify-end gap-2 border-b border-border bg-card px-4 py-2.5 empty:hidden lg:px-6">
        {can('payroll.edit') && usersWithoutPlan.length > 0 && (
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

      {loading ? <div className="px-4 py-4 lg:px-6"><SkeletonTable rows={4} columns={5} /></div> : plans.length === 0 ? (
        <div className="border-b border-border bg-card"><EmptyState icon={Coins} title="Sin planes" description="Configura cuánto cobra cada usuario" /></div>
      ) : (
        // Envuelve la tabla (escritorio) y las tarjetas (móvil): el recorrido
        // señala los planes en los dos (#619).
        <div data-recorrido="nominas-planes">
          {/* Desktop table */}
          <div className="hidden md:block border-b border-border bg-card overflow-x-auto [&_td:first-child]:pl-4 [&_th:first-child]:pl-4 lg:[&_td:first-child]:pl-6 lg:[&_th:first-child]:pl-6 [&_td:last-child]:pr-4 [&_th:last-child]:pr-4 lg:[&_td:last-child]:pr-6 lg:[&_th:last-child]:pr-6">
            <table className="w-full text-sm">
              <thead className="border-b border-border text-xs text-muted-foreground"><tr>
                <th className="text-left px-4 py-2.5 font-medium">Usuario</th>
                <th className="text-right px-4 py-2.5 font-medium">Fijo €/mes</th>
                <th className="text-right px-4 py-2.5 font-medium">€/hora</th>
                <th className="text-center px-4 py-2.5 font-medium">Comisiones</th>
                <th className="px-4 py-2.5"></th>
              </tr></thead>
              <tbody>
                {plans.map(p => (
                  <tr key={p.id} className="border-b border-border/60 last:border-0">
                    <td className="px-4 py-3"><div className="font-semibold">{p.user_nombre}</div><div className="text-xs text-muted-foreground">{p.user_email}</div></td>
                    <td className="px-4 py-3 text-right tabular-nums">{p.modo_fijo != null && p.modo_fijo !== '' ? euros(p.modo_fijo) : '—'}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{p.modo_horas != null && p.modo_horas !== '' ? euros(p.modo_horas) : '—'}</td>
                    <td className="px-4 py-3 text-center">{p.modo_comisiones ? 'Sí' : '—'}</td>
                    <td className="px-4 py-3 text-right">
                      {can('payroll.edit') && (<button onClick={() => setEditing(p)} className="px-2 py-1 rounded-[7px] text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground mr-1">Editar</button>)}
                      {can('payroll.delete') && (<button onClick={() => handleDelete(p)} className="px-2 py-1 rounded-[7px] text-destructive hover:bg-destructive-soft text-xs font-medium">Eliminar</button>)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile cards */}
          <div className="md:hidden divide-y divide-border border-b border-border bg-card">
            {plans.map(p => (
              <div key={p.id} className="px-4 py-3 flex items-start gap-3">
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold truncate">{p.user_nombre}</p>
                  <p className="text-xs text-muted-foreground truncate">{p.user_email}</p>
                  <div className="flex flex-wrap gap-x-3 gap-y-0.5 mt-1.5 text-xs">
                    <span><span className="text-muted-foreground">Fijo:</span> <span className="tabular-nums font-semibold">{p.modo_fijo != null && p.modo_fijo !== '' ? euros(p.modo_fijo) : '—'}</span></span>
                    <span><span className="text-muted-foreground">€/h:</span> <span className="tabular-nums font-semibold">{p.modo_horas != null && p.modo_horas !== '' ? euros(p.modo_horas) : '—'}</span></span>
                    <span><span className="text-muted-foreground">Comisiones:</span> <span className="font-semibold">{p.modo_comisiones ? 'Sí' : '—'}</span></span>
                  </div>
                </div>
                <div className="flex flex-col items-end gap-1 flex-shrink-0">
                  {can('payroll.edit') && (<button onClick={() => setEditing(p)} className="px-2 py-1 rounded-[7px] text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground">Editar</button>)}
                  {can('payroll.delete') && (<button onClick={() => handleDelete(p)} className="px-2 py-1 rounded-[7px] text-destructive hover:bg-destructive-soft text-xs font-medium w-full">Eliminar</button>)}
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
          <h3 id="plan-editor-title" className="font-semibold">Plan: {usr?.nombre}</h3>
          <button onClick={onClose} aria-label="Cerrar" className="p-1.5 rounded hover:bg-muted"><X size={18} /></button>
        </div>
        <div className="p-5 space-y-3">
          <label className="block text-xs">
            <span className="font-medium text-muted-foreground">Fijo €/mes (opcional)</span>
            <input type="number" step="0.01" value={p.modo_fijo ?? ''} onChange={e => setP({ ...p, modo_fijo: e.target.value === '' ? null : Number(e.target.value) })} className="mt-1 h-9 w-full rounded-md border border-border bg-card px-3 text-sm" />
          </label>
          <label className="block text-xs">
            <span className="font-medium text-muted-foreground">€/hora (opcional)</span>
            <input type="number" step="0.01" value={p.modo_horas ?? ''} onChange={e => setP({ ...p, modo_horas: e.target.value === '' ? null : Number(e.target.value) })} className="mt-1 h-9 w-full rounded-md border border-border bg-card px-3 text-sm" />
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={!!p.modo_comisiones} onChange={e => setP({ ...p, modo_comisiones: e.target.checked })} />
            Cobra comisiones (calculadas en módulo de comisiones)
          </label>
          {p.modo_fijo != null && p.modo_fijo !== '' && p.modo_horas != null && p.modo_horas !== '' && (
          <p className="text-xs text-warning bg-warning-soft p-2 rounded">Combinacion fijo+horas es poco comun, asegurate de que es lo que quieres</p>
          )}
          <label className="block text-xs">
            <span className="font-medium text-muted-foreground">Notas</span>
            <textarea value={p.notas || ''} onChange={e => setP({ ...p, notas: e.target.value })} rows={2} className="mt-1 w-full px-3 py-2 rounded-lg border border-border bg-muted/30 text-sm" />
          </label>
          <div className="flex justify-end gap-2 pt-3 border-t border-border">
            <button onClick={onClose} className="h-9 px-3 rounded-[7px] text-sm font-medium text-muted-foreground hover:bg-muted">Cancelar</button>
            <button onClick={() => onSave(p)} className={buttonVariants()}><FloppyDisk size={14} weight="bold" /> Guardar</button>
          </div>
        </div>
      </div>
    </div>
  );
}

function PeriodsTab({ project, ambito, deUnCampus }: TabProps) {
  const { can } = usePermission();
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
      <div className="flex gap-2 items-center border-b border-border bg-card px-4 py-2.5 lg:px-6">
        <input type="number" value={year} onChange={e => setYear(Number(e.target.value))} aria-label="Año" className="h-8 w-20 rounded-[7px] border border-border bg-card px-2.5 text-sm" />
        <Select<number>
          value={month}
          onChange={setMonth}
          options={MESES}
          ariaLabel="Mes"
          className="w-36"
        />
        {can('payroll.edit') && (<button onClick={generateAll} className="ml-auto px-3 py-1.5 rounded bg-primary text-white text-xs font-semibold"><span className="sm:hidden">Calcular</span><span className="max-sm:hidden">Generar o recalcular periodos</span></button>)}
      </div>
      {loading ? <div className="px-4 py-4 lg:px-6"><SkeletonTable rows={4} columns={8} /></div> : periods.length === 0 ? (
        <div className="border-b border-border bg-card"><EmptyState icon={Calendar} title="Sin periodos" description="Genera los periodos del mes" /></div>
      ) : (
        <>
          {/* Desktop table */}
          <div className="hidden lg:block border-b border-border bg-card overflow-x-auto [&_td:first-child]:pl-4 [&_th:first-child]:pl-4 lg:[&_td:first-child]:pl-6 lg:[&_th:first-child]:pl-6 [&_td:last-child]:pr-4 [&_th:last-child]:pr-4 lg:[&_td:last-child]:pr-6 lg:[&_th:last-child]:pr-6">
            <table className="w-full text-sm">
              <thead className="border-b border-border text-xs text-muted-foreground"><tr>
                <th className="text-left px-4 py-2.5 font-medium">Usuario</th>
                <th className="text-right px-4 py-2.5 font-medium">Fijo</th>
                <th className="text-right px-4 py-2.5 font-medium">Horas</th>
                <th className="text-right px-4 py-2.5 font-medium">Comisiones</th>
                <th className="text-right px-4 py-2.5 font-medium">Ajustes</th>
                <th className="text-right px-4 py-2.5 font-medium">Total</th>
                <th className="text-center px-4 py-2.5 font-medium">Estado</th>
                <th className="px-4 py-2.5"></th>
              </tr></thead>
              <tbody>
                {periods.map(p => (
                  <tr key={p.id} className="border-b border-border/60 last:border-0">
                    <td className="px-4 py-3 font-semibold">{p.user_nombre}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{euros(p.fijo)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{euros(p.monto_horas)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{euros(p.monto_comisiones)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{euros(p.ajustes)}</td>
                    <td className="px-4 py-3 text-right tabular-nums font-semibold">{euros(p.total)}</td>
                    <td className="px-4 py-3 text-center"> 
                    <span className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${p.estado === 'pagado' ? 'bg-success-soft text-success-soft-foreground' : p.estado === 'cerrado' ? 'bg-info-soft text-info-soft-foreground' : 'bg-warning-soft text-warning-soft-foreground'}`}>{conMayuscula(p.estado)}</span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {can('payroll.edit') && p.estado === 'abierto' && <button onClick={() => close(p)} className="h-7 px-2.5 rounded-[7px] text-xs font-medium text-primary hover:bg-muted mr-1">Cerrar</button>}
                      {can('payroll.edit') && p.estado === 'cerrado' && <button onClick={() => pay(p)} className="h-7 px-2.5 rounded-[7px] text-xs font-medium text-primary hover:bg-muted">Pagar</button>} </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile cards */}
          <div className="lg:hidden divide-y divide-border border-b border-border bg-card">
            {periods.map(p => (
              <div key={p.id} className="px-4 py-3 flex items-start gap-3">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1 flex-wrap">
                    <span className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${p.estado === 'pagado' ? 'bg-success-soft text-success-soft-foreground' : p.estado === 'cerrado' ? 'bg-info-soft text-info-soft-foreground' : 'bg-warning-soft text-warning-soft-foreground'}`}>{conMayuscula(p.estado)}</span>
                    <span className="text-sm font-semibold truncate">{p.user_nombre}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-xs mt-1">
                    <span><span className="text-muted-foreground">Fijo:</span> <span className="tabular-nums font-semibold">{euros(p.fijo)}</span></span>
                    <span><span className="text-muted-foreground">Horas:</span> <span className="tabular-nums font-semibold">{euros(p.monto_horas)}</span></span>
                    <span><span className="text-muted-foreground">Comisiones:</span> <span className="tabular-nums font-semibold">{euros(p.monto_comisiones)}</span></span>
                    <span><span className="text-muted-foreground">Ajustes:</span> <span className="tabular-nums font-semibold">{euros(p.ajustes)}</span></span>
                  </div>
                </div>
                <div className="flex flex-col items-end gap-1 flex-shrink-0">
                  <span className="text-sm font-semibold tabular-nums">{euros(p.total)}</span>
                  {can('payroll.edit') && p.estado === 'abierto' && <button onClick={() => close(p)} className="h-7 px-2.5 rounded-[7px] text-xs font-medium text-primary hover:bg-muted">Cerrar</button>}
                  {can('payroll.edit') && p.estado === 'cerrado' && <button onClick={() => pay(p)} className="h-7 px-2.5 rounded-[7px] text-xs font-medium text-primary hover:bg-muted">Pagar</button>}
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
  const { can } = usePermission();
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
      {can('payroll.create') && (<div className="border-b border-border bg-card grid grid-cols-2 gap-2 px-4 py-2.5 md:grid-cols-[minmax(0,14rem)_auto_6rem_minmax(0,1fr)_auto] lg:px-6">
        <Select<string>
          value={form.user_id}
          onChange={(v) => setForm({ ...form, user_id: v })}
          options={[
            { value: '', label: 'Usuario' },
            ...users.map(u => ({ value: String(u.user_id), label: u.user_nombre })),
          ]}
          ariaLabel="Usuario"
        />
        <input type="date" value={form.fecha} onChange={e => setForm({ ...form, fecha: e.target.value })} className="h-8 min-w-0 rounded-md border border-border bg-card px-2.5 text-sm" />
        <input type="number" step="0.25" placeholder="Horas" value={form.horas} onChange={e => setForm({ ...form, horas: e.target.value })} className="h-8 min-w-0 rounded-md border border-border bg-card px-2.5 text-sm" />
        <input placeholder="Notas" value={form.notas} onChange={e => setForm({ ...form, notas: e.target.value })} className="h-8 min-w-0 rounded-md border border-border bg-card px-2.5 text-sm md:col-span-1" />
        <button onClick={add} className={buttonVariants({ className: 'max-md:col-span-2' })}><Plus size={14} /> Registrar</button>
      </div>)}

      {loading ? <div className="px-4 py-4 lg:px-6"><SkeletonTable rows={4} columns={5} /></div> : hours.length === 0 ? (
        <div className="border-b border-border bg-card"><EmptyState icon={Clock} title="Sin horas registradas" description="Registra horas trabajadas para los usuarios con plan por hora" /></div>
      ) : (
        <>
          {/* Desktop table */}
          <div className="hidden md:block border-b border-border bg-card overflow-x-auto [&_td:first-child]:pl-4 [&_th:first-child]:pl-4 lg:[&_td:first-child]:pl-6 lg:[&_th:first-child]:pl-6 [&_td:last-child]:pr-4 [&_th:last-child]:pr-4 lg:[&_td:last-child]:pr-6 lg:[&_th:last-child]:pr-6">
            <table className="w-full text-sm">
              <thead className="border-b border-border text-xs text-muted-foreground"><tr>
                <th className="text-left px-4 py-2.5 font-medium">Fecha</th>
                <th className="text-left px-4 py-2.5 font-medium">Usuario</th>
                <th className="text-right px-4 py-2.5 font-medium">Horas</th>
                <th className="text-left px-4 py-2.5 font-medium">Notas</th>
                <th className="px-4 py-2.5"></th>
              </tr></thead>
              <tbody>
                {hours.map(h => (
                  <tr key={h.id} className="border-b border-border/60 last:border-0">
                    <td className="whitespace-nowrap px-4 py-3">{formatDate(h.fecha)}</td>
                    <td className="px-4 py-3 font-semibold">{h.user_nombre}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{Number(h.horas).toLocaleString('es-ES', { maximumFractionDigits: 2 })}</td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">{h.notas || ''}</td>
                    <td className="px-4 py-3 text-right">{can('payroll.delete') && (<button onClick={() => del(h)} className="px-2 py-1 rounded-[7px] text-destructive hover:bg-destructive-soft text-xs font-medium">Eliminar</button>)}</td>
                    </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile cards */}
          <div className="md:hidden divide-y divide-border border-b border-border bg-card">
            {hours.map(h => (
              <div key={h.id} className="px-4 py-3 flex items-start gap-3">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1 flex-wrap">
                    <span className="text-xs text-muted-foreground">{formatDate(h.fecha)}</span>
                    <span className="text-sm font-semibold truncate">{h.user_nombre}</span>
                  </div>
                  {h.notas && <p className="text-xs text-muted-foreground truncate">{h.notas}</p>}
                </div>
                <div className="flex flex-col items-end gap-1 flex-shrink-0">
                  <span className="text-sm font-semibold tabular-nums">{Number(h.horas).toLocaleString('es-ES', { maximumFractionDigits: 2 })} h</span>
                  {can('payroll.delete') && (<button onClick={() => del(h)} className="px-2 py-1 rounded-[7px] text-destructive hover:bg-destructive-soft text-xs font-medium">Eliminar</button>)}
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
