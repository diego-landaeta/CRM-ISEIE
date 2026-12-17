import { useState, type ReactNode } from 'react';
import { Users } from '@phosphor-icons/react';
import SubNav from '@/shared/components/ui/SubNav';
import { HuecoPestanas } from '../lib/huecoPestanas';

/**
 * La lista de Prospectos con una sola fila de pestañas (CRM-ISEIE#1141, QA ronda 5;
 * gemela del ProspectosLayout del 360).
 *
 * Sin esto salían dos filas: arriba las de la entrada del menú (Lista, Proceso
 * comercial, Convocatorias, Pipeline) y debajo las de la lista (Lista, Equipo).
 * Aquí la fila de la entrada deja un hueco al principio, la lista pone en él las
 * suyas y la pestaña «Lista» del menú no se repite, porque ya es esta pantalla:
 * «Lista · Equipo · Proceso comercial · Convocatorias · Pipeline».
 *
 * Al pintarse `SubNav`, la barra de arriba del contenido (AppLayout) se aparta.
 * Sin el hueco (en una prueba, o fuera de esta ruta), la lista las pone debajo.
 */
export default function ProspectosLayout({ children }: { children: ReactNode }) {
  const [hueco, setHueco] = useState<HTMLElement | null>(null);
  return (
    <HuecoPestanas.Provider value={hueco}>
      <SubNav
        tabs={[]}
        sectionLabel="Prospectos"
        sectionIcon={Users}
        hueco={setHueco}
        conMenu
        omitir={['/leads']}
      />
      {children}
    </HuecoPestanas.Provider>
  );
}
