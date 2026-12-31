import { useState } from 'react';
import { formatDateTime } from '@/shared/lib/format';
import { Button } from '@/shared/components/ui/button';
import Casilla from '@/shared/components/ui/Casilla';
import { toast } from '@/shared/hooks/useToast';
import { campanasControlApi, type CambioDeCampana, type Plataforma } from '../api/campanasControl.api';
import type { useControlCampanas } from '../hooks/useControlCampanas';

const NOMBRE: Record<Plataforma, string> = { meta: 'Meta Ads', google: 'Google Ads' };
const RESULTADO: Record<CambioDeCampana['resultado'], string> = {
  en_curso: 'En curso', hecho: 'Hecho', sin_cambio: 'Ya estaba así', error: 'No se hizo', sin_confirmar: 'Sin confirmar: míralo en la plataforma',
};

/** El interruptor del campus y lo que se ha cambiado. Solo lo ve quien tiene el permiso. */
export default function ControlCampanasPanel({ projectId, plataforma, estado }: {
  projectId: number; plataforma: Plataforma; estado: ReturnType<typeof useControlCampanas>;
}) {
  const [guardando, setGuardando] = useState(false);
  const { puede, puedeAjustar, activo, control, setControl, error, cargar } = estado;
  if (!puede) return null;
  const cambios = (control?.cambios || []).filter((c) => c.plataforma === plataforma);

  async function encender(valor: boolean) {
    setGuardando(true);
    try {
      setControl(await campanasControlApi.encender(projectId, plataforma, valor));
    } catch (err) {
      toast({ title: 'No se ha guardado', description: (err as { data?: { error?: string } })?.data?.error, variant: 'destructive' });
      cargar();
    } finally { setGuardando(false); }
  }

  return (
    <section aria-label="Pausar y activar campañas" className="space-y-3">
      <div>
        <h3 className="text-sm font-semibold">Pausar y activar campañas</h3>
        <p className="mt-0.5 max-w-2xl text-xs text-muted-foreground">
          Con esto encendido, junto a cada campaña de {NOMBRE[plataforma]} sale el botón de pausar o activar. Solo cambia su estado: ni presupuesto, ni anuncios, ni borrar.
        </p>
      </div>
      {error ? (
        <p role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">{error}. <Button type="button" variant="outline" size="sm" onClick={cargar}>Reintentar</Button></p>
      ) : (
        <Casilla
          marcada={activo} deshabilitada={!control || !puedeAjustar || guardando} onCambiar={encender}
          etiqueta={activo ? 'Encendido en este campus' : 'Apagado en este campus'}
          descripcion={puedeAjustar ? undefined : 'Lo enciende quien tenga ese permiso.'}
        />
      )}
      {cambios.length > 0 && (
        <details>
          <summary className="cursor-pointer text-xs text-primary hover:underline">Últimos cambios ({cambios.length})</summary>
          <ul className="mt-1.5 divide-y divide-border/60">
            {cambios.map((c) => (
              <li key={c.id} className="py-2 text-xs [overflow-wrap:anywhere]">
                <span className="tabular-nums text-muted-foreground">{formatDateTime(c.created_at)}</span>
                {' · '}<strong className="font-semibold">{c.accion === 'pausar' ? 'Pausar' : 'Activar'}</strong> {c.campaign_nombre || c.campaign_id}
                {' · '}{RESULTADO[c.resultado]}{c.por ? ` · ${c.por}` : ''}
                {(c.motivo || c.error) && <span className="block text-muted-foreground">{[c.motivo, c.error].filter(Boolean).join(' · ')}</span>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
