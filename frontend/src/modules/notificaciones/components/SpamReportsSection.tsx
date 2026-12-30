import { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import client from '@/shared/api/client';
import { toast } from '@/shared/hooks/useToast';
import { useAuth } from '@/contexts/AuthContext';
import usePermission from '@/shared/hooks/usePermission';
import { Badge } from '@/shared/components/ui/badge';
import { Button } from '@/shared/components/ui/button';
import Persona from '@/shared/components/ui/Persona';
import { Seccion } from '@/shared/components/ui/Seccion';

interface SpamReport {
  id: number;
  lead_id: number;
  motivo: string | null;
  status: string;
  created_at: string;
  lead_nombre: string;
  lead_email: string;
  lead_telefono: string | null;
  proyecto_nombre: string;
  proyecto_slug: string;
  reportado_por_nombre: string;
  reportado_por_email: string;
}

// Lista de reportes de spam pendientes. Solo visible al superadmin.
// Cada reporte se puede confirmar (soft-delete el lead) o descartar.
export default function SpamReportsSection() {
  // Lo que dice el servidor (#423): sale si salía antes Y tiene el permiso.
  const { can } = usePermission();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [reports, setReports] = useState<SpamReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [resolvingId, setResolvingId] = useState<number | null>(null);

  const fetchReports = useCallback(async () => {
    setLoading(true);
    try {
      const res = await client.get<SpamReport[]>('/leads/spam-reports');
      if (res.success) setReports(res.data || []);
    } catch (err: unknown) {
      // 403 si no es superadmin; lo absorbemos
      const e = err as { status?: number; message?: string };
      if (e?.status !== 403) toast({ title: 'Error', description: e?.message, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user?.role === 'superadmin' && can('leads.spam')) fetchReports();
  }, [user?.role, fetchReports]);

  if (user?.role !== 'superadmin' || !can('leads.spam')) return null;

  async function resolve(reportId: number, action: 'confirm' | 'dismiss') {
    setResolvingId(reportId);
    try {
      const res = await client.patch(`/leads/spam-reports/${reportId}`, { action });
      if (res.success) {
        toast({
          title: action === 'confirm' ? 'Confirmado como spam' : 'Reporte descartado',
          description: action === 'confirm' ? 'El lead ha sido eliminado.' : 'El lead sigue activo.',
        });
        setReports((prev) => prev.filter((r) => r.id !== reportId));
      }
    } catch (err: unknown) {
      const e = err as { data?: { error?: string }; message?: string };
      toast({ title: 'Error', description: e?.data?.error || e?.message, variant: 'destructive' });
    } finally {
      setResolvingId(null);
    }
  }

  if (loading) {
    return <div className="border-b border-border px-4 py-4 text-sm text-muted-foreground lg:px-6">Cargando reportes…</div>;
  }

  return (
    // Rediseño #1441: una sección de borde a borde; cada reporte, una fila.
    <Seccion
      data-recorrido="notificaciones-spam"
      titulo={(
        <span className="flex items-center gap-2">
          Reportes de spam pendientes
          {reports.length > 0 && <Badge variant="aviso">{reports.length}</Badge>}
        </span>
      )}
      detalle={reports.length === 0
        ? 'No hay reportes pendientes de revisar. Cuando una gestora reporte un lead como spam aparecerá aquí.'
        : `${reports.length} reporte${reports.length !== 1 ? 's' : ''} esperando tu decisión`}
      sinRelleno
      className="pb-2"
    >
      {reports.length > 0 && (
        <ul className="mt-1.5 divide-y divide-border/60 border-t border-border/60">
          {reports.map((r) => (
            <li key={r.id} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-4 py-3 transition-colors hover:bg-muted/40 lg:px-6">
              <div className="min-w-0 flex-[1_1_16rem]">
                <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                  <Persona nombre={r.lead_nombre} debajo={`${r.lead_email || '(sin email)'}${r.lead_telefono ? ` · ${r.lead_telefono}` : ''}`}>
                    <button type="button" onClick={() => navigate(`/leads/${r.lead_id}`)}
                      className="max-w-full truncate rounded text-left text-sm hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      {r.lead_nombre}
                    </button>
                  </Persona>
                  {/* La píldora no parte línea: sin tope, un campus de nombre largo ensanchaba la página en el móvil. */}
                  <Badge variant="secondary" className="max-w-full" title={r.proyecto_nombre}>
                    <span className="truncate">{r.proyecto_nombre}</span>
                  </Badge>
                </div>
                {r.motivo && <p className="mt-1.5 text-sm [overflow-wrap:anywhere] sm:pl-[42px]">«{r.motivo}»</p>}
                <p className="mt-1 text-xs text-tenue sm:pl-[42px]">
                  Reportado por <span className="font-medium text-foreground">{r.reportado_por_nombre}</span> el {new Date(r.created_at).toLocaleString('es-ES', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
                </p>
              </div>
              <div className="flex flex-shrink-0 items-center gap-1.5">
                <Button
                  variant="ghost" size="sm"
                  onClick={() => resolve(r.id, 'dismiss')}
                  disabled={resolvingId === r.id}
                  title="Descartar — el lead sigue activo"
                >
                  Descartar
                </Button>
                <Button
                  variant="outline" size="sm" className="text-destructive"
                  onClick={() => resolve(r.id, 'confirm')}
                  disabled={resolvingId === r.id}
                  title="Confirmar — elimina el lead como spam"
                >
                  Confirmar
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Seccion>
  );
}
