import { useEffect, useState, useCallback, lazy, Suspense } from 'react';
import { formatDia } from '@/shared/lib/fechas';
import { useNavigate } from 'react-router-dom';
import { CalendarBlank,
  X, ArrowSquareOut, EnvelopeSimple, Phone, WhatsappLogo,
  CalendarCheck, ClockCounterClockwise, ChatCircleText, Plus, CheckCircle,
  PencilSimple, Trash,
} from '@phosphor-icons/react';
import Portal from '@/shared/components/ui/portal';
import Select from '@/shared/components/ui/Select';
import StatusBadge from '@/shared/components/ui/StatusBadge';
import ChannelBadge from '@/shared/components/ui/ChannelBadge';
import { useLeadDetail } from '../hooks/useLeads';
import client from '@/shared/api/client';
import { toast } from '@/shared/hooks/useToast';
import { detectCountryFromPhone } from '../lib/phoneCountry';
import { conMayuscula } from '@/shared/lib/fechas';
const ChangeProductDialog = lazy(() => import('./ChangeProductDialog'));

import AgendaDelProspecto from '@/modules/proceso/components/AgendaDelProspecto';
import { traerPasosDeLead } from '@/modules/proceso/api/agenda.api';
import { PROCESO_EN_PRUEBAS } from '@/shared/lib/enPruebas';
import FeedbackDeLaFicha from '@/modules/feedback/components/FeedbackDeLaFicha';
import { getInitials } from '../lib/leadFormat';
import { CHANNEL_LABELS } from '@/shared/components/ui/ChannelBadge';
import NombreGestora from '@/shared/components/ui/NombreGestora';

const EnrollSequenceModal = lazy(() => import('./EnrollSequenceModal'));

const TABS = [
  { key: 'resumen', label: 'Resumen' },
  // Diego, 23/09: «cuando se crea un prospecto debe de salir un apartado,
  // proceso de ventas y indicar qué paso está y si está hecho». Va la segunda,
  // pegada al resumen: es lo que hay que hacer con esta persona hoy.
  // Fuera de produccion hasta que se apruebe el proceso de ventas (28/09).
  ...(PROCESO_EN_PRUEBAS ? [{ key: 'proceso', label: 'Proceso' }] : []),
  { key: 'historial', label: 'Historial' },
  { key: 'interacciones', label: 'Interacciones' },
  { key: 'recordatorios', label: 'Recordatorios' },
  { key: 'emails', label: 'Emails' },
];

function fmtDate(d: string | null | undefined): string {
  if (!d) return '--';
  return new Date(d).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' });
}

