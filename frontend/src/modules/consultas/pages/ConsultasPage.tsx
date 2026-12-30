import Iniciales from '@/shared/components/ui/Iniciales';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowsClockwise, ChatCircleText, LockKey, MagnifyingGlass } from '@phosphor-icons/react';
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import { useAuth } from '@/contexts/AuthContext';
import { useProjectContext } from '@/contexts/ProjectContext';
import { toast } from '@/shared/hooks/useToast';
import PageHeader from '@/shared/components/ui/PageHeader';
import NoHaCargado from '../components/NoHaCargado';
import EmptyState from '@/shared/components/ui/EmptyState';
import { Button } from '@/shared/components/ui/button';
import { inputClass } from '@/shared/lib/ui';
import { Pantalla } from '@/shared/components/ui/Seccion';
import Chip from '@/shared/components/ui/Chip';
import { tieneRol, ROLES_DE_TUTOR } from '@/shared/lib/roles';
import usePermission from '@/shared/hooks/usePermission';
import {
  consultasApi, semaforo, haceCuanto, type ConsultaFila, type FiltrosConsultas, type CampusSinTutor,
} from '../api/consultas.api';
import ConsultasNav from '../components/ConsultasNav';
import CampusSinTutorAviso from '../components/CampusSinTutorAviso';
import { cuantos } from '@/shared/lib/plural';

/*
  Consultas de alumnos (#188).

    · El tutor: su bandeja, las abiertas por antigüedad con el semáforo del
      plazo (verde / ámbar / rojo, 24 h de inicio).
    · Administración: todas las del ámbito de arriba (empresa, campus o todos),
      con filtros, «sin tutor» y «Leer el campus ahora».
*/

type Vista = 'mias' | 'todas';
const PESTANAS: Array<{ clave: NonNullable<FiltrosConsultas['estado']> | 'todas'; texto: string }> = [
  { clave: 'pendientes', texto: 'Pendientes' },
  { clave: 'respondida', texto: 'Respondidas' },
  { clave: 'cerrada', texto: 'Cerradas' },
  { clave: 'todas', texto: 'Todas' },
];

export function Semaforo({ c, plazoHoras }: { c: Pick<ConsultaFila, 'estado' | 'espera_desde' | 'entrada_at'>; plazoHoras: number }) {
  const s = semaforo(c, plazoHoras);
  if (!s) {
    return (
      <span className="inline-flex h-[22px] items-center rounded-[6px] bg-muted px-2 text-xs font-medium text-muted-foreground">
        {c.estado === 'respondida' ? 'Respondida' : 'Cerrada'}
      </span>
    );
  }
  const clase = {
    verde: 'bg-success-soft text-success-soft-foreground',
    ambar: 'bg-warning-soft text-warning-soft-foreground',
    rojo: 'bg-destructive-soft text-destructive-soft-foreground',
  }[s.color];
  const texto = { verde: 'En plazo', ambar: 'Cerca del plazo', rojo: 'Fuera de plazo' }[s.color];
  return (
    <span className={`inline-flex h-[22px] items-center gap-1.5 rounded-[6px] px-2 text-xs font-medium ${clase}`}
      title={`Espera respuesta desde ${new Date(c.espera_desde || c.entrada_at).toLocaleString('es-ES')} · plazo ${plazoHoras} h`}>
      <span aria-hidden="true" className="inline-block h-1.5 w-1.5 rounded-full bg-current" />
      {texto} · {haceCuanto(s.horas)}
    </span>
  );
}

