import { useState, useEffect, useCallback, useRef } from 'react';
import { FilePdf, Receipt, Certificate, Download, Trash, Eye, X, ArrowsOut, Copy, ArrowsClockwise, ListMagnifyingGlass, EnvelopeSimple } from '@phosphor-icons/react';
import { useProjectContext } from '@/contexts/ProjectContext';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from '@/shared/hooks/useToast';
import { documentsApi, type CrmDocument, type DocumentType } from '../api/documents.api';
import ConfirmDialog from '@/shared/components/ui/ConfirmDialog';
import PageHeader from '@/shared/components/ui/PageHeader';
import EmptyState from '@/shared/components/ui/EmptyState';
import InvoiceForm, { type InvoiceFormValues } from '../components/InvoiceForm';
import CertificateForm from '../components/CertificateForm';
import AuditDrawer from '../components/AuditDrawer';
import { getAccessToken } from '@/shared/api/client';
import { Pantalla } from '@/shared/components/ui/Seccion';
import Pestanas from '@/shared/components/ui/Pestanas';
import { Fila, Tabla, Td, Th } from '@/shared/components/ui/Tabla';
import { Button } from '@/shared/components/ui/button';

type TabKey = 'list' | 'invoice' | 'certificate';

const TABS: ReadonlyArray<{ key: TabKey; label: string }> = [
  { key: 'list', label: 'Historial' },
  { key: 'certificate', label: 'Nuevo Certificado' },
];

const TYPE_LABEL: Record<DocumentType, string> = { invoice: 'Factura', certificate: 'Certificado' };

interface PreviewModalProps {
  doc: CrmDocument;
  onClose: () => void;
}

