import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowsClockwise, GraduationCap, Info, PlugsConnected } from '@phosphor-icons/react';
import PageHeader from '@/shared/components/ui/PageHeader';
import EmptyState from '@/shared/components/ui/EmptyState';
import SkeletonTable from '@/shared/components/ui/SkeletonTable';
import { Button } from '@/shared/components/ui/button';
import { Pantalla, Seccion } from '@/shared/components/ui/Seccion';
import { FranjaCifras, CifraFranja } from '@/shared/components/ui/FranjaCifras';
import { useAuth } from '@/contexts/AuthContext';
import { useProjectContext } from '@/contexts/ProjectContext';
import { TODOS_LOS_PROYECTOS } from '@/shared/lib/ambitoInforme';
import { toast } from '@/shared/hooks/useToast';
import { moodleApi, type CampusMoodle, type RespuestaCampus } from '../api/moodle.api';
import ListaDeCampus from '../components/ListaDeCampus';
import CampusPendientes from '../components/CampusPendientes';
import { CursosDelCampus } from './MoodleCampusPage';

/**
 * Moodle › Cursos y alumnos (#335; antes «Conexión › Moodle»).
 *
 * Sigue al selector de campus de arriba (Diego, 25/11: «entro y no me sale nada en el
 * Moodle»; la pantalla no lo miraba):
 *   · con UN campus elegido, sus cursos directamente (o «Este campus no tiene Moodle
 *     conectado», con el enlace a Integraciones › Moodle);
 *   · con «Todos» o una empresa, la lista de campus, con un aviso de que se elija uno.
 */
export default function MoodlePage() {
  const { activeProject, isAllProjects, activeIssuerId } = useProjectContext() as {
    activeProject?: { id?: number | null; nombre?: string; type?: string } | null;
    isAllProjects?: boolean;
    activeIssuerId?: number | null;
  };
  const id = Number(activeProject?.id);
  const unCampus = !isAllProjects && !activeIssuerId && Number.isInteger(id) && id > 0 && id !== TODOS_LOS_PROYECTOS;
  if (unCampus && activeProject?.type === 'ia') {
    return (
      <Pantalla>
        <PageHeader title="Cursos y alumnos" subtitle="El Moodle de cada campus · solo lectura" />
        <div className="border-b border-border bg-card">
          <EmptyState icon={GraduationCap} title={`${activeProject?.nombre ?? 'Este proyecto'} no es un campus`} description="Las plataformas de IA no tienen Moodle. Elige un campus arriba, o «Todos» para ver la lista." />
        </div>
      </Pantalla>
    );
  }
  // `key`: al cambiar de campus arriba, la pantalla empieza de cero.
  if (unCampus) return <CursosDelCampus key={id} id={id} conVolver={false} />;
  return <TodosLosCampus />;
}

/**
 * Con «Todos» (o una empresa): los campus. Dos bloques, lo que funciona y lo que falta:
 *   · Campus conectados: su estado y sus cursos; cada fila entra al campus.
 *   · Pendientes de conectar: una lista corta, cada uno con su botón «Conectar», que lleva
 *     a la pantalla del campus, donde está el formulario.
 */
