import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Dialogo from '@/shared/components/ui/Dialogo';
import { Button } from '@/shared/components/ui/button';
import { Tabla, Th, Td, Fila } from '@/shared/components/ui/Tabla';
import { toast } from '@/shared/hooks/useToast';
import { automatizacionesApi, type Ejecucion, type Estado, type Regla } from '../api/automatizaciones.api';

const ESTADOS: Record<Estado, string> = {
  pendiente: 'En cola', enviando: 'Enviando', enviado: 'Enviado', ensayo: 'Ensayo', omitido: 'No se envió', fallido: 'Falló',
};
export const cuando = (iso: string) =>
  new Date(iso).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

export default function HistorialDialogo({ projectId, regla, puedeEditar, onCerrar }: {
  projectId: number; regla: Regla; puedeEditar: boolean; onCerrar: () => void;
}) {
  const [filas, setFilas] = useState<Ejecucion[] | null>(null);
  const [fallo, setFallo] = useState(false);
  const [enviando, setEnviando] = useState<number | null>(null);
  const cargar = useCallback(async () => {
    try {
      const r = await automatizacionesApi.ejecuciones(projectId, regla.id);
      setFilas(Array.isArray(r?.data) ? r.data : []);
      setFallo(false);
    } catch { setFallo(true); }
  }, [projectId, regla.id]);
  useEffect(() => { cargar(); }, [cargar]);

  async function reintentar(id: number) {
    setEnviando(id);
    try { await automatizacionesApi.reintentar(projectId, id); } catch (err) {
      const e = err as { data?: { error?: string } };
      toast({ title: 'No se pudo reintentar', description: e?.data?.error, variant: 'destructive' });
    }
    await cargar();
    setEnviando(null);
  }

  return (
    <Dialogo open onClose={onCerrar} titulo="Historial" ayuda={`${regla.nombre}: los últimos 50`} ancho="4xl" cancelar="Cerrar">
      {fallo && <p className="text-sm">No se ha podido leer el historial. <Button variant="outline" onClick={cargar}>Reintentar</Button></p>}
      {!fallo && !filas && <p className="text-sm text-muted-foreground">Cargando…</p>}
      {!fallo && filas && !filas.length && <p className="text-sm text-muted-foreground">Todavía no ha actuado con ningún prospecto.</p>}
      {!fallo && !!filas?.length && (
        <Tabla>
          <thead><tr><Th>Prospecto</Th><Th>Cuándo</Th><Th>Resultado</Th><Th>Asunto o motivo</Th></tr></thead>
          <tbody>
            {filas.map((f) => (
              <Fila key={f.id}>
                <Td><Link className="text-primary hover:underline" to={`/prospectos/${f.lead_id}`}>{f.prospecto || `#${f.lead_id}`}</Link></Td>
                <Td>{cuando(f.created_at)}</Td>
                <Td className={f.estado === 'fallido' ? 'text-destructive' : undefined}>
                  {ESTADOS[f.estado]}
                  {puedeEditar && f.estado === 'fallido' && (
                    <Button variant="ghost" className="ml-2" disabled={enviando !== null} onClick={() => reintentar(f.id)}>Reintentar</Button>
                  )}
                </Td>
                <Td className="whitespace-normal">
                  {f.asunto}
                  {f.motivo && <span className="block text-xs text-muted-foreground">{f.motivo}</span>}
                </Td>
              </Fila>
            ))}
          </tbody>
        </Tabla>
      )}
    </Dialogo>
  );
}
