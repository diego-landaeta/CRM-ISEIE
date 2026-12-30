import { useCallback, useEffect, useMemo, useState } from 'react';
import { Bell, Checks, ArrowSquareOut } from '@phosphor-icons/react';
import { useProjectContext } from '@/contexts/ProjectContext';
import { toast } from '@/shared/hooks/useToast';
import PageHeader from '@/shared/components/ui/PageHeader';
import EmptyState from '@/shared/components/ui/EmptyState';
import { Button } from '@/shared/components/ui/button';
import { Pantalla } from '@/shared/components/ui/Seccion';
import { inputClass } from '@/shared/lib/ui';
import { cn } from '@/shared/lib/utils';
import NoHaCargado from '../components/NoHaCargado';
import { consultasApi, type AvisoCampus } from '../api/consultas.api';
import ConsultasNav, { useQuienSoy, VistaMiasTodas, mensajeDeError, useUltimaPeticion } from '../components/ConsultasNav';

/*
  «Avisos del campus» (CRM-ISEIE#1057, gemela de CRM#1360): las notificaciones que la tutora
  ve en la campana de Moodle —entregas de tareas, mensajes en foros, cuestionarios enviados y
  avisos del curso— también aquí, con su campus, su curso y «Abrir en Moodle». Las manda el
  plugin del campus; la campana del CRM solo lleva un resumen por curso.

  La tutora ve las suyas y las marca leídas. Administración («De todos») ve las de sus
  campus, también las que no tienen tutora porque su cuenta de Moodle no está enlazada.
*/

/** Qué es cada una, por el módulo de Moodle que la manda. */
const QUE_ES: Record<string, string> = {
  mod_assign: 'Entrega',
  mod_forum: 'Foro',
  mod_quiz: 'Cuestionario',
  moodle: 'Curso',
};
export const queEs = (componente: string) => QUE_ES[componente] || 'Aviso';