function fmtDateTime(d: string | null | undefined): string {
  if (!d) return '--';
  return new Date(d).toLocaleString('es-ES', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

interface Props {
  leadId: number | string | null;
  open: boolean;
  onClose: () => void;
}

export default function LeadDrawer({ leadId, open, onClose }: Props) {
  const navigate = useNavigate();
  const [tab, setTab] = useState<string>('resumen');
  const [enrollOpen, setEnrollOpen] = useState(false);

  const { lead, timeline, interacciones, reminders, loading, error, refetch } = useLeadDetail(open ? leadId : null);

  // Reset tab al cambiar de lead
  useEffect(() => { if (open) setTab('resumen'); }, [open, leadId]);

  // Cerrar con Esc
  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') onClose(); }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <Portal>
      <div role="dialog" aria-label="Detalle de prospecto" aria-modal="true" className="fixed inset-0 z-[60]">
        <div className="absolute inset-0 bg-black/40 backdrop-blur-sm animate-in fade-in duration-150" onClick={onClose} />

        <aside className="absolute top-0 right-0 h-full w-full max-w-[480px] bg-card border-l border-border shadow-dialog flex flex-col animate-in slide-in-from-right duration-200">
          <header className="flex items-start justify-between p-5 border-b border-border">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 rounded-full bg-primary/10 text-primary flex items-center justify-center font-semibold text-sm flex-shrink-0">
                {getInitials(lead?.nombre)}
              </div>
              <div className="min-w-0">
                <h2 className="font-semibold text-base truncate">{loading ? 'Cargando…' : lead?.nombre || 'Prospecto'}</h2>
                <p className="text-xs text-muted-foreground truncate">{lead?.email || '--'}</p>
              </div>
            </div>
            <button onClick={onClose} aria-label="Cerrar" className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground transition-colors flex-shrink-0">
              <X size={18} weight="bold" />
            </button>
          </header>

          <nav className="flex border-b border-border overflow-x-auto" role="tablist">
            {TABS.map((t) => (
              <button
                key={t.key}
                role="tab"
                aria-selected={tab === t.key}
                onClick={() => setTab(t.key)}
                className={`px-4 py-2.5 text-sm whitespace-nowrap transition-colors border-b-2 ${
                  tab === t.key
                    ? 'border-primary text-foreground font-semibold'
                    : 'border-transparent text-muted-foreground hover:text-foreground'
                }`}
              >
                {t.label}
                {t.key === 'recordatorios' && reminders.length > 0 && (
                  <span className="ml-1.5 text-[11px] px-1.5 py-0.5 rounded-full bg-primary/10 text-primary">{reminders.length}</span>
                )}
              </button>
            ))}
          </nav>

          <div className="flex-1 overflow-y-auto p-5">
            {error && <p className="text-sm text-destructive">Error: {error}</p>}
            {loading && !lead && <p className="text-sm text-muted-foreground">Cargando datos...</p>}
            {lead && (
              <>
                {tab === 'resumen' && <ResumenTab lead={lead} onEnroll={() => setEnrollOpen(true)} onSaved={refetch} />}
                {PROCESO_EN_PRUEBAS && tab === 'proceso' && (
                  <AgendaDelProspecto
                    leadId={lead.id}
                    projectId={lead.project_id}
                    nombreProyecto={lead.proyecto_nombre}
                    datos={{
                      nombre: lead.nombre,
                      email: lead.email,
                      telefono: lead.telefono,
                      producto: lead.producto_nombre || lead.producto_interes,
                      inicio: lead.fecha_inicio_texto,
                      cierre: lead.fecha_cierre_convocatoria,
                    }}
                  />
                )}
                {tab === 'historial' && <HistorialTab timeline={timeline} />}
                {tab === 'interacciones' && <InteraccionesTab leadId={lead.id} interacciones={interacciones} onRefetch={refetch} />}
                {tab === 'recordatorios' && <RecordatoriosTab leadId={lead.id} reminders={reminders} onRefetch={refetch} />}
                {tab === 'emails' && <EmailsTab leadId={lead.id} onEnroll={() => setEnrollOpen(true)} />}
              </>
            )}
          </div>

          <footer className="p-4 border-t border-border flex gap-2">
            <button
              onClick={() => { onClose(); navigate(`/leads/${leadId}`); }}
              className="flex-1 h-10 px-3 rounded-lg border border-border text-sm font-medium bg-secondary hover:bg-muted transition-colors flex items-center justify-center gap-2"
            >
              <ArrowSquareOut size={14} weight="bold" />
              Ver ficha completa
            </button>
            {lead?.email && (
              <a
                href={`mailto:${lead.email}`}
                className="flex-1 h-9 px-3 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:opacity-90 transition-opacity flex items-center justify-center gap-2"
              >
                <EnvelopeSimple size={14} weight="bold" />
                Email rápido
              </a>
            )}
          </footer>
        </aside>
      </div>

      <Suspense fallback={null}>
        <EnrollSequenceModal
          leadId={leadId != null ? Number(leadId) : undefined}
          open={enrollOpen}
          onClose={() => setEnrollOpen(false)}
          onEnrolled={() => { setEnrollOpen(false); setTab('emails'); refetch(); }}
        />
      </Suspense>
    </Portal>
  );
}

function ResumenTab({ lead, onEnroll, onSaved }) {
  const [history, setHistory] = useState<any[]>([]);
  const [changeProductOpen, setChangeProductOpen] = useState(false);
  useEffect(() => {
    if (!lead?.id || !lead?.email) return;
    client.get(`/leads/${lead.id}/purchase-history`)
      .then((r) => { if (r.success) setHistory(r.data || []); })
      .catch(() => {});
  }, [lead?.id, lead?.email]);

  return (
    <div className="space-y-5">
      {/* El correo de «¿por que has desistido?», si se le mando. */}
      {PROCESO_EN_PRUEBAS && <FeedbackDeLaFicha leadId={lead.id} />}
      <div className="flex items-center gap-2">
        <StatusBadge status={lead.estado} />
        {lead.canal && <ChannelBadge channel={lead.canal} />}
        {lead.es_propuesto && (
          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[11px] font-semibold bg-info-soft text-info-soft-foreground" title="Cliente existente preguntando por otro programa">
            Propuesto
          </span>
        )}
      </div>

      {history.length > 0 && (
        <div className="rounded-lg border border-info/30 bg-info-soft p-3">
          <p className="text-xs font-semibold text-info mb-2">Historial de compra ({history.length})</p>
          <div className="space-y-1.5">
            {history.map((h) => (
              <div key={h.id} className="text-[11px] bg-card border border-border rounded px-2 py-1.5 flex items-center gap-2">
                <span className="font-semibold flex-1 truncate">{h.producto_contratado}</span>
                <span className="text-muted-foreground tabular-nums">
                  {Number(h.importe_total).toLocaleString('es-ES', { style: 'currency', useGrouping: 'always' as unknown as boolean, currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
                {h.fecha_compra && <span className="text-muted-foreground">{new Date(h.fecha_compra).toLocaleDateString('es-ES')}</span>}
              </div>
            ))}
          </div>
        </div>
      )}

      <DataRow label="Teléfono" value={lead.telefono ? (() => {
        const c = detectCountryFromPhone(lead.telefono);
        return (
          <span className="inline-flex items-center gap-1.5">
            <a href={`tel:${lead.telefono}`} className="text-primary hover:underline">{lead.telefono}</a>
            {c && <span className="inline-flex items-center gap-1 text-[11px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground" title={`Detectado por prefijo +${c.prefix}`}>{c.flag} {c.name}</span>}
          </span>
        );
      })() : '--'} />
      <DataRow label="Email" value={lead.email || '--'} />
      <DataRow label="Producto interés" value={
        <span className="inline-flex items-center gap-2">
          <span>{lead.producto_interes || lead.producto_nombre || <span className="italic text-muted-foreground">— sin vincular —</span>}</span>
          <button
            type="button"
            onClick={() => setChangeProductOpen(true)}
            className="text-[11px] px-1.5 py-0.5 rounded border border-border bg-card hover:bg-muted text-primary font-semibold whitespace-nowrap"
            title="Vincular o cambiar el producto de interés"
          >
            {lead.producto_interes_id ? 'Cambiar' : 'Vincular'}
          </button>
        </span>
      } />
      <DataRow label="País" value={lead.pais || (() => {
        const c = detectCountryFromPhone(lead.telefono);
        return c ? <span className="text-muted-foreground italic">{c.flag} {c.name} <span className="text-xs">(por teléfono)</span></span> : '--';
      })()} />
      <DataRow label="Origen" value={(lead.origen && (CHANNEL_LABELS as Record<string, string>)[lead.origen]) || lead.origen || '--'} />
      <DataRow label="Gestor" value={lead.responsable_nombre || lead.gestor || '--'} />
      <DataRow label="Creado" value={fmtDateTime(lead.created_at)} />
      {lead.notas && (
        <div>
          <p className="text-xs text-muted-foreground mb-1">Notas</p>
          <p className="text-sm whitespace-pre-wrap">{lead.notas}</p>
        </div>
      )}

      <button
        onClick={onEnroll}
        className="w-full h-10 rounded-lg bg-primary/10 text-primary text-sm font-semibold hover:bg-primary/20 transition-colors flex items-center justify-center gap-2"
      >
        <Plus size={14} weight="bold" />
        Enrolar en secuencia
      </button>

      <Suspense fallback={null}>
        <ChangeProductDialog
          open={changeProductOpen}
          lead={lead}
          onClose={() => setChangeProductOpen(false)}
          onSaved={() => { setChangeProductOpen(false); onSaved?.(); }}
        />
      </Suspense>
    </div>
  );
}

function DataRow({ label, value }) {
  return (
    <div className="flex justify-between items-baseline gap-3">
      <span className="text-xs text-muted-foreground flex-shrink-0">{label}</span>
      <span className="text-sm text-right break-words min-w-0">{value}</span>
    </div>
  );
}

function HistorialTab({ timeline }) {
  if (!timeline.length) return <p className="text-sm text-muted-foreground text-center py-6">Sin historial.</p>;
  return (
    <ol className="space-y-4">
      {timeline.map((ev) => (
        <li key={ev.id} className="flex gap-3">
          <div className="w-2 h-2 rounded-full mt-1.5 flex-shrink-0" style={{ background: ev.color }} />
          <div className="min-w-0 flex-1">
            <p className="text-sm">{ev.action}</p>
            <p className="text-xs text-muted-foreground">{ev.date} · {ev.source}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

function InteraccionesTab({ leadId, interacciones, onRefetch }) {
  const [tipo, setTipo] = useState('llamada');
  const [nota, setNota] = useState('');
  const [loading, setLoading] = useState(false);
  // Edición inline: id de la interacción en modo edit + buffer de tipo/nota.
  const [editingId, setEditingId] = useState(null);
  const [editTipo, setEditTipo] = useState('llamada');
  const [editNota, setEditNota] = useState('');
  const [editLoading, setEditLoading] = useState(false);

  async function add(e) {
    e.preventDefault();
    if (!nota.trim()) return;
    setLoading(true);
    try {
      await client.post(`/leads/${leadId}/interactions`, { tipo, nota });
      setNota('');
      toast({ title: 'Interacción registrada' });
      onRefetch();
    } catch (err) {
      toast({ title: 'Error', description: err.message, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  }

  function startEdit(it) {
    setEditingId(it.id);
    setEditTipo(it.tipo);
    setEditNota(it.nota || '');
  }
  function cancelEdit() {
    setEditingId(null);
    setEditTipo('llamada');
    setEditNota('');
  }
  async function saveEdit() {
    if (!editingId) return;
    if (!editNota.trim()) { toast({ title: 'La nota no puede estar vacía', variant: 'destructive' }); return; }
    setEditLoading(true);
    try {
      await client.patch(`/leads/${leadId}/interactions/${editingId}`, { tipo: editTipo, nota: editNota });
      toast({ title: 'Interacción actualizada' });
      cancelEdit();
      onRefetch();
    } catch (err) {
      toast({ title: 'Error', description: err?.data?.error || err.message, variant: 'destructive' });
    } finally {
      setEditLoading(false);
    }
  }
  async function removeInteraction(id) {
    if (!confirm('¿Eliminar esta interacción del historial?')) return;
    try {
      await client.delete(`/leads/${leadId}/interactions/${id}`);
      toast({ title: 'Interacción eliminada' });
      onRefetch();
    } catch (err) {
      toast({ title: 'Error', description: err?.data?.error || err.message, variant: 'destructive' });
    }
  }

  const ICON = { llamada: Phone, email: EnvelopeSimple, whatsapp: WhatsappLogo, nota: ChatCircleText };

  return (
    <div className="space-y-4">
      <form onSubmit={add} className="space-y-2 p-3 rounded-lg border border-border bg-muted/30">
        <div className="flex gap-2">
          <Select<string>
            value={tipo}
            onChange={setTipo}
            options={[
              { value: 'llamada', label: 'Llamada' },
              { value: 'email', label: 'Email' },
              { value: 'whatsapp', label: 'WhatsApp' },
              { value: 'nota', label: 'Nota' },
            ]}
            ariaLabel="Tipo de interacción"
            size="sm"
            className="w-32"
          />
          <input
            value={nota}
            onChange={(e) => setNota(e.target.value)}
            placeholder="Notas..."
            className="flex-1 h-9 px-3 rounded-md border border-border bg-card text-xs"
          />
          <button type="submit" disabled={loading} className="h-8 px-3 rounded-md bg-primary text-primary-foreground text-xs font-semibold disabled:opacity-50">
            +
          </button>
        </div>
      </form>
      {interacciones.length === 0 ? (
        <p className="text-sm text-muted-foreground text-center py-6">Sin interacciones registradas.</p>
      ) : (
        <ol className="space-y-3">
          {interacciones.map((it) => {
            const Icon = ICON[it.tipo] || ChatCircleText;
            const isEditing = editingId === it.id;
            return (
              <li key={it.id} className="flex gap-3 group">
                <div className="w-7 h-7 rounded-full bg-muted flex items-center justify-center text-muted-foreground flex-shrink-0">
                  <Icon size={12} weight="regular" />
                </div>
                <div className="min-w-0 flex-1">
                  {isEditing ? (
                    <div className="space-y-2 p-2 rounded-md border border-primary/30 bg-muted/30">
                      <div className="flex gap-2">
                        <Select<string>
                          value={editTipo}
                          onChange={setEditTipo}
                          options={[
                            { value: 'llamada', label: 'Llamada' },
                            { value: 'email', label: 'Email' },
                            { value: 'whatsapp', label: 'WhatsApp' },
                            { value: 'nota', label: 'Nota' },
                          ]}
                          ariaLabel="Tipo"
                          size="sm"
                          className="w-32"
                        />
                        <input
                          value={editNota}
                          onChange={(e) => setEditNota(e.target.value)}
                          autoFocus
                          className="flex-1 h-8 px-2 rounded border border-border bg-card text-xs"
                        />
                      </div>
                      <div className="flex justify-end gap-1">
                        <button onClick={cancelEdit} disabled={editLoading}
                          className="h-7 px-2 rounded border border-border bg-card text-[11px] hover:bg-muted disabled:opacity-50">
                          Cancelar
                        </button>
                        <button onClick={saveEdit} disabled={editLoading}
                          className="h-7 px-2 rounded bg-primary text-primary-foreground text-[11px] font-semibold disabled:opacity-50">
                          {editLoading ? 'Guardando…' : 'Guardar'}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <p className="text-sm">{it.nota}</p>
                      <p className="text-xs text-muted-foreground">{fmtDateTime(it.fecha || it.created_at)} · {it.tipo}</p>
                    </>
                  )}
                </div>
                {!isEditing && (
                  <div className="flex items-start gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                    <button onClick={() => startEdit(it)} title="Editar"
                      aria-label="Editar interacción"
                      className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground">
                      <PencilSimple size={12} weight="bold" />
                    </button>
                    <button onClick={() => removeInteraction(it.id)} title="Eliminar"
                      aria-label="Eliminar interacción"
                      className="p-1 rounded hover:bg-destructive-soft text-muted-foreground hover:text-destructive">
                      <Trash size={12} weight="bold" />
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

/**
 * La agenda del proceso, dentro de Recordatorios.
 *
 * Diego, 23/09: «en recordatorios debe de mostrar una vez la programación de
 * cada paso de ventas cuando registro el lead, para que funcione y avise».
 *
 * Al dar de alta un prospecto se le monta su agenda --los cinco pasos, cada uno
 * con su fecha-- pero esa agenda vivía solo en la pestaña «Proceso». Quien
 * abría Recordatorios leía «Sin recordatorios programados» y se lo creía,
 * aunque la persona tuviera cuatro pasos por delante. Decir que no hay nada
 * cuando sí lo hay es peor que no decir nada.
 *
 * NO SE DUPLICAN EN LA TABLA DE RECORDATORIOS. Se leen de la agenda y se
 * pintan. Crear un recordatorio de verdad por cada paso llenaría la tabla de
 * cinco filas por prospecto y las dos listas se desincronizarían en cuanto
 * alguien moviera una fecha.
 */
function AgendaDelProceso({ leadId }) {
  const [pasos, setPasos] = useState(null);

  useEffect(() => {
    let vivo = true;
    traerPasosDeLead(leadId)
      .then((r) => { if (vivo) setPasos(r || []); })
      // Sin proceso montado no hay agenda. No es un error que enseñar.
      .catch(() => { if (vivo) setPasos([]); });
    return () => { vivo = false; };
  }, [leadId]);

  if (!pasos || pasos.length === 0) return null;

  const pendientes = pasos.filter((p) => !p.hecho && p.estado !== 'saltado');

  return (
    <div className="rounded-lg border border-border bg-muted/20 p-3">
      <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
        <CalendarBlank size={13} weight="bold" />
        Del proceso de ventas
        <span className="font-normal">
          · {pendientes.length} {pendientes.length === 1 ? 'paso pendiente' : 'pasos pendientes'} de {pasos.length}
        </span>
      </p>
      <ol className="space-y-1.5">
        {pasos.map((p) => (
          <li key={p.id} className="flex items-baseline gap-2 text-xs">
            <span className={`w-4 shrink-0 text-right font-semibold tabular-nums ${p.hecho ? 'text-muted-foreground' : 'text-primary'}`}>
              {p.orden}
            </span>
            <span className={`min-w-0 flex-1 truncate ${p.hecho ? 'text-muted-foreground line-through' : ''}`}>
              {p.nombre || p.clave}
            </span>
            {/* Qué le pasa a este paso: hecho, saltado, vencido o a la espera.
                Con palabra además del color, que un ámbar a secas no lo
                distingue quien no ve bien el color. */}
            {p.hecho ? (
              <span className="shrink-0 text-muted-foreground">Hecho</span>
            ) : p.estado === 'saltado' ? (
              <span className="shrink-0 text-muted-foreground">Saltado</span>
            ) : p.vencido ? (
              <span className="shrink-0 font-semibold text-warning-soft-foreground">
                Tarde {p.dias_de_retraso} {p.dias_de_retraso === 1 ? 'día' : 'días'}
              </span>
            ) : (
              <span className="shrink-0 tabular-nums text-muted-foreground">
                {new Date(p.fecha_prevista).toLocaleDateString('es-ES', { day: '2-digit', month: 'short' })}
              </span>
            )}
          </li>
        ))}
      </ol>
      <p className="mt-2 text-xs text-muted-foreground">
        Registrar un contacto tacha el paso que toca, uno por día como mucho.
        Para mover una fecha, entra en la pestaña «Proceso».
      </p>
    </div>
  );
}

function RecordatoriosTab({ leadId, reminders, onRefetch }) {
  const [fecha, setFecha] = useState('');
  const [nota, setNota] = useState('');
  const [loading, setLoading] = useState(false);

  async function add(e) {
    e.preventDefault();
    if (!fecha) return;
    setLoading(true);
    try {
      // input datetime-local devuelve "2026-05-31T21:58" pero backend espera
      // YYYY-MM-DD estricto. Separamos: fecha al campo, hora a la nota.
      const fechaPart = fecha.slice(0, 10);
      const horaPart = fecha.length > 10 ? fecha.slice(11, 16) : '';
      const notaFinal = horaPart ? `${nota ? nota + ' · ' : ''}${horaPart}` : (nota || '');
      await client.post(`/leads/${leadId}/reminders`, {
        fecha_recordatorio: fechaPart,
        nota: notaFinal,
      });
      setFecha(''); setNota('');
      toast({ title: 'Recordatorio creado' });
      onRefetch();
    } catch (err) {
      toast({ title: 'Error', description: err.message, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  }

  async function complete(id) {
    try {
      await client.patch(`/leads/reminders/${id}/complete`);
      toast({ title: 'Recordatorio completado' });
      onRefetch();
    } catch (err) {
      toast({ title: 'Error', description: err.message, variant: 'destructive' });
    }
  }

  return (
    <div className="space-y-4">
      {/* Lo que ya esta programado por el proceso, ANTES del formulario: es lo
          que hay, y ponerlo debajo de una caja vacia hacia que nadie lo viera. */}
      {PROCESO_EN_PRUEBAS && <AgendaDelProceso leadId={leadId} />}

      <form onSubmit={add} className="space-y-2 p-3 rounded-lg border border-border bg-muted/30">
        <input
          type="datetime-local"
          value={fecha}
          onChange={(e) => setFecha(e.target.value)}
          className="w-full h-9 px-3 rounded-md border border-border bg-card text-xs"
        />
        <input
          value={nota}
          onChange={(e) => setNota(e.target.value)}
          placeholder="Qué recordar (opcional)"
          className="w-full h-9 px-3 rounded-md border border-border bg-card text-xs"
        />
        <button type="submit" disabled={loading || !fecha} className="w-full h-9 rounded-md bg-primary text-primary-foreground text-xs font-semibold disabled:opacity-50">
          + Programar recordatorio
        </button>
      </form>
      {reminders.length === 0 ? (
        <p className="text-sm text-muted-foreground text-center py-6">Sin recordatorios puestos a mano.</p>
      ) : (
        <ol className="space-y-3">
          {reminders.map((r) => (
            <li key={r.id} className="flex gap-3 items-start">
              <div className="w-7 h-7 rounded-full bg-info-soft text-info flex items-center justify-center flex-shrink-0 mt-0.5">
                <CalendarCheck size={12} weight="regular" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm">{r.nota || 'Recordatorio'}</p>
                <p className="text-xs text-muted-foreground">{formatDia(r.fecha_recordatorio)}</p>
              </div>
              {!r.completado && (
                <button
                  onClick={() => complete(r.id)}
                  title="Marcar completado"
                  className="p-1.5 rounded hover:bg-success-soft text-muted-foreground hover:text-success"
                >
                  <CheckCircle size={14} weight="regular" />
                </button>
              )}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function EmailsTab({ leadId, onEnroll }) {
  const [runs, setRuns] = useState([]);
  const [loading, setLoading] = useState(true);

  const fetchRuns = useCallback(async () => {
    setLoading(true);
    try {
      const res = await client.get(`/secuencias-email/runs?leadId=${leadId}`);
      if (res.success) setRuns(res.data || []);
    } catch {} finally { setLoading(false); }
  }, [leadId]);

  useEffect(() => { fetchRuns(); }, [fetchRuns]);

  async function stop(runId) {
    try {
      await client.post(`/secuencias-email/runs/${runId}/stop`);
      toast({ title: 'Secuencia detenida' });
      fetchRuns();
    } catch (err) {
      toast({ title: 'Error', description: err.message, variant: 'destructive' });
    }
  }

  return (
    <div className="space-y-4">
      <button
        onClick={onEnroll}
        className="w-full h-10 rounded-lg bg-primary/10 text-primary text-sm font-semibold hover:bg-primary/20 transition-colors flex items-center justify-center gap-2"
      >
        <Plus size={14} weight="bold" />
        Enrolar en secuencia
      </button>

      {loading && <p className="text-sm text-muted-foreground text-center py-4">Cargando…</p>}
      {!loading && runs.length === 0 && (
        <p className="text-sm text-muted-foreground text-center py-6">No está enrolado en ninguna secuencia.</p>
      )}
      {runs.map((r) => {
        const totalSteps = Array.isArray(r.steps) ? r.steps.length : 0;
        const statusColor = {
          active: 'bg-success-soft text-success-soft-foreground',
          completed: 'bg-info-soft text-info-soft-foreground',
          stopped: 'bg-muted text-muted-foreground',
        }[r.status] || 'bg-muted';
        return (
          <div key={r.id} className="p-3 rounded-lg border border-border bg-muted/30 space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-semibold truncate">{r.sequence_nombre}</p>
                <p className="text-xs text-muted-foreground">Paso {Math.min(r.current_step + 1, totalSteps)} de {totalSteps || '?'}</p>
              </div>
              <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${statusColor}`}>{conMayuscula(r.status)}</span>
            </div>
            {r.next_send_at && r.status === 'active' && (
              <p className="text-xs text-muted-foreground flex items-center gap-1">
                <ClockCounterClockwise size={12} /> Próximo envío: {fmtDateTime(r.next_send_at)}
              </p>
            )}
            {r.status === 'active' && (
              <button onClick={() => stop(r.id)} className="text-xs text-destructive hover:underline">Detener</button>
            )}
          </div>
        );
      })}
    </div>
  );
}
