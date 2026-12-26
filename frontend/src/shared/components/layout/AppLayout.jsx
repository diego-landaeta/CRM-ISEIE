import { useState, useEffect, useRef, Suspense, lazy } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import Sidebar from './Sidebar';
import Toaster from './Toaster';
import ErrorBoundary from './ErrorBoundary';
import { cn } from '@/shared/lib/utils';
import CommandPalette from '@/shared/components/ui/CommandPalette';
import OfflineBanner from '@/shared/components/ui/OfflineBanner';
import PwaInstallPrompt from '@/shared/components/ui/PwaInstallPrompt';
import BarraInferior from './BarraInferior';
import { ProveedorPestanasDelMenu, BarraDePestanasDelMenu } from './PestanasDelMenu';
// «Recorrido» arriba y el recorrido que se pide con él (#681, gemela de CRM#1012).
import Topbar from './Topbar';
import { CabeceraProvider } from './CabeceraContext';
import PresentadorRecorrido from './PresentadorRecorrido';
import RecorridoDeLaDireccion from './RecorridoDeLaDireccion';
import BetaDisclaimer from '@/shared/components/ui/BetaDisclaimer';
import { useAuth } from '@/contexts/AuthContext';
import { tieneWhatsapp } from '@/shared/lib/roles';
import EmptyState from '@/shared/components/ui/EmptyState';
import { LockKey, Key } from '@phosphor-icons/react';
import usePermission from '@/shared/hooks/usePermission';
import { EsqueletoDePantalla } from '@/shared/components/ui/EsqueletoDePantalla';
import { rutaPermitida, permisoQueFalta } from './Sidebar';
import { abrirPedirAcceso } from '@/modules/soporte/lib/accesos';

/**
 * Una pantalla que el menú no le enseña —le falta su permiso— tampoco se abre
 * escribiendo la dirección (#631, gemela de CRM#643): dice «No tienes acceso» en
 * vez de abrirse a medias y llenarse de 403.
 */
function PantallaConPermiso({ pathname, children }) {
  const { can } = usePermission();
  const { permissions } = useAuth();
  // Sin el mapa de permisos todavía (al entrar), `can` dice que no a todo: no se
  // decide nada hasta que llegue, o saldría un «No tienes acceso» falso.
  if (!permissions || rutaPermitida(pathname, can)) return children;
  // CRM#820: en vez de «pídeselo a un administrador» (¿a quién, por dónde?), el
  // botón pide ESE permiso a soporte, con su clave ya puesta.
  const falta = permisoQueFalta(pathname, can);
  return (
    <div className="p-6 max-w-2xl mx-auto">
      <EmptyState
        icon={LockKey}
        title="No tienes acceso a esta pantalla"
        description={falta
          ? `Te falta el permiso «${falta}». Si lo necesitas, pídeselo a soporte: lo preparan y lo confirma quien pueda darlo.`
          : 'Si crees que deberías verla, pídeselo a soporte: lo preparan y lo confirma quien pueda darlo.'}
        action={(
          <button
            type="button"
            onClick={() => abrirPedirAcceso(falta ? { tipo: 'permiso', permiso: falta } : {})}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:opacity-90"
          >
            <Key size={14} weight="bold" /> {falta ? 'Pedir este permiso' : 'Pedir acceso o permiso'}
          </button>
        )}
      />
    </div>
  );
}
// Avisa de un mensaje entrante desde cualquier pantalla. Antes de esto el CRM
// no avisaba de nada cuando entraba un WhatsApp.
const AvisoDeMensaje = lazy(() => import('./AvisoDeMensaje'));
const TelefonoZadarma = lazy(() => import('@/modules/zadarma/components/TelefonoZadarma'));
// Los tickets de soporte (#38): en Soporte y en el Manual, como el icono del 360 (#611).
const TicketsLauncher = lazy(() => import('@/modules/soporte/components/TicketsLauncher'));
// «Pedir acceso o permiso» (gemela de CRM#820): desde el menú de usuario y desde «No tienes acceso».
const PedirAcceso = lazy(() => import('@/modules/soporte/components/PedirAcceso'));
// Facturación pausada por la auditoría (#765): solo superadmin y admin, en todas las pantallas.
const AvisoFacturacionPausada = lazy(() => import('@/modules/invoices/components/AvisoFacturacionPausada'));

