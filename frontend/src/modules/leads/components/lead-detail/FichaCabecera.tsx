import { sinGestor } from '@/shared/lib/altaAutomatica';
import { lazy, Suspense, useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  CaretLeft, NotePencil, WhatsappLogo, Phone, ChatCircle, FileText, GitMerge, CalendarCheck,
  EnvelopeSimple, UserSwitch, BookmarkSimple, IdentificationCard,
} from '@phosphor-icons/react';
import { useCabecera } from '@/shared/components/layout/CabeceraContext';
import MenuAcciones, { OpcionMenu, SeparadorMenu } from '@/shared/components/ui/MenuAcciones';
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import AccionNoPermitida from '@/shared/components/ui/AccionNoPermitida';
import NombreGestora from '@/shared/components/ui/NombreGestora';
import usePermission from '@/shared/hooks/usePermission';
import { usePorQueNo } from '@/shared/lib/faltaPermiso';
import { hostDeEntrada } from '@/shared/lib/entrada';
import type { Lead } from '@/shared/types';
import QuickStatusChange from '../QuickStatusChange';
import { getInitials } from './InfoField';
import { useContactarDesdeLaFicha } from '../../hooks/useContactarDesdeLaFicha';
import LlamarConZadarma from '@/modules/zadarma/components/LlamarConZadarma';

const BotonCrearLink = lazy(() => import('@/modules/links-pago/components/BotonCrearLink'));
const CompartirVentaBoton = lazy(() => import('@/modules/sales/components/CompartirVentaBoton'));

// Los botones de la cabecera: 32 px, borde fino, letra de 13. Sin azul: «Crear link de pago» va en el menú «⋮».
const BOTON = 'inline-flex h-8 items-center gap-[7px] whitespace-nowrap rounded-[7px] border border-border bg-card px-3 text-sm font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';

/**
 * La cabecera de la ficha, en la barra de arriba: volver, la persona, su estado (que
 * se cambia ahí mismo), de qué campus es y quién la lleva; a la derecha, lo que se
 * hace con ella. Lo que no cabe como botón va al «⋮».
 *
 * En el móvil (`movil`) la barra lleva solo volver y el «⋮»: la persona y sus botones
 * van debajo, en la ficha (FichaMovil). El «⋮» es el mismo, con «Datos de contacto»
 * delante.
 */
