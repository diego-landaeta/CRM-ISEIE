import { useCallback, useEffect, useState } from 'react';
import { Plus, Robot, PencilSimple, Trash, ArrowClockwise, PlugsConnected, Info } from '@phosphor-icons/react';
import EmptyState from '@/shared/components/ui/EmptyState';
import { toast } from '@/shared/hooks/useToast';
import { useProjectContext } from '@/contexts/ProjectContext';
import { useAuth } from '@/contexts/AuthContext';
import { ponerAmbito, TODOS_LOS_PROYECTOS } from '@/shared/lib/ambitoInforme';
import { lista } from '@/shared/lib/lista';
import { conectoresApi, type Campus, type Conector } from '@/modules/connectors/api/connectors.api';
import ParaQuien from '@/modules/connectors/components/ParaQuien';
import DialogoConexionClaude from './DialogoConexionClaude';
import UrlParaClaude from './UrlParaClaude';
import EstadoCodigoUrl from './EstadoCodigoUrl';

/**
 * Las conexiones de Claude, en Conexión → MCP.
 *
 * Diego, 29/09: «que funcione por empresa y todos los proyectos, y puedas ver
 * quién gestiona o quién creó un MCP y en dónde; Antonio solo puede consultar y
 * ver los de su empresa, en cambio Manuel Casas puede ver TODO en todos lados».
 *
 * Sigue lo que esté puesto arriba: «Todos los proyectos» enseña todo lo que la
 * persona puede ver, una empresa lo de esa empresa y un campus lo de ese campus.
 * Qué ve cada uno lo decide el servidor (`connectors.controller.js`): el super
 * admin, todo; un admin, lo de sus campus y sus empresas, nunca lo de todo el
 * sistema.
 */

function fecha(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
}

/**
 * `onCambio`: para que el resto del panel se entere de una URL nueva o desbloqueada.
 *
 * `todasSusUrls` (#260): todas las URLs vivas de la persona, estén o no en el
 * ámbito que se mira arriba. Las que esta lista no enseña (ni la de «URLs sin
 * conexión», `urlsSueltas`) se avisan aquí: la pantalla no puede esconder una
 * URL y a la vez dar a entender que no hay ninguna. `undefined` = el código está
 * apagado: no hace falta avisar.
 */
