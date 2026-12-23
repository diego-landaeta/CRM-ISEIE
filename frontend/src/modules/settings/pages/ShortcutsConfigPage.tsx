import { useEffect, useMemo, useState } from 'react';
import {
  Lightning, Check, FloppyDisk, ShieldWarning,
  UserPlus, Buildings, Package, FileText, PlugsConnected,
  EnvelopeSimple, Bell, NotePencil, ArrowsClockwise, ChartBar,
  type Icon,
} from '@phosphor-icons/react';
import PageHeader from '@/shared/components/ui/PageHeader';
import { Button } from '@/shared/components/ui/button';
import { Pantalla, Seccion } from '@/shared/components/ui/Seccion';
import client from '@/shared/api/client';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from '@/shared/hooks/useToast';
import type { ApiResponse } from '@/shared/types';

interface ShortcutCatalogItem {
  id: string;
  label: string;
  icon: string;
  route?: string;
  action?: string;
  // CRM-147: roles autorizados. Vacio = todos.
  roles?: string[];
}

interface ProjectWithShortcuts {
  id: number;
  nombre: string;
  shortcuts?: ShortcutCatalogItem[] | null;
}

// CRM-147: roles disponibles para el filtrado por proyecto.
const ROLES = [
  { id: 'superadmin', label: 'Sup', full: 'Superadmin' },
  { id: 'admin',      label: 'Adm', full: 'Admin'      },
  { id: 'gestor',     label: 'Ges', full: 'Gestor'     },
  { id: 'soporte',    label: 'Sop', full: 'Soporte'    },
] as const;

// Mapa de string-de-backend → componente Icon de phosphor.
// El backend devuelve nombres de icono como strings (e.g. 'Webhook'); los
// mapeamos al componente correspondiente de phosphor. Los nombres deben
// coincidir con los del catálogo en backend/src/modules/projects/shortcuts.controller.js
const ICON_MAP: Record<string, Icon> = {
  UserPlus,
  Building: Buildings,
  Package,
  FileText,
  Webhook: PlugsConnected,
  Envelope: EnvelopeSimple,
  Bell,
  NotePencil,
  ArrowsClockwise,
  ChartBar,
};

function iconFor(name: string): Icon {
  return ICON_MAP[name] || Lightning;
}

