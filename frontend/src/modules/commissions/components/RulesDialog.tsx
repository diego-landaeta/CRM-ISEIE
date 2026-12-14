import { useEffect, useRef, useState, type FormEvent } from 'react';
import { commissionsApi, type CommissionRule } from '../api/commissions.api';
import { reglaQueYaExiste, avisoAlGuardarRegla, pctEscrito } from '../lib/reglas';
import Portal from '@/shared/components/ui/portal';
import ConfirmDialog from '@/shared/components/ui/ConfirmDialog';
import Select from '@/shared/components/ui/Select';
import { toast } from '@/shared/hooks/useToast';
import { Gear, X, Plus, Trash } from '@phosphor-icons/react';
import client from '@/shared/api/client';
import type { User, Project } from '@/shared/types';

const inputClass = 'h-9 px-3 rounded-lg border border-border bg-card text-sm';

interface ProductOption {
  id: number;
  nombre: string;
}

interface NewRuleForm {
  project_id: string;
  user_id: string;
  product_id: string;
  pct: string;
  base_calc: 'cobrado' | 'vendido';
}

interface Props {
  onClose: () => void;
  onSaved?: () => void;
}

export default function RulesDialog({ onClose, onSaved }: Props) {
  const [rules, setRules] = useState<CommissionRule[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [products, setProducts] = useState<ProductOption[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  // No haber podido cargar no es «no hay reglas» (QA de la #1412): se dice, y se deja reintentar.
  const [fallo, setFallo] = useState(false);
  // Sin gestoras o sin campus no se puede añadir, pero las reglas que hay se ven igual.
  const [faltanListas, setFaltanListas] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [faltanProductos, setFaltanProductos] = useState(false);
  const [newRule, setNewRule] = useState<NewRuleForm>({ project_id: '', user_id: '', product_id: '', pct: '', base_calc: 'cobrado' });
  const [pendingDelete, setPendingDelete] = useState<number | null>(null);

  async function load(): Promise<void> {
    setLoading(true);
    setFallo(false);
    setFaltanListas(false);
    try {
      // Cada lista por su cuenta: si falla la de gestoras, las reglas no se tiran.
      const [r, u, pj] = await Promise.allSettled([
        commissionsApi.listRules(),
        // Sin `limit` el servidor da 20 y faltaban personas en el desplegable (25/11/2026).
        client.get('/users?active=true&limit=100'),
        client.get('/projects'),
      ]);
      if (r.status === 'fulfilled' && r.value.success) setRules(Array.isArray(r.value.data) ? r.value.data : []);
      else setFallo(true);
      if (u.status === 'fulfilled' && u.value.success) {
        const rawUsers = (u.value.data as { users?: User[] } | User[] | null);
        const list = Array.isArray(rawUsers) ? rawUsers : Array.isArray(rawUsers?.users) ? rawUsers.users : [];
        setUsers(list.filter((x) => ['gestor', 'lider_equipo', 'admin'].includes(x.role)));
      }
      if (pj.status === 'fulfilled' && pj.value.success) {
        const list = Array.isArray(pj.value.data) ? (pj.value.data as Project[]) : [];
        setProjects(list);
        // Auto-select unico proyecto si solo hay 1 (post-consolidacion)
        if (list.length === 1 && !newRule.project_id) {
          setNewRule((prev) => ({ ...prev, project_id: String(list[0].id) }));
        }
      }
      setFaltanListas(u.status === 'rejected' || pj.status === 'rejected');
    } finally { setLoading(false); }
  }
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  useEffect(() => {
    setFaltanProductos(false);
    if (!newRule.project_id) { setProducts([]); return; }
    (async () => {
      try {
        // La lista de un proyecto es /products?projectId=… (como en MultiCRM, 116757f4).
        const r = await client.get('/products', { params: { projectId: newRule.project_id } });
        if (r.success) setProducts((r.data as ProductOption[]) || []);
      } catch { setProducts([]); setFaltanProductos(true); }
    })();
  }, [newRule.project_id]);

  async function handleAdd(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    if (!newRule.project_id || !newRule.user_id || newRule.pct === '') return;
    // Si ya había una igual, el servidor le cambia el porcentaje: se dice (QA de la #1412).
    const previa = reglaQueYaExiste(rules, newRule);
    // Con la red lenta, pulsar otra vez no manda la regla otra vez (QA de la #1412).
    if (guardando) return;
    setGuardando(true);
    try {
      await commissionsApi.createRule({
        project_id: Number(newRule.project_id),
        user_id: Number(newRule.user_id),
        product_id: newRule.product_id ? Number(newRule.product_id) : null,
        pct: Number(newRule.pct),
        base_calc: newRule.base_calc || 'cobrado',
      });
      toast(avisoAlGuardarRegla(previa, newRule.pct));
      setNewRule({ project_id: '', user_id: '', product_id: '', pct: '', base_calc: 'cobrado' });
      await load();
      onSaved?.();
    } catch (err: any) { toast({ title: 'Error', description: err?.data?.error, variant: 'destructive' }); }
    finally { setGuardando(false); }
  }

  function handleDelete(id: number): void { setPendingDelete(id); }
  async function doDelete(): Promise<void> {
    if (pendingDelete === null) return;
    try {
      await commissionsApi.deleteRule(pendingDelete);
      await load();
    } catch (err: any) { toast({ title: 'Error', description: err?.data?.error, variant: 'destructive' }); }
    finally { setPendingDelete(null); }
  }

  // El % de una fila se guarda al salir del campo o con Enter. Al recargar, la
  // lista se vuelve a pintar y el campo pierde el foco: quien guardó con Enter lo
  // recupera en el mismo campo, no al principio de la página.
  const pctEnviado = useRef<Record<number, number>>({});
  const focoTrasGuardar = useRef<number | null>(null);
  useEffect(() => {
    if (loading || focoTrasGuardar.current === null) return;
    document.getElementById(`regla-pct-${focoTrasGuardar.current}`)?.focus();
    focoTrasGuardar.current = null;
  }, [loading]);

  async function handleEditPct(rule: CommissionRule, newPct: string): Promise<void> {
    // Uno que no vale (vacío, 150, -3) no viaja al servidor: el campo vuelve al
    // que había. `pctEnviado` evita el segundo PATCH del blur que sigue a un Enter.
    const campo = document.getElementById(`regla-pct-${rule.id}`) as HTMLInputElement | null;
    const pct = pctEscrito(newPct);
    if (pct === null) {
      if (campo) campo.value = String(Number(rule.pct));
      toast({ title: 'Porcentaje no válido', description: 'Escribe un número entre 0 y 100. Se ha dejado el que había.', variant: 'destructive' });
      return;
    }
    if (pct === Number(rule.pct) || pctEnviado.current[rule.id] === pct) return;
    pctEnviado.current[rule.id] = pct;
    if (campo && document.activeElement === campo) focoTrasGuardar.current = rule.id;
    try {
      await commissionsApi.updateRule(rule.id, { pct: Number(newPct) });
      await load();
    } catch (err: any) { toast({ title: 'Error', description: err?.data?.error, variant: 'destructive' }); }
    finally { delete pctEnviado.current[rule.id]; }
  }

  return (
    <Portal>
      <div className="fixed inset-0 !m-0 z-[70] flex items-center justify-center sm:p-4">
        <div className="fixed inset-0 !m-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
        <div className="relative bg-card sm:rounded-lg border border-border w-full max-w-3xl flex flex-col h-full sm:h-auto sm:max-h-[90vh]">
          <div className="flex items-center justify-between px-6 py-4 border-b border-border">
            <div>
              <h2 className="text-lg font-semibold">Reglas de comision</h2>
              <p className="text-xs text-muted-foreground">% que cobra cada gestor por cada producto/formacion</p>
            </div>
            <button onClick={onClose} aria-label="Cerrar" className="p-1.5 rounded hover:bg-muted"><X size={18} /></button>
          </div>

          <div className="overflow-y-auto p-6 space-y-5">
            {(faltanListas || faltanProductos) && (
              <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-foreground">
                {faltanListas
                  ? 'No se han podido cargar las gestoras ni los campus: hasta que carguen no se puede añadir una regla.'
                  : 'No se han podido cargar los productos de este campus: ahora mismo solo se puede elegir «Todas las ventas».'}
                {faltanListas && <button type="button" onClick={() => load()} className="ml-1 inline-flex h-7 items-center rounded px-1.5 align-middle underline underline-offset-2 font-semibold hover:no-underline hover:bg-destructive/10">Reintentar</button>}
              </p>
            )}
            <form onSubmit={handleAdd} className="p-4 bg-muted/30 rounded-md border border-border space-y-2">
              <p className="text-[11px] font-medium text-muted-foreground">Nueva regla</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                <Select<string>
                  value={newRule.project_id}
                  onChange={(v) => setNewRule({ ...newRule, project_id: v, product_id: '' })}
                  options={[
                    { value: '', label: 'Proyecto' },
                    ...projects.map(p => ({ value: String(p.id), label: p.nombre })),
                  ]}
                  ariaLabel="Proyecto"
                />
                <Select<string>
                  value={newRule.user_id}
                  onChange={(v) => setNewRule({ ...newRule, user_id: v })}
                  options={[
                    { value: '', label: 'Gestor' },
                    ...users.map(u => ({ value: String(u.id), label: u.nombre })),
                  ]}
                  ariaLabel="Gestor"
                />
                <Select<string>
                  value={newRule.product_id}
                  onChange={(v) => setNewRule({ ...newRule, product_id: v })}
                  options={[
                    { value: '', label: 'Todas las ventas (genérica)' },
                    ...products.map(p => ({ value: String(p.id), label: p.nombre })),
                  ]}
                  ariaLabel="Producto"
                  disabled={!newRule.project_id}
                />
                <div className="flex gap-1">
                  <input type="number" min="0" max="100" step="0.01" placeholder="%" aria-label="Porcentaje de la regla nueva" value={newRule.pct} onChange={e => setNewRule({ ...newRule, pct: e.target.value })} className={inputClass + ' flex-1'} required />
                  <button type="submit" aria-label="Añadir regla" disabled={guardando} aria-busy={guardando} className="disabled:opacity-60 disabled:cursor-wait px-3 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 flex items-center gap-1 focus:outline-none focus:ring-2 focus:ring-primary/40">
                    <Plus size={12} weight="bold" />
                  </button>
                </div>
                <Select<'cobrado' | 'vendido'>
                  value={newRule.base_calc}
                  onChange={(v) => setNewRule({ ...newRule, base_calc: v })}
                  options={[
                    { value: 'cobrado', label: 'Calcular sobre lo cobrado (cuando cliente paga)' },
                    { value: 'vendido', label: 'Calcular sobre lo vendido (al firmar venta)' },
                  ]}
                  ariaLabel="Base de cálculo"
                  className="sm:col-span-2 lg:col-span-4"
                />
              </div>
              <p className="text-[10px] text-muted-foreground">Si producto vacio = aplica a TODAS las ventas del gestor en ese proyecto. Producto especifico = override.</p>
            </form>

            {loading ? (
              <p className="text-sm text-muted-foreground">Cargando…</p>
            ) : fallo ? (
              <div className="text-center py-8 border-2 border-dashed border-border rounded-md">
                <p className="text-sm font-semibold">No se han podido cargar las reglas</p>
                <p className="text-xs text-muted-foreground">No es que no haya: el servidor no ha respondido.</p>
                <button type="button" onClick={() => load()} className="mt-3 inline-flex items-center h-9 px-4 rounded-md border border-border bg-card text-sm font-semibold hover:bg-muted">Reintentar</button>
              </div>
            ) : rules.length === 0 ? (
              <div className="text-center py-8 border-2 border-dashed border-border rounded-md">
                <Gear size={32} className="text-muted-foreground/30 mx-auto mb-2" weight="regular" />
                <p className="text-sm font-semibold">Sin reglas configuradas</p>
                <p className="text-xs text-muted-foreground">Crea una regla para empezar a generar comisiones automaticamente</p>
              </div>
            ) : (
              <div className="space-y-1">
                {rules.map(r => (
                  <div key={r.id} className="flex items-center gap-3 p-3 bg-muted/20 hover:bg-muted/40 rounded-lg group">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="min-w-0 font-semibold text-sm [overflow-wrap:anywhere]">{r.user_nombre}</span>
                        <span className="text-muted-foreground">→</span>
                        <span className="min-w-0 text-sm [overflow-wrap:anywhere]">{r.product_nombre || 'Todas las ventas'}</span>
                        <span className="min-w-0 text-[10px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground [overflow-wrap:anywhere]">{r.project_nombre}</span>
                      </div>
                    </div>
                    <input
                      type="number" min="0" max="100" step="0.01"
                      defaultValue={r.pct}
                      aria-label={`Porcentaje de ${r.user_nombre} en ${r.product_nombre || 'todas las ventas'}`}
                      onBlur={e => { if (Number(e.target.value) !== Number(r.pct)) handleEditPct(r, e.target.value); }}
                      className="w-20 h-9 px-2 rounded-lg border border-border bg-card text-sm text-right font-bold"
                      id={`regla-pct-${r.id}`}
                      onKeyDown={e => { if (e.key === 'Enter') handleEditPct(r, e.currentTarget.value); }}
                    />
                    <span className="text-sm font-bold">%</span>
                    <button type="button" onClick={() => handleDelete(r.id)} aria-label={`Eliminar la regla de ${r.user_nombre} en ${r.product_nombre || 'todas las ventas'}`} title="Eliminar regla" className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded hover:bg-destructive-soft text-destructive sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100">
                      <Trash size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
      <ConfirmDialog open={pendingDelete !== null} title="¿Eliminar regla?" message="Esta regla de comisión será eliminada permanentemente." onConfirm={doDelete} onCancel={() => setPendingDelete(null)} />
    </Portal>
  );
}