export default function ConexionesClaude({ onCambio, todasSusUrls, urlsSueltas = [] }: {
  onCambio?: () => void;
  todasSusUrls?: { id: number; nombre: string; ambito: string | null }[];
  urlsSueltas?: number[];
} = {}) {
  const { activeProject, activeIssuerId, activeIssuer, isAllProjects } = useProjectContext() as {
    activeProject: { id: number; nombre?: string } | null;
    activeIssuerId: number | null;
    activeIssuer: { nombre?: string } | null;
    isAllProjects: boolean;
  };
  const { user, projects } = useAuth() as {
    user: { role?: string } | null;
    projects: Campus[];
  };
  const esSuperadmin = user?.role === 'superadmin';
  const projectId = !activeIssuerId && !isAllProjects && activeProject?.id && activeProject.id !== TODOS_LOS_PROYECTOS
    ? activeProject.id : null;
  const ambito = activeIssuerId
    ? (activeIssuer?.nombre || 'Esta empresa')
    : projectId ? (activeProject?.nombre || 'Este campus') : (esSuperadmin ? 'Todo el sistema' : 'Todas tus empresas');

  const [conexiones, setConexiones] = useState<Conector[]>([]);
  const [cargando, setCargando] = useState(true);
  // `undefined` = cerrado; `null` = alta; una conexión = cambio.
  const [editando, setEditando] = useState<Conector | null | undefined>(undefined);
  const [urlClaude, setUrlClaude] = useState<{ token: string; nombre: string } | null>(null);

  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      const params = ponerAmbito(new URLSearchParams(), { activeIssuerId, activeProject: projectId ? { id: projectId } : null });
      const r = await conectoresApi.listar(params, 'mcp');
      setConexiones(r.success ? lista<Conector>(r.data) : []);
    } catch (e) {
      toast({ title: 'No se pudieron cargar las conexiones', description: (e as Error).message, variant: 'destructive' });
    } finally { setCargando(false); }
  }, [activeIssuerId, projectId]);

  useEffect(() => { cargar(); }, [cargar]);

  // Tras sacar o desbloquear una URL se recarga también el panel.
  const recargarTodo = () => { cargar(); onCambio?.(); };

  async function urlNueva(c: Conector) {
    if (c.mcp_mio && !window.confirm('Se va a crear una URL nueva y la que tienes ahora en Claude dejará de funcionar. ¿Seguir?')) return;
    try {
      const r = await conectoresApi.mcpUrl(c.id);
      if (!r.success) throw new Error((r as { error?: string }).error || 'no se pudo');
      setUrlClaude({ token: r.data.token, nombre: c.label });
      recargarTodo();
    } catch (e) {
      toast({ title: 'No se pudo sacar la URL', description: (e as Error).message, variant: 'destructive' });
    }
  }

  async function borrar(c: Conector) {
    const gente = c.personas_con_url || 0;
    if (!window.confirm(`Se va a borrar la conexión «${c.label}».\n\n${gente
      ? `${gente === 1 ? 'La persona que tiene' : `Las ${gente} personas que tienen`} URL dejará${gente === 1 ? '' : 'n'} de poder consultar el CRM desde Claude al momento.`
      : 'Nadie tiene URL todavía.'} ¿Seguir?`)) return;
    try {
      const r = await conectoresApi.borrar(c.id);
      if (!r.success) throw new Error((r as { error?: string }).error || 'no se pudo');
      toast({ title: 'Conexión borrada' });
      recargarTodo();
    } catch (e) {
      toast({ title: 'No se pudo borrar', description: (e as Error).message, variant: 'destructive' });
    }
  }

  // Sus URLs vivas que ni esta lista ni «URLs sin conexión» enseñan. No se calcula
  // mientras carga: con la lista a medias saldría el aviso de URLs que sí están.
  const visibles = new Set<number>([...urlsSueltas, ...conexiones.map((c) => c.mcp_mio?.id).filter((id): id is number => !!id)]);
  const enOtroAmbito = cargando ? [] : (todasSusUrls || []).filter((u) => !visibles.has(u.id));

  // Rediseño CRM#1441: un bloque de borde a borde, con la tabla al borde.
  return (
    <div className="border-b border-border bg-card">
      <div className="flex flex-wrap items-center gap-2 px-4 pb-2.5 pt-4 lg:px-6">
        <PlugsConnected size={16} weight="bold" className="text-primary" />
        <div className="min-w-[200px] flex-1">
          <h2 className="text-sm font-semibold">Conexiones de Claude</h2>
          <p className="mt-0.5 text-[12.5px] text-muted-foreground">
            {ambito} · para quién es cada una, quién la creó y quién tiene su URL
          </p>
        </div>
        <button type="button" onClick={cargar} disabled={cargando} aria-label="Actualizar"
          className="inline-flex h-8 w-8 items-center justify-center rounded-[7px] text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50">
          <ArrowClockwise size={14} className={cargando ? 'animate-spin' : ''} />
        </button>
        <button type="button" onClick={() => setEditando(null)}
          className="inline-flex items-center gap-1.5 bg-primary text-primary-foreground hover:opacity-90 justify-center h-8 px-3 rounded-[7px] text-[13px] font-medium">
          <Plus size={14} weight="bold" /> Nueva conexión con Claude
        </button>
      </div>

      {enOtroAmbito.length > 0 && (
        <p className="flex items-start gap-1.5 border-y border-border/60 bg-info-soft px-4 py-2 text-[13px] text-info-soft-foreground lg:px-6" role="status">
          <Info size={14} weight="bold" className="mt-0.5 shrink-0 text-primary" />
          <span>
            Tienes {enOtroAmbito.length} {enOtroAmbito.length === 1 ? 'URL' : 'URLs'} en {enOtroAmbito.length === 1 ? 'una conexión' : 'conexiones'} de otro ámbito
            ({enOtroAmbito.map((u) => (u.ambito ? `${u.nombre} · ${u.ambito}` : u.nombre)).join('; ')}):
            cambia el ámbito de arriba para {enOtroAmbito.length === 1 ? 'verla' : 'verlas'} y sacar su código allí.
          </span>
        </p>
      )}

      {cargando && !conexiones.length ? (
        <p className="p-6 text-center text-sm text-muted-foreground">Cargando…</p>
      ) : !conexiones.length ? (
        <EmptyState icon={Robot} title="Todavía no hay conexiones aquí"
          description="Una conexión da a cada persona una URL para Claude acotada a un campus, a una empresa entera o, si eres super admin, a todo el sistema." />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[13.5px]">
            <thead>
              <tr className="text-[12px] text-muted-foreground">
                <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6 text-left">Conexión</th>
                <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6 text-left">Para quién</th>
                <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6 text-left">Creada por</th>
                <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6 text-left">Con URL</th>
                <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6 text-left">Último uso</th>
                <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6 text-left">Tu URL</th>
                <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6"></th>
              </tr>
            </thead>
            <tbody>
              {conexiones.map((c) => (
                <tr key={c.id} className={`transition-colors hover:bg-muted/40 ${c.active ? '' : 'opacity-60'}`}>
                  <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6">
                    <p className="font-medium">{c.label}</p>
                    {!c.active && <p className="text-[12px] text-muted-foreground">Apagada: sus URLs no traen nada</p>}
                  </td>
                  <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6"><ParaQuien c={c} /></td>
                  <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6">
                    <p>{c.creado_por || '—'}</p>
                    <p className="text-[12px] text-muted-foreground">{fecha(c.created_at)}</p>
                  </td>
                  <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6 text-muted-foreground" title={(c.con_url || []).join(', ') || undefined}>
                    {c.personas_con_url
                      ? <>{c.personas_con_url} · <span className="text-[12.5px]">{(c.con_url || []).slice(0, 3).join(', ')}{(c.con_url || []).length > 3 ? '…' : ''}</span></>
                      : 'Nadie'}
                  </td>
                  <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6 text-muted-foreground">{fecha(c.ultimo_uso_claude)}</td>
                  <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6">
                    <div className="flex items-center gap-2">
                      {c.mcp_mio && <code className="text-[12px] text-muted-foreground">{c.mcp_mio.prefijo}…</code>}
                      <button type="button" onClick={() => urlNueva(c)} disabled={!c.active}
                        className="inline-flex shrink-0 items-center gap-1 bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-50 justify-center h-7 px-2.5 rounded-[7px] text-[13px] font-medium">
                        <Robot size={12} /> {c.mcp_mio ? 'URL nueva' : 'Sacar mi URL'}
                      </button>
                    </div>
                    {/* Los dos tiempos de la URL (#192 y #194, Diego 05/10). */}
                    {c.mcp_mio && (
                      <div className="mt-1 space-y-0.5">
                        <p className="text-[12px] text-muted-foreground">
                          {!c.mcp_mio.vivo ? 'Caducada: saca una URL nueva'
                            : c.mcp_mio.expires_at ? `La URL caduca el ${fecha(c.mcp_mio.expires_at)}` : 'La URL no caduca'}
                        </p>
                        {c.mcp_mio.vivo && c.active && <EstadoCodigoUrl codigo={c.mcp_mio.codigo} tokenId={c.mcp_mio.id} onCambio={recargarTodo} />}
                      </div>
                    )}
                  </td>
                  <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6 text-right whitespace-nowrap">
                    {c.puede_tocar && (
                      <>
                        <button type="button" title="Editar" aria-label={`Editar ${c.label}`} onClick={() => setEditando(c)}
                          className="rounded-[7px] p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground">
                          <PencilSimple size={15} />
                        </button>
                        <button type="button" title="Borrar" aria-label={`Borrar ${c.label}`} onClick={() => borrar(c)}
                        className="rounded-[7px] p-1.5 text-muted-foreground hover:bg-destructive-soft hover:text-destructive">
                          <Trash size={15} />
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editando !== undefined && (
        <DialogoConexionClaude
          conexion={editando}
          projectId={projectId}
          issuerId={activeIssuerId}
          proyectos={projects || []}
          esSuperadmin={esSuperadmin}
          onCerrar={() => setEditando(undefined)}
          onGuardado={(d) => {
            setEditando(undefined);
            recargarTodo();
            if (d?.mcp?.token) setUrlClaude({ token: d.mcp.token, nombre: d.label });
          }}
        />
      )}
      {urlClaude && <UrlParaClaude token={urlClaude.token} nombre={urlClaude.nombre} onCerrar={() => setUrlClaude(null)} />}
    </div>
  );
}
