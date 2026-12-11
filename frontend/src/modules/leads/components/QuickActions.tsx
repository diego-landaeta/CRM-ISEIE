import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { abrirChatCrm } from '@/shared/lib/abrirChatCrm';
import { toast } from '@/shared/hooks/useToast';
import {
  WhatsappLogo, EnvelopeSimple, CalendarPlus, CheckCircle, Lightning, PencilSimple, Trash, Flag, Eye, ArrowSquareOut,
} from '@phosphor-icons/react';
import MenuAcciones, { OpcionMenu, OPCION, RotuloMenu, SeparadorMenu } from '@/shared/components/ui/MenuAcciones';
import { fillTemplate } from '../hooks/useWhatsappTemplates';
import { telefonoParaWhatsapp } from '@/shared/lib/telefono';
import AccionNoPermitida from '@/shared/components/ui/AccionNoPermitida';

interface LeadLite {
  id: number;
  nombre?: string;
  telefono?: string | null;
  estado?: string;
}

interface WhatsappTemplate {
  id: string | number;
  label: string;
  text: string;
}

interface Props {
  lead: LeadLite;
  onMarkContacted?: (lead: LeadLite) => void;
  onConvert?: (lead: LeadLite) => void;
  onLogInteraction?: (lead: LeadLite, kind: string) => void;
  onCreateReminder?: (lead: LeadLite) => void;
  onEnrollSequence?: (lead: LeadLite) => void;
  onSoftDelete?: (lead: LeadLite) => void;  // quien puede eliminar ESTE (CRM#1220)
  /** Sin `onSoftDelete`: por qué no se puede eliminar ESTE (CRM#1341). Con él, la papelera sale apagada y lo explica. */
  motivoNoEliminar?: string;
  onReportSpam?: (lead: LeadLite) => void;  // cualquier rol
  templates?: WhatsappTemplate[];
  projectName?: string;
  onEditTemplates?: () => void;
  /**
   * Todo en un «⋮» (la lista de prospectos, rediseño #1441), con las dos
   * fichas delante: la rápida y la completa, que es un enlace de verdad.
   */
  comoMenu?: boolean;
  onFichaRapida?: () => void;
}

/**
 * Iconos de acción rápida en cada fila/card de lead. Mantiene su propio
 * estado para el menú desplegable de plantillas WhatsApp.
 */
