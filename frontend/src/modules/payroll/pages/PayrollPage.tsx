import Dialogo from '@/shared/components/ui/Dialogo';
import NoSeHaPodidoLeer from '@/shared/components/ui/NoSeHaPodidoLeer';
import Field from '@/shared/components/ui/Field';
import { inputClass } from '@/shared/lib/ui';
import { cn } from '@/shared/lib/utils';
import { useEffect, useRef, useState, useCallback } from 'react';
import { useProjectContext } from '@/contexts/ProjectContext';
import usePermission from '@/shared/hooks/usePermission';
import { ponerAmbito } from '@/shared/lib/ambitoInforme';
import client from '@/shared/api/client';
import { avisoDeFallo, avisoDeGenerados, type ResultadoGenerar } from '../lib/avisos';
import PageHeader from '@/shared/components/ui/PageHeader';
import { Pantalla } from '@/shared/components/ui/Seccion';
// El recorrido guiado de la pantalla (CRM-ISEIE#619, gemela de CRM#941).
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import EmptyState from '@/shared/components/ui/EmptyState';
import SkeletonTable from '@/shared/components/ui/SkeletonTable';
import Select from '@/shared/components/ui/Select';
import { Coins, Plus, Calendar, Clock } from '@phosphor-icons/react';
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

/**
 * Para que una carga que llega tarde no pise a la última: `const vale = turno()`
 * antes de pedir, y `vale()` antes de guardar (#1288).
 */
function useTurno() {
  const ultimo = useRef(0);
  return useCallback(() => {
    const mio = ++ultimo.current;
    return () => mio === ultimo.current;
  }, []);
}

