// CRM-155: página que embebe un panel externo configurado en el proyecto.
// La URL se resuelve a partir del id del panel y del proyecto activo.
// Si el sitio destino bloquea ser embebido, ofrecemos abrirlo en pestaña nueva.

import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowSquareOut, ArrowsClockwise, Globe, Warning } from '@phosphor-icons/react';
import { useProjectContext } from '@/contexts/ProjectContext';
import EmptyState from '@/shared/components/ui/EmptyState';
import { buttonVariants } from '@/shared/components/ui/button';

interface ExternalPanel {
  id: string;
  label: string;
  url: string;
  open_in?: 'iframe' | 'tab';
}

export default function ExternalPanelPage() {
  const { panelId } = useParams<{ panelId: string }>();
  const { activeProject } = useProjectContext();
  const [reloadKey, setReloadKey] = useState(0);

  const panel = useMemo<ExternalPanel | null>(() => {
    const list = (activeProject as { external_panels?: ExternalPanel[] | null } | null)?.external_panels;
    if (!Array.isArray(list)) return null;
    return list.find((p) => p.id === panelId) || null;
  }, [activeProject, panelId]);

  if (!panel) {
    return (
      <Pantalla>
        <div className="border-b border-border bg-card">
        <EmptyState
          icon={Warning}
          title="Panel no encontrado"
          description="Este panel ya no existe en el proyecto activo, o no tiene permiso. Verifica la configuración en Ajustes → Paneles externos."
          action={
            <Link to="/" className="text-[13px] font-medium text-primary hover:underline">Volver al inicio</Link>
          }
        />
        </div>
      </Pantalla>
    );
  }

  // Modo tab: realmente nunca se debería navegar aquí porque el sidebar abre directo
  // en otra pestaña. Pero por si alguien entra por URL, ofrecemos el botón.
  if (panel.open_in === 'tab') {
    return (
      <Pantalla>
      <div className="space-y-3 border-b border-border bg-card px-4 py-10 text-center lg:px-6">
        <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-primary">
          <Globe size={20} weight="regular" aria-hidden="true" />
        </div>
        <h1 className="text-[15px] font-semibold">{panel.label}</h1>
        <p className="mx-auto max-w-md text-[13px] text-muted-foreground">
          Este panel está configurado para abrirse en una pestaña nueva.
        </p>
        <a
          href={panel.url}
          target="_blank"
          rel="noopener noreferrer"
          className={buttonVariants({ size: 'lg' })}
        >
          <ArrowSquareOut size={14} weight="bold" /> Abrir {panel.label}
        </a>
      </div>
      </Pantalla>
    );
  }

  return (
    // Rediseño #1441: de borde a borde; la barra del panel de 52 px y el marco debajo.
    <Pantalla className="flex h-[calc(100vh-4rem)] flex-col pb-0">
      <header className="flex h-[52px] flex-shrink-0 items-center justify-between gap-3 border-b border-border bg-card px-4 lg:px-6">
        <div className="flex items-center gap-2 min-w-0">
          <Globe size={15} className="text-muted-foreground flex-shrink-0" weight="regular" aria-hidden="true" />
          <h1 className="text-sm font-semibold truncate">{panel.label}</h1>
          <span className="text-[12px] text-tenue truncate hidden sm:inline">{panel.url}</span>
        </div>
        <div className="flex items-center gap-1.5 flex-shrink-0">
          <button
            type="button"
            onClick={() => setReloadKey((k) => k + 1)}
            aria-label="Recargar"
            title="Recargar"
            className="h-8 w-8 inline-flex items-center justify-center rounded-[7px] border border-border bg-card hover:bg-muted text-muted-foreground"
          >
            <ArrowsClockwise size={13} weight="bold" />
          </button>
          <a
            href={panel.url}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Abrir en pestaña nueva"
            title="Abrir en pestaña nueva"
            className="h-8 w-8 inline-flex items-center justify-center rounded-[7px] border border-border bg-card hover:bg-muted text-muted-foreground"
          >
            <ArrowSquareOut size={13} weight="bold" />
          </a>
        </div>
      </header>

      <iframe
        key={reloadKey}
        src={panel.url}
        title={panel.label}
        // Permitimos lo común para webs corporativas; si el destino corta por X-Frame-Options
        // o CSP, mostramos un fallback en onLoad cuando lo detectemos. (sandbox vacío bloquea
        // demasiado para casos como Stripe). Dejamos sin sandbox para máxima compatibilidad.
        referrerPolicy="no-referrer-when-downgrade"
        loading="lazy"
        className="flex-1 w-full bg-white"
      />
    </Pantalla>
  );
}import { Pantalla } from '@/shared/components/ui/Seccion';

