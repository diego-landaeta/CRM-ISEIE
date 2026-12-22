import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowsClockwise, GraduationCap, Info, PlugsConnected } from '@phosphor-icons/react';
import PageHeader from '@/shared/components/ui/PageHeader';
import EmptyState from '@/shared/components/ui/EmptyState';
import SkeletonTable from '@/shared/components/ui/SkeletonTable';
import { Pantalla } from '@/shared/components/ui/Seccion';
import { FranjaCifras, CifraFranja } from '@/shared/components/ui/FranjaCifras';
import Card from '@/shared/components/ui/Card';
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
      <div className="space-y-6">
        <PageHeader title="Cursos y alumnos" subtitle="El Moodle de cada campus · solo lectura" />
        <Card>
          <EmptyState icon={GraduationCap} title={`${activeProject?.nombre ?? 'Este proyecto'} no es un campus`} description="Las plataformas de IA no tienen Moodle. Elige un campus arriba, o «Todos» para ver la lista." />
        </Card>
      </div>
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

  return (
    <Pantalla>
      <PageHeader
        title="Cursos y alumnos"
        subtitle="El Moodle de cada campus · solo lectura"
        actions={(
          <button
            type="button"
            onClick={() => cargar(true)}
            disabled={actualizando}
            className="inline-flex h-8 items-center gap-1.5 rounded-[7px] px-2.5 text-[13px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-60"
          >
            <ArrowsClockwise size={15} className={actualizando ? 'animate-spin' : undefined} /> Actualizar
          </button>
        )}
      />

      <p role="note" className="flex items-start gap-2 border-b border-border bg-info-soft px-4 py-2.5 text-sm text-info-soft-foreground lg:px-6" data-testid="moodle-elige-campus">
        <Info size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
        <span>Estás viendo todos los campus. Elige uno arriba (o pulsa uno de la lista) para ver sus cursos y sus alumnos.</span>
      </p>

      {campus === null ? (
        <div className="px-4 py-4 lg:px-6"><SkeletonTable rows={5} columns={4} /></div>
      ) : campus.length === 0 ? (
        <div className="border-b border-border bg-card"><EmptyState icon={GraduationCap} title="No tienes campus asignados" description="Cuando tengas un campus, aquí verás su Moodle." /></div>
      ) : (
        <>
          <FranjaCifras etiqueta="Moodle de los campus">
            <CifraFranja titulo="Campus con Moodle conectado" cifra={`${conectados.length} de ${cifras.campus}`} />
            <CifraFranja titulo="Cursos activos" cifra={cifras.activos} />
            <CifraFranja titulo="Cursos en total" cifra={cifras.total} />
          </FranjaCifras>

          <section aria-labelledby="titulo-conectados" className="border-b border-border bg-card">
            <h2 id="titulo-conectados" className="px-4 pt-5 pb-2 text-sm font-semibold lg:px-6">Campus conectados</h2>
            <div className="border-t border-border">
              {conectados.length > 0 ? (
                <ListaDeCampus campus={conectados} />
              ) : (
                <EmptyState
                  icon={PlugsConnected}
                  title="Ningún campus tiene Moodle conectado todavía"
                  description="El Moodle de cada campus se conecta en Integraciones › Moodle (elige el campus arriba) con la dirección del campus y su token."
                />
              )}
            </div>
          </section>

          {pendientes.length > 0 && (
            <section aria-labelledby="titulo-pendientes" className="border-b border-border bg-card">
              <div className="flex items-baseline justify-between gap-3 px-4 pt-5 pb-2 lg:px-6">
                <h2 id="titulo-pendientes" className="text-sm font-semibold">Pendientes de conectar <span className="font-normal text-muted-foreground">· {pendientes.length}</span></h2>
                {!puedeConectar && <p className="text-xs text-muted-foreground">Solo un super admin puede conectar un Moodle.</p>}
              </div>
              <div className="border-t border-border">
                <CampusPendientes campus={pendientes} puedeConectar={puedeConectar} />
              </div>
            </section>
          )}
        </>
      )}
    </Pantalla>
  );
}