const cuando = (s: string) => new Date(s).toLocaleString('es-ES', { day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export default function AvisosCampusPage() {
  const { esTutor, esAdmin } = useQuienSoy();
  const { activeProject, activeIssuerId } = useProjectContext() as unknown as {
    activeProject: { id?: number | null } | null; activeIssuerId: number | null;
  };
  const [vista, setVista] = useState<'mias' | 'todas'>(esTutor ? 'mias' : 'todas');
  const [estado, setEstado] = useState<'nuevas' | 'todas'>('nuevas');
  const [soloSinAsignar, setSoloSinAsignar] = useState(false);
  const [avisos, setAvisos] = useState<AvisoCampus[]>([]);
  const [total, setTotal] = useState(0);
  const [sinAsignar, setSinAsignar] = useState(0);
  const [preparada, setPreparada] = useState(true);
  const [cargando, setCargando] = useState(true);
  // El motivo si la última carga ha fallado: entonces no se dice «Nada sin leer».
  const [fallo, setFallo] = useState<string | null>(null);
  const [marcando, setMarcando] = useState(false);

  const ambito = useMemo(() => ({ projectId: activeIssuerId ? null : activeProject?.id ?? null, issuerId: activeIssuerId }),
    [activeProject?.id, activeIssuerId]);
  const deTodos = vista === 'todas';

  const nueva = useUltimaPeticion();
  const cargar = useCallback(async () => {
    const vale = nueva();
    setCargando(true);
    try {
      const r = await consultasApi.avisosCampus({ estado, sinAsignar: deTodos && soloSinAsignar }, deTodos ? ambito : undefined);
      if (!vale()) return;
      if (r.success && r.data) {
        setAvisos(r.data.avisos);
        setTotal(r.data.total ?? r.data.avisos.length);
        setSinAsignar(r.data.sinAsignar || 0);
        setPreparada(r.data.preparada !== false);
        setFallo(null);
      }
    } catch (e) {
      if (!vale()) return;
      setAvisos([]);
      setTotal(0);
      setSinAsignar(0);
      setFallo(mensajeDeError(e) || 'Inténtalo de nuevo en un momento.');
      toast({ title: 'No se han podido cargar los avisos del campus', description: mensajeDeError(e), variant: 'destructive' });
    } finally { if (vale()) setCargando(false); }
  }, [estado, deTodos, soloSinAsignar, ambito, nueva]);

  useEffect(() => { cargar(); }, [cargar]);

  async function marcar(datos: { ids?: number[]; todas?: boolean }) {
    setMarcando(true);
    try {
      await consultasApi.marcarAvisosLeidos(datos);
      await cargar();
    } catch (e) {
      toast({ title: 'No se han podido marcar como leídos', description: mensajeDeError(e), variant: 'destructive' });
    } finally { setMarcando(false); }
  }

  const sinLeer = avisos.filter((a) => !a.leida_at).length;

  return (
    <>
      <ConsultasNav />
      {/* Rediseño #1441: de borde a borde, sin tarjetas, como el resto de Consultas. */}
      <Pantalla>
      <PageHeader
        title="Avisos del campus"
        subtitle={deTodos
          ? 'Las notificaciones de Moodle de las tutoras de tus campus: entregas, foros, cuestionarios y avisos del curso.'
          : 'Tus notificaciones de Moodle: entregas, mensajes en foros, cuestionarios y avisos de tus cursos.'}
        actions={!deTodos && sinLeer > 0 ? (
          <Button variant="outline" onClick={() => marcar({ todas: true })} disabled={marcando}>
            <Checks size={14} weight="bold" aria-hidden="true" /> {marcando ? 'Marcando…' : 'Marcar todas como leídas'}
          </Button>
        ) : null}
      />

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border px-4 py-2.5 lg:px-6">
        {esTutor && esAdmin && <VistaMiasTodas vista={vista} onChange={setVista} textoMias="Mis avisos" />}
        <label className="sr-only" htmlFor="avisos-estado">Cuáles</label>
        <select id="avisos-estado" value={estado} onChange={(e) => setEstado(e.target.value as 'nuevas' | 'todas')} className={cn(inputClass, 'w-auto')}>
          <option value="nuevas">Sin leer</option>
          <option value="todas">Todas</option>
        </select>
        {deTodos && (
          <label className="inline-flex items-center gap-1.5 text-sm">
            <input type="checkbox" checked={soloSinAsignar} onChange={(e) => setSoloSinAsignar(e.target.checked)} />
            Solo sin tutora
          </label>
        )}
      </div>

      {deTodos && sinAsignar > 0 && (
        <p role="status" className="border-b border-border bg-warning-soft px-4 py-2 text-sm text-warning-soft-foreground lg:px-6">
          {sinAsignar === 1 ? 'Hay 1 aviso' : `Hay ${sinAsignar} avisos`} de tutoras sin su cuenta de Moodle enlazada en el CRM.
          Enlázala en su ficha de tutora (cuenta de Moodle de ese campus) y le pasarán solos.
        </p>
      )}

      {!preparada && (
        <p role="status" className="border-b border-border px-4 py-2 text-sm text-muted-foreground lg:px-6">
          Este servidor aún no guarda los avisos del campus: falta preparar la base (migración 386).
        </p>
      )}

      {!cargando && total > avisos.length && (
        <p className="border-b border-border/60 px-4 py-2 text-xs text-muted-foreground lg:px-6" role="status">Se ven los {avisos.length} más recientes de {total}.</p>
      )}

      {cargando ? (
        <p className="px-4 py-8 text-center text-sm text-muted-foreground lg:px-6">Cargando…</p>
      ) : fallo ? (
        <NoHaCargado titulo="No se han podido cargar los avisos del campus" motivo={fallo} onReintentar={cargar} />
      ) : avisos.length === 0 ? (
        <EmptyState icon={Bell} title={estado === 'nuevas' ? 'Nada sin leer' : 'Sin avisos del campus'}
          description="Aquí salen las entregas, los mensajes en foros y los cuestionarios de Moodle en cuanto el campus los manda." />
      ) : (
        <ul className="divide-y divide-border border-b border-border bg-card">
          {avisos.map((a) => (
            <li key={a.id} className={`flex flex-col gap-2 px-4 py-2.5 sm:flex-row sm:items-start lg:px-6`}>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                  <span className="rounded bg-muted px-1.5 py-0.5 font-semibold text-foreground">{queEs(a.componente)}</span>
                  <span>{a.campus}</span>
                  <span aria-hidden="true">·</span>
                  <span className="truncate">{a.curso_nombre || 'Sin curso'}</span>
                  <span aria-hidden="true">·</span>
                  <span className="whitespace-nowrap">{cuando(a.creada_en_moodle_at)}</span>
                  {!a.leida_at && <span className="font-semibold text-primary">Nuevo</span>}
                </div>
                <p className={`mt-1 break-words text-sm ${a.leida_at ? '' : 'font-semibold'}`}>{a.asunto}</p>
                {a.texto && a.texto !== a.asunto && <p className="mt-0.5 line-clamp-3 break-words text-sm text-muted-foreground">{a.texto}</p>}
                {deTodos && (
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {a.tutora ? `Tutora: ${a.tutora}` : `Sin tutora en el CRM${a.destinatario_nombre ? ` (en Moodle: ${a.destinatario_nombre})` : ''}`}
                  </p>
                )}
              </div>
              <div className="flex shrink-0 flex-wrap gap-2">
                {a.url && (
                  <Button asChild size="sm" variant="outline">
                    <a href={a.url} target="_blank" rel="noopener noreferrer">
                      <ArrowSquareOut size={14} weight="bold" aria-hidden="true" /> Abrir en Moodle
                    </a>
                  </Button>
                )}
                {!deTodos && !a.leida_at && (
                  <Button size="sm" variant="ghost" onClick={() => marcar({ ids: [a.id] })} disabled={marcando}>Marcar leído</Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      </Pantalla>
    </>
  );
}
