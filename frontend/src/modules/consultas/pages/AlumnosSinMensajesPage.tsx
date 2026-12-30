import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowsClockwise, PaperPlaneRight, UserCircleMinus } from '@phosphor-icons/react';
import { useProjectContext } from '@/contexts/ProjectContext';
import { toast } from '@/shared/hooks/useToast';
import PageHeader from '@/shared/components/ui/PageHeader';
import NoHaCargado from '../components/NoHaCargado';
import EmptyState from '@/shared/components/ui/EmptyState';
import Field from '@/shared/components/ui/Field';
import { Button } from '@/shared/components/ui/button';
import { Pantalla } from '@/shared/components/ui/Seccion';
import { Tabla, Th, Td, Fila } from '@/shared/components/ui/Tabla';
import { inputClass } from '@/shared/lib/ui';
import { consultasApi, type AlumnoSinMensajes, type Color } from '../api/consultas.api';
import ConsultasNav, { useQuienSoy, VistaMiasTodas, mensajeDeError, fechaCorta, useUltimaPeticion } from '../components/ConsultasNav';
// El recorrido guiado de la pantalla (#941, tanda E).
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import { cuantos } from '@/shared/lib/plural';

/*
  «Alumnos sin mensajes» (#189): los alumnos matriculados de cada tutor con los
  que aún no hay ninguna conversación, ni en el campus ni en el CRM. Los más
  antiguos arriba; ámbar desde el día 5 y rojo desde el 7 (decisión 7).
  «Escribir al alumno» manda el mensaje al campus y lo saca de la lista.
*/

const CLASE: Record<Color, string> = {
  verde: 'bg-success-soft text-success-soft-foreground',
  ambar: 'bg-warning-soft text-warning-soft-foreground',
  rojo: 'bg-destructive-soft text-destructive-soft-foreground',
};

