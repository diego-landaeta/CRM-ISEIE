import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import PageHeader from '@/shared/components/ui/PageHeader';
import { Pantalla } from '@/shared/components/ui/Seccion';
import { Button } from '@/shared/components/ui/button';
import { Ticket, Sparkle, ArrowRight, Plus, type Icon } from '@phosphor-icons/react';
import { ETIQUETA_VERSION } from '@/shared/config/version';

/*
  Soporte. Aquí había una lista de novedades escrita a mano en abril
  («v0.1.0 · Beta inicial con polish profundo») que nadie actualizaba: con la
  3.0.0 en producción seguía diciendo 0.1.0 y «beta» (Diego, 25/11/2026). Lo
  nuevo de cada versión vive en Novedades; aquí, la versión y el enlace.

  Rediseño #1030: de borde a borde y en filas. Crear un ticket y ver los tuyos se
  hace desde aquí; abren el mismo panel que el icono de la esquina.
*/
const abrirNuevo = () => window.dispatchEvent(new Event('crm:open-ticket-create'));
const abrirMios = () => window.dispatchEvent(new Event('crm:open-tickets'));

const FILA = 'group flex w-full items-center gap-3 border-b border-border px-4 py-3.5 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring lg:px-6';

function Contenido({ icono: Icono, titulo, children }: { icono: Icon; titulo: string; children: ReactNode }) {
  return (
    <>
      <span className="grid h-9 w-9 flex-shrink-0 place-items-center rounded-[7px] bg-muted text-muted-foreground">
        <Icono size={18} aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-foreground">{titulo}</span>
        <span className="block text-[13px] text-muted-foreground">{children}</span>
      </span>
      <ArrowRight size={16} aria-hidden="true" className="flex-shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
    </>
  );
}

export default function SoportePage() {
  return (
    <Pantalla>
      <PageHeader
        title="Soporte"
        subtitle="Ayuda, contacto y lo nuevo del CRM"
        actions={(
          <Button type="button" onClick={abrirNuevo}>
            <Plus size={16} aria-hidden="true" /> <span className="hidden sm:inline">Nuevo ticket</span><span className="sm:hidden">Nuevo</span>
          </Button>
        )}
      />
      <button type="button" onClick={abrirMios} className={FILA}>
        <Contenido icono={Ticket} titulo="Tickets de soporte">
          Los que has abierto y en qué estado están.
        </Contenido>
      </button>
      <Link to="/novedades" className={FILA}>
        <Contenido icono={Sparkle} titulo={`Novedades${ETIQUETA_VERSION ? ` de la ${ETIQUETA_VERSION}` : ''}`}>
          Lo nuevo y lo arreglado en cada versión del CRM.
        </Contenido>
      </Link>
    </Pantalla>
  );
}