export default function FichaCabecera({
  lead, isAdmin, onEstadoCambiado, onConvertir, onNota, onRecordatorio, onCorreo, onReasignar, onFusionar,
  onInteres, aviso, onLlamada, onWhatsapp, movil = false, onDatos,
}: {
  lead: Lead;
  isAdmin: boolean;
  onEstadoCambiado: () => void;
  /** «Convertido» en el estado: lleva a registrar la venta. */
  onConvertir: () => void;
  onNota: () => void;
  onRecordatorio: () => void;
  onCorreo: () => void;
  onReasignar: () => void;
  onFusionar: () => void;
  /** Abre «Interés y becas» para añadir otro programa que le interesa. */
  onInteres?: () => void;
  /** Lo que hay que resolver ya (una cuota vencida): sale en la píldora del estado. */
  aviso?: { texto: string; clase: string } | null;
  onLlamada?: (nota: string) => Promise<unknown> | unknown;
  onWhatsapp?: (nota: string) => Promise<unknown> | unknown;
  /** En el móvil: solo volver y el «⋮». */
  movil?: boolean;
  /** En el móvil, la primera opción del «⋮»: sus datos de contacto, que no caben en la ficha. */
  onDatos?: () => void;
}) {
  const navigate = useNavigate();
  const { can, veGestoras } = usePermission();
  const porQueNoFusionar = usePorQueNo()('leads.edit', 'fusionar duplicados');
  const hayAnterior = useLocation().key !== 'default';
  const contacto = useContactarDesdeLaFicha(lead, { onLlamada, onWhatsapp });
  const reasigna = veGestoras && can('leads.assign');

  const ctx = useCabecera();
  const marcarOcupado = ctx?.marcarOcupado;
  useEffect(() => {
    if (!marcarOcupado) return undefined;
    marcarOcupado(true);
    return () => marcarOcupado(false);
  }, [marcarOcupado]);

  // El campus y la web por la que entró, no el país: ese ya lo dice el teléfono (Diego, 15/12/2026, #1179).
  const campus = lead.proyecto_nombre || null;
  const entrada = hostDeEntrada(lead.landing_url, lead.utms?.landing_url);
  const responsable = lead.responsable_nombre ? `Asignado a ${lead.responsable_nombre}` : sinGestor(lead);
  // En gris y con «Ya no trabaja aquí» si la gestora ya no está (CRM-ISEIE#1022).
  const verResponsable = lead.responsable_nombre
    ? <>Asignado a <NombreGestora id={lead.responsable_id} nombre={lead.responsable_nombre} /></>
    : responsable;

  const volver = (
    <button
      type="button"
      onClick={() => (hayAnterior ? navigate(-1) : navigate('/leads'))}
      aria-label="Volver a la página anterior"
      title="Volver a la página anterior"
      className={`grid h-8 w-8 flex-none${movil ? ' -ml-2 text-foreground' : ' text-muted-foreground'} place-items-center rounded-[7px] transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring`}
    >
      <CaretLeft size={16} aria-hidden="true" />
    </button>
  );

  const menu = (
    <MenuAcciones className={movil ? '-mr-2' : undefined} botonClassName={movil ? 'text-foreground' : undefined}>
      {movil && onDatos && (
        <>
          <OpcionMenu icono={<IdentificationCard size={16} aria-hidden="true" />} onClick={onDatos}>Datos de contacto</OpcionMenu>
          <SeparadorMenu />
        </>
      )}
      <OpcionMenu icono={<CalendarCheck size={16} aria-hidden="true" />} onClick={onRecordatorio}>Programar recordatorio</OpcionMenu>
      {lead.email && <OpcionMenu icono={<EnvelopeSimple size={16} aria-hidden="true" />} onClick={onCorreo}>Enviar correo</OpcionMenu>}
      <OpcionMenu icono={<FileText size={16} aria-hidden="true" />} title="Emitir una proforma (presupuesto) para este prospecto, sin convertir"
        onClick={() => navigate(`/accounting/facturas/nueva?tipo=proforma&leadId=${lead.id}`)}>Emitir proforma</OpcionMenu>
      {/* Antes era el botón azul de la cabecera y se salía por la derecha con nombres largos. */}
      <Suspense fallback={null}><BotonCrearLink leadId={lead.id} texto="Crear link de pago" comoOpcion /></Suspense>
      {onInteres && <OpcionMenu icono={<BookmarkSimple size={16} aria-hidden="true" />} onClick={onInteres}>Añadir programa de interés</OpcionMenu>}
      <SeparadorMenu />
      {reasigna && <OpcionMenu icono={<UserSwitch size={16} aria-hidden="true" />} onClick={onReasignar}>Reasignar</OpcionMenu>}
      {/* Por permiso, no por rol (#423): también la líder de equipo, dentro del suyo (CRM#1105). */}
      {can('conversions.reparto') && (
        <Suspense fallback={null}><CompartirVentaBoton leadId={lead.id} comoOpcion /></Suspense>
      )}
      {isAdmin && lead.responsable_id && (
        <OpcionMenu icono={<ChatCircle size={16} aria-hidden="true" />} title="Chatear con el responsable sobre este prospecto"
          onClick={() => navigate(`/mensajes?chatWith=${lead.responsable_id}&leadId=${lead.id}`)}>Mensaje al responsable</OpcionMenu>
      )}
      {/* Sin `leads.edit` el servidor no deja fusionar: apagado y dice qué falta (CRM#1341).
          En ISEIE, con el permiso, solo un admin (como en la ficha de antes). */}
      {!porQueNoFusionar && !isAdmin ? null : porQueNoFusionar ? (
        <AccionNoPermitida porque={porQueNoFusionar} ariaLabel="Fusionar duplicado (no disponible)" testId="fusionar-cabecera-no-permitido"
          className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-sm opacity-50">
          <GitMerge size={16} aria-hidden="true" /> Fusionar duplicado
        </AccionNoPermitida>
      ) : (
        <OpcionMenu icono={<GitMerge size={16} aria-hidden="true" />} onClick={onFusionar} title="Fusionar con otro prospecto duplicado">Fusionar duplicado</OpcionMenu>
      )}
      <SeparadorMenu />
      <VerRecorrido id="prospecto-ficha" comoOpcion />
    </MenuAcciones>
  );

  const contenido: ReactNode = movil ? (
    <div className="flex min-w-0 flex-1 items-center">
      {volver}
      <span className="flex-1" />
      {menu}
    </div>
  ) : (
    <div data-recorrido="ficha-cabecera" className="flex min-w-0 flex-1 flex-wrap items-center gap-2.5 sm:flex-nowrap">
      {volver}
      <span aria-hidden="true" className="grid h-[30px] w-[30px] flex-none place-items-center rounded-full bg-muted text-[11px] font-semibold text-muted-foreground">
        {getInitials(lead.nombre)}
      </span>
      <h1 className="min-w-0 truncate text-base font-semibold">{lead.nombre}</h1>
      {/* El estado se cambia aquí mismo: el paso «Cambiar estado» del recorrido (#619). */}
      <span data-recorrido="ficha-estado" className="flex-none">
        <QuickStatusChange leadId={lead.id} currentStatus={lead.estado} responsableId={lead.responsable_id} onChanged={onEstadoCambiado} alConvertir={onConvertir} aviso={aviso} />
      </span>
      <span className="hidden min-w-0 truncate text-sm text-tenue md:inline">
        {campus}{campus && ' · '}
        {entrada && <>entró por <span className="font-medium text-muted-foreground" data-testid="entrada-del-prospecto">{entrada}</span> · </>}
        {reasigna ? (
          <button type="button" onClick={onReasignar} aria-label={`Reasignar (${responsable})`} title="Reasignar a otra gestora"
            className="rounded hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {verResponsable}
          </button>
        ) : verResponsable}
      </span>
      <span className="flex-1" />
      <div className="flex flex-none items-center gap-2">
        <button type="button" onClick={onNota} className={BOTON} aria-label="Nota" title="Apuntar una nota, una llamada o un contacto">
          <NotePencil size={16} aria-hidden="true" /> <span className="max-lg:hidden">Nota</span>
        </button>
        {contacto.puedeWhatsapp && (
          <button type="button" onClick={contacto.abrirWhatsapp} disabled={contacto.abriendoWa} className={BOTON} aria-label="WhatsApp" title="Abrir la conversación en el CRM">
            <WhatsappLogo size={16} aria-hidden="true" /> <span className="max-lg:hidden">{contacto.abriendoWa ? 'Abriendo…' : 'WhatsApp'}</span>
          </button>
        )}
        {contacto.puedeLlamar && (
          <button type="button" onClick={contacto.llamar} disabled={contacto.llamando} className={BOTON} aria-label="Llamar" title="Llamar desde el móvil y apuntarlo">
            <Phone size={16} aria-hidden="true" /> <span className="max-lg:hidden">{contacto.llamando ? 'Apuntando…' : 'Llamar'}</span>
          </button>
        )}
        {/* Por la centralita (gemela de CRM#137): solo si el campus tiene
            Zadarma. La llamada se apunta sola al colgar, con su duración. */}
        {contacto.puedeLlamar && <LlamarConZadarma leadId={lead.id} projectId={lead.project_id} nombre={lead.nombre} variante="cabecera" />}
        {menu}
      </div>
    </div>
  );

  if (ctx) return ctx.hueco ? createPortal(contenido, ctx.hueco) : null;
  return <div className="mb-4">{contenido}</div>;
}
