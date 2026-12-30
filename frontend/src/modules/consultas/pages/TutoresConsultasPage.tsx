import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { UsersThree } from '@phosphor-icons/react';
import { useProjectContext } from '@/contexts/ProjectContext';
import { toast } from '@/shared/hooks/useToast';
import PageHeader from '@/shared/components/ui/PageHeader';
import EmptyState from '@/shared/components/ui/EmptyState';
import { Pantalla } from '@/shared/components/ui/Seccion';
import { Tabla, Th, Td, Fila } from '@/shared/components/ui/Tabla';
import { consultasApi, type TutorPanel, type CampusSinTutor } from '../api/consultas.api';
import NoHaCargado from '../components/NoHaCargado';
import ConsultasNav, { mensajeDeError, fechaCorta, useUltimaPeticion } from '../components/ConsultasNav';
import { NivelCargaChip } from './MiCargaPage';
import CampusSinTutorAviso from '../components/CampusSinTutorAviso';
import AvisoTutoresInactivos from '../components/AvisoTutoresInactivos';
import usePermission from '@/shared/hooks/usePermission';
// El recorrido guiado de la pantalla (#941, tanda E).
import VerRecorrido from '@/shared/components/ui/VerRecorrido';

/*
  Panel de tutores para administración (#189): el nivel de carga y el texto de
  cada tutor, cuándo lo actualizó y sus datos reales. Lo filtra el selector de
  arriba (empresa, campus o todos).

  #1019: su última entrada a Moodle y sus consultas fuera de plazo, marcadas cuando
  pasan lo del aviso de tutores inactivos, y la tarjeta de ese aviso.
*/

const DIA = 86_400_000;
const diasDesde = (iso: string | null | undefined) => (iso ? Math.floor((Date.now() - new Date(iso).getTime()) / DIA) : null);