function TodosLosCampus() {
  const { user } = useAuth() as { user: { role?: string } | null };
  const [campus, setCampus] = useState<CampusMoodle[] | null>(null);
  const [actualizando, setActualizando] = useState(false);
  const puedeConectar = user?.role === 'superadmin';

  const cargar = useCallback(async (refrescar = false) => {
    setActualizando(true);
    try {
      const r = await moodleApi.campus({ refrescar });
      setCampus((r.data as RespuestaCampus).campus);
    } catch (e) {
      setCampus([]);
      toast({ title: 'No se pudo cargar Moodle', description: (e as Error).message, variant: 'destructive' });
    } finally { setActualizando(false); }
  }, []);
  useEffect(() => { cargar(); }, [cargar]);

  const { conectados, pendientes, cifras } = useMemo(() => {
    const con = (campus ?? []).filter((c) => c.configurado);
    return {
      conectados: con,
      pendientes: (campus ?? []).filter((c) => !c.configurado),
      cifras: {
        campus: campus?.length ?? 0,
        activos: con.reduce((n, c) => n + (c.cursos?.activos ?? 0), 0),
        total: con.reduce((n, c) => n + (c.cursos?.total ?? 0), 0),
      },
    };
  }, [campus]);

  // Rediseño CRM#1441: de borde a borde, sin tarjetas; las cifras en una franja y cada lista en su sección.
  return (
    <Pantalla>
      <PageHeader
        title="Cursos y alumnos"
        subtitle="El Moodle de cada campus · solo lectura"
        actions={(
          <Button
            variant="ghost"
            onClick={() => cargar(true)}
            disabled={actualizando}
          >
            <ArrowsClockwise size={15} weight="bold" className={actualizando ? 'animate-spin' : undefined} /> Actualizar
          </Button>
        )}
      />

      <p role="note" className="flex items-start gap-2 border-b border-border bg-info-soft px-4 py-2 text-[13px] text-info-soft-foreground lg:px-6" data-testid="moodle-elige-campus">
        <Info size={16} weight="fill" className="mt-0.5 shrink-0" aria-hidden="true" />
        <span>Estás viendo todos los campus. Elige uno arriba (o pulsa uno de la lista) para ver sus cursos y sus alumnos.</span>
      </p>

      {campus === null ? (
        <div className="border-b border-border bg-card px-4 py-4 lg:px-6"><SkeletonTable rows={5} columns={4} /></div>
      ) : campus.length === 0 ? (
        <div className="border-b border-border bg-card">
          <EmptyState icon={GraduationCap} title="No tienes campus asignados" description="Cuando tengas un campus, aquí verás su Moodle." />
        </div>
      ) : (
        <>
          {/* En el móvil, las tres cifras en una sola fila; la franja de cifras, en pantallas más anchas. */}
          <dl className="grid grid-cols-3 divide-x divide-border/60 border-b border-border bg-card py-3 text-center sm:hidden" data-testid="cifras-movil">
            {[
              ['Conectados', `${conectados.length}/${cifras.campus}`],
              ['Activos', String(cifras.activos)],
              ['En total', String(cifras.total)],
            ].map(([etiqueta, valor]) => (
              <div key={etiqueta} className="px-2">
                <dt className="text-[12.5px] text-muted-foreground">{etiqueta}</dt>
                <dd className="mt-0.5 text-xl font-semibold tabular-nums">{valor}</dd>
              </div>
            ))}
          </dl>
          <FranjaCifras etiqueta="Las cifras de Moodle" className="max-sm:hidden">
            <CifraFranja titulo="Campus con Moodle conectado" cifra={`${conectados.length} de ${cifras.campus}`} />
            <CifraFranja titulo="Cursos activos" cifra={String(cifras.activos)} />
            <CifraFranja titulo="Cursos en total" cifra={String(cifras.total)} />
          </FranjaCifras>

          <Seccion titulo="Campus conectados" sinRelleno>
            {conectados.length > 0 ? (
              <ListaDeCampus campus={conectados} />
            ) : (
              <EmptyState
                icon={PlugsConnected}
                title="Ningún campus tiene Moodle conectado todavía"
                description="El Moodle de cada campus se conecta en Integraciones › Moodle (elige el campus arriba) con la dirección del campus y su token."
              />
            )}
          </Seccion>

          {pendientes.length > 0 && (
            <Seccion
              titulo={<>Pendientes de conectar <span className="font-normal text-muted-foreground">· {pendientes.length}</span></>}
              accion={!puedeConectar ? <p className="text-[12.5px] text-muted-foreground">Solo un super admin puede conectar un Moodle.</p> : undefined}
              sinRelleno
            >
              <CampusPendientes campus={pendientes} puedeConectar={puedeConectar} />
            </Seccion>
          )}
        </>
      )}
    </Pantalla>
  );
}
