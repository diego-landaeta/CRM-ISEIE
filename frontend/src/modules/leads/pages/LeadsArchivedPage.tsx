import { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { MagnifyingGlass, Trash } from '@phosphor-icons/react';
import client from '@/shared/api/client';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from '@/shared/hooks/useToast';
import { useConfirm } from '@/shared/components/ui/useConfirm';
import PageHeader from '@/shared/components/ui/PageHeader';
import EmptyState from '@/shared/components/ui/EmptyState';
import FilaFiltros from '@/shared/components/ui/FilaFiltros';
import Persona from '@/shared/components/ui/Persona';
import { Pantalla } from '@/shared/components/ui/Seccion';
import SkeletonTable from '@/shared/components/ui/SkeletonTable';
import StatusBadge from '@/shared/components/ui/StatusBadge';
import { Fila, Tabla, Td, Th } from '@/shared/components/ui/Tabla';
import { Button } from '@/shared/components/ui/button';

interface ArchivedLead {
  id: number;
  nombre: string;
  email: string | null;
  telefono: string | null;
  status: string;
  deleted_at: string;
  responsable_nombre?: string | null;
}

function fmtDate(d: string | null | undefined): string {
  if (!d) return '—';
  try {
    return new Date(d).toLocaleString('es-ES', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  } catch { return String(d).slice(0, 16); }
}

export default function LeadsArchivedPage() {
  const navigate = useNavigate();
  const { activeProject, user } = useAuth();
  const isSuperadmin = user?.role === 'superadmin';
  const [leads, setLeads] = useState<ArchivedLead[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [restoring, setRestoring] = useState<number | null>(null);
  const confirm = useConfirm();

  const load = useCallback(async () => {
    if (!activeProject?.id) return;
    setLoading(true);
    try {
      const res = await client.get('/leads', {
        params: { projectId: activeProject.id, archived: true, limit: 200, includeConverted: true, search: search.trim() || undefined },
      } as any);
      const data = (res as any)?.data?.data ?? (res as any)?.data ?? [];
      setLeads(Array.isArray(data) ? data : []);
    } catch (err: any) {
      toast({ title: 'No se pudo cargar la papelera', description: err?.message || 'Error', variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  }, [activeProject?.id, search]);

  useEffect(() => { load(); }, [load]);

  async function handleRestore(lead: ArchivedLead) {
    if (!isSuperadmin) return;
    if (!(await confirm({ title: 'Restaurar lead', message: `¿Restaurar "${lead.nombre}"? Volverá al estado "${lead.status}" donde estaba antes de eliminarse.`, confirmLabel: 'Restaurar' }))) return;
    setRestoring(lead.id);
    try {
      await client.patch(`/leads/${lead.id}/restore`, {});
      toast({ title: 'Prospecto restaurado', description: lead.nombre });
      await load();
    } catch (err: any) {
      toast({ title: 'No se pudo restaurar', description: err?.message || 'Error', variant: 'destructive' });
    } finally {
      setRestoring(null);
    }
  }

  return (
    <Pantalla>
      <PageHeader
        title="Papelera de prospectos"
        subtitle={`Prospectos eliminados de ${activeProject?.nombre || '—'}. Solo superadmin puede restaurarlos.`}
        detalle={!loading && leads.length > 0 ? `${leads.length} ${leads.length === 1 ? 'eliminado' : 'eliminados'}` : null}
        alVolver={() => navigate('/leads')}
      />

      <FilaFiltros
        buscador={(
          <div className="relative w-full sm:max-w-sm">
            <MagnifyingGlass size={16} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Buscar en la papelera"
              placeholder="Buscar por nombre, email, teléfono o ID de ficha…"
              className="h-8 w-full rounded-md border border-border bg-card pl-8 pr-3 text-sm outline-none placeholder:text-muted-foreground focus:border-primary focus:ring-2 focus:ring-ring/40"
            />
          </div>
        )}
      >
        {leads.length > 0 && <span className="text-sm text-tenue">Se borran del todo a los 90 días.</span>}
      </FilaFiltros>

      {loading ? (
        <SkeletonTable rows={6} columns={5} className="rounded-none border-x-0 border-t-0" />
      ) : leads.length === 0 ? (
        <EmptyState
          icon={Trash}
          title="Papelera vacía"
          description="Los leads que elimines aparecerán aquí durante 90 días antes del borrado definitivo."
        />
      ) : (
        <Tabla>
          <thead>
            <tr>
              <Th className="max-lg:first:pl-4">Prospecto</Th>
              <Th className="max-md:hidden">Estado al borrar</Th>
              <Th className="max-md:hidden">Responsable</Th>
              <Th className="max-md:hidden">Eliminado</Th>
              <Th className="pr-4 text-right lg:pr-6">Acción</Th>
            </tr>
          </thead>
          <tbody>
            {leads.map((l) => (
              <Fila key={l.id}>
                {/* En el móvil, lo de las otras columnas va debajo del nombre. */}
                <Td className="w-full max-w-0 py-2 max-lg:first:pl-4 md:w-auto md:max-w-[280px]">
                  <Persona anchoClassName="max-w-52 2xl:max-w-80" nombre={l.nombre} debajo={l.email || l.telefono || '—'} />
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 whitespace-normal pl-[38px] text-xs text-tenue md:hidden">
                    <StatusBadge status={l.status} />
                    <span>{l.responsable_nombre || 'Sin asignar'}</span>
                    <span className="tabular-nums">{fmtDate(l.deleted_at)}</span>
                  </div>
                </Td>
                <Td className="max-md:hidden"><StatusBadge status={l.status} /></Td>
                <Td className="text-muted-foreground max-md:hidden">{l.responsable_nombre || 'Sin asignar'}</Td>
                <Td className="tabular-nums text-muted-foreground max-md:hidden">{fmtDate(l.deleted_at)}</Td>
                <Td className="pr-4 text-right lg:pr-6">
                  {isSuperadmin ? (
                    <Button variant="outline" size="sm" onClick={() => handleRestore(l)} disabled={restoring === l.id} aria-label={`Restaurar a ${l.nombre}`}>
                      {restoring === l.id ? 'Restaurando…' : 'Restaurar'}
                    </Button>
                  ) : (
                    <span className="text-xs text-tenue">Solo superadmin</span>
                  )}
                </Td>
              </Fila>
            ))}
          </tbody>
        </Tabla>
      )}
    </Pantalla>
  );
}
