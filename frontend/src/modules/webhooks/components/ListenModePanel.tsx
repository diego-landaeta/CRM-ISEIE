import { useEffect, useRef, useState } from 'react';
import { Ear, EarSlash } from '@phosphor-icons/react';
import client from '@/shared/api/client';
import { toast } from '@/shared/hooks/useToast';
import { Button } from '@/shared/components/ui/button';

interface ListenModePanelProps {
  webhookId: number | null | undefined;
  listening?: boolean;
  onPayloadCaptured?: (payload: Record<string, unknown>) => void;
  onListeningChange?: (listening: boolean) => void;
}

export default function ListenModePanel({
  webhookId,
  listening,
  onPayloadCaptured,
  onListeningChange,
}: ListenModePanelProps) {
  const [polling, setPolling] = useState(false);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => () => {
    if (pollRef.current) clearInterval(pollRef.current);
  }, []);

  async function startListening(): Promise<void> {
    if (!webhookId) {
      toast({ title: 'Guarda primero el webhook para iniciar la escucha', variant: 'destructive' });
      return;
    }
    try {
      await client.post(`/forms/${webhookId}/listen`);
      onListeningChange?.(true);
      setPolling(true);
      pollRef.current = setInterval(async () => {
        try {
          const r = await client.get(`/forms/${webhookId}/status`);
          if (r.success && r.data?.sample_payload) {
            if (pollRef.current) clearInterval(pollRef.current);
            setPolling(false);
            onListeningChange?.(false);
            onPayloadCaptured?.(r.data.sample_payload as Record<string, unknown>);
            toast({ title: 'Envío recibido', description: 'Pulsa cada campo para mapearlo.' });
          }
        } catch {}
      }, 2000);
    } catch (err: any) {
      toast({ title: 'Error', description: err?.data?.error, variant: 'destructive' });
    }
  }

  async function stopListening(): Promise<void> {
    if (webhookId) await client.post(`/forms/${webhookId}/listen/stop`);
    if (pollRef.current) clearInterval(pollRef.current);
    setPolling(false);
    onListeningChange?.(false);
  }

  const isListening = listening || polling;

  return (
    <section aria-label="Capturar los campos">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 flex-[1_1_16rem]">
          <h3 className="text-sm font-semibold">Capturar los campos</h3>
          <p role="status" className={`mt-0.5 text-xs ${isListening ? 'text-warning-soft-foreground' : 'text-muted-foreground'}`}>
            {isListening
              ? 'Escuchando: manda ahora un envío de prueba a la URL.'
              : 'Manda un envío de prueba a la URL y sus campos saldrán aquí para mapearlos con un clic.'}
          </p>
        </div>
        <Button type="button" variant="outline" onClick={isListening ? stopListening : startListening}>
          {isListening ? <EarSlash size={16} aria-hidden="true" /> : <Ear size={16} aria-hidden="true" />}
          {isListening ? 'Dejar de escuchar' : 'Esperar envío'}
        </Button>
      </div>
    </section>
  );
}
