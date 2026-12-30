import { useEffect, useId, useState, useRef, lazy, Suspense, type ReactNode } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { PaperPlaneTilt, FloppyDisk, FilePdf, Trash, Paperclip, DownloadSimple, ArrowCounterClockwise, CheckCircle, XCircle, ClockClockwise, Plus } from '@phosphor-icons/react';
import { useAuth } from '@/contexts/AuthContext';
import { rfcApi, RfcDetail, ESTADO_LABELS } from '../api/changeRequests.api';
import { toast } from '@/shared/hooks/useToast';
import { Button } from '@/shared/components/ui/button';
import { Badge } from '@/shared/components/ui/badge';
import { Pantalla, Seccion } from '@/shared/components/ui/Seccion';
import PageHeader from '@/shared/components/ui/PageHeader';
import Etapas, { type Etapa } from '@/shared/components/ui/Etapas';
import Persona from '@/shared/components/ui/Persona';
import Segmentado from '@/shared/components/ui/Segmentado';
import ConfirmDialog from '@/shared/components/ui/ConfirmDialog';
import PromptDialog from '@/shared/components/ui/PromptDialog';
import Field from '@/shared/components/ui/Field';
import { inputClass } from '@/shared/lib/ui';
import { cn } from '@/shared/lib/utils';
import { MARCA } from '@/shared/config/marca';

const SignaturePad = lazy(() => import('../components/SignaturePad'));
const RfcPrintTemplate = lazy(() => import('../components/RfcPrintTemplate'));

const ROL_LABELS: Record<string, string> = { ceo: 'CEO / Sponsor', pm: 'Project Manager', dev: 'Desarrollador' };
const DECISION_LABELS: Record<string, string> = { a_favor: 'A favor', en_contra: 'En contra', diferir: 'Diferir' };
type Tono = 'default' | 'secondary' | 'destructive' | 'exito' | 'aviso' | 'outline';
const DECISION_TONO: Record<string, Tono> = { a_favor: 'exito', en_contra: 'destructive', diferir: 'aviso' };
const ESTADO_TONO: Record<string, Tono> = {
  propuesto: 'secondary', en_analisis: 'aviso', enviado_ceo: 'default',
  aprobado: 'exito', aprobado_inmediato: 'exito', aprobado_futuro: 'exito',
  rechazado: 'destructive', diferido: 'aviso',
};
const DECIDIDOS = ['aprobado', 'aprobado_inmediato', 'aprobado_futuro', 'rechazado', 'diferido'];

type Decision = 'a_favor' | 'en_contra' | 'diferir';
type Timing = 'inmediato' | 'futuro';
const DECISIONES: Array<{ clave: Decision; texto: string }> = [
  { clave: 'a_favor', texto: 'A favor' },
  { clave: 'en_contra', texto: 'En contra' },
  { clave: 'diferir', texto: 'Diferir' },
];
const CUANDO: Array<{ clave: Timing; texto: string }> = [
  { clave: 'inmediato', texto: 'Inmediata' },
  { clave: 'futuro', texto: 'Futura' },
];
const RECOMENDACION: Record<string, string> = { aprobar: 'Aprobar', rechazar: 'Rechazar', diferir: 'Diferir (condicionar)' };
const AREA = `${inputClass} h-auto resize-y py-2`;

/** Por dónde va la solicitud: se pide, se analiza y la firma quien decide. */
function etapasDe(rfc: RfcDetail): Etapa[] {
  const decidida = DECIDIDOS.includes(rfc.estado);
  const enviada = decidida || rfc.estado === 'enviado_ceo';
  return [
    { nombre: 'Solicitud', detalle: new Date(rfc.fecha_solicitud).toLocaleDateString('es-ES'), hecha: true },
    { nombre: 'Análisis técnico', detalle: enviada ? 'Hecho' : rfc.estado === 'en_analisis' ? 'En análisis' : 'Pendiente', hecha: enviada },
    { nombre: 'Firma del CEO', detalle: decidida ? (ESTADO_LABELS[rfc.estado] || rfc.estado) : enviada ? 'Esperando firma' : 'Pendiente', hecha: decidida },
  ];
}