// ─── Modal de previsualización ────────────────────────────────────────────────
function PreviewModal({ doc, onClose }: PreviewModalProps) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [html, setHtml] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function load() {
      try {
        const baseUrl = (import.meta.env.BASE_URL || '/crm/').replace(/\/$/, '');
        const token = getAccessToken() || '';
        const res = await fetch(`${baseUrl}/api/documents/preview`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ type: doc.type, data: doc.data }),
        });
        if (!res.ok) {
          // Backend respondió error — NO inyectamos el body (puede ser HTML/JSON
          // y se renderizaría en el iframe con riesgo XSS).
          setHtml(`<p style="padding:2rem;color:#dc2626;font-family:sans-serif">Error ${res.status} al generar la previsualización.</p>`);
          return;
        }
        const text = await res.text();
        setHtml(text);
      } catch {
        setHtml('<p style="padding:2rem;color:red">Error al cargar la previsualización</p>');
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [doc]);

  useEffect(() => {
    if (!html || !iframeRef.current) return;
    const iframe = iframeRef.current;
    const doc2 = iframe.contentDocument || iframe.contentWindow?.document;
    if (!doc2) return;
    doc2.open();
    doc2.write(html);
    doc2.close();
  }, [html]);

  function openNewTab() {
    const blob = new Blob([html], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    window.open(url, '_blank');
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="doc-preview-title" className="bg-card rounded-lg border border-border flex flex-col w-full max-w-5xl max-h-[92vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-border shrink-0">
          <div className="flex items-center gap-3">
            <FilePdf size={18} className="text-primary" />
            <span id="doc-preview-title" className="font-semibold text-sm">{doc.number}</span>
            <span className="text-xs text-muted-foreground">{TYPE_LABEL[doc.type]}</span>
            {doc.client_nombre && (
              <span className="text-xs text-muted-foreground">— {doc.client_nombre}</span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button
              onClick={openNewTab}
              aria-label="Abrir previsualización en pestaña nueva"
              variant="outline"
              title="Abrir en pestaña nueva"
            >
              <ArrowsOut size={13} /> <span className="hidden sm:inline">Pantalla completa</span>
            </Button>
            <Button
              onClick={onClose}
              aria-label="Cerrar previsualización"
              variant="ghost" size="icon" className="h-7 w-7"
            >
              <X size={16} />
            </Button>
          </div>
        </div>

        {/* Preview */}
        <div className="flex-1 overflow-hidden relative bg-muted/30">
          {loading && (
            <div className="absolute inset-0 flex items-center justify-center">
              <div className="w-6 h-6 border-2 border-primary/30 border-t-primary rounded-full animate-spin" />
            </div>
          )}
          <iframe
            ref={iframeRef}
            className="w-full h-full border-0"
            style={{ minHeight: '70vh' }}
            title="Previsualización del documento"
          />
        </div>
      </div>
    </div>
  );
}

// ─── Página principal ─────────────────────────────────────────────────────────
export default function DocumentsPage() {
  const { activeProject } = useProjectContext();
  const { user } = useAuth();
  const role = (user as { role?: string } | null)?.role;
  const isSuperadmin = role === 'superadmin';
  const [tab, setTab] = useState<TabKey>('list');
  const [docs, setDocs] = useState<CrmDocument[]>([]);
  const [loading, setLoading] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<CrmDocument | null>(null);
  const [downloading, setDownloading] = useState<number | null>(null);
  const [regenerating, setRegenerating] = useState<number | null>(null);
  const [resending, setResending] = useState<number | null>(null);
  const [auditing, setAuditing] = useState<CrmDocument | null>(null);
  const [previewing, setPreviewing] = useState<CrmDocument | null>(null);
  const [duplicateSeed, setDuplicateSeed] = useState<Partial<InvoiceFormValues> | null>(null);

  function handleDuplicate(doc: CrmDocument): void {
    if (doc.type !== 'invoice') {
      toast({ title: 'Sólo se pueden duplicar facturas por ahora' });
      return;
    }
    // El doc.data tiene shape arbitrario — extraemos los campos del form
    const d = doc.data as Record<string, unknown>;
    setDuplicateSeed({
      cliente_nombre: (d.cliente_nombre as string) || (d.client_nombre as string) || '',
      cliente_dni: (d.cliente_dni as string) || (d.client_dni as string) || '',
      cliente_direccion: (d.cliente_direccion as string) || (d.client_direccion as string) || '',
      lineas: (d.lineas as InvoiceFormValues['lineas']) || [{ descripcion: '', cantidad: 1, precio: '' }],
      iva_pct: (d.iva_pct as number) ?? 21,
      iva_exento: (d.iva_exento as boolean) ?? true,
      // fecha no se duplica (siempre se usa hoy)
    });
    setTab('invoice');
    toast({ title: `Duplicando ${doc.number}`, description: 'Revisa los datos y genera la nueva factura' });
  }

  const load = useCallback(async () => {
    if (!activeProject?.id) return;
    setLoading(true);
    try {
      const res = await documentsApi.list(activeProject.id);
      if (res.success) {
        const data = res.data as CrmDocument[];
        setDocs(Array.isArray(data) ? data : []);
      }
    } catch (err: any) {
      toast({
        title: 'Error cargando documentos',
        description: err?.data?.error || err.message || 'No se pudo conectar con el servidor.',
        variant: 'destructive',
      });
    }
    finally { setLoading(false); }
  }, [activeProject?.id]);

  useEffect(() => { load(); }, [load]);

  async function handleDownload(doc: CrmDocument): Promise<void> {
    if (!activeProject?.id) return;
    setDownloading(doc.id);
    try {
      const baseUrl = (import.meta.env.BASE_URL || '/crm/').replace(/\/$/, '');
      const token = getAccessToken() || '';
      const res = await fetch(`${baseUrl}/api/documents/${doc.id}/download?projectId=${activeProject.id}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error('Error al descargar');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${doc.number}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      toast({ title: 'Error al descargar', variant: 'destructive' });
    } finally { setDownloading(null); }
  }

  async function handleResendEmail(doc: CrmDocument): Promise<void> {
    if (!activeProject?.id) return;
    setResending(doc.id);
    try {
      const res = await documentsApi.resendEmail(doc.id, activeProject.id);
      if (res.success && res.data) {
        toast({ title: 'Email enviado', description: res.data.to });
      }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'No se pudo enviar';
      toast({ title: 'Error', description: msg, variant: 'destructive' });
    } finally { setResending(null); }
  }

  async function handleRegenerate(doc: CrmDocument): Promise<void> {
    if (!activeProject?.id) return;
    setRegenerating(doc.id);
    try {
      const res = await documentsApi.regenerate(doc.id, activeProject.id);
      if (res.success) {
        toast({ title: 'PDF regenerado', description: doc.number });
        load();
      }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'No se pudo regenerar';
      toast({ title: 'Error', description: msg, variant: 'destructive' });
    } finally { setRegenerating(null); }
  }

  async function doDelete(): Promise<void> {
    if (!pendingDelete || !activeProject?.id) return;
    try {
      await documentsApi.remove(pendingDelete.id, activeProject.id);
      toast({ title: 'Documento eliminado' });
      load();
    } catch {
      toast({ title: 'Error al eliminar', variant: 'destructive' });
    } finally { setPendingDelete(null); }
  }

  function onGenerated(): void {
    setTab('list');
    setDuplicateSeed(null);
    load();
  }

  return (
    <Pantalla>
      <PageHeader
        title="Certificados"
        subtitle={`Certificados y diplomas de ${activeProject?.nombre || ''}. Las facturas se emiten en Finanzas → Facturación.`}
        actions={
          <>
            <Button
              type="button"
              onClick={() => setTab('certificate')}
              variant="outline"
            >
              <Certificate size={15} /> <span className="hidden sm:inline">Nuevo</span> Certificado
            </Button>
          </>
        }
      />

      {/* Tabs */}
      <Pestanas
        etiqueta="Documentos"
        activa={tab}
        onCambiar={(k) => {
          setTab(k);
          if (k !== 'invoice') setDuplicateSeed(null);
        }}
        pestanas={TABS.map((t) => ({ clave: t.key, texto: t.label }))}
        className="px-4 lg:px-6"
      />

      {/* Historial */}
      {tab === 'list' && (
        <div>
          {loading ? (
            <div className="flex justify-center py-16">
              <div className="w-6 h-6 border-2 border-primary/30 border-t-primary rounded-full animate-spin" />
            </div>
          ) : docs.length === 0 ? (
            <EmptyState
              icon={FilePdf}
              title="Sin documentos aún"
              description="Genera tu primera factura o certificado para verlos aquí."
            />
          ) : (
            <>
              {/* Desktop table */}
              <div className="hidden md:block overflow-x-auto">
                <Tabla envolver={false}>
                  <thead>
                    <tr>
                      <Th>Número</Th>
                      <Th>Tipo</Th>
                      <Th>Cliente / Alumno</Th>
                      <Th>Fecha</Th>
                      <Th><span className="sr-only">Acciones</span></Th>
                    </tr>
                  </thead>
                  <tbody>
                    {docs.map(doc => (
                      <Fila key={doc.id}>
                        <Td className="font-mono text-xs font-semibold">{doc.number}</Td>
                        <Td>
                          <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-px text-xs font-medium gap-1 ${
                            doc.type === 'invoice'
                              ? 'bg-info-soft text-info-soft-foreground'
                              : 'bg-warning-soft text-warning-soft-foreground'
                          }`}>
                            {doc.type === 'invoice' ? <Receipt size={11} /> : <Certificate size={11} />}
                            {TYPE_LABEL[doc.type]}
                          </span>
                        </Td>
                        <Td className="text-muted-foreground">
                          {/* Un nombre largo se corta: empujaba la fecha y las acciones fuera de la pantalla. */}
                          <div className="max-w-[260px] truncate" title={doc.client_nombre || undefined}>{doc.client_nombre || '—'}</div>
                        </Td>
                        <Td className="text-muted-foreground text-xs">
                          {new Date(doc.created_at).toLocaleDateString('es-ES')}
                        </Td>
                        <Td>
                          <div className="flex items-center gap-1 justify-end">
                            <Button
                              type="button"
                              onClick={() => setPreviewing(doc)}
                              aria-label={`Previsualizar ${doc.number}`}
                              variant="ghost" size="icon" className="h-7 w-7 hover:text-primary"
                              title="Previsualizar"
                            >
                              <Eye size={14} />
                            </Button>
                            <Button
                              type="button"
                              onClick={() => handleDownload(doc)}
                              disabled={downloading === doc.id}
                              aria-label={`Descargar PDF ${doc.number}`}
                              variant="ghost" size="icon" className="h-7 w-7"
                              title="Descargar PDF"
                            >
                              <Download size={14} />
                            </Button>
                            {doc.type === 'invoice' && (
                              <Button
                                type="button"
                                onClick={() => handleDuplicate(doc)}
                                aria-label={`Duplicar ${doc.number}`}
                                variant="ghost" size="icon" className="h-7 w-7 hover:text-primary"
                                title="Duplicar como nueva factura"
                              >
                                <Copy size={14} />
                              </Button>
                            )}
                            <Button
                              type="button"
                              onClick={() => handleRegenerate(doc)}
                              disabled={regenerating === doc.id}
                              aria-label={`Regenerar PDF ${doc.number}`}
                              variant="ghost" size="icon" className="h-7 w-7 hover:text-warning-soft-foreground"
                              title="Regenerar PDF desde datos guardados"
                            >
                              <ArrowsClockwise size={14} className={regenerating === doc.id ? 'animate-spin' : ''} />
                            </Button>
                            <Button
                              type="button"
                              onClick={() => handleResendEmail(doc)}
                              disabled={resending === doc.id}
                              aria-label={`Reenviar por email ${doc.number}`}
                              variant="ghost" size="icon" className="h-7 w-7 hover:text-cyan-500"
                              title="Reenviar por email al cliente/alumno"
                            >
                              <EnvelopeSimple size={14} className={resending === doc.id ? 'animate-pulse' : ''} />
                            </Button>
                            {isSuperadmin && (
                              <Button
                                type="button"
                                onClick={() => setAuditing(doc)}
                                aria-label={`Ver auditoría de ${doc.number}`}
                                variant="ghost" size="icon" className="h-7 w-7 hover:text-info-soft-foreground"
                                title="Ver historial de auditoría"
                              >
                                <ListMagnifyingGlass size={14} />
                              </Button>
                            )}
                            <Button
                              type="button"
                              onClick={() => setPendingDelete(doc)}
                              aria-label={`Eliminar ${doc.number}`}
                              variant="ghost" size="icon" className="h-7 w-7 hover:bg-destructive-soft hover:text-destructive"
                              title="Eliminar"
                            >
                              <Trash size={14} />
                            </Button>
                          </div>
                        </Td>
                      </Fila>
                    ))}
                  </tbody>
                </Tabla>
              </div>

              {/* Mobile cards */}
              <div className="md:hidden">
                {docs.map(doc => (
                  <div key={doc.id} className="flex items-start gap-3 border-b border-border/60 py-3 px-4 lg:px-6">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1 flex-wrap">
                        <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-px text-xs font-medium gap-1 ${
                          doc.type === 'invoice'
                            ? 'bg-info-soft text-info-soft-foreground'
                            : 'bg-warning-soft text-warning-soft-foreground'
                        }`}>
                          {doc.type === 'invoice' ? <Receipt size={10} /> : <Certificate size={10} />}
                          {TYPE_LABEL[doc.type]}
                        </span>
                        <span className="font-mono text-xs font-semibold">{doc.number}</span>
                      </div>
                      <p className="text-sm truncate">{doc.client_nombre || '—'}</p>
                      <p className="text-xs text-muted-foreground">
                        {new Date(doc.created_at).toLocaleDateString('es-ES')}
                      </p>
                    </div>
                    <div className="flex flex-col gap-1 flex-shrink-0">
                      <Button
                        type="button"
                        onClick={() => setPreviewing(doc)}
                        aria-label={`Previsualizar ${doc.number}`}
                        variant="ghost" size="icon" className="h-7 w-7"
                      >
                        <Eye size={13} />
                      </Button>
                      <Button
                        type="button"
                        onClick={() => handleDownload(doc)}
                        disabled={downloading === doc.id}
                        aria-label={`Descargar PDF ${doc.number}`}
                        variant="ghost" size="icon" className="h-7 w-7"
                      >
                        <Download size={13} />
                      </Button>
                      {doc.type === 'invoice' && (
                        <Button
                          type="button"
                          onClick={() => handleDuplicate(doc)}
                          aria-label={`Duplicar ${doc.number}`}
                          variant="ghost" size="icon" className="h-7 w-7 hover:text-primary"
                        >
                          <Copy size={13} />
                        </Button>
                      )}
                      <Button
                        type="button"
                        onClick={() => setPendingDelete(doc)}
                        aria-label={`Eliminar ${doc.number}`}
                        variant="ghost" size="icon" className="h-7 w-7 hover:bg-destructive-soft hover:text-destructive"
                      >
                        <Trash size={13} />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {tab === 'invoice' && <InvoiceForm onGenerated={onGenerated} initialValues={duplicateSeed || undefined} />}
      {tab === 'certificate' && <CertificateForm onGenerated={onGenerated} />}

      {/* Modal preview */}
      {previewing && (
        <PreviewModal doc={previewing} onClose={() => setPreviewing(null)} />
      )}

      {/* Audit drawer (solo superadmin) */}
      {auditing && isSuperadmin && activeProject?.id && (
        <AuditDrawer doc={auditing} projectId={activeProject.id} onClose={() => setAuditing(null)} />
      )}

      <ConfirmDialog
        open={!!pendingDelete}
        title="¿Eliminar documento?"
        message={`Se eliminará ${pendingDelete?.number} permanentemente.`}
        tone="destructive"
        confirmLabel="Eliminar"
        onConfirm={doDelete}
        onCancel={() => setPendingDelete(null)}
      />
    </Pantalla>
  );
}