function PlansTab({ project, ambito, deUnCampus }: TabProps) {
  const { can } = usePermission();
  const [plans, setPlans] = useState<PayrollPlan[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<PayrollPlan | null>(null);
  const [pendingDelete, setPendingDelete] = useState<PayrollPlan | null>(null);
  // Los dos permisos con los que el servidor deja leer Usuarios. Sin ninguno no se
  // pide: el 403 tumbaba también los planes y salía «Sin planes» (#1288).
  const veUsuarios = can('users.view') || can('equipos.su_equipo');

  const turno = useTurno();
  const [fallo, setFallo] = useState(false);
  const load = useCallback(async () => {
    if (!project?.id) return;
    const vale = turno();
    setLoading(true);
    setFallo(false);
    try {
      const [pl, us] = await Promise.all([
        client.get(`/payroll/plans?${consulta(ambito)}`),
        // Sin `limit` el servidor da 20 y faltaban personas (25/11/2026).
        veUsuarios ? client.get(`/users?incluirTodos=true&limit=100`) : null,
      ]);
      if (!vale()) return;
      if (pl.success) setPlans(Array.isArray(pl.data) ? (pl.data as PayrollPlan[]) : []);
      if (us?.success) setUsers(Array.isArray(us.data) ? (us.data as User[]) : []);
    } catch { if (vale()) setFallo(true);
    } finally { if (vale()) setLoading(false); }
  }, [project?.id, ambito.activeIssuerId, veUsuarios]);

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
            onChange={(v) => { if (v) setEditing({ user_id: parseInt(v), modo_fijo: null, modo_horas: null, modo_comisiones: false, active: true }); }}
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

      {loading ? <div className="px-4 py-4 lg:px-6"><SkeletonTable rows={4} columns={5} /></div> : fallo ? <NoSeHaPodidoLeer que="los planes" onReintentar={load} /> : plans.length === 0 ? (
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
    <Dialogo
      open
      onClose={onClose}
      titulo="Plan de nómina"
      ayuda={usr?.nombre ?? p.user_nombre}
      accion={{ texto: 'Guardar', onClick: () => onSave(p) }}
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label="Fijo (€ al mes)" htmlFor="plan-fijo">
          <input id="plan-fijo" type="number" step="0.01" placeholder="Opcional" value={p.modo_fijo ?? ''} onChange={e => setP({ ...p, modo_fijo: e.target.value === '' ? null : Number(e.target.value) })} className={cn(inputClass, 'tabular-nums')} />
        </Field>
        <Field label="Por hora (€)" htmlFor="plan-horas">
          <input id="plan-horas" type="number" step="0.01" placeholder="Opcional" value={p.modo_horas ?? ''} onChange={e => setP({ ...p, modo_horas: e.target.value === '' ? null : Number(e.target.value) })} className={cn(inputClass, 'tabular-nums')} />
        </Field>
      </div>
      {p.modo_fijo != null && p.modo_fijo !== '' && p.modo_horas != null && p.modo_horas !== '' && (
        <p className="text-xs text-warning-soft-foreground">Tiene fijo y horas a la vez, y no es lo habitual. Comprueba que es lo que quieres.</p>
      )}
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={!!p.modo_comisiones} onChange={e => setP({ ...p, modo_comisiones: e.target.checked })} />
        Cobra comisiones
      </label>
      <Field label="Notas" htmlFor="plan-notas">
        <textarea id="plan-notas" value={p.notas || ''} onChange={e => setP({ ...p, notas: e.target.value })} rows={2} className={cn(inputClass, 'h-auto resize-none py-2')} />
      </Field>
    </Dialogo>
  );
}

function PeriodsTab({ project, ambito, deUnCampus }: TabProps) {
  const { can } = usePermission();
  const today = new Date();
  const [year, setYear] = useState(today.getFullYear());
  const [month, setMonth] = useState(today.getMonth() + 1);
  const [periods, setPeriods] = useState<PayrollPeriod[]>([]);
  // null: aún no ha llegado, o no ha cargado. No es lo mismo que no tener planes.
  const [users, setUsers] = useState<PayrollPlan[] | null>(null);
  const [loading, setLoading] = useState(true);

  const turno = useTurno();
  const [fallo, setFallo] = useState(false);
  const load = useCallback(async () => {
    if (!project?.id) return;
    const vale = turno();
    setLoading(true);
    setFallo(false);
    try {
      const [p, u] = await Promise.all([
        client.get(`/payroll/periods?${consulta(ambito)}&year=${year}&month=${month}`),
        client.get(`/payroll/plans?${consulta(ambito)}`),
      ]);
      if (!vale()) return;
      if (p.success) setPeriods(Array.isArray(p.data) ? (p.data as PayrollPeriod[]) : []);
      if (u.success) setUsers(Array.isArray(u.data) ? (u.data as PayrollPlan[]) : []);
    } catch {
      if (!vale()) return;
      setUsers(null);
      setFallo(true);
    } finally { if (vale()) setLoading(false); }
  }, [project?.id, ambito.activeIssuerId, year, month]);

  useEffect(() => { load(); }, [load]);

  // Una acción cada vez: sin esto, un doble clic en «Pagar» pagaba con la primera
  // petición y avisaba de un fallo con la segunda (#1288).
  const enCurso = useRef(false);
  const [ocupado, setOcupado] = useState(false);
  // La carga del mes y el campus que se ven al terminar, no los de al empezar.
  const cargaActual = useRef(load);
  cargaActual.current = load;
  async function unaVez(accion: () => Promise<void>): Promise<void> {
    if (enCurso.current) return;
    enCurso.current = true;
    setOcupado(true);
    try {
      await accion();
      await cargaActual.current();
    } finally {
      enCurso.current = false;
      setOcupado(false);
    }
  }

  async function generateAll(): Promise<void> {
    if (!project?.id) return;
    // Sin la lista no se sabe a quién generar: antes decía «No había periodos que generar» (#1288).
    if (!users) { toast({ title: 'No se han generado los periodos', description: 'No ha cargado la lista de planes. Inténtalo otra vez.', variant: 'destructive' }); return; }
    const r: ResultadoGenerar = { hechos: 0, cerrados: 0, fallos: [] };
    for (const u of users) {
      if (u.active === false) continue;
      try { await client.post('/payroll/periods/generate', { project_id: project.id, user_id: u.user_id, year, month }); r.hechos += 1; }
      catch (err: any) {
        // Lo ya cerrado o pagado no se recalcula, y no es un fallo.
        if (err?.data?.code === 'PERIODO_CERRADO') r.cerrados += 1;
        else r.fallos.push(u.user_nombre || `Usuario ${u.user_id}`);
      }
    }
    toast(avisoDeGenerados(r));
  }
  // Se recarga también si falla: lo normal es que la pantalla estuviera sin refrescar.
  async function close(p: PayrollPeriod): Promise<void> {
    try { await client.post(`/payroll/periods/${p.id}/close`); }
    catch (err) { toast(avisoDeFallo('No se ha cerrado el periodo', err)); }
  }
  async function pay(p: PayrollPeriod): Promise<void> {
    try { await client.post(`/payroll/periods/${p.id}/pay`, { fecha_pago: hoyEnMadrid() }); }
    catch (err) { toast(avisoDeFallo('No se ha pagado la nómina', err)); }
  }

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
        {can('payroll.edit') && (<button onClick={() => unaVez(generateAll)} disabled={ocupado || loading} className="disabled:opacity-50 ml-auto px-3 py-1.5 rounded bg-primary text-white text-xs font-semibold"><span className="sm:hidden">Calcular</span><span className="max-sm:hidden">Generar o recalcular periodos</span></button>)}
      </div>
      {loading ? <div className="px-4 py-4 lg:px-6"><SkeletonTable rows={4} columns={8} /></div> : fallo ? <NoSeHaPodidoLeer que="los periodos" onReintentar={load} /> : periods.length === 0 ? (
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
                      {can('payroll.edit') && p.estado === 'abierto' && <button onClick={() => unaVez(() => close(p))} disabled={ocupado} className="disabled:opacity-50 h-7 px-2.5 rounded-[7px] text-xs font-medium text-primary hover:bg-muted mr-1">Cerrar</button>}
                      {can('payroll.edit') && p.estado === 'cerrado' && <button onClick={() => unaVez(() => pay(p))} disabled={ocupado} className="disabled:opacity-50 h-7 px-2.5 rounded-[7px] text-xs font-medium text-primary hover:bg-muted">Pagar</button>} </td>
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
                  {can('payroll.edit') && p.estado === 'abierto' && <button onClick={() => unaVez(() => close(p))} disabled={ocupado} className="disabled:opacity-50 h-7 px-2.5 rounded-[7px] text-xs font-medium text-primary hover:bg-muted">Cerrar</button>}
                  {can('payroll.edit') && p.estado === 'cerrado' && <button onClick={() => unaVez(() => pay(p))} disabled={ocupado} className="disabled:opacity-50 h-7 px-2.5 rounded-[7px] text-xs font-medium text-primary hover:bg-muted">Pagar</button>}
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
  const [pendingDelete, setPendingDelete] = useState<PayrollHour | null>(null);
  const [form, setForm] = useState<HoursForm>({ user_id: '', fecha: hoyEnMadrid(), horas: '', notas: '' });

  const turno = useTurno();
  const [fallo, setFallo] = useState(false);
  const load = useCallback(async () => {
    if (!project?.id) return;
    const vale = turno();
    setLoading(true);
    setFallo(false);
    try {
      const [h, p] = await Promise.all([
        client.get(`/payroll/hours?${consulta(ambito)}`),
        client.get(`/payroll/plans?${consulta(ambito)}`),
      ]);
      if (!vale()) return;
      if (h.success) setHours(Array.isArray(h.data) ? (h.data as PayrollHour[]) : []);
      if (p.success) setUsers(Array.isArray(p.data) ? (p.data as PayrollPlan[]).filter(x => x.modo_horas != null && x.modo_horas !== '') : []);
    } catch { if (vale()) setFallo(true);
    } finally { if (vale()) setLoading(false); }
  }, [project?.id, ambito.activeIssuerId]);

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
  function del(h: PayrollHour): void { setPendingDelete(h); }
  async function doDelete(): Promise<void> {
    if (!pendingDelete) return;
    const { id } = pendingDelete;
    setPendingDelete(null);
    try { await client.delete(`/payroll/hours/${id}`); }
    catch (err) { toast(avisoDeFallo('No se han borrado las horas', err)); }
    load();
  }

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

      {loading ? <div className="px-4 py-4 lg:px-6"><SkeletonTable rows={4} columns={5} /></div> : fallo ? <NoSeHaPodidoLeer que="las horas" onReintentar={load} /> : hours.length === 0 ? (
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
      <ConfirmDialog open={pendingDelete !== null} tone="destructive" title="¿Eliminar estas horas?" confirmLabel="Eliminar"
        message={pendingDelete ? `${Number(pendingDelete.horas).toFixed(2)} h de ${pendingDelete.user_nombre || 'este usuario'} del ${pendingDelete.fecha}. No se puede deshacer.` : ''}
        onConfirm={doDelete} onCancel={() => setPendingDelete(null)} />
    </div>
  );
}