export default function TutoresConsultasPage() {
  const { activeProject, activeIssuerId } = useProjectContext() as unknown as {
    activeProject: { id?: number | null; nombre?: string } | null; activeIssuerId: number | null;
  };
  const [tutores, setTutores] = useState<TutorPanel[]>([]);
  const [sinTutor, setSinTutor] = useState<CampusSinTutor[]>([]);
  const [plazo, setPlazo] = useState(7);
  // Los días del aviso de tutores inactivos (#1019): marca a quien los pasa.
  const [diasSinEntrar, setDiasSinEntrar] = useState<number | null>(null);
  const [cargando, setCargando] = useState(true);
  const { can } = usePermission();
  const veAviso = can('consultas.aviso_inactivos');
  // El motivo si la última carga ha fallado: entonces no se enseña el estado vacío.
  const [fallo, setFallo] = useState<string | null>(null);

  const ambito = useMemo(() => ({ projectId: activeIssuerId ? null : activeProject?.id ?? null, issuerId: activeIssuerId }),
    [activeProject?.id, activeIssuerId]);

  const nueva = useUltimaPeticion();
  const cargar = useCallback(async () => {
    const vale = nueva();
    setCargando(true);
    try {
      const r = await consultasApi.panelDeTutores(ambito);
      if (!vale()) return;
      if (r.success && r.data) {
        setTutores(r.data.tutores); setSinTutor(r.data.campusSinTutor); setPlazo(r.data.diasPlazoCarga);
        setDiasSinEntrar(r.data.avisoInactivos?.dias_sin_entrar ?? null); setFallo(null);
      }
    } catch (e) {
      if (!vale()) return;
      setTutores([]); setSinTutor([]);
      setFallo(mensajeDeError(e) || 'Inténtalo de nuevo en un momento.');
      toast({ title: 'No se ha podido cargar el panel de tutores', description: mensajeDeError(e), variant: 'destructive' });
    } finally { if (vale()) setCargando(false); }
  }, [ambito, nueva]);

  useEffect(() => { cargar(); }, [cargar]);

  return (
    <>
      <ConsultasNav />
      {/* Rediseño CRM#1441: de borde a borde, sin tarjetas. `Pantalla` deshace el
          relleno del contenido y el margen de debajo de las pestañas, y pone el
          margen de scroll de lo que señala el recorrido (#941); en el móvil, más. */}
      <Pantalla className="max-sm:[&_[data-recorrido]]:scroll-mt-64">
        <PageHeader title="Tutores"
          subtitle={`La carga de trabajo que indica cada tutor y lo que cuenta el CRM. Se marca «desactualizada» a los ${plazo} días sin cambiarla.`}
          actions={<VerRecorrido id="consultas-tutores" listo={!cargando} />} />

        {/* El aviso lo comparte la bandeja de Consultas (que no se toca aquí): va
            en su franja; sin campus sin tutor, la franja no ocupa sitio. */}
        <div className="border-b border-border px-4 py-2.5 empty:hidden lg:px-6">
          <CampusSinTutorAviso campus={sinTutor} data-recorrido="consultas-tutores-sin-tutor" />
        </div>

        {veAviso && <AvisoTutoresInactivos ambito={ambito} alCambiar={(a) => setDiasSinEntrar(a.dias_sin_entrar)} />}

        {cargando ? (
          <p className="px-4 py-8 text-center text-sm text-muted-foreground lg:px-6">Cargando…</p>
        ) : fallo ? (
          <NoHaCargado titulo="No se ha podido cargar el panel de tutores" motivo={fallo} onReintentar={cargar} />
        ) : tutores.length === 0 ? (
          <EmptyState icon={UsersThree} title="No hay tutores aquí" description="Cambia de empresa o de campus en el selector de arriba." />
        ) : (
          <div data-recorrido="consultas-tutores-tabla" className="border-b border-border bg-card">
            {/* Las cabeceras largas parten en dos líneas: así «Fuera de plazo» cabe a 1280 sin desplazar. */}
            <Tabla className="[&_th]:h-auto [&_th]:whitespace-normal [&_th]:py-2 [&_th]:align-bottom">
              <thead>
                <tr>
                  <Th>Tutor</Th>
                  <Th>Nivel</Th>
                  <Th>En qué está</Th>
                  <Th>Actualizada</Th>
                  <Th numero>Alumnos activos</Th>
                  <Th numero>Consultas abiertas</Th>
                  <Th numero>Sin mensajes</Th>
                  <Th>Última entrada a Moodle</Th>
                  <Th numero className="min-w-20">Fuera de plazo</Th>
                </tr>
              </thead>
              <tbody>
                {tutores.map((t) => (
                  <Fila key={t.id} className="align-top">
                    <Td className="min-w-40 whitespace-normal py-2">
                      <span className="font-medium">{t.nombre}</span>
                      {t.disponible === false && (
                        <span className="ml-1.5 inline-flex rounded bg-muted px-1.5 py-0.5 text-xs font-medium text-muted-foreground"
                          title={t.motivo_no_disponible || undefined}>No disponible</span>
                      )}
                      <span className="block text-xs text-tenue">
                        {[...(t.empresas || []), ...t.campus].join(' · ')}
                      </span>
                    </Td>
                    <Td className="py-2"><NivelCargaChip nivel={t.carga?.nivel} /></Td>
                    <Td className={`max-w-xs whitespace-pre-line py-2${t.carga?.texto ? ' min-w-32' : ''}`}>{t.carga?.texto || '—'}</Td>
                    <Td className="py-2 tabular-nums">
                      {t.carga ? fechaCorta(t.carga.created_at) : 'Nunca'}
                      {t.desactualizada && (
                        <span className="mt-0.5 block w-fit rounded bg-warning-soft px-1.5 py-0.5 text-xs font-medium text-warning-soft-foreground">Desactualizada</span>
                      )}
                    </Td>
                    <Td numero className="py-2">{t.alumnos_activos}</Td>
                    <Td numero className="py-2">{t.consultas_abiertas}</Td>
                    <Td numero className="py-2">{t.alumnos_sin_mensajes}</Td>
                    <Td className="whitespace-nowrap py-2 tabular-nums">
                      {t.ultimo_acceso_moodle ? fechaCorta(t.ultimo_acceso_moodle) : <span className="text-muted-foreground">Sin dato</span>}
                      {diasSinEntrar != null && (diasDesde(t.ultimo_acceso_moodle) ?? -1) >= diasSinEntrar && (
                        <span className="mt-0.5 block w-fit rounded bg-warning-soft px-1.5 py-0.5 text-xs font-medium text-warning-soft-foreground">
                          {diasDesde(t.ultimo_acceso_moodle)} días sin entrar
                        </span>
                      )}
                    </Td>
                    <Td numero className={`py-2${t.consultas_fuera_de_plazo ? ' font-medium text-destructive' : ''}`}>
                      {t.consultas_fuera_de_plazo ?? 0}
                    </Td>
                  </Fila>
                ))}
              </tbody>
            </Tabla>
          </div>
        )}
        <p data-recorrido="consultas-tutores-fichas" className="px-4 py-3 text-xs text-muted-foreground lg:px-6">
          Las fichas de los tutores, sus campus y sus empresas están en <Link to="/tutores" className="underline">Tutores</Link>.
        </p>
      </Pantalla>
    </>
  );
}
