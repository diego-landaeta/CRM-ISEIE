import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import usePermission from '@/shared/hooks/usePermission';
import { useCertifexPanel } from '@/shared/lib/certifexPanel';
import { BarraDePestanas } from '@/shared/components/ui/SubNav';
import { construirNavSections, esSoloColaboraciones, pestanasDeLaRuta, RUTA_HOY } from './Sidebar';
import SectionTabs from './SectionTabs';

/*
  LAS PESTAÑAS DE CADA ENTRADA DEL MENÚ (rediseño, gemela de CRM#1441).

  Ninguna entrada del menú se despliega: lo que antes colgaba de ella (Prospectos
  › Lista, Proceso comercial, Convocatorias…) son pestañas dentro de su página,
  cada una con la ruta de siempre. Las pestañas salen del propio menú
  (`pestanasDeLaRuta`, en Sidebar.jsx), así que cada persona ve las mismas que
  entradas tenía y con los mismos permisos: nada nuevo que mantener a mano.

  Dónde se pintan:
    · una pantalla que ya tiene su barra de pestañas (`SubNav`) la usa; con
      `conMenu`, esa barra enseña las de la entrada;
    · el resto, la barra de arriba del contenido (`BarraDePestanasDelMenu`, en
      AppLayout). Para que no salgan dos, cada `SubNav` avisa de que está
      (`useHayPestanasPropias`) y la de arriba se aparta.

  En ISEIE las secciones de `shared/lib/sections.js` (`SectionTabs`) siguen donde
  el menú no da pestañas (Documentos, por ejemplo): así ninguna se pierde.
*/

const Contexto = createContext(null);

export function ProveedorPestanasDelMenu({ children }) {
  const [propias, setPropias] = useState(0);
  const registrar = useCallback(() => {
    setPropias((n) => n + 1);
    return () => setPropias((n) => n - 1);
  }, []);
  const valor = useMemo(() => ({ propias, registrar }), [propias, registrar]);
  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
}

/** Una pantalla con su propia barra de pestañas: la de arriba no se pinta. */
export function useHayPestanasPropias() {
  const registrar = useContext(Contexto)?.registrar;
  // Antes de pintar: así la barra de arriba no llega a verse un instante.
  useLayoutEffect(() => (registrar ? registrar() : undefined), [registrar]);
}

/**
 * Las pestañas de la entrada del menú en la que se está, para esta persona.
 * `null` si la ruta no es de ninguna entrada o no se sabe aún quién es.
 */
export function usePestanasDelMenu() {
  const { pathname } = useLocation();
  const { user, permissions } = useAuth();
  const { can } = usePermission();
  // El menú en vivo (#892): Diplomas sale si el servidor lo tiene encendido.
  const certifexPanel = useCertifexPanel();
  const secciones = useMemo(() => construirNavSections(certifexPanel), [certifexPanel]);
  if (!user || !permissions) return null;
  return pestanasDeLaRuta(pathname, { user, can, soloColab: esSoloColaboraciones(user), secciones });
}

/**
 * La barra de pestañas de la entrada, encima del contenido, en las pantallas que
 * no traen la suya. «Hoy» no la lleva: la portada tiene sus propias pestañas, y
 * la cola y el seguimiento la enseñan para volver. La ficha de algo (una ruta con
 * su número: /leads/9001, /clients/12…) tampoco: trae su vuelta y sus pestañas.
 * Donde el menú no da pestañas, las de la sección de siempre (`SectionTabs`).
 */
export function BarraDePestanasDelMenu() {
  const { pathname } = useLocation();
  const propias = useContext(Contexto)?.propias || 0;
  const delMenu = usePestanasDelMenu();
  if (propias > 0 || pathname === RUTA_HOY || /\/\d+(\/|$)/.test(pathname)) return null;
  if (!delMenu || delMenu.pestanas.length < 2) return <SectionTabs />;
  return <BarraDePestanas tabs={delMenu.pestanas} sectionLabel={delMenu.entrada.label} />;
}
