import { useState } from 'react';
import { Pause, Play } from '@phosphor-icons/react';
import ConfirmDialog from '@/shared/components/ui/ConfirmDialog';
import { Button } from '@/shared/components/ui/button';
import { toast } from '@/shared/hooks/useToast';
import { cn } from '@/shared/lib/utils';
import { inputClass } from '@/shared/lib/ui';
import { campanasControlApi, type Plataforma } from '../api/campanasControl.api';

const NOMBRE: Record<Plataforma, string> = { meta: 'Meta Ads', google: 'Google Ads' };
/** Lo que dice cada plataforma → activa o pausada. Lo demás (archivada…) no se toca desde aquí. */
const ESTADO: Record<string, 'activa' | 'pausada'> = { ACTIVE: 'activa', ENABLED: 'activa', PAUSED: 'pausada' };

/**
 * «Pausar» o «Activar» una campaña de verdad. Siempre pregunta antes: activar gasta y
 * pausar corta los prospectos. Usa el estado PROPIO de la campaña (`status`), no el
 * efectivo: una campaña activa con la cuenta parada se tiene que poder pausar.
 */
export default function BotonEstadoCampana({ projectId, plataforma, campana, onCambiada }: {
  projectId: number;
  plataforma: Plataforma;
  campana: { campaign_id: string; nombre: string; estado?: string | null };
  onCambiada: () => void;
}) {
  const [abierto, setAbierto] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [enviando, setEnviando] = useState(false);
  const visto = ESTADO[campana.estado || ''];
  if (!visto) return null;
  const pausar = visto === 'activa';

  async function confirmar() {
    if (enviando) return;
    setEnviando(true);
    try {
      const r = await campanasControlApi.cambiar(projectId, {
        plataforma, campaign_id: campana.campaign_id, accion: pausar ? 'pausar' : 'activar', estado_visto: visto, motivo: motivo.trim(),
      });
      toast({ title: r.mensaje, description: campana.nombre });
    } catch (err) {
      toast({ title: pausar ? 'No se ha pausado' : 'No se ha activado', description: (err as { data?: { error?: string } })?.data?.error || 'No se ha podido hablar con el CRM.', variant: 'destructive' });
    } finally {
      setEnviando(false);
      setAbierto(false);
      setMotivo('');
      onCambiada();
    }
  }

  return (
    <>
      <Button type="button" variant="outline" size="sm" className="h-5 gap-1 px-1.5 text-xs [&_svg]:size-3" onClick={() => setAbierto(true)} aria-label={`${pausar ? 'Pausar' : 'Activar'} la campaña ${campana.nombre}`}>
        {pausar ? <Pause aria-hidden /> : <Play aria-hidden />} {pausar ? 'Pausar' : 'Activar'}
      </Button>
      <ConfirmDialog
        open={abierto}
        title={pausar ? '¿Pausar esta campaña?' : '¿Activar esta campaña?'}
        message={(
          <div className="space-y-3">
            <p className="[overflow-wrap:anywhere]"><strong className="font-semibold text-foreground">{campana.nombre}</strong></p>
            <p>{pausar
              ? `Se pausa de verdad en ${NOMBRE[plataforma]}: deja de gastar y de traer prospectos hasta que alguien la active.`
              : `Se activa de verdad en ${NOMBRE[plataforma]}: empieza a gastar el presupuesto que tenga puesto.`}</p>
            <label className="block text-xs text-muted-foreground">
              Motivo (opcional)
              <input value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={300}
                className={cn(inputClass, 'mt-1 text-foreground')} />
            </label>
          </div>
        )}
        confirmLabel={pausar ? 'Pausar' : 'Activar'}
        tone="warning"
        loading={enviando}
        onConfirm={confirmar}
        onCancel={() => setAbierto(false)}
      />
    </>
  );
}