export default function ChangeRequestDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth() as { user: { userId: number; role: string } | null };
  const [rfc, setRfc] = useState<RfcDetail | null>(null);
  const [draft, setDraft] = useState<Partial<RfcDetail>>({});
  const [saving, setSaving] = useState(false);
  const [fallo, setFallo] = useState<string | null>(null);
  // Lo que se pregunta antes de hacerlo: enviar al CEO, reabrir o quitar un adjunto.
  const [pregunta, setPregunta] = useState<null | { que: 'enviar' } | { que: 'reabrir' } | { que: 'adjunto'; id: number; nombre: string }>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const isPm = ['project_manager', 'admin', 'superadmin', 'soporte'].includes(user?.role || '');
  const isCeo = user?.role === 'superadmin' || user?.role === 'soporte';
  const isOwner = rfc?.solicitante_user_id === user?.userId;
  const canEditSolicitante = isOwner || isPm;
  const canEditPM = isPm;

  function load() {
    if (!id) return;
    setFallo(null);
    rfcApi.get(parseInt(id))
      .then((r: any) => { setRfc(r?.data || null); setDraft({}); })
      .catch((err: any) => {
        const motivo = err?.data?.error || err?.message || 'Error del servidor';
        setFallo(motivo);
        toast({ title: 'Error', description: motivo, variant: 'destructive' });
      });
  }

  useEffect(() => { load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  function setField<K extends keyof RfcDetail>(field: K, value: RfcDetail[K]) {
    setDraft((d) => ({ ...d, [field]: value }));
  }
  function getField<K extends keyof RfcDetail>(field: K): RfcDetail[K] | null | undefined {
    return draft[field] !== undefined ? (draft[field] as any) : rfc?.[field];
  }

  async function save() {
    if (!rfc || Object.keys(draft).length === 0) return;
    setSaving(true);
    try {
      const r = await rfcApi.update(rfc.id, draft);
      setRfc(r.data);
      setDraft({});
      toast({ title: 'Guardado' });
    } catch (err: any) {
      toast({ title: 'Error al guardar', description: err?.data?.error || err?.message, variant: 'destructive' });
    } finally { setSaving(false); }
  }

  function pedirEnvio() {
    if (!rfc) return;
    if (rfc.estado === 'enviado_ceo') {
      toast({ title: 'Ya está enviado al CEO', description: 'El CEO ya recibió el aviso. Espera su firma o reenvíale el PDF.' });
      return;
    }
    setPregunta({ que: 'enviar' });
  }

  async function sendToCeo() {
    if (!rfc) return;
    setPregunta(null);
    setSaving(true);
    try {
      const r = await rfcApi.update(rfc.id, { ...draft, estado: 'enviado_ceo' });
      setRfc(r.data);
      setDraft({});
      toast({ title: 'Enviado al CEO', description: 'Recibirá un email con el RFC para aprobación.' });
    } catch (err: any) {
      toast({ title: 'Error', description: err?.data?.error || err?.message, variant: 'destructive' });
    } finally { setSaving(false); }
  }

  async function approveAs(rol: 'ceo' | 'pm' | 'dev', decision: Decision, firmaData?: string, comentarios?: string, timing?: Timing) {
    if (!rfc) return;
    try {
      const r = await rfcApi.approve(rfc.id, { rol, decision, timing, firmaData, comentarios });
      setRfc(r.data);
      toast({ title: 'Firma registrada', description: `${ROL_LABELS[rol]}: ${DECISION_LABELS[decision]}${timing ? ` (${timing})` : ''}` });
    } catch (err: any) {
      toast({ title: 'Error', description: err?.data?.error || err?.message, variant: 'destructive' });
    }
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    if (!rfc || !e.target.files?.[0]) return;
    const file = e.target.files[0];
    try {
      await rfcApi.uploadAttachment(rfc.id, file);
      toast({ title: 'Archivo subido' });
      load();
    } catch (err: any) {
      toast({ title: 'Error subiendo archivo', description: err?.message, variant: 'destructive' });
    }
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  async function deleteAttachment(aid: number) {
    setPregunta(null);
    try {
      await rfcApi.deleteAttachment(aid);
      load();
    } catch (err: any) {
      toast({ title: 'Error', description: err?.message, variant: 'destructive' });
    }
  }

  function generatePdf() {
    // Pequeño tick para que la plantilla termine de cargar firmas antes de abrir diálogo de impresión.
    setTimeout(() => window.print(), 300);
    toast({ title: 'Preparando PDF', description: 'Abriendo diálogo de impresión — elige "Guardar como PDF".' });
  }

  async function handleReopen(motivo: string) {
    if (!rfc) return;
    setPregunta(null);
    setSaving(true);
    try {
      const r = await rfcApi.reopen(rfc.id, motivo.trim());
      setRfc(r.data);
      toast({ title: 'RFC reabierta', description: 'Vuelve al estado "En análisis".' });
    } catch (err: any) {
      toast({ title: 'Error al reabrir', description: err?.data?.error || err?.message, variant: 'destructive' });
    } finally { setSaving(false); }
  }

  const volver = () => navigate('/solicitudes-cambio');

  if (!rfc) return (
    <Pantalla>
      <PageHeader title="Solicitud de cambio" alVolver={volver} />
      {fallo ? (
        <div role="alert" className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border bg-destructive-soft px-4 py-3 text-sm text-destructive-soft-foreground lg:px-6">
          <div className="min-w-0">
            <p className="font-semibold">No se ha podido cargar la solicitud</p>
            <p>{fallo}</p>
          </div>
          <Button variant="outline" size="sm" className="text-foreground" onClick={load}>Reintentar</Button>
        </div>
      ) : (
        <p className="px-4 py-4 text-sm text-muted-foreground lg:px-6">Cargando la solicitud…</p>
      )}
    </Pantalla>
  );

  const hasChanges = Object.keys(draft).length > 0;
  const ceoApproval = rfc.approvals.find((a: any) => a.rol === 'ceo');
  const ceoMustSign = isCeo && rfc.estado === 'enviado_ceo' && ceoApproval && !ceoApproval.decision;

  function scrollToCeo() {
    const el = document.getElementById('rfc-approvals-section');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async function ceoQuickDecide(decision: Decision) {
    if (!rfc) return;
    // Atajo: hace scroll y abre el formulario de firma del CEO con la decisión preseleccionada.
    scrollToCeo();
    setTimeout(() => {
      // El ApprovalRow del CEO se identifica por data-rol="ceo"; lanzamos un evento custom.
      window.dispatchEvent(new CustomEvent('rfc-prefill-decision', { detail: { rol: 'ceo', decision } }));
    }, 400);
  }

  const puedeEnviar = isPm && !DECIDIDOS.includes(rfc.estado) && rfc.estado !== 'enviado_ceo';
  const puedeReabrir = isPm && DECIDIDOS.includes(rfc.estado);

  return (
    <Pantalla>
      <PageHeader
        title={rfc.titulo}
        subtitle={rfc.titulo}
        alVolver={volver}
        estado={<Badge variant={ESTADO_TONO[rfc.estado] || 'secondary'}>{ESTADO_LABELS[rfc.estado] || rfc.estado}</Badge>}
        actions={(
          <>
            <Button variant="ghost" size="icon" onClick={generatePdf} aria-label="PDF" title="Guardar como PDF">
              <FilePdf size={16} aria-hidden="true" />
            </Button>
            {puedeReabrir && (
              <Button variant="outline" onClick={() => setPregunta({ que: 'reabrir' })} disabled={saving} aria-label="Reabrir"
                title="Volver a abrir esta RFC para ajustar y reenviar al CEO">
                <ArrowCounterClockwise size={16} aria-hidden="true" /> <span className="max-sm:hidden">Reabrir</span>
              </Button>
            )}
            {puedeEnviar && (
              <Button variant={hasChanges ? 'outline' : 'default'} onClick={pedirEnvio} disabled={saving} aria-label="Enviar al CEO" title="Enviar al CEO">
                <PaperPlaneTilt size={16} aria-hidden="true" /> <span className="max-sm:hidden">Enviar al CEO</span>
              </Button>
            )}
            {hasChanges && (
              <Button onClick={save} disabled={saving} aria-label={saving ? 'Guardando…' : 'Guardar cambios'} title="Guardar cambios">
                <FloppyDisk size={16} aria-hidden="true" /> <span className="max-sm:hidden">{saving ? 'Guardando…' : 'Guardar cambios'}</span>
              </Button>
            )}
          </>
        )}
      />

      {/* Solo si soy quien decide y la solicitud espera mi firma: los botones llevan a la firma. */}
      {ceoMustSign ? (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 border-b border-border bg-info-soft px-4 py-3 text-sm text-info-soft-foreground lg:px-6">
          <div className="min-w-0 flex-[1_1_18rem]">
            <h2 className="text-sm font-semibold">Esta RFC espera tu firma como CEO</h2>
            <p>
              Revisa el análisis del PM y la propuesta. Cuando firmes, el RFC queda <strong>Aprobado / Rechazado / Diferido</strong> según tu decisión.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" className="text-foreground" onClick={() => ceoQuickDecide('a_favor')}>
              <CheckCircle size={16} aria-hidden="true" className="text-success" /> A favor
            </Button>
            <Button variant="outline" className="text-foreground" onClick={() => ceoQuickDecide('en_contra')}>
              <XCircle size={16} aria-hidden="true" className="text-destructive" /> Rechazar
            </Button>
            <Button variant="outline" className="text-foreground" onClick={() => ceoQuickDecide('diferir')}>
              <ClockClockwise size={16} aria-hidden="true" className="text-warning" /> Diferir
            </Button>
          </div>
        </div>
      ) : isPm && rfc.estado === 'enviado_ceo' && (
        <p className="border-b border-border bg-info-soft px-4 py-2.5 text-sm text-info-soft-foreground lg:px-6">Enviado al CEO — esperando firma</p>
      )}

      {/* De quién es y de qué proyecto. En el móvil el título de arriba se corta: aquí va entero. */}
      <div className="border-b border-border bg-card px-4 py-3 text-sm lg:px-6">
        <div className="mb-3 lg:hidden">
          <p className="font-semibold [overflow-wrap:anywhere]">{rfc.titulo}</p>
          <Badge variant={ESTADO_TONO[rfc.estado] || 'secondary'} className="mt-1 sm:hidden">{ESTADO_LABELS[rfc.estado] || rfc.estado}</Badge>
        </div>
        <div className="flex flex-wrap items-center gap-x-10 gap-y-3">
          <Persona nombre={rfc.solicitante_nombre} debajo={rfc.solicitante_email} />
          <Dato nombre="Código" valor={rfc.codigo_rfc} />
          <Dato nombre="Fecha" valor={new Date(rfc.fecha_solicitud).toLocaleDateString('es-ES')} />
          <Dato nombre="Proyecto" valor={rfc.proyecto_nombre || 'General (plataforma)'} />
        </div>
      </div>

      <Etapas etapas={etapasDe(rfc)} etiqueta="Por dónde va la solicitud" />

      {/* SECCIÓN 1: Datos del solicitante */}
      <Seccion titulo="1. Descripción del cambio (solicitante)"><div className={CUERPO}>
        <Texto label="Título" disabled={!canEditSolicitante} value={(getField('titulo') as string) || ''} onChange={(v) => setField('titulo', v)} />
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          <Checkbox label="Modifica alcance" disabled={!canEditSolicitante}
            checked={!!getField('modifica_alcance')}
            onChange={(v) => setField('modifica_alcance', v as any)} />
          <Checkbox label="Modifica cronograma" disabled={!canEditSolicitante}
            checked={!!getField('modifica_cronograma')}
            onChange={(v) => setField('modifica_cronograma', v as any)} />
          <Checkbox label="Modifica costos" disabled={!canEditSolicitante}
            checked={!!getField('modifica_costos')}
            onChange={(v) => setField('modifica_costos', v as any)} />
          <Checkbox label="Modifica riesgos" disabled={!canEditSolicitante}
            checked={!!getField('modifica_riesgos')}
            onChange={(v) => setField('modifica_riesgos', v as any)} />
        </div>
        <TextArea label="Descripción resumida" disabled={!canEditSolicitante}
          value={(getField('descripcion_resumida') as string) || ''}
          onChange={(v) => setField('descripcion_resumida', v as any)} />
        <TextArea label="Objetivo / intención" disabled={!canEditSolicitante}
          value={(getField('objetivo_intencion') as string) || ''}
          onChange={(v) => setField('objetivo_intencion', v as any)} />
        <TextArea label="Motivo de negocio" disabled={!canEditSolicitante}
          value={(getField('motivo_negocio') as string) || ''}
          onChange={(v) => setField('motivo_negocio', v as any)} />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <TextArea label="Beneficios KPI / marca" disabled={!canEditSolicitante}
            value={(getField('beneficios_kpi') as string) || ''}
            onChange={(v) => setField('beneficios_kpi', v as any)} />
          <TextArea label="Beneficios comerciales" disabled={!canEditSolicitante}
            value={(getField('beneficios_comercial') as string) || ''}
            onChange={(v) => setField('beneficios_comercial', v as any)} />
          <TextArea label="Beneficios operación" disabled={!canEditSolicitante}
            value={(getField('beneficios_operacion') as string) || ''}
            onChange={(v) => setField('beneficios_operacion', v as any)} />
        </div>
      </div></Seccion>

      {/* SECCIÓN 2: Parte técnica (PM) */}
      <Seccion titulo="2. Análisis técnico (Project Manager)" detalle={!canEditPM ? 'Solo el PM puede editar esta sección' : undefined}><div className={CUERPO}>
        <h3 className={SUBTITULO}>Opciones consideradas</h3>
        <OpcionesConsideradasEditor
          value={(getField('opciones_consideradas') as any) || []}
          onChange={(v) => setField('opciones_consideradas', v as any)}
          disabled={!canEditPM}
        />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <TextArea label="Impacto en alcance (WBS)" disabled={!canEditPM}
            value={(getField('impacto_alcance') as string) || ''}
            onChange={(v) => setField('impacto_alcance', v as any)} />
          <TextArea label="Impacto en tiempo" disabled={!canEditPM}
            value={(getField('impacto_tiempo') as string) || ''}
            onChange={(v) => setField('impacto_tiempo', v as any)} />
          <TextArea label="Impacto en costo" disabled={!canEditPM}
            value={(getField('impacto_costo') as string) || ''}
            onChange={(v) => setField('impacto_costo', v as any)} />
          <TextArea label="Riesgos (nuevos o aumentados) y mitigación" disabled={!canEditPM}
            value={(getField('impacto_riesgos') as string) || ''}
            onChange={(v) => setField('impacto_riesgos', v as any)} />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {canEditPM ? (
            <Field label="Recomendación PM" htmlFor="rfc-recomendacion">
              <select id="rfc-recomendacion"
                value={(getField('recomendacion_decision') as string) || ''}
                onChange={(e) => setField('recomendacion_decision', e.target.value as any)}
                className={cn(inputClass, 'h-9')}>
                <option value="">—</option>
                {Object.entries(RECOMENDACION).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Field>
          ) : <Dato nombre="Recomendación PM" valor={RECOMENDACION[rfc.recomendacion_decision || ''] || rfc.recomendacion_decision} />}
          <div className="md:col-span-2">
            <TextArea label="Justificación de la recomendación" disabled={!canEditPM}
              value={(getField('recomendacion_justif') as string) || ''}
              onChange={(v) => setField('recomendacion_justif', v as any)} />
          </div>
        </div>
        <h3 className={SUBTITULO}>Plan de implementación (si se aprueba)</h3>
        <TextArea label="Alcance / piloto" disabled={!canEditPM}
          value={(getField('plan_alcance') as string) || ''}
          onChange={(v) => setField('plan_alcance', v as any)} />
        <TextArea label="Hitos / fechas" disabled={!canEditPM}
          value={(getField('plan_hitos') as string) || ''}
          onChange={(v) => setField('plan_hitos', v as any)} />
        <TextArea label="Responsables" disabled={!canEditPM}
          value={(getField('plan_responsables') as string) || ''}
          onChange={(v) => setField('plan_responsables', v as any)} />
        <h3 className={SUBTITULO}>Línea base de versiones</h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Texto label="Versión Alcance" disabled={!canEditPM} placeholder="Ej. S-1.0"
            value={(getField('baseline_alcance') as string) || ''} onChange={(v) => setField('baseline_alcance', v as any)} />
          <Texto label="Versión Cronograma" disabled={!canEditPM} placeholder="Ej. T-1.0"
            value={(getField('baseline_cronograma') as string) || ''} onChange={(v) => setField('baseline_cronograma', v as any)} />
          <Texto label="Versión Costos" disabled={!canEditPM} placeholder="Ej. C-1.0"
            value={(getField('baseline_costos') as string) || ''} onChange={(v) => setField('baseline_costos', v as any)} />
        </div>
      </div></Seccion>

      {/* SECCIÓN 3: Aprobaciones CCB */}
      <div id="rfc-approvals-section" className="scroll-mt-20" />
      <Seccion titulo="3. Aprobaciones del CCB (firmas)" sinRelleno
        detalle="Cada miembro del CCB firma su decisión. Cuando el CEO firma, el RFC pasa a su estado final (Aprobado / Rechazado / Diferido).">
        <div className="mt-2 divide-y divide-border border-t border-border">
          {rfc.approvals.map((a) => (
            <ApprovalRow key={a.id} approval={a} rfcId={rfc.id}
              canSignAs={
                (a.rol === 'ceo' && isCeo) ||
                (a.rol === 'pm' && isPm) ||
                (a.rol === 'dev')
              }
              onSigned={(decision, firmaData, comentarios, timing) => approveAs(a.rol, decision, firmaData, comentarios, timing)}
            />
          ))}
        </div>
      </Seccion>

      {/* SECCIÓN 4: Adjuntos */}
      <Seccion titulo="4. Adjuntos" sinRelleno accion={(
        <Button variant="outline" size="sm" onClick={() => fileInputRef.current?.click()}>
          <Paperclip size={16} aria-hidden="true" /> Subir foto o PDF
        </Button>
      )}>
        <input ref={fileInputRef} type="file" onChange={handleFileUpload} className="hidden" accept="image/*,application/pdf" aria-label="Elegir la foto o el PDF" />
        {rfc.attachments.length === 0 ? (
          <p className="px-4 pb-4 text-sm text-muted-foreground lg:px-6">Sin adjuntos.</p>
        ) : (
          <ul className="mt-2 divide-y divide-border border-t border-border">
            {rfc.attachments.map((att) => (
              <li key={att.id} className="flex items-center gap-2 px-4 py-2 transition-colors hover:bg-muted/40 lg:px-6">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium" title={att.file_name}>{att.file_name}</p>
                  <p className="text-xs text-muted-foreground">
                    {att.mime_type} · {(att.size_bytes / 1024).toFixed(0)} KB ·{' '}
                    {new Date(att.uploaded_at).toLocaleString('es-ES')}
                  </p>
                </div>
                <Button asChild variant="outline" size="sm">
                  <a href={rfcApi.downloadAttachmentUrl(att.id)} target="_blank" rel="noreferrer" aria-label={`Descargar ${att.file_name}`}>
                    <DownloadSimple size={16} aria-hidden="true" /> <span className="max-sm:hidden">Descargar</span>
                  </a>
                </Button>
                <Button variant="ghost" size="icon" onClick={() => setPregunta({ que: 'adjunto', id: att.id, nombre: att.file_name })}
                  aria-label={`Eliminar ${att.file_name}`} title="Eliminar" className="hover:bg-destructive-soft hover:text-destructive-soft-foreground">
                  <Trash size={16} aria-hidden="true" />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Seccion>

      {/* Documento imprimible — invisible en pantalla, visible solo en @media print. */}
      <Suspense fallback={null}>
        <RfcPrintTemplate rfc={rfc} orgName={MARCA} />
      </Suspense>

      <ConfirmDialog
        open={pregunta?.que === 'enviar'}
        title="Enviar al CEO"
        message={`¿Enviar ${rfc.codigo_rfc} al CEO para revisión? Cambiará el estado a "Enviado al CEO" y se enviará email.`}
        confirmLabel="Enviar al CEO"
        onConfirm={sendToCeo}
        onCancel={() => setPregunta(null)}
      />
      <ConfirmDialog
        open={pregunta?.que === 'adjunto'}
        title="Eliminar adjunto"
        message={`¿Eliminar este adjunto?${pregunta?.que === 'adjunto' ? ` (${pregunta.nombre})` : ''}`}
        confirmLabel="Eliminar"
        tone="destructive"
        onConfirm={() => { if (pregunta?.que === 'adjunto') deleteAttachment(pregunta.id); }}
        onCancel={() => setPregunta(null)}
      />
      <PromptDialog
        open={pregunta?.que === 'reabrir'}
        title={`Reabrir ${rfc.codigo_rfc}`}
        message={'Se borra la firma del CEO y el RFC vuelve a "En análisis" para que el PM pueda ajustar y volver a enviar. Las firmas de PM y DEV se conservan en el historial.'}
        label="Motivo"
        multiline
        minLength={3}
        confirmLabel="Reabrir"
        onConfirm={handleReopen}
        onCancel={() => setPregunta(null)}
      />
    </Pantalla>
  );
}

const CUERPO = 'max-w-5xl space-y-4 pt-1';
const SUBTITULO = 'pt-2 text-sm font-semibold';

/** Un dato: su nombre en gris y el valor debajo. Lo que no se puede editar se lee así, no en un campo apagado. */
function Dato({ nombre, valor }: { nombre: string; valor?: ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-muted-foreground">{nombre}</p>
      <p className="whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{valor || '—'}</p>
    </div>
  );
}

interface CampoProps { label: string; value: string; onChange: (v: string) => void; disabled?: boolean; placeholder?: string }

function Texto({ label, value, onChange, disabled, placeholder }: CampoProps) {
  const id = useId();
  if (disabled) return <Dato nombre={label} valor={value} />;
  return (
    <Field label={label} htmlFor={id}>
      <input id={id} type="text" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className={cn(inputClass, 'h-9')} />
    </Field>
  );
}

function TextArea({ label, value, onChange, disabled }: CampoProps) {
  const id = useId();
  if (disabled) return <Dato nombre={label} valor={value} />;
  return (
    <Field label={label} htmlFor={id}>
      <textarea id={id} value={value} onChange={(e) => onChange(e.target.value)} rows={2} className={AREA} />
    </Field>
  );
}

function Checkbox({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className={`flex min-h-8 items-center gap-2 text-sm ${disabled ? '' : 'cursor-pointer'}`}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} disabled={disabled} className="h-4 w-4" />
      {label}
    </label>
  );
}

function OpcionesConsideradasEditor({ value, onChange, disabled }: { value: any[]; onChange: (v: any[]) => void; disabled?: boolean }) {
  function add() {
    onChange([...value, { opcion: '', descripcion: '', costo: '', tiempo: '', riesgos: '' }]);
  }
  function remove(i: number) {
    onChange(value.filter((_, idx) => idx !== i));
  }
  function update(i: number, patch: any) {
    onChange(value.map((v, idx) => (idx === i ? { ...v, ...patch } : v)));
  }
  if (disabled && value.length === 0) return <p className="text-sm text-muted-foreground">Sin opciones comparadas.</p>;
  return (
    <div className="space-y-3">
      {value.length > 0 && (
        <ul className="divide-y divide-border border-y border-border">
          {value.map((op, i) => (
            <li key={i} className="py-3">
              {disabled ? (
                <>
                  <p className="text-sm font-medium [overflow-wrap:anywhere]">{[op.opcion, op.descripcion].filter(Boolean).join(' · ') || '—'}</p>
                  <div className="mt-2 grid grid-cols-2 gap-3 md:grid-cols-4">
                    <Dato nombre="Costo" valor={op.costo} />
                    <Dato nombre="Tiempo" valor={op.tiempo} />
                    <Dato nombre="Riesgos" valor={op.riesgos} />
                    <Dato nombre="Comentarios" valor={op.comentarios} />
                  </div>
                </>
              ) : (
                <>
                  <div className="flex items-center gap-2">
                    <input placeholder="Opción (A / B / C)" aria-label={`Opción ${i + 1}: letra`}
                      value={op.opcion || ''} onChange={(e) => update(i, { opcion: e.target.value })}
                      className={cn(inputClass, 'h-9 !w-24 flex-none sm:!w-40')} />
                    <input placeholder="Descripción" aria-label={`Opción ${i + 1}: descripción`}
                      value={op.descripcion || ''} onChange={(e) => update(i, { descripcion: e.target.value })}
                      className={cn(inputClass, 'h-9 min-w-0 flex-1')} />
                    <Button variant="ghost" size="icon" onClick={() => remove(i)} aria-label={`Quitar la opción ${i + 1}`} title="Quitar"
                      className="flex-none hover:bg-destructive-soft hover:text-destructive-soft-foreground">
                      <Trash size={16} aria-hidden="true" />
                    </Button>
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-2 md:grid-cols-4">
                    {(['costo', 'tiempo', 'riesgos', 'comentarios'] as const).map((k) => {
                      const nombre = k[0].toUpperCase() + k.slice(1);
                      return (
                        <input key={k} placeholder={nombre} aria-label={`Opción ${i + 1}: ${k}`}
                          value={op[k] || ''} onChange={(e) => update(i, { [k]: e.target.value })} className={cn(inputClass, 'h-9')} />
                      );
                    })}
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {!disabled && (
        <Button variant="outline" size="sm" onClick={add}><Plus size={16} aria-hidden="true" /> Añadir opción</Button>
      )}
    </div>
  );
}

function ApprovalRow({ approval, rfcId, canSignAs, onSigned }: {
  approval: any;
  rfcId: number;
  canSignAs: boolean;
  onSigned: (decision: Decision, firmaData?: string, comentarios?: string, timing?: Timing) => void;
}) {
  const [showForm, setShowForm] = useState(false);
  const [decision, setDecision] = useState<Decision>('a_favor');
  const [cuando, setCuando] = useState<Timing>('futuro');
  const [firma, setFirma] = useState<string | null>(null);
  const [comentarios, setComentarios] = useState('');
  const [savedSignature, setSavedSignature] = useState<string | null>(null);
  const isSigned = approval.decision != null;
  // Solo quien decide, y si es a favor, dice cuándo se hace.
  const pideCuando = approval.rol === 'ceo' && decision === 'a_favor';

  // Lazy load signature when expanding a signed approval.
  useEffect(() => {
    if (showForm && isSigned && approval.has_firma && !savedSignature) {
      rfcApi.getSignature(approval.id).then((r: any) => setSavedSignature(r?.data?.firma_data || null)).catch(() => {});
    }
  }, [showForm, isSigned, approval.has_firma, approval.id, savedSignature]);

  // El banner del CEO en la parte superior despacha 'rfc-prefill-decision' con
  // {rol, decision}. Si el evento es para nuestro rol y aún no estamos firmados,
  // abrimos el form y preseleccionamos la decisión.
  useEffect(() => {
    function handler(ev: any) {
      const d = ev?.detail;
      if (!d || d.rol !== approval.rol || isSigned || !canSignAs) return;
      setDecision(d.decision);
      setShowForm(true);
    }
    window.addEventListener('rfc-prefill-decision', handler as EventListener);
    return () => window.removeEventListener('rfc-prefill-decision', handler as EventListener);
  }, [approval.rol, isSigned, canSignAs]);

  return (
    <div className="px-4 py-3 lg:px-6">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="min-w-0 flex-[1_1_10rem]">
          {isSigned
            ? <Persona nombre={approval.user_nombre} sinNombre="—" debajo={ROL_LABELS[approval.rol]} />
            : <span className="text-sm font-medium">{ROL_LABELS[approval.rol]}</span>}
        </div>
        <div className="flex items-center gap-2">
          {isSigned
            ? <Badge variant={DECISION_TONO[approval.decision] || 'secondary'}>{DECISION_LABELS[approval.decision]}</Badge>
            : <Badge variant="secondary">Pendiente</Badge>}
          {isSigned ? (
            <Button variant="ghost" size="sm" onClick={() => setShowForm(!showForm)} aria-expanded={showForm}>
              {showForm ? 'Ocultar' : 'Ver detalle'}
            </Button>
          ) : canSignAs && (
            <Button variant="outline" size="sm" onClick={() => setShowForm(!showForm)} aria-expanded={showForm}>
              {showForm ? 'Cancelar' : 'Firmar mi decisión'}
            </Button>
          )}
        </div>
      </div>

      {showForm && (
        <div className="max-w-xl space-y-3 pt-3">
          {isSigned ? (
            <>
              <p className="text-sm text-muted-foreground">
                Firmado por <strong>{approval.user_nombre}</strong> · {approval.firma_at && new Date(approval.firma_at).toLocaleString('es-ES')}
              </p>
              {approval.comentarios && (
                <p className="text-sm [overflow-wrap:anywhere]">«{approval.comentarios}»</p>
              )}
              {savedSignature ? (
                <img src={savedSignature} alt="Firma" className="max-w-full rounded border border-border bg-white sm:max-w-xs" />
              ) : (
                <p className="text-sm text-muted-foreground">Sin firma gráfica registrada.</p>
              )}
            </>
          ) : (
            <>
              <Segmentado etiqueta="Tu decisión" opciones={DECISIONES} valor={decision} onCambiar={(d) => setDecision(d as Decision)} alto="h-8" />
              {pideCuando && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                  <span className="text-sm text-muted-foreground">¿Cuándo se realiza?</span>
                  <Segmentado etiqueta="¿Cuándo se realiza?" opciones={CUANDO} valor={cuando} onCambiar={(c) => setCuando(c as Timing)} alto="h-8" />
                  <span className="basis-full text-xs text-muted-foreground">
                    {cuando === 'inmediato' ? 'Se empieza ahora.' : 'Queda aprobada para hacer después.'}
                  </span>
                </div>
              )}
              <Suspense fallback={<div className="h-40 animate-pulse rounded bg-muted/40" />}>
                <SignaturePad value={firma} onChange={setFirma} />
              </Suspense>
              <textarea value={comentarios} onChange={(e) => setComentarios(e.target.value)} placeholder="Comentarios opcionales…" aria-label="Comentarios" rows={2} className={AREA} />
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <Button
                  onClick={() => { onSigned(decision, firma || undefined, comentarios || undefined, pideCuando ? cuando : undefined); setShowForm(false); }}
                  disabled={!firma}>
                  Registrar firma
                </Button>
                {!firma && <p className="text-xs text-muted-foreground">Dibuja tu firma para activar el botón.</p>}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