const COLLAPSED_KEY = 'crm.sidebar.collapsed';

export default function AppLayout() {
  const { permissions, user } = useAuth();
  // Quien no tiene WhatsApp —el colaborador (#210, QA del 07/10), el tutor (QA
  // del 22/10)…— recibe un 403 del servidor, y el aviso de mensajes preguntaba
  // cada pocos segundos. Se decide con el mismo criterio que el servidor: su
  // permiso (#423), como en MultiCRM.
  // Y la casilla «usa WhatsApp» de su ficha (23/11): apagada, tampoco.
  const sinWhatsapp = !tieneWhatsapp(permissions, user);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => {
    try { return localStorage.getItem(COLLAPSED_KEY) === '1'; } catch { return false; }
  });
  const { pathname } = useLocation();

  function toggleCollapsed() {
    setCollapsed((v) => {
      const next = !v;
      try { localStorage.setItem(COLLAPSED_KEY, next ? '1' : '0'); } catch { /* */ }
      return next;
    });
  }

  // Ctrl/Cmd + B pliega y despliega el menú, como en el 360: el botón ya lo
  // anunciaba («Contraer (Ctrl+B)») y aquí no hacía nada (QA, 07/12).
  useEffect(() => {
    function onKey(e) {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'b' || e.shiftKey || e.altKey) return;
      const t = e.target;
      if (t && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))) return;
      e.preventDefault();
      toggleCollapsed();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Cerrar drawer mobile al cambiar de ruta + al pulsar Escape.
  // La dirección cambia al tocar y la pantalla se pinta al terminar de cargar: si mientras
  // tanto se vuelve a abrir el «Más», ese cambio es el de antes y no lo cierra.
  const abiertoEn = useRef(null);
  useEffect(() => { if (mobileOpen) abiertoEn.current = window.location.pathname; }, [mobileOpen]);
  useEffect(() => { if (window.location.pathname !== abiertoEn.current) setMobileOpen(false); }, [pathname]);
  // El recorrido general en el móvil abre antes el menú (#681, gemela de CRM#1012).
  useEffect(() => {
    const onAbrirMenu = () => setMobileOpen(true);
    window.addEventListener('crm:abrir-menu', onAbrirMenu);
    return () => window.removeEventListener('crm:abrir-menu', onAbrirMenu);
  }, []);
  // Escape cierra el «Más» del móvil, como cualquier panel; abierto, el contenido de
  // debajo no se desplaza.
  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e) => { if (e.key === 'Escape') setMobileOpen(false); };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [mobileOpen]);

  return (
    <CabeceraProvider>
    {/* Las pestañas de cada entrada del menú (gemela de CRM#1441): la pantalla que trae
        las suyas avisa, y la barra de arriba del contenido se aparta. */}
    <ProveedorPestanasDelMenu>
    {/* En el móvil el fondo es blanco, como las barras de arriba y de abajo. */}
    <div className="min-h-screen bg-lienzo max-lg:bg-card lg:bg-lateral">
      <OfflineBanner />
      <CommandPalette />
      <PwaInstallPrompt />
      {/* Los atajos ya no flotan (gemela de CRM#1441, QA ronda 5): tapaban la esquina de
          abajo a la derecha en el PC y quedaban detrás de la barra en el móvil. Van en el
          pie del menú lateral (PC) y en el «Más» (móvil): ver BotonAtajos. */}
      {/* Móvil (gemela de CRM#1441): el menú entero es el «Más», a pantalla completa
          sobre el contenido; la barra de abajo queda a la vista para volver con un toque. */}
      {mobileOpen && <Sidebar movil onNavigate={() => setMobileOpen(false)} />}
      <BarraInferior
        masAbierto={mobileOpen}
        onMas={() => setMobileOpen((v) => !v)}
        onIr={() => setMobileOpen(false)}
      />

      {/* Sidebar desktop */}
      <div className="hidden lg:block">
        <Sidebar collapsed={collapsed} onToggleCollapsed={toggleCollapsed} />
      </div>

      {/* Main */}
      {/* La cabecera de cada pantalla, arriba y fija, como en el CRM del 360
          (03/12/2026). La pinta `PageHeader` en el hueco de la barra; antes
          iba dentro del contenido y cada pantalla la ponía a su manera. La
          barra va dentro del margen del menú y es `sticky`: al bajar por una
          tabla larga sigues viendo dónde estás. Lleva el botón del menú en el
          móvil; «Recorrido» y la campana van ahora en el menú lateral (gemela de CRM#1441).
          El `p-4` del móvil lo anulan a mano el chat de WhatsApp (chat.css,
          `margin: -16px`) y Mensajes (`-m-4`): si cambia, cambiarlos también. */}
      {/* El contenido, en su propio panel, separado del menú y con las esquinas de arriba
          redondeadas, como en el 360 (CRM#1441, pasada 3). El scroll sigue siendo el de la
          ventana: los menús flotantes y los recorridos se colocan con él. */}
      <div className={cn('transition-[margin] duration-200 lg:px-3 lg:pt-3', collapsed ? 'lg:ml-16' : 'lg:ml-[248px]')}>
      <div className="min-h-screen bg-lienzo lg:min-h-[calc(100vh-0.75rem)] lg:rounded-t-xl lg:border lg:border-b-0 lg:border-border lg:shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
      <Topbar />
      <main
        id="main-content"
        // Abajo, en el móvil, el alto de la barra inferior y el mismo aire: nada queda
        // tapado (gemela de CRM#1441). Sin el 8 de las pantallas anchas.
        className="p-4 max-lg:pb-[calc(5rem+env(safe-area-inset-bottom))] lg:p-6"
      >
        {/* Las pestañas de la entrada del menú en la que se está, en las pantallas que
            no traen su propia barra (y las de su sección donde el menú no da). */}
        <BarraDePestanasDelMenu />
        {/* El aviso de la facturación pausada (#765). Fuera del `key` de la ruta:
            no parpadea al cambiar de pantalla. Sin permiso o apagada, no pinta nada. */}
        <Suspense fallback={null}>
          <AvisoFacturacionPausada />
        </Suspense>
        <Suspense fallback={<EsqueletoDePantalla />}>
          <div key={pathname} className="animate-in fade-in duration-200">
            {/* Una pantalla que revienta no se lleva el menú, y al cambiar de
                pantalla el aviso se va: el `key` lo vuelve a montar (CRM#625). */}
            <ErrorBoundary dentro>
              <PantallaConPermiso pathname={pathname}>
                <Outlet />
              </PantallaConPermiso>
            </ErrorBoundary>
          </div>
        </Suspense>
      </main>
      </div>
      </div>
      {/* El recorrido que se pide con «Recorrido» (#681). */}
      <PresentadorRecorrido />
      {/* «Ver recorrido» desde Novedades: abre el de ?recorrido= al llegar (3.0.0). */}
      <RecorridoDeLaDireccion />

      {/* Los avisos del CRM. Sin esto, `toast(...)` no pinta nada: el aviso se
          manda y no lo ve nadie. Estuvo asi hasta el 19/08 y por eso «guardar
          un prospecto no hacia nada» — el servidor devolvia el motivo del
          rechazo y la pantalla se lo callaba. */}
      {!sinWhatsapp && (
        <Suspense fallback={null}>
          <AvisoDeMensaje />
        </Suspense>
      )}
      {(pathname.startsWith('/manual') || pathname === '/soporte') && !mobileOpen && (
        <Suspense fallback={null}>
          <TicketsLauncher sinBoton={pathname === '/soporte'} />
        </Suspense>
      )}
      <Suspense fallback={null}>
        <PedirAcceso />
      </Suspense>
      <Toaster />
      {/* El teléfono (Zadarma). Fuera de la ruta: al cambiar de pantalla la llamada sigue. */}
      {permissions?.['zadarma.llamar'] && (
        <Suspense fallback={null}>
          <TelefonoZadarma />
        </Suspense>
      )}
    </div>
    </ProveedorPestanasDelMenu>
    </CabeceraProvider>
  );
}