export function DiasSinContacto({ a }: { a: Pick<AlumnoSinMensajes, 'dias' | 'color'> }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-semibold ${CLASE[a.color]}`}>
      <span aria-hidden="true" className="inline-block h-2 w-2 rounded-full bg-current" />
      {a.dias === 1 ? '1 día' : `${a.dias} días`}
    </span>
  );
}

function Escribir({ a, onHecho, onCancelar }: { a: AlumnoSinMensajes; onHecho: () => void; onCancelar: () => void }) {
  const [texto, setTexto] = useState('');
  const [falta, setFalta] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const id = `escribir-${a.id}`;

  async function enviar() {
    if (!texto.trim()) { setFalta(true); return; }
    setEnviando(true);
    try {
      const r = await consultasApi.escribirAlAlumno(a.id, texto.trim());
      if (r.data?.enviado) {
        toast({ title: 'Mensaje enviado al campus', description: `${a.alumno_nombre || 'El alumno'} ya no sale en esta lista.` });
      } else {
        toast({ title: 'Guardado, pero no ha llegado al campus', description: r.data?.error || 'Reinténtalo desde la consulta.', variant: 'destructive' });
      }
      onHecho();
    } catch (e) {
      toast({ title: 'No se ha podido enviar', description: mensajeDeError(e), variant: 'destructive' });
    } finally { setEnviando(false); }
  }

  return (
    <div className="mt-2 space-y-2">
      <Field label="Mensaje al alumno" htmlFor={id} required
        hint="Le llega al campus como un mensaje tuyo y queda como una conversación más en Consultas."
        error={falta ? 'Falta el mensaje: escríbelo en «Mensaje al alumno».' : undefined}>
        <textarea id={id} rows={4} value={texto}
          onChange={(e) => { setTexto(e.target.value); if (e.target.value.trim()) setFalta(false); }}
          className={`${inputClass} h-auto py-2`} />
      </Field>
      <div className="flex gap-2">
        <Button size="sm" onClick={enviar} disabled={enviando}>
          <PaperPlaneRight size={14} weight="bold" className="mr-1.5" /> {enviando ? 'Enviando…' : 'Enviar al campus'}
        </Button>
        <Button size="sm" variant="outline" onClick={onCancelar} disabled={enviando}>Cancelar</Button>
      </div>
    </div>
  );
}

export default function AlumnosSinMensajesPage() {
  const { esTutor, esAdmin } = useQuienSoy();
  const { activeProject, activeIssuerId } = useProjectContext() as unknown as {
    activeProject: { id?: number | null; nombre?: string } | null; activeIssuerId: number | null;
  };
  const [vista, setVista] = useState<'mias' | 'todas'>(esTutor ? 'mias' : 'todas');
  const [lista, setLista] = useState<AlumnoSinMensajes[]>([]);
  // Cuántos hay aunque la lista venga recortada (el servidor trae como mucho 1000).
  const [total, setTotal] = useState(0);
  const [dias, setDias] = useState({ ambar: 5, rojo: 7 });
  const [cargando, setCargando] = useState(true);
  // El motivo si la última carga ha fallado: entonces no se enseña el estado vacío.
  const [fallo, setFallo] = useState<string | null>(null);
  const [abierto, setAbierto] = useState<number | null>(null);
  const [sincronizando, setSincronizando] = useState(false);

  const ambito = useMemo(() => ({ projectId: activeIssuerId ? null : activeProject?.id ?? null, issuerId: activeIssuerId }),
    [activeProject?.id, activeIssuerId]);

  const nueva = useUltimaPeticion();
  const cargar = useCallback(async () => {
    const vale = nueva();
    setCargando(true);
    try {
      const r = await consultasApi.alumnosSinMensajes(vista === 'todas' ? ambito : undefined);
      if (!vale()) return;
      if (r.success && r.data) {
        setLista(r.data.alumnos);
        setTotal(r.data.total ?? r.data.alumnos.length);
        setDias({ ambar: r.data.diasAmbar, rojo: r.data.diasRojo });
        setFallo(null);
      }
    } catch (e) {
      if (!vale()) return;
      setLista([]);
      setTotal(0);
      setFallo(mensajeDeError(e) || 'Inténtalo de nuevo en un momento.');
      toast({ title: 'No se han podido cargar los alumnos', description: mensajeDeError(e), variant: 'destructive' });
    } finally { if (vale()) setCargando(false); }
  }, [vista, ambito, nueva]);

  useEffect(() => { cargar(); }, [cargar]);

  async function sincronizar() {
    setSincronizando(true);
    try {
      const r = await consultasApi.sincronizarAlumnos(ambito);
      const datos = r.data || [];
      const errores = datos.flatMap((x) => x.errores || []);
      if (!datos.length) {
        toast({ title: 'Ningún campus lee consultas', description: 'Márcalo en Finanzas → Integraciones → «Campus (Moodle)» → «Leer las consultas de este campus».' });
      } else if (errores.length) {
        toast({ title: 'Sincronizado, con avisos', description: errores[0], variant: 'destructive' });
      } else {
        const nuevos = datos.reduce((s, x) => s + (x.nuevos || 0), 0);
        toast({ title: nuevos ? cuantos(nuevos, 'alumno nuevo', 'alumnos nuevos') : 'Sin alumnos nuevos en el campus' });
      }
      await cargar();
    } catch (e) {
      toast({ title: 'No se ha podido sincronizar', description: mensajeDeError(e), variant: 'destructive' });
    } finally { setSincronizando(false); }
  }

  const deTodos = vista === 'todas';

  return (
    <>
      <ConsultasNav />
      {/* Rediseño CRM#1441: de borde a borde, sin tarjetas. `Pantalla` deshace el
          relleno del contenido y el margen de debajo de las pestañas, y pone el
          margen de scroll de lo que señala el recorrido (#941); en el móvil, más. */}
      <Pantalla className="max-sm:[&_[data-recorrido]]:scroll-mt-64">
        <PageHeader
          title="Alumnos sin mensajes"
          subtitle={deTodos
            ? 'Alumnos matriculados con los que su tutor aún no ha hablado. Los más antiguos arriba.'
            : 'Tus alumnos matriculados con los que aún no has hablado. Los más antiguos arriba: escríbeles desde aquí.'}
          actions={(
            <>
              <VerRecorrido id="consultas-alumnos" listo={!cargando} />
              {esAdmin && deTodos && (
                <Button variant="outline" onClick={sincronizar} disabled={sincronizando} data-recorrido="consultas-alumnos-sincronizar">
                  <ArrowsClockwise size={14} weight="bold" aria-hidden="true" /> {sincronizando ? 'Sincronizando…' : 'Sincronizar ahora'}
                </Button>
              )}
            </>
          )}
        />

        {esTutor && esAdmin && (
          <div data-recorrido="consultas-alumnos-vista" className="border-b border-border px-4 py-2.5 lg:px-6">
            <VistaMiasTodas vista={vista} onChange={setVista} textoMias="Mis alumnos" />
          </div>
        )}

        <p data-recorrido="consultas-alumnos-colores" className="border-b border-border/60 px-4 py-2 text-xs text-muted-foreground lg:px-6">
          Días sin contacto desde la matrícula: ámbar desde el día {dias.ambar} y rojo desde el {dias.rojo}.
          La lista se actualiza con el campus una vez al día.
        </p>

        {!cargando && total > lista.length && (
          <p className="border-b border-border bg-info-soft px-4 py-2 text-sm text-info-soft-foreground lg:px-6" role="status">
            Se ven los {lista.length} más antiguos de {total}. Los demás saldrán a medida que se contacte con estos.
          </p>
        )}

        {cargando ? (
          <p className="px-4 py-8 text-center text-sm text-muted-foreground lg:px-6">Cargando…</p>
        ) : fallo ? (
          <NoHaCargado titulo="No se han podido cargar los alumnos" motivo={fallo} onReintentar={cargar} />
        ) : lista.length === 0 ? (
          <EmptyState icon={UserCircleMinus} title="Nadie sin contactar"
            description={deTodos ? 'Todos los alumnos matriculados tienen ya una conversación con su tutor.' : 'Ya has hablado con todos tus alumnos.'} />
        ) : (
          // `Tabla` lleva el `relative` y su scroll: el «Acción» solo para lectores de pantalla
          // (`sr-only`, absoluto) no ensancha la página en un móvil de 375 (#941, tanda E).
          <div data-recorrido="consultas-alumnos-lista" className="border-b border-border bg-card">
            <Tabla>
              <thead>
                <tr>
                  <Th>Alumno</Th>
                  <Th>Curso</Th>
                  <Th>Proyecto</Th>
                  {deTodos && <Th>Tutor</Th>}
                  <Th>Matrícula</Th>
                  <Th>Sin contacto</Th>
                  {!deTodos && <Th><span className="sr-only">Acción</span></Th>}
                </tr>
              </thead>
              <tbody>
                {lista.map((a) => (
                  <Fila key={a.id} className="align-top">
                    {/* Aquí se abre el mensaje al alumno: esta celda sí parte líneas. */}
                    <Td className="whitespace-normal py-2">
                      <span className="font-medium">{a.alumno_nombre || 'Alumno sin nombre'}</span>
                      {a.alumno_email && <span className="block text-xs text-tenue">{a.alumno_email}</span>}
                      {abierto === a.id && (
                        <Escribir a={a} onCancelar={() => setAbierto(null)} onHecho={() => { setAbierto(null); cargar(); }} />
                      )}
                    </Td>
                    <Td className="py-2">{a.curso_nombre || '—'}</Td>
                    <Td className="py-2 text-muted-foreground">{a.campus}</Td>
                    {deTodos && <Td className="py-2">{a.tutor || '—'}</Td>}
                    <Td className="py-2 tabular-nums"
                      title={a.matricula_aproximada ? 'Aproximada: el día que el CRM vio al alumno en el campus por primera vez.' : undefined}>
                      {a.matricula_aproximada ? '≈ ' : ''}{fechaCorta(a.matriculado_desde)}
                    </Td>
                    <Td className="py-2"><DiasSinContacto a={a} /></Td>
                    {!deTodos && (
                      <Td className="py-2 pr-5 text-right">
                        {abierto !== a.id && (
                          <Button size="sm" variant="outline" onClick={() => setAbierto(a.id)}>Escribir al alumno</Button>
                        )}
                      </Td>
                    )}
                  </Fila>
                ))}
              </tbody>
            </Tabla>
          </div>
        )}
        {!deTodos && lista.length > 0 && (
          <p className="px-4 py-3 text-xs text-muted-foreground lg:px-6">
            Lo que escribas queda en <Link to="/consultas" className="underline">Consultas</Link> como una conversación más.
          </p>
        )}
      </Pantalla>
    </>
  );
}
