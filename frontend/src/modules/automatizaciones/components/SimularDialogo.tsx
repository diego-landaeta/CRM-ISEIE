import { useCallback, useEffect, useState } from 'react';
import Dialogo from '@/shared/components/ui/Dialogo';
import { Button } from '@/shared/components/ui/button';
import { Tabla, Th, Td, Fila } from '@/shared/components/ui/Tabla';
import { automatizacionesApi, type Regla, type Simulacion } from '../api/automatizaciones.api';
import { cuando } from './HistorialDialogo';

/** La prueba en seco: qué haría con los últimos prospectos del campus. No envía ni apunta nada. */
export default function SimularDialogo({ projectId, regla, onCerrar }: { projectId: number; regla: Regla; onCerrar: () => void }) {
  const [sim, setSim] = useState<Simulacion | null>(null);
  const [fallo, setFallo] = useState(false);
  const cargar = useCallback(async () => {
    setFallo(false);
    try {
      const r = await automatizacionesApi.simular(projectId, regla.id);
      if (!r?.data) throw new Error('sin datos');
      setSim(r.data);
    } catch { setFallo(true); }
  }, [projectId, regla.id]);
  useEffect(() => { cargar(); }, [cargar]);
  const si = sim?.filas.filter((f) => f.contestaria).length || 0;

  return (
    <Dialogo open onClose={onCerrar} titulo="Probar sin enviar" ayuda={regla.nombre} ancho="4xl" cancelar="Cerrar">
      {fallo && <p className="text-sm">No se ha podido hacer la prueba. <Button variant="outline" onClick={cargar}>Reintentar</Button></p>}
      {!fallo && !sim && <p className="text-sm text-muted-foreground">Cargando…</p>}
      {!fallo && sim && (
        <div className="space-y-4">
          <p className="text-sm">
            {sim.filas.length ? `De los últimos ${sim.filas.length} prospectos del campus, contestaría a ${si}. No se ha enviado nada.` : 'Este campus todavía no tiene prospectos.'}
          </p>
          {sim.ejemplo && (
            <div>
              <p className="mb-1 text-xs text-muted-foreground">Así quedaría el correo. Asunto: <strong className="text-foreground">{sim.ejemplo.asunto}</strong></p>
              {/* `sandbox` vacío: la plantilla se ve, pero no ejecuta nada. */}
              <iframe title="Vista previa del correo" sandbox="" srcDoc={sim.ejemplo.html} className="h-56 w-full rounded-md border border-border bg-white" />
            </div>
          )}
          {!!sim.filas.length && (
            <Tabla>
              <thead><tr><Th>Prospecto</Th><Th>Entró</Th><Th>Contestaría</Th><Th>Detalle</Th></tr></thead>
              <tbody>
                {sim.filas.map((f) => (
                  <Fila key={f.lead_id}>
                    <Td>{f.prospecto || `#${f.lead_id}`}</Td>
                    <Td>{cuando(f.created_at)}</Td>
                    <Td>{f.contestaria ? 'Sí' : 'No'}</Td>
                    <Td className="whitespace-normal text-muted-foreground">{f.motivo}</Td>
                  </Fila>
                ))}
              </tbody>
            </Tabla>
          )}
        </div>
      )}
    </Dialogo>
  );
}
