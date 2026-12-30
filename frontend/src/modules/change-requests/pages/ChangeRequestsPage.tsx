import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, GitMerge, MagnifyingGlass } from '@phosphor-icons/react';
import { useAuth } from '@/contexts/AuthContext';
import { rfcApi, RfcSummary, ESTADO_LABELS, ESTADO_COLORS } from '../api/changeRequests.api';
import { toast } from '@/shared/hooks/useToast';
import NoHaCargado from '@/modules/consultas/components/NoHaCargado';
import PageHeader from '@/shared/components/ui/PageHeader';
// El recorrido guiado de la pantalla (#619, tanda K).
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import { Pantalla } from '@/shared/components/ui/Seccion';
import { Button } from '@/shared/components/ui/button';

// Lista de solicitudes de cambio (RFCs). Cualquier user ve las suyas;
// admin/PM/superadmin ven todas.
export default function ChangeRequestsPage() {
  const navigate = useNavigate();
  const { activeProject, user, projects } = useAuth() as { activeProject: { id?: number } | null; user: { role: string } | null; projects: Array<{ id: number; nombre: string }> };
  const [items, setItems] = useState<RfcSummary[]>([]);
  const [loading, setLoading] = useState(true);
  // Por qué no ha cargado la lista: sin esto salía «Sin solicitudes todavía».
  const [fallo, setFallo] = useState<string | null>(null);
  const [estadoFilter, setEstadoFilter] = useState<string>('');
  const [search, setSearch] = useState('');
  const [creating, setCreating] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  // Selector de proyecto al crear. null = "General" (cross-proyecto / plataforma).
  // Default: el proyecto activo del header (lo más intuitivo); si no hay, "General".
  const [newProjectId, setNewProjectId] = useState<number | null>(activeProject?.id ?? null);

  // Cuando cambia el activeProject del header, actualizar el default del selector.
  useEffect(() => {
    if (activeProject?.id) setNewProjectId(activeProject.id);
  }, [activeProject?.id]);

  const fullVisibility = ['superadmin', 'admin', 'project_manager', 'soporte'].includes(user?.role || '');

  function load() {
    setLoading(true);
    setFallo(null);
    // NO filtro por activeProject: la lista de solicitudes muestra TODAS las
    // accesibles al user (suyas si es gestor; todas si es PM/admin/superadmin).
    // Las RFC "General" siempre aparecen para los con visibilidad total.
    rfcApi.list({
      estado: estadoFilter || undefined,
    })
      .then((r: any) => {
        if (!r?.success) throw new Error(r?.error || 'El servidor no ha respondido.');
        setItems(r.data || []);
      })
      .catch((e: Error) => { setItems([]); setFallo(e?.message || 'El servidor no ha respondido.'); })
      .finally(() => setLoading(false));
  }

  useEffect(() => { load(); }, [estadoFilter]); // eslint-disable-line react-hooks/exhaustive-deps

  async function handleCreate() {
    if (newTitle.trim().length < 3) {
      toast({ title: 'Escribe un título', description: 'Mínimo 3 caracteres. Ej: "Cambiar el logo del formulario de contacto".', variant: 'destructive' });
      return;
    }
    setCreating(true);
    try {
      const res = await rfcApi.create({ projectId: newProjectId ?? undefined, titulo: newTitle.trim() } as any);
      toast({ title: 'Solicitud creada', description: `Código: ${res.data?.codigo_rfc || ''}` });
      setNewTitle('');
      navigate(`/solicitudes-cambio/${res.data.id}`);
    } catch (err: any) {
      toast({ title: 'Error al crear', description: err?.data?.error || err?.message || 'fallo desconocido', variant: 'destructive' });
    } finally { setCreating(false); }
  }

  const filtered = search.trim()
    ? items.filter((it) => (it.titulo + ' ' + it.codigo_rfc + ' ' + (it.solicitante_nombre || '')).toLowerCase().includes(search.toLowerCase()))
    : items;

  return (
    <Pantalla className="max-sm:[&_[data-recorrido]]:scroll-mt-64">
      <PageHeader
        title="Solicitudes de cambio"
        subtitle={fullVisibility
              ? 'Todas las solicitudes de cambio (RFC) del proyecto. Tú eres PM/Admin y puedes completar la parte técnica y aprobar.'
              : 'Tus solicitudes de cambio. Crea una nueva o consulta el estado de las existentes.'}
        actions={<VerRecorrido id="solicitudes-cambio" listo={!loading} />}
      />

      {/* Crear nueva */}
      <div className="space-y-3 border-b border-border py-4 px-4 lg:px-6" data-recorrido="solicitudes-nueva">
        <label className="text-xs font-medium text-muted-foreground block">
          Nueva solicitud de cambio
        </label>
        <div className="flex gap-2 items-stretch flex-wrap sm:flex-nowrap">
          {/* Selector de proyecto: muestra siempre, default al proyecto activo.
             "General" cuando el cambio no aplica a un proyecto concreto. */}
          {(projects && projects.length > 0) && (
            <select
              value={newProjectId == null ? 'general' : String(newProjectId)}
              onChange={(e) => setNewProjectId(e.target.value === 'general' ? null : parseInt(e.target.value))}
              title="¿A qué proyecto va dirigida esta solicitud?"
              className="h-8 rounded-[7px] bg-card px-2.5 text-sm border border-border min-w-[140px] max-sm:flex-1"
            >
              <option value="general">General</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>{p.nombre}</option>
              ))}
            </select>
          )}
          <input
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && newTitle.trim().length >= 3) handleCreate(); }}
            placeholder="Título del cambio (ej. 'Cambiar logo en formulario de contacto')"
            className="h-8 rounded-[7px] bg-card px-2.5 text-sm max-sm:order-first max-sm:basis-full sm:flex-1 border border-border"
            maxLength={300}
          />
          <Button
            onClick={handleCreate}
            disabled={creating}
          >
            <Plus size={14} weight="bold" /> {creating ? 'Creando…' : 'Crear'}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          {newProjectId == null
            ? 'Solicitud "General": el cambio aplica a la plataforma o a varios proyectos.'
            : `Esta solicitud quedará vinculada al proyecto seleccionado arriba.`}
        </p>
      </div>

      {/* Filtros */}
      <div className="fila-desliza flex items-center gap-2 flex-wrap border-b border-border/60 px-4 py-2.5 lg:px-6">
        <div className="relative flex-1 min-w-[200px]" data-recorrido="solicitudes-buscar">
          <MagnifyingGlass size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por código, título o solicitante…"
            className="h-8 rounded-[7px] bg-card px-2.5 text-sm w-full pl-8 pr-3 border border-border"
          />
        </div>
        <select
          value={estadoFilter}
          onChange={(e) => setEstadoFilter(e.target.value)}
          aria-label="Estado"
          data-recorrido="solicitudes-estado"
          className="h-8 rounded-[7px] bg-card px-2.5 text-sm border border-border"
        >
          <option value="">Todos los estados</option>
          {Object.entries(ESTADO_LABELS).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </select>
      </div>

      {/* Lista */}
      {loading ? (
        <div className="space-y-2">
          {[1, 2, 3].map((i) => <div key={i} className="h-20 bg-muted/40 rounded animate-pulse" />)}
        </div>
      ) : fallo ? (
        <NoHaCargado titulo="No se han podido cargar las solicitudes" motivo={fallo} onReintentar={load} />
      ) : filtered.length === 0 ? (
        <div className="p-12 text-center">
          <GitMerge size={36} weight="duotone" className="mx-auto text-muted-foreground mb-3" />
          <p className="text-sm text-muted-foreground">
            {search ? 'Sin resultados para tu búsqueda.' : 'Sin solicitudes todavía. Crea la primera arriba.'}
          </p>
        </div>
      ) : (
        <ul className="space-y-2" data-recorrido="solicitudes-lista">
          {filtered.map((it) => (
            <li key={it.id}
              onClick={() => navigate(`/solicitudes-cambio/${it.id}`)}
              className="hover:bg-muted/40 cursor-pointer transition-colors border-b border-border py-4 px-4 lg:px-6">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 mb-1">
                    <span className="text-xs font-mono font-semibold text-muted-foreground">{it.codigo_rfc}</span>
                    <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-px text-xs font-medium ${ESTADO_COLORS[it.estado] || 'bg-muted'}`}>
                      {ESTADO_LABELS[it.estado] || it.estado}
                    </span>
                    {it.n_attachments > 0 && (
                      <span className="text-xs text-muted-foreground">{it.n_attachments} adj.</span>
                    )}
                  </div>
                  <h3 className="text-sm font-semibold truncate">{it.titulo}</h3>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Solicitado por <strong>{it.solicitante_nombre || '—'}</strong>
                    {it.proyecto_nombre && <> · {it.proyecto_nombre}</>}
                    {' · '}
                    {new Date(it.created_at).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' })}
                  </p>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Pantalla>
  );
}