export default function ConsultasPage() {
  const { user } = useAuth() as { user: { role?: string; roles_extra?: string[] } | null };
  const { activeProject, activeIssuerId } = useProjectContext() as unknown as {
    activeProject: { id?: number | null; nombre?: string } | null; activeIssuerId: number | null;
  };
  // Lo que dice el servidor (#423): sale si salía antes Y tiene el permiso.
  const { can } = usePermission();
  const esTutor = tieneRol(user as never, ...ROLES_DE_TUTOR) && can('consultas.atender');
  // Como el servidor (`veTodoElCrm`): superadmin y soporte cuentan solo como rol
  // principal; admin, también de más. Si no, el botón sale y el servidor da 403.
  const esAdmin = (['superadmin', 'soporte'].includes(user?.role || '') || tieneRol(user as never, 'admin')) && can('consultas.view');
  const sinAcceso = !can('consultas.view') && !can('consultas.atender');
  // «Leer el campus ahora»: el servidor pide `consultas.gestionar`
  // (POST /consultas/leer-ahora), no `consultas.view`.
  const puedeLeerElCampus = can('consultas.gestionar');
  const [vista, setVista] = useState<Vista>(esTutor ? 'mias' : 'todas');
  const [pestana, setPestana] = useState<(typeof PESTANAS)[number]['clave']>('pendientes');
  const [sinTutor, setSinTutor] = useState(false);
  const [buscar, setBuscar] = useState('');
  // Lo que se busca de verdad, un momento después de dejar de escribir.
  const [buscarYa, setBuscarYa] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setBuscarYa(buscar.trim()), 300);
    return () => clearTimeout(t);
  }, [buscar]);
  // Solo vale la respuesta de la última petición: una vieja que llegue tarde no pisa la lista.
  const ultima = useRef(0);
  const [lista, setLista] = useState<ConsultaFila[]>([]);
  // Cuántas hay aunque la lista venga recortada (el servidor trae como mucho 200).
  const [total, setTotal] = useState(0);
  const [plazo, setPlazo] = useState(24);
  const [cargando, setCargando] = useState(true);
  // El motivo si la última carga ha fallado: entonces no se enseña el estado vacío.
  const [fallo, setFallo] = useState<string | null>(null);
  const [leyendo, setLeyendo] = useState(false);

  const ambito = useMemo(() => ({ projectId: activeIssuerId ? null : activeProject?.id ?? null, issuerId: activeIssuerId }),
    [activeProject?.id, activeIssuerId]);

  const cargar = useCallback(async () => {
    const yo = ++ultima.current;
    setCargando(true);
    const f: FiltrosConsultas = { estado: pestana === 'todas' ? undefined : pestana, buscar: buscarYa || undefined };
    try {
      const r = vista === 'mias' ? await consultasApi.mias(f) : await consultasApi.panel(ambito, { ...f, sinTutor });
      if (yo !== ultima.current) return;
      if (r.success && r.data) { setLista(r.data.consultas); setTotal(r.data.total ?? r.data.consultas.length); setPlazo(r.data.plazoHoras); setFallo(null); }
    } catch (e: unknown) {
      if (yo !== ultima.current) return;
      // Sin datos viejos debajo de la cabecera nueva: si no se ha podido cargar, la lista va vacía.
      setLista([]);
      setTotal(0);
      const err = e as { data?: { error?: string }; message?: string };
      setFallo(err?.data?.error || err?.message || 'Inténtalo de nuevo en un momento.');
      toast({ title: 'No se han podido cargar las consultas', description: err?.data?.error || err?.message, variant: 'destructive' });
    } finally { if (yo === ultima.current) setCargando(false); }
  }, [vista, pestana, buscarYa, sinTutor, ambito]);

  useEffect(() => { if (!sinAcceso) cargar(); }, [cargar, sinAcceso]);

  // Campus conectados sin tutor para las consultas (#189): solo administración.
  const [sinTutorCampus, setSinTutorCampus] = useState<CampusSinTutor[]>([]);
  useEffect(() => {
    if (!esAdmin || vista !== 'todas') { setSinTutorCampus([]); return; }
    consultasApi.campusSinTutor(ambito).then((r) => setSinTutorCampus(r.data || [])).catch(() => setSinTutorCampus([]));
  }, [esAdmin, vista, ambito]);

  async function leerAhora() {
    setLeyendo(true);
    try {
      const r = await consultasApi.leerAhora(ambito);
      const datos = r.data || [];
      const nuevos = datos.reduce((s, x) => s + (x.nuevos || 0), 0);
      const errores = datos.flatMap((x) => x.errores || []);
      if (!datos.length) {
        toast({ title: 'Ningún campus lee consultas', description: 'Márcalo en Finanzas → Integraciones → «Campus (Moodle)» → «Leer las consultas de este campus».' });
      } else if (errores.length) {
        toast({ title: 'Leído, con avisos', description: errores[0], variant: 'destructive' });
      } else {
        toast({ title: nuevos ? cuantos(nuevos, 'mensaje nuevo', 'mensajes nuevos') : 'Nada nuevo en el campus' });
      }
      await cargar();
    } catch (e: unknown) {
      const err = e as { data?: { error?: string }; message?: string };
      toast({ title: 'No se ha podido leer el campus', description: err?.data?.error || err?.message, variant: 'destructive' });
    } finally { setLeyendo(false); }
  }

  // Sin ninguno de los dos permisos el servidor da 403: mejor decirlo que
  // enseñar «Nada pendiente», como si no hubiera consultas.
  if (sinAcceso) {
    return (
      <Pantalla>
        <PageHeader title="Consultas de alumnos" subtitle="Las dudas que escriben los alumnos en el campus" />
        <div className="border-b border-border bg-card">
          <EmptyState icon={LockKey} title="No tienes acceso a las consultas de alumnos"
            description="Las atienden los tutores y las ve administración. Si crees que deberías verlas, pídelo a un administrador." />
        </div>
      </Pantalla>
    );
  }

  return (
    <>
      {/* Fuera de `Pantalla`: su margen de scroll del recorrido (#941) va aquí. */}
      <div data-recorrido="consultas-pestanas" className="scroll-mt-40 max-sm:scroll-mt-64"><ConsultasNav /></div>
      {/* Rediseño #1441: de borde a borde, sin tarjetas. `Pantalla` deshace el
          relleno del contenido y pone el margen de scroll de lo que señala el
          recorrido (#941); en el móvil, más. Estados con Chip y la lista en filas. */}
      <Pantalla className="max-sm:[&_[data-recorrido]]:scroll-mt-64">
      <PageHeader
        title="Consultas de alumnos"
        subtitle={vista === 'mias'
          ? 'Las dudas que te escriben tus alumnos en el campus. Responde desde aquí: les llega al campus.'
          : `Todas las consultas de ${activeIssuerId ? 'la empresa elegida' : activeProject?.id && activeProject.id > 0 ? activeProject.nombre : 'tus campus'}.`}
        actions={(
          <>
            <VerRecorrido id="consultas-chat" listo={!cargando} />
            {puedeLeerElCampus && vista === 'todas' && (
              <Button variant="outline" onClick={leerAhora} disabled={leyendo} data-recorrido="consultas-leer">
                <ArrowsClockwise size={14} weight="bold" aria-hidden="true" className={leyendo ? 'animate-spin' : ''} />
                <span className="max-sm:sr-only">{leyendo ? 'Leyendo…' : 'Leer el campus ahora'}</span>
              </Button>
            )}
          </>
        )}
      />

      <div className="border-b border-border px-4 py-2.5 empty:hidden lg:px-6">
        <CampusSinTutorAviso campus={sinTutorCampus} />
      </div>

      {esTutor && esAdmin && (
        <div className="border-b border-border px-4 py-2.5 lg:px-6">
          <div role="tablist" aria-label="Qué consultas" data-recorrido="consultas-vista" className="inline-flex rounded-[7px] border border-border bg-muted p-0.5">
            {(['mias', 'todas'] as Vista[]).map((v) => (
              <button key={v} type="button" role="tab" aria-selected={vista === v} onClick={() => setVista(v)}
                className={`h-7 px-3 rounded-[6px] text-sm font-medium ${vista === v ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground'}`}>
                {v === 'mias' ? 'Mis consultas' : 'Todas'}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-col gap-2 border-b border-border px-4 py-2.5 max-sm:flex-col-reverse sm:flex-row sm:items-center sm:justify-between lg:px-6">
        <div role="tablist" aria-label="Estado" className="sin-barra -mx-4 flex items-center gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:px-0" data-recorrido="consultas-estado">
          {PESTANAS.map((p) => (
            <Chip key={p.clave} role="tab" aria-selected={pestana === p.clave} activo={pestana === p.clave} onClick={() => setPestana(p.clave)}>
              {p.texto}
            </Chip>
          ))}
          {esAdmin && vista === 'todas' && (
            <label className="ml-2 inline-flex flex-none items-center whitespace-nowrap gap-1.5 text-sm text-muted-foreground">
              <input type="checkbox" checked={sinTutor} onChange={(e) => setSinTutor(e.target.checked)} /> Solo sin tutor
            </label>
          )}
        </div>
        <div className="relative sm:w-72" data-recorrido="consultas-buscar">
          <MagnifyingGlass size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <input value={buscar} onChange={(e) => setBuscar(e.target.value)} autoComplete="off"
            placeholder="Buscar alumno, correo o curso" aria-label="Buscar alumno, correo o curso"
            className={`${inputClass} pl-8`} />
        </div>
      </div>

      {cargando ? (
        <p className="px-4 py-8 text-center text-sm text-muted-foreground lg:px-6">Cargando…</p>
      ) : fallo ? (
        <NoHaCargado titulo="No se han podido cargar las consultas" motivo={fallo} onReintentar={cargar} />
      ) : lista.length === 0 ? (
        <EmptyState icon={ChatCircleText} title={pestana === 'pendientes' ? 'Nada pendiente' : 'No hay consultas aquí'}
          description={pestana === 'pendientes' ? 'Ningún alumno espera respuesta.' : 'Cambia de pestaña o de filtro.'} />
      ) : (
        <>
        {total > lista.length && (
          <p className="border-b border-border bg-info-soft px-4 py-2 text-sm text-info-soft-foreground lg:px-6" role="status">
            Se ven {lista.length} de {total}. Para encontrar una que no sale, búscala por el alumno, el correo o el curso.
          </p>
        )}
        <ul className="border-b border-border bg-card" aria-label="Consultas" data-recorrido="consultas-lista">
          {lista.map((c) => (
            <li key={c.id}>
              <Link to={`/consultas/${c.id}`} className="grid grid-cols-[32px_minmax(0,1fr)] gap-x-3 px-4 py-3 hover:bg-muted/50">
                <Iniciales nombre={c.alumno_nombre} neutro />
                <div className="min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-medium">{c.alumno_nombre || 'Alumno sin nombre'}</span>
                  <Semaforo c={c} plazoHoras={plazo} />
                </div>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {c.campus}{c.curso_nombre ? ` · ${c.curso_nombre}` : ''}
                  {vista === 'todas' ? ` · ${c.tutor ? `Tutor: ${c.tutor}` : 'Sin tutor'}` : ''}
                  {c.sin_enviar > 0 ? ' · respuesta sin llegar al campus' : ''}
                </p>
                {c.ultimo_mensaje && <p className="mt-1 text-sm text-foreground line-clamp-2">{c.ultimo_mensaje}</p>}
                </div>
              </Link>
            </li>
          ))}
        </ul>
        </>
      )}
      </Pantalla>
    </>
  );
}