export default function QuickActions({
  lead,
  onMarkContacted,
  onConvert,
  onLogInteraction,
  onCreateReminder,
  onEnrollSequence,
  onSoftDelete,
  motivoNoEliminar,
  onReportSpam,
  templates,
  projectName,
  onEditTemplates,
  comoMenu = false,
  onFichaRapida,
}: Props) {
  const navigate = useNavigate();
  // Con el criterio del backend, no con «quitale lo que no sea un digito».
  // Ese daba por bueno un «600123456.0» de Excel —Excel los guarda como numero
  // y deja el .0— y un «123», asi que se enseñaba el boton, se pulsaba, y el
  // chat no abria. Ahora si no hay numero utilizable no hay boton.
  const wa = telefonoParaWhatsapp(lead.telefono);
  const [waMenuOpen, setWaMenuOpen] = useState(false);

  // La plantilla se copia al portapapeles y la conversacion se abre DENTRO del
  // CRM. Antes se lanzaba wa.me en otra pestaña: se salia del CRM, no quedaba
  // registro, y con varias sesiones enlazadas abria la del navegador —que puede
  // ser la personal de quien pulsa— en vez de la del CRM.
  async function openWhatsappWithTemplate(tpl: WhatsappTemplate | null) {
    const text = tpl ? fillTemplate(tpl.text, { lead, projectName }) : '';
    if (text) { try { await navigator.clipboard?.writeText(text); } catch { /* sin portapapeles */ } }
    setWaMenuOpen(false);
    const destino = await abrirChatCrm({ leadId: lead.id, telefono: lead.telefono });
    if (!destino) {
      toast({
        title: 'No se ha podido abrir el chat',
        description: 'Comprueba en WhatsApp · Conexión que tu número sigue enlazado.',
        variant: 'destructive',
      });
      return;
    }
    onLogInteraction?.(lead, 'whatsapp');
    navigate(destino);
  }

  if (comoMenu) {
    const dueno = lead.nombre ? ` de ${lead.nombre}` : '';
    const puedeContactar = lead.estado !== 'contactado' && lead.estado !== 'convertido' && lead.estado !== 'no_interesado';
    return (
      // La fila entera abre la ficha rápida: lo pulsado aquí no sube hasta ella
      // (tampoco desde el panel, que va en un portal pero cuelga de aquí).
      <span className="inline-flex" onClick={(e) => e.stopPropagation()}>
        <MenuAcciones flotante etiqueta={`Acciones${dueno}`} botonClassName="h-7 w-7 text-tenue">
          {onFichaRapida && (
            <OpcionMenu icono={<Eye size={16} aria-hidden="true" />} onClick={onFichaRapida} ariaLabel={`Ficha rápida${dueno}`}>
              Ficha rápida
            </OpcionMenu>
          )}
          <Link to={`/leads/${lead.id}`} role="menuitem" className={OPCION} aria-label={`Abrir la ficha completa${dueno}`}>
            <ArrowSquareOut size={16} aria-hidden="true" />
            <span className="truncate">Abrir la ficha completa</span>
          </Link>
          {wa && (
            <>
              <SeparadorMenu />
              <RotuloMenu>WhatsApp con plantilla</RotuloMenu>
              <OpcionMenu icono={<WhatsappLogo size={16} aria-hidden="true" />} onClick={() => openWhatsappWithTemplate(null)}>
                Mensaje en blanco
              </OpcionMenu>
              {(templates || []).map((tpl) => (
                <OpcionMenu key={tpl.id} icono={<WhatsappLogo size={16} aria-hidden="true" />} onClick={() => openWhatsappWithTemplate(tpl)} title={tpl.text}>
                  {tpl.label}
                </OpcionMenu>
              ))}
              {onEditTemplates && (
                <OpcionMenu icono={<PencilSimple size={16} aria-hidden="true" />} onClick={onEditTemplates}>
                  Editar plantillas
                </OpcionMenu>
              )}
            </>
          )}
          <SeparadorMenu />
          {onCreateReminder && (
            <OpcionMenu icono={<CalendarPlus size={16} aria-hidden="true" />} onClick={() => onCreateReminder(lead)}>
              Programar siguiente contacto
            </OpcionMenu>
          )}
          {puedeContactar && onMarkContacted && (
            <OpcionMenu icono={<CheckCircle size={16} aria-hidden="true" />} onClick={() => onMarkContacted(lead)}>
              Marcar contactado
            </OpcionMenu>
          )}
          {lead.estado !== 'convertido' && onConvert && (
            <OpcionMenu icono={<Lightning size={16} aria-hidden="true" />} onClick={() => onConvert(lead)}>
              Convertir a cliente
            </OpcionMenu>
          )}
          {onEnrollSequence && (
            <OpcionMenu icono={<EnvelopeSimple size={16} aria-hidden="true" />} onClick={() => onEnrollSequence(lead)}>
              Enrolar en secuencia de email
            </OpcionMenu>
          )}
          {(onReportSpam || onSoftDelete || motivoNoEliminar) && <SeparadorMenu />}
          {onReportSpam && (
            <OpcionMenu icono={<Flag size={16} aria-hidden="true" />} onClick={() => onReportSpam(lead)} title="Reportar como spam (revisa superadmin)">
              Reportar como spam
            </OpcionMenu>
          )}
          {onSoftDelete ? (
            <OpcionMenu icono={<Trash size={16} aria-hidden="true" />} onClick={() => onSoftDelete(lead)} ariaLabel="Eliminar" className="text-destructive [&_svg]:text-destructive">
              Eliminar
            </OpcionMenu>
          ) : motivoNoEliminar ? (
            // No se esconde: sale apagada y dice por qué (CRM#1341).
            <AccionNoPermitida porque={motivoNoEliminar} ariaLabel="Eliminar (no disponible)" testId="eliminar-no-permitido" className={OPCION}>
              <Trash size={16} aria-hidden="true" />
              <span className="truncate">Eliminar</span>
            </AccionNoPermitida>
          ) : null}
        </MenuAcciones>
      </span>
    );
  }

  return (
    <div className="flex items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
      {wa && (
        <div className="relative">
          <button
            type="button"
            onClick={() => setWaMenuOpen((o) => !o)}
            title="WhatsApp con plantilla"
            className="p-1.5 rounded hover:bg-success-soft text-muted-foreground hover:text-success transition-colors"
          >
            <WhatsappLogo size={14} weight="regular" />
          </button>
          {waMenuOpen && (
            <>
              <div className="fixed inset-0 !m-0 z-30" onClick={() => setWaMenuOpen(false)} />
              <div
                className="absolute right-0 top-full mt-1 bg-card border border-border rounded-md py-1 min-w-60 z-40"
                style={{ boxShadow: '0 4px 12px rgba(0,0,0,0.12)' }}
              >
                <div className="px-3 py-1.5 text-[10px] text-muted-foreground font-medium">Plantillas</div>
                <button
                  type="button"
                  onClick={() => openWhatsappWithTemplate(null)}
                  className="w-full text-left px-3 py-1.5 text-xs hover:bg-muted flex items-center gap-2"
                >
                  <WhatsappLogo size={12} weight="regular" /> Mensaje en blanco
                </button>
                {(templates || []).map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => openWhatsappWithTemplate(tpl)}
                    className="w-full text-left px-3 py-1.5 text-xs hover:bg-muted"
                    title={tpl.text}
                  >
                    <span className="font-medium block truncate">{tpl.label}</span>
                    <span className="block text-[10px] text-muted-foreground truncate">{tpl.text}</span>
                  </button>
                ))}
                {onEditTemplates && (
                  <>
                    <div className="my-1 border-t border-border" />
                    <button
                      type="button"
                      onClick={() => { onEditTemplates(); setWaMenuOpen(false); }}
                      className="w-full text-left px-3 py-1.5 text-xs hover:bg-muted flex items-center gap-2 text-muted-foreground"
                    >
                      <PencilSimple size={12} weight="regular" /> Editar plantillas
                    </button>
                  </>
                )}
              </div>
            </>
          )}
        </div>
      )}
      {onEnrollSequence && (
        <button
          onClick={() => onEnrollSequence(lead)}
          title="Enrolar en secuencia de email"
          className="p-1.5 rounded hover:bg-warning-soft text-muted-foreground hover:text-warning transition-colors"
        >
          <EnvelopeSimple size={14} weight="regular" />
        </button>
      )}
      {onCreateReminder && (
        <button
          onClick={() => onCreateReminder(lead)}
          title="Programar siguiente contacto"
          className="p-1.5 rounded hover:bg-info-soft text-muted-foreground hover:text-info transition-colors"
        >
          <CalendarPlus size={14} weight="regular" />
        </button>
      )}
      {lead.estado !== 'contactado' && lead.estado !== 'convertido' && lead.estado !== 'no_interesado' && onMarkContacted && (
        <button
          onClick={() => onMarkContacted(lead)}
          title="Marcar contactado"
          className="p-1.5 rounded hover:bg-success-soft text-muted-foreground hover:text-success transition-colors"
        >
          <CheckCircle size={14} weight="regular" />
        </button>
      )}
      {lead.estado !== 'convertido' && onConvert && (
        <button
          onClick={() => onConvert(lead)}
          title="Convertir a cliente"
          className="p-1.5 rounded hover:bg-info-soft text-muted-foreground hover:text-info transition-colors"
        >
          <Lightning size={14} weight="regular" />
        </button>
      )}
      {onReportSpam && (
        <button
          onClick={() => onReportSpam(lead)}
          title="Reportar como spam (revisa superadmin)"
          className="p-1.5 rounded hover:bg-warning-soft text-muted-foreground hover:text-warning transition-colors"
        >
          <Flag size={14} weight="regular" />
        </button>
      )}
      {onSoftDelete ? (
        <button
          onClick={() => onSoftDelete(lead)}
          title="Eliminar"
          aria-label="Eliminar"
          className="p-1.5 rounded hover:bg-destructive-soft text-muted-foreground hover:text-destructive transition-colors"
        >
          <Trash size={14} weight="regular" />
        </button>
      ) : motivoNoEliminar ? (
        // No se esconde: sale apagada y dice por qué (CRM#1341).
        <AccionNoPermitida porque={motivoNoEliminar} ariaLabel="Eliminar (no disponible)" testId="eliminar-no-permitido"
          className="p-1.5 rounded text-muted-foreground">
          <Trash size={14} weight="regular" />
        </AccionNoPermitida>
      ) : null}
    </div>
  );
}
