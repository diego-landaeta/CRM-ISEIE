import { Link } from 'react-router-dom';
import { Power, Ear, EarSlash, Trash, GraduationCap, Users, ArrowRight } from '@phosphor-icons/react';
import type { Icon as PhosphorIcon } from '@phosphor-icons/react';
import type { Webhook, WebhookDestination } from '../lib/types';
import { Button, buttonVariants } from '@/shared/components/ui/button';

interface DestMeta { Icon: PhosphorIcon; label: string; }

const DEST_META: Record<WebhookDestination, DestMeta> = {
  lead: { Icon: Users, label: 'Lead' },
  matricula: { Icon: GraduationCap, label: 'Solicitud de admisión' },
};

// La card recibe webhook con un campo extra `awaiting_sample` derivado en server
type WebhookCardItem = Webhook & { awaiting_sample?: boolean };

interface WebhookCardProps {
  webhook: WebhookCardItem;
  onToggleActive: (w: WebhookCardItem) => void;
  onToggleListen: (w: WebhookCardItem) => void;
  onDelete: (w: WebhookCardItem) => void;
  /** `forms.edit` en el servidor: encender, apagar y escuchar. */
  puedeEditar?: boolean;
  /** `forms.delete` en el servidor. */
  puedeBorrar?: boolean;
}

export default function WebhookCard({ webhook, onToggleActive, onToggleListen, onDelete, puedeEditar = true, puedeBorrar = true }: WebhookCardProps) {
  const dest = DEST_META[webhook.destination] || DEST_META.lead;
  const DestIcon = dest.Icon;
  const mappedCount = Object.keys(webhook.field_mapping || {}).length;

  return (
    // Rediseño #1441: una fila de borde a borde; la que escucha, con fondo ámbar suave.
    <div
      className={`flex flex-wrap items-center gap-2 border-b border-border/60 px-4 py-3 last:border-b-0 transition-colors sm:flex-nowrap sm:gap-3 lg:px-6 ${
        !webhook.active
          ? 'opacity-60'
          : webhook.awaiting_sample
          ? 'bg-warning-soft/50'
          : 'hover:bg-muted/40'
      }`}
    >
      <div className="min-w-0 flex-1 basis-full sm:basis-auto">
        <div className="flex items-center gap-2 flex-wrap">
          <h3 className="text-sm font-medium">{webhook.nombre}</h3>
          <span className="inline-flex items-center whitespace-nowrap rounded-full px-2 py-px text-xs font-medium gap-1 bg-info-soft text-info-soft-foreground">
            <DestIcon size={10} weight="bold" aria-hidden="true" /> {dest.label}
          </span>
          {webhook.awaiting_sample && (
            <span className="inline-flex items-center whitespace-nowrap rounded-full px-2 py-px text-xs font-medium gap-1 bg-warning-soft text-warning-soft-foreground">
              Escuchando
            </span>
          )}
          {!webhook.active && <span className="inline-flex items-center whitespace-nowrap rounded-full px-2 py-px text-xs font-medium bg-muted">Inactivo</span>}
        </div>
        <p className="mt-0.5 truncate text-xs text-muted-foreground">
          {/* Los que crearon algo; los rechazados están en el historial de su ficha. */}
          {mappedCount} campos mapeados · {webhook.submissions_count || 0} procesados · <code>{webhook.embed_id}</code>
        </p>
      </div>

      {puedeEditar && <button
        onClick={() => onToggleActive(webhook)}
        className={`inline-flex h-7 items-center gap-1 rounded-[7px] px-2.5 text-xs font-medium ${
          webhook.active
            ? 'bg-success-soft text-success-soft-foreground'
            : 'bg-muted text-muted-foreground'
        }`}
        title={webhook.active ? 'Apagar webhook (no recibe más)' : 'Encender webhook'}
      >
        <Power size={12} weight="bold" /> {webhook.active ? 'Encendido' : 'Apagado'}
      </button>}

      {puedeEditar && webhook.active && (
        <button
          onClick={() => onToggleListen(webhook)}
          className={`inline-flex h-7 items-center gap-1 rounded-[7px] px-2.5 text-xs font-medium ${
            webhook.awaiting_sample ? 'bg-warning text-warning-foreground' : 'bg-muted'
          }`}
          title={webhook.awaiting_sample ? 'Dejar de escuchar' : 'Esperar un envío de prueba'}
        >
          {webhook.awaiting_sample ? (
            <><EarSlash size={12} weight="bold" /> Dejar de escuchar</>
          ) : (
            <><Ear size={12} weight="bold" /> Escuchar</>
          )}
        </button>
      )}

      <Link
        to={`/conexion/webhooks/prospectos/${webhook.id}`}
        className={buttonVariants({ variant: 'outline' })}
      >
        Detalle <ArrowRight size={12} weight="bold" />
      </Link>

      {puedeBorrar && <Button
        onClick={() => onDelete(webhook)}
        variant="ghost" size="icon" className="h-7 w-7 text-destructive hover:bg-destructive-soft"
        title="Eliminar webhook"
        aria-label={`Eliminar ${webhook.nombre}`}
      >
        <Trash size={14} />
      </Button>}
    </div>
  );
}
