import { useSearchParams } from 'react-router-dom';
import PageHeader from '@/shared/components/ui/PageHeader';
import { Pantalla } from '@/shared/components/ui/Seccion';
import Pestanas from '@/shared/components/ui/Pestanas';
import usePermission from '@/shared/hooks/usePermission';
import { useFuncionEncendida } from '@/shared/lib/funcionesDelServidor';
import MiTiempo from '../components/MiTiempo';
import Equipo from '../components/Equipo';
import Ajustes from '../components/Ajustes';

type Vista = 'mi-tiempo' | 'equipo' | 'ajustes';
const VISTAS: { clave: Vista; texto: string; permiso: string }[] = [
  { clave: 'mi-tiempo', texto: 'Mi tiempo', permiso: 'horas.fichar' },
  { clave: 'equipo', texto: 'Equipo', permiso: 'horas.view' },
  { clave: 'ajustes', texto: 'Ajustes', permiso: 'horas.configurar' },
];

/** Horas (#1329): el control de horas propio. Cada pestaña, con su permiso. */
export default function HorasPage() {
  const { can } = usePermission();
  const encendido = useFuncionEncendida('horas');
  const [params, setParams] = useSearchParams();
  const pestanas = VISTAS.filter((v) => can(v.permiso));
  const vista = (pestanas.find((v) => v.clave === params.get('vista')) || pestanas[0])?.clave;

  return (
    <Pantalla>
      <PageHeader title="Horas" />
      {!encendido ? (
        <p className="border-b border-border bg-card px-4 py-6 text-sm text-muted-foreground lg:px-6">
          El control de horas no está encendido en este servidor.
        </p>
      ) : (
        <>
          <div className="border-b border-border bg-card px-4 lg:px-6">
            <Pestanas pestanas={pestanas} activa={vista} onCambiar={(v: Vista) => setParams({ vista: v }, { replace: true })} etiqueta="Vistas de horas" className="border-b-0" />
          </div>
          {vista === 'mi-tiempo' && <MiTiempo />}
          {vista === 'equipo' && <Equipo />}
          {vista === 'ajustes' && <Ajustes />}
        </>
      )}
    </Pantalla>
  );
}
