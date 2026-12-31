import { useCallback, useState } from 'react';
import { useDropzone } from 'react-dropzone';
import { useDossiers } from '../hooks/useDossiers';
import { Button } from '@/shared/components/ui/button';
import { Badge } from '@/shared/components/ui/badge';
import { Progress } from '@/shared/components/ui/progress';
import { Seccion } from '@/shared/components/ui/Seccion';
import { Accordion, AccordionItem, AccordionTrigger, AccordionContent } from '@/shared/components/ui/accordion';
import { UploadSimple, FileText, DownloadSimple, WarningCircle, Eye, EyeSlash } from '@phosphor-icons/react';
import { getDossierUrl } from '../api/dossiers.api';
import usePermission from '@/shared/hooks/usePermission';

function formatBytes(bytes) {
  if (!bytes) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(dateStr) {
  return new Date(dateStr).toLocaleDateString('es-ES', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });
}

export default function DossierPanel({ productId, projectId }) {
  const {
    history, activeDossier, loading, uploading, uploadProgress, error,
    upload, download,
  } = useDossiers(productId, projectId);

  // Subir pide `dossiers.upload` en el servidor: sin él, la zona de subida no
  // sale (antes se veía y el servidor lo rechazaba).
  const { can } = usePermission();
  const puedeSubir = can('dossiers.upload');
  const [pendingFile, setPendingFile] = useState(null);
  const [uploadError, setUploadError] = useState(null);
  // CRM-149: preview inline del PDF activo (presigned URL en iframe).
  const [previewUrl, setPreviewUrl] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  async function togglePreview() {
    if (previewUrl) {
      setPreviewUrl(null);
      return;
    }
    if (!activeDossier) return;
    setPreviewLoading(true);
    try {
      const { url } = await getDossierUrl(activeDossier.id, projectId);
      setPreviewUrl(url);
    } catch {
      setUploadError('No se pudo generar la previsualizacion');
    } finally {
      setPreviewLoading(false);
    }
  }

  const onDrop = useCallback((acceptedFiles, rejectedFiles) => {
    setUploadError(null);
    if (rejectedFiles.length > 0) {
      setUploadError('Solo se permiten archivos PDF');
      return;
    }
    if (acceptedFiles.length > 0) {
      setPendingFile(acceptedFiles[0]);
    }
  }, []);

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: { 'application/pdf': ['.pdf'] },
    maxFiles: 1,
    disabled: uploading || !puedeSubir,
  });

  async function handleUpload() {
    if (!pendingFile) return;
    setUploadError(null);
    try {
      await upload(pendingFile);
      setPendingFile(null);
    } catch {
      setUploadError('Error al subir el archivo');
    }
  }

  return (
    <Seccion titulo="Dossier PDF" data-recorrido="producto-dossier" sinRelleno className="[&>div:last-child]:pb-4">
      {activeDossier && (
        <div className="lg:px-2">
          <div className="flex flex-wrap items-center gap-3 p-4">
            <FileText size={20} aria-hidden="true" className="shrink-0 text-muted-foreground" />
            <div className="flex-1 min-w-[10rem]">
              <p className="font-medium truncate" title={activeDossier.filename_original}>{activeDossier.filename_original}</p>
              <p className="text-xs text-muted-foreground">
                v{activeDossier.version} &middot; {formatBytes(activeDossier.size_bytes)} &middot;
                Subido por {activeDossier.subido_por_nombre} el {formatDate(activeDossier.created_at)}
              </p>
            </div>
            <Button variant="outline" size="sm" onClick={togglePreview} disabled={previewLoading}>
              {previewUrl
                ? <><EyeSlash size={16} aria-hidden="true" /> Ocultar</>
                : <><Eye size={16} aria-hidden="true" /> {previewLoading ? 'Cargando…' : 'Ver'}</>
              }
            </Button>
            <Button variant="outline" size="sm" onClick={() => download(activeDossier.id)}>
              <DownloadSimple size={16} aria-hidden="true" /> Descargar
            </Button>
          </div>
          {previewUrl && (
            <iframe
              src={previewUrl}
              title={`Preview ${activeDossier.filename_original}`}
              className="w-full h-[60vh] border-t bg-muted/40"
            />
          )}
        </div>
      )}

      {!puedeSubir && !activeDossier && !loading && (
        <p className="px-4 py-1 text-sm text-muted-foreground lg:px-6">Este producto todavía no tiene dossier.</p>
      )}

      {puedeSubir && <div
        data-recorrido="producto-subir"
        {...getRootProps({ role: 'button', 'aria-label': 'Subir un dossier en PDF (arrástralo aquí o pulsa Intro para elegirlo)' })}
        className={`mx-4 mt-1 flex flex-col items-center justify-center rounded-lg border border-dashed px-4 py-5 text-center text-sm cursor-pointer lg:mx-6 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
          isDragActive ? 'border-primary bg-info-soft' : 'border-border hover:border-primary hover:bg-muted/40'
        } ${uploading ? 'opacity-50 pointer-events-none' : ''}`}
      >
        <input {...getInputProps({ 'aria-label': 'Elegir el PDF del dossier' })} />
        <UploadSimple size={20} aria-hidden="true" className="mb-2 text-muted-foreground" />
        {isDragActive ? (
          <p className="text-primary font-medium">Suelta el PDF aquí</p>
        ) : (
          <>
            <p className="font-medium">Arrastra un archivo PDF o haz clic para seleccionar</p>
            <p className="mt-0.5 text-xs text-muted-foreground">Solo PDF, máximo 20 MB</p>
          </>
        )}
      </div>}

      {puedeSubir && pendingFile && !uploading && (
        <div className="flex items-center gap-2 px-4 py-3 lg:px-6">
          <FileText size={16} aria-hidden="true" className="shrink-0 text-muted-foreground" />
          <span className="flex-1 truncate text-sm" title={pendingFile.name}>{pendingFile.name}</span>
          <Button size="sm" onClick={handleUpload}>Subir</Button>
          <Button size="sm" variant="ghost" onClick={() => setPendingFile(null)}>Cancelar</Button>
        </div>
      )}

      {uploading && (
        <div className="space-y-1.5 px-4 py-3 lg:px-6">
          <Progress className="h-1.5" value={uploadProgress} />
          <p className="text-sm text-muted-foreground">Subiendo… {uploadProgress}%</p>
        </div>
      )}

      {(error || uploadError) && (
        <div role="alert" className="mt-3 flex items-center gap-2 bg-destructive-soft px-4 py-2.5 text-sm text-destructive-soft-foreground lg:px-6">
          <WarningCircle size={16} aria-hidden="true" className="shrink-0" />
          <span>{error || uploadError}</span>
        </div>
      )}

      {history.length > 1 && (
        <Accordion type="single" collapsible className="px-4 lg:px-6">
          <AccordionItem value="history" className="border-b-0">
            <AccordionTrigger className="py-3 text-sm">Historial de versiones ({history.length})</AccordionTrigger>
            <AccordionContent>
              <div className="divide-y divide-border">
                {history.map((dossier) => (
                  <div key={dossier.id} className="flex items-center gap-3 py-2">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm truncate">
                        {dossier.filename_original}
                        {dossier.active && <Badge className="ml-2" variant="exito">Activa</Badge>}
                        {!dossier.active && <Badge className="ml-2" variant="secondary">Inactiva</Badge>}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        v{dossier.version} &middot; {formatBytes(dossier.size_bytes)} &middot;
                        {dossier.subido_por_nombre} &middot; {formatDate(dossier.created_at)}
                      </p>
                    </div>
                    <Button variant="ghost" size="icon" onClick={() => download(dossier.id)}
                      aria-label={`Descargar la versión ${dossier.version}`} title="Descargar">
                      <DownloadSimple size={16} aria-hidden="true" />
                    </Button>
                  </div>
                ))}
              </div>
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      )}

      {loading && <p className="px-4 py-2 text-sm text-muted-foreground lg:px-6">Cargando historial…</p>}
    </Seccion>
  );
}