export default function ShortcutsConfigPage() {
  const { user, projects } = useAuth();
  const role = (user as { role?: string } | null)?.role;
  const isAdmin = role === 'superadmin' || role === 'admin';

  const [catalog, setCatalog] = useState<ShortcutCatalogItem[] | null>(null);
  // CRM-147: ahora la estructura es projectId -> (shortcutId -> roles[]).
  // Si un shortcutId esta presente en el inner map, esta activo. Sus `roles`
  // pueden estar vacias (= todos los roles) o contener una lista explicita.
  const [projectShortcuts, setProjectShortcuts] = useState<Map<number, Map<string, string[]>>>(new Map());
  const [dirty, setDirty] = useState<Set<number>>(new Set());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const projectList = (projects || []) as ProjectWithShortcuts[];

  useEffect(() => {
    if (!isAdmin) { setLoading(false); return; }
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const [catRes, projRes] = await Promise.all([
          client.get('/projects/shortcuts/catalog') as Promise<ApiResponse<ShortcutCatalogItem[]>>,
          client.get('/projects') as Promise<ApiResponse<ProjectWithShortcuts[]>>,
        ]);
        if (cancelled) return;
        if (catRes.success) setCatalog(Array.isArray(catRes.data) ? catRes.data : []);
        if (projRes.success && projRes.data) {
          const map = new Map<number, Map<string, string[]>>();
          for (const p of projRes.data) {
            const inner = new Map<string, string[]>();
            for (const s of p.shortcuts || []) {
              inner.set(s.id, Array.isArray(s.roles) ? s.roles : []);
            }
            map.set(p.id, inner);
          }
          setProjectShortcuts(map);
        }
      } catch (e: unknown) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Error de red');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [isAdmin]);

  function toggle(projectId: number, shortcutId: string): void {
    setProjectShortcuts(prev => {
      const next = new Map(prev);
      const inner = new Map(next.get(projectId) || []);
      if (inner.has(shortcutId)) inner.delete(shortcutId);
      else inner.set(shortcutId, []); // por defecto: todos los roles
      next.set(projectId, inner);
      return next;
    });
    setDirty(prev => new Set(prev).add(projectId));
  }

  // CRM-147: toggle de un rol especifico para un shortcut activo.
  // Si el shortcut no esta activo, lo activamos primero con solo ese rol.
  function toggleRole(projectId: number, shortcutId: string, role: string): void {
    setProjectShortcuts(prev => {
      const next = new Map(prev);
      const inner = new Map(next.get(projectId) || []);
      const current = inner.get(shortcutId);
      if (!current) {
        inner.set(shortcutId, [role]);
      } else if (current.includes(role)) {
        const filtered = current.filter(r => r !== role);
        inner.set(shortcutId, filtered);
      } else {
        inner.set(shortcutId, [...current, role]);
      }
      next.set(projectId, inner);
      return next;
    });
    setDirty(prev => new Set(prev).add(projectId));
  }

  async function save(projectId: number): Promise<void> {
    if (!catalog) return;
    setSaving(projectId);
    try {
      const inner = projectShortcuts.get(projectId) || new Map<string, string[]>();
      // Mantenemos el orden del catálogo y enviamos el item completo (label/icon/route + roles)
      const payload = catalog
        .filter(c => inner.has(c.id))
        .map(c => {
          const roles = inner.get(c.id) || [];
          return {
            id: c.id, label: c.label, icon: c.icon, route: c.route, action: c.action,
            ...(roles.length > 0 ? { roles } : {}),
          };
        });
      const res = await client.put(`/projects/${projectId}/shortcuts`, { shortcuts: payload });
      if ((res as ApiResponse<unknown>).success) {
        setDirty(prev => {
          const next = new Set(prev);
          next.delete(projectId);
          return next;
        });
        const proj = projectList.find(p => p.id === projectId);
        toast({ title: 'Atajos guardados', description: proj?.nombre || `Proyecto #${projectId}` });
      }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'No se pudo guardar';
      toast({ title: 'Error', description: msg, variant: 'destructive' });
    } finally { setSaving(null); }
  }

  const adminProjects = useMemo(
    () => projectList.filter(p => p.id != null),
    [projectList]
  );

  if (!isAdmin) {
    return (
      <Pantalla>
        <PageHeader title="Atajos rápidos" backTo="/configuracion" backLabel="Configuración" subtitle="Acciones rápidas configurables por proyecto" />
        <div className="flex items-start gap-3 border-b border-border bg-card px-4 py-6 lg:px-6">
          <ShieldWarning size={22} className="shrink-0 text-warning" />
          <div>
            <h2 className="text-sm font-semibold">Acceso restringido</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Solo Administradores y Superadmin pueden gestionar los atajos por proyecto.
            </p>
          </div>
        </div>
      </Pantalla>
    );
  }

  // Rediseño CRM#1441: de borde a borde, sin tarjetas; cada proyecto en su sección, dos por fila en el PC.
  return (
    <Pantalla>
      <PageHeader
        title="Atajos rápidos"
        subtitle="Selecciona qué acciones rápidas estarán disponibles en cada proyecto"
      />

      {error && (
        <div className="border-b border-border bg-destructive-soft px-4 py-2 text-[13px] text-destructive-soft-foreground lg:px-6">
          {error}
        </div>
      )}

      {loading && (
        <div className="grid border-b border-border lg:grid-cols-2 lg:[&>*:nth-child(odd)]:border-r [&>*]:border-border" aria-busy="true">
          {[1, 2].map(i => <div key={i} className="h-72 animate-pulse bg-muted/30" />)}
        </div>
      )}

      {!loading && catalog && (
        <div className="grid lg:grid-cols-2 lg:[&>section:nth-child(odd)]:border-r [&>section]:border-border">
          {adminProjects.map(p => {
            const inner = projectShortcuts.get(p.id) || new Map<string, string[]>();
            const isDirty = dirty.has(p.id);
            const isSaving = saving === p.id;
            return (
              <Seccion
                key={p.id}
                titulo={<span className="block truncate">{p.nombre}</span>}
                sinRelleno
                accion={(
                  <span className="tabular-nums text-muted-foreground">
                    {inner.size} / {catalog.length} activos
                  </span>
                )}
              >
                <ul className="divide-y divide-border/60 border-t border-border/60">
                  {catalog.map(item => {
                    const Icon = iconFor(item.icon);
                    const itemRoles = inner.get(item.id);
                    const isOn = itemRoles !== undefined;
                    const showAll = isOn && (!itemRoles || itemRoles.length === 0);
                    return (
                      <li key={item.id} className="px-4 py-2.5 transition-colors hover:bg-muted/40 lg:px-6">
                        <div className="flex items-center gap-3">
                          <input
                            type="checkbox"
                            aria-label={`${item.label} en ${p.nombre}`}
                            checked={isOn}
                            onChange={() => toggle(p.id, item.id)}
                            className="h-4 w-4 cursor-pointer accent-primary shrink-0"
                          />
                          <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px] ${
                            isOn ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground'
                          }`}>
                            <Icon size={14} weight="duotone" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-sm font-medium">{item.label}</div>
                            <div className="truncate text-[12px] text-tenue">
                              {item.route || item.action || ''}
                            </div>
                          </div>
                        </div>
                        {isOn && (
                          <div className="ml-7 mt-2 flex flex-wrap items-center gap-1.5 border-l border-border/60 pl-3">
                            <span className="mr-0.5 text-[12px] text-muted-foreground">Visible para:</span>
                            {ROLES.map(r => {
                              const checked = showAll || (itemRoles?.includes(r.id) ?? false);
                              return (
                                <button
                                  key={r.id}
                                  type="button"
                                  onClick={() => toggleRole(p.id, item.id, r.id)}
                                  title={`${r.full}${showAll ? ' (todos seleccionados — clic restringe solo a este)' : ''}`}
                                  className={`inline-flex h-[22px] items-center rounded-[6px] border px-1.5 text-[12px] font-medium transition-colors ${
                                    checked
                                      ? 'border-primary bg-info-soft text-primary'
                                      : 'border-border bg-card text-muted-foreground hover:text-foreground'
                                  }`}
                                >
                                  {r.label}
                                </button>
                              );
                            })}
                            {showAll && (
                              <span className="ml-1 text-[12px] text-success">todos</span>
                            )}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
                <div className="flex items-center justify-end gap-2 border-t border-border/60 px-4 py-2.5 lg:px-6">
                  {isDirty && !isSaving && (
                    <span className="text-[12.5px] text-warning">Cambios sin guardar</span>
                  )}
                  <Button
                    size="sm"
                    onClick={() => save(p.id)}
                    disabled={!isDirty || isSaving}
                  >
                    {isSaving ? <ArrowsClockwise size={12} className="animate-spin" /> : <FloppyDisk size={12} />}
                    {isSaving ? 'Guardando…' : 'Guardar'}
                  </Button>
                </div>
              </Seccion>
            );
          })}
        </div>
      )}

      {!loading && catalog && adminProjects.length === 0 && (
        <div className="border-b border-border px-4 py-8 text-center text-sm text-muted-foreground lg:px-6">
          <Lightning size={28} weight="duotone" className="mx-auto mb-2 text-tenue" />
          No hay proyectos disponibles para gestionar atajos.
        </div>
      )}

      <section className="flex items-start gap-3 border-b border-border px-4 py-3 lg:px-6">
        <Check size={16} weight="regular" className="mt-0.5 flex-shrink-0 text-success" />
        <div className="max-w-4xl space-y-1.5 text-[13px] text-muted-foreground">
          <p className="font-medium text-foreground">Cómo aparecen</p>
          <p>
            Aquí se eligen los atajos de cada proyecto. El rayo del pie del menú lateral (en el móvil,
            «Más» › «Atajos») todavía enseña cuatro fijos: buscar, nuevo prospecto, nueva venta y nueva
            matrícula; lo que se active aquí no lo cambia aún.
          </p>
          <p>
            <span className="font-medium text-foreground">Visibilidad por rol:</span>{' '}
            si todas las casillas de rol están en gris/marcadas, el atajo aparece para todos los
            roles. Marca solo los roles específicos para restringir su visibilidad.
          </p>
        </div>
      </section>
    </Pantalla>
  );
}
