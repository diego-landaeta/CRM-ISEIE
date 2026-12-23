import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowClockwise, ArrowDown, ArrowSquareOut, ArrowUp, BookOpen, DownloadSimple, FloppyDisk, Plus, Trash,
  UploadSimple, UserPlus, Warning,
} from '@phosphor-icons/react';
import EmptyState from '@/shared/components/ui/EmptyState';
import PageHeader from '@/shared/components/ui/PageHeader';
import Persona from '@/shared/components/ui/Persona';
import { Button } from '@/shared/components/ui/button';
import { Pantalla, Seccion } from '@/shared/components/ui/Seccion';
import Field from '@/shared/components/ui/Field';
import Select from '@/shared/components/ui/Select';
import ConfirmDialog from '@/shared/components/ui/ConfirmDialog';
import usePermission from '@/shared/hooks/usePermission';
import { useCampusDeLaPantalla } from '@/shared/hooks/useCampusDeLaPantalla';
import { toast } from '@/shared/hooks/useToast';
import { inputClass } from '@/shared/lib/ui';
import { hoyEnMadrid } from '@/shared/lib/fechas';
import { tutoresApi } from '@/modules/tutores/api/tutores.api';
import { campusDelRechazo } from '@/modules/tutores/lib/colaboraciones';
import {
  formacionesApi, HORAS_POR_TIPO, TIPOS_FORMACION, type DesbloqueoMoodle, type Formacion, type TipoFormacion,
} from '../api/formaciones.api';
import { cuandoSeComprobo, distintoDelModulo, sePuedeTraer, textoDelDesbloqueoDistinto } from '../lib/moodleFormacion';
import {
  datosDeForm, diasDelCursoUnido, formDesde, MAX_DIAS_DESBLOQUEO, moduloVacio, moverModulo, problemaDelForm, sumaDeHoras, type FormacionForm, type ModuloForm,
} from '../lib/formacionForm';
import { RUTA_FORMACIONES, rutaDeFormacion } from '../lib/rutasFormacion';
import LlevarAMoodle from '../components/LlevarAMoodle';
import AlumnosDeFormacion from '../components/AlumnosDeFormacion';
import VerRecorrido from '@/shared/components/ui/VerRecorrido';

/**
 * La ficha de una formación (CRM-ISEIE#767, gemela de CRM#1113): sus datos, sus módulos y sus tutoras,
 * en una pantalla. Al guardar va todo de una vez (datos y módulos en una
 * transacción). Las tutoras son las colaboraciones de Tutores: se añaden y se
 * quitan aquí mismo: solo la tutora y desde cuándo (sin «% de comisión», Diego
 * 24/11; el % se pone en Tutores); quitar una con comisiones la cierra con fecha de
 * fin, no la borra.
 *
 * Fases siguientes (en la misma pantalla): crear o actualizar su curso de Moodle
 * con una sección por módulo, y su ficha en la web.
 */

const MONEDAS = ['EUR', 'USD', 'MXN', 'COP', 'CLP', 'PEN', 'ARS'];

// Los avisos de la pantalla: una tira de borde a borde.
const AVISO = 'border-b border-border px-4 py-2.5 text-[13px] lg:px-6';
const BOTON_ICONO = 'inline-grid h-8 w-8 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40';
const BOTON_BORRAR = `${BOTON_ICONO} hover:bg-destructive-soft hover:text-destructive-soft-foreground`;

export default function FormacionEditorPage() {
  const { id: param } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const campusPantalla = useCampusDeLaPantalla();
  const { can } = usePermission();
  const esNueva = param === 'nueva';
  const productId = esNueva ? null : Number(param);
  const campusId = Number(params.get('campus')) || campusPantalla.id || null;

  const [formacion, setFormacion] = useState<Formacion | null>(null);
  const [form, setForm] = useState<FormacionForm>(() => formDesde(null));
  const [cargando, setCargando] = useState(!esNueva);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [cambiado, setCambiado] = useState(false);
  const [nuevosSinTocar, setNuevosSinTocar] = useState<ReadonlySet<string>>(new Set());
  const tocado = (clave: string) => setNuevosSinTocar((s) => {
    if (!s.has(clave)) return s;
    const otro = new Set(s); otro.delete(clave); return otro;
  });

  const puedeEditar = esNueva ? can('products.create') : can('products.edit');
  // «Se desbloquea a los … días» (CRM#1124) va con la fase 2 de Moodle: solo se ve (y se
  // manda) cuando se puede llevar la formación a Moodle desde aquí.
  const conDesbloqueo = Boolean(formacion?.moodle?.disponible);
  // Los días que tiene cada sección en el curso unido, según lo último que se llevó. Si un
  // módulo se vacía, en Moodle siguen hasta que se vuelva a llevar (revisión de Diego).
  const diasEnMoodle = diasDelCursoUnido(formacion);

  // CRM#873: lo último leído en Moodle de los días de «se desbloquea» (lo trae la formación, sin
  // preguntar a Moodle) y, en cuanto llega, lo que lee la vista previa de «Actualizar en Moodle».
  const [desbloqueo, setDesbloqueo] = useState<DesbloqueoMoodle | null>(null);
  useEffect(() => { setDesbloqueo(formacion?.desbloqueo_moodle ?? null); }, [formacion]);
  const [comprobando, setComprobando] = useState(false);
  const [trayendo, setTrayendo] = useState(false);
  const [pedirLlevar, setPedirLlevar] = useState(0);
  const conAvisosDeMoodle = conDesbloqueo && Boolean(formacion?.moodle?.conectado && desbloqueo?.se_sabe);
  const distintos = conAvisosDeMoodle ? desbloqueo?.distintos.length ?? 0 : 0;

  const cargar = useCallback(async () => {
    if (!productId || !campusId) return;
    setCargando(true);
    setError(null);
    try {
      const r = await formacionesApi.ver(productId, campusId);
      setFormacion(r.data ?? null);
      setForm(formDesde(r.data));
      setCambiado(false);
    } catch (e) {
      setError((e as Error).message);
    } finally { setCargando(false); }
  }, [productId, campusId]);

  useEffect(() => { cargar(); }, [cargar]);

  const cambiar = (cambios: Partial<FormacionForm>) => { setForm((f) => ({ ...f, ...cambios })); setCambiado(true); };
  const cambiarModulo = (i: number, cambios: Partial<ModuloForm>) => {
    setForm((f) => ({ ...f, modulos: f.modulos.map((m, j) => (j === i ? { ...m, ...cambios } : m)) }));
    setCambiado(true);
  };

  const problema = problemaDelForm(form);
  // El módulo recién añadido no es un error hasta que alguien lo toca (CRM#1269):
  // hasta entonces, solo se dice qué falta, sin rojo.
  const problemaVisible = problemaDelForm(form, { sinTocar: nuevosSinTocar });
  const nuevoSinTitulo = !problemaVisible && problema
    ? form.modulos.findIndex((m) => !m.titulo.trim()) : -1;
  const suma = useMemo(() => sumaDeHoras(form.modulos), [form.modulos]);
  const horasDeLaRegla = form.tipo ? HORAS_POR_TIPO[form.tipo] : null;
  const horasEscritas = Number(form.horas) || null;
  const descuadre = horasEscritas && suma > 0 && suma !== horasEscritas;

  async function guardar() {
    if (!campusId || problema) return;
    setGuardando(true);
    try {
      const datos = datosDeForm(form, { conDesbloqueo });
      const r = productId
        ? await formacionesApi.guardar(productId, campusId, datos)
        : await formacionesApi.crear(campusId, datos);
      toast({ title: productId ? 'Formación guardada' : 'Formación creada', description: datos.nombre });
      if (!productId && r.data?.id) {
        navigate(rutaDeFormacion(r.data.id, campusId), { replace: true });
        return;
      }
      setFormacion(r.data ?? null);
      setForm(formDesde(r.data));
      setCambiado(false);
    } catch (e) {
      toast({ title: 'No se ha podido guardar', description: (e as Error).message, variant: 'destructive' });
    } finally { setGuardando(false); }
  }

  /** «Comprobar ahora» (CRM#873): vuelve a leer en Moodle los días de cada módulo. */
  async function comprobarEnMoodle() {
    if (!productId || !campusId) return;
    setComprobando(true);
    try {
      const r = await formacionesApi.comprobarDesbloqueo(productId, campusId);
      if (r.data) setDesbloqueo(r.data);
    } catch (e) {
      toast({ title: 'No se ha podido comprobar en Moodle', description: (e as Error).message, variant: 'destructive' });
    } finally { setComprobando(false); }
  }

  /** «Traer lo de Moodle» (CRM#873): copia aquí los días que tiene ese módulo en Moodle. No cambia Moodle. */
  async function traerDeMoodle(moduloId: number) {
    if (!productId || !campusId) return;
    setTrayendo(true);
    try {
      const r = await formacionesApi.traerDesbloqueo(productId, campusId, [moduloId]);
      const traidos = r.data?.traidos ?? [];
      toast({
        title: traidos.length ? 'Días traídos de Moodle' : 'Ya coincidían con Moodle',
        description: traidos.map((t) => `${t.modulo}: ${t.dias ? `a los ${t.dias} días` : 'desde el principio'}`).join(' · ') || undefined,
      });
      if (r.data?.formacion) {
        setFormacion(r.data.formacion);
        setForm(formDesde(r.data.formacion));
        setCambiado(false);
      }
    } catch (e) {
      toast({ title: 'No se han podido traer los días de Moodle', description: (e as Error).message, variant: 'destructive' });
    } finally { setTrayendo(false); }
  }

  if (!campusId) {
    return (
      <Pantalla>
        <PageHeader title="Formación" alVolver={() => navigate(RUTA_FORMACIONES)} />
        <EmptyState icon={BookOpen} title="Elige el campus"
          description={<>Se elige en <Link to={RUTA_FORMACIONES} className="font-medium text-primary hover:underline">Formaciones</Link>.</>} />
      </Pantalla>
    );
  }

  return (
    // El margen de scroll de lo que señala el recorrido: que la barra fija no lo tape.
    <Pantalla className="max-sm:[&_[data-recorrido]]:scroll-mt-64">
      <PageHeader
        title={esNueva ? 'Nueva formación' : (formacion?.nombre || 'Formación')}
        subtitle={esNueva ? undefined : formacion?.nombre}
        alVolver={() => navigate(RUTA_FORMACIONES)}
        actions={(
          <>
            {/* El recorrido de la ficha (UX 28/11, CRM#1266): solo con el botón (CRM#1012). */}
            <VerRecorrido id="ficha-formacion" compacto />
            {puedeEditar && (
              <Button onClick={guardar} disabled={guardando || Boolean(problema) || (!esNueva && !cambiado)} title={problema || undefined}>
                <FloppyDisk size={16} aria-hidden="true" />
                {guardando ? 'Guardando…' : (esNueva ? 'Crear formación' : 'Guardar')}
              </Button>
            )}
          </>
        )}
      />

      {cargando && <p className="px-4 py-4 text-[13px] text-muted-foreground lg:px-6">Cargando…</p>}
      {error && <p className={`${AVISO} bg-destructive-soft text-destructive-soft-foreground`} role="alert">{error}</p>}

      {!cargando && !error && (
        <>
          {formacion?.de_la_web && (
            <p className={`${AVISO} bg-warning-soft text-warning-soft-foreground`} role="status">
              Esta formación viene de la web: en cada importación se vuelven a escribir el nombre, el precio y lo que diga la web.
              Los módulos, el tipo y las fechas se quedan. Hasta que el CRM escriba en la web, cambia allí lo que deba durar.
            </p>
          )}
          {problemaVisible && cambiado && <p className={`${AVISO} bg-destructive-soft text-destructive-soft-foreground`} role="alert">{problemaVisible}</p>}
          {nuevoSinTitulo >= 0 && cambiado && (
            <p className={`${AVISO} text-muted-foreground`} role="status">Escribe el título del módulo {nuevoSinTitulo + 1} para poder guardar.</p>
          )}

          <Seccion titulo="Datos" data-recorrido="formacion-datos">
            <div className="max-w-4xl space-y-3 pt-1">
            <Field label="Nombre" required htmlFor="formacion-nombre">
              <input id="formacion-nombre" value={form.nombre} disabled={!puedeEditar} onChange={(e) => cambiar({ nombre: e.target.value })}
                placeholder="Máster en …" className={inputClass} autoComplete="off" />
            </Field>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Tipo" htmlFor="formacion-tipo"
                hint={!formacion?.tipo_formacion && formacion?.tipo_por_nombre ? 'Propuesto por el nombre: se guarda al guardar.' : undefined}>
                <Select<TipoFormacion | ''> id="formacion-tipo" value={form.tipo} disabled={!puedeEditar}
                  onChange={(v) => cambiar({ tipo: v })} placeholder="Sin decir"
                  options={[{ value: '', label: 'Sin decir' }, ...TIPOS_FORMACION]} ariaLabel="Tipo de formación" />
              </Field>
              <Field label="Horas totales" htmlFor="formacion-horas"
                hint={[
                  suma > 0 ? `Los módulos suman ${suma} h.` : null,
                  !form.horas && horasDeLaRegla ? `Vacío: ${horasDeLaRegla} h (la regla del tipo).` : null,
                  formacion?.horas_texto && formacion.horas_totales == null ? `Guardado: «${formacion.horas_texto}».` : null,
                ].filter(Boolean).join(' ') || undefined}>
                <input id="formacion-horas" type="number" min={1} max={5000} inputMode="numeric" value={form.horas} disabled={!puedeEditar}
                  onChange={(e) => cambiar({ horas: e.target.value })} placeholder={horasDeLaRegla ? String(horasDeLaRegla) : ''} className={inputClass} />
              </Field>
              <Field label="Modalidad" htmlFor="formacion-modalidad">
                <input id="formacion-modalidad" value={form.modalidad} disabled={!puedeEditar} onChange={(e) => cambiar({ modalidad: e.target.value })}
                  placeholder="Online" className={inputClass} autoComplete="off" />
              </Field>
            </div>
            {descuadre && (
              <p className="rounded-md bg-warning-soft px-3 py-2 text-[13px] text-warning-soft-foreground">Las horas totales ({horasEscritas}) no coinciden con la suma de los módulos ({suma}).</p>
            )}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Field label="Precio" htmlFor="formacion-precio">
                <input id="formacion-precio" type="number" min={0} step="0.01" inputMode="decimal" value={form.precio} disabled={!puedeEditar}
                  onChange={(e) => cambiar({ precio: e.target.value })} className={inputClass} />
              </Field>
              <Field label="Moneda" htmlFor="formacion-moneda">
                <Select<string> id="formacion-moneda" value={form.moneda} disabled={!puedeEditar} onChange={(v) => cambiar({ moneda: v })}
                  options={[...new Set([form.moneda, ...MONEDAS].filter(Boolean))].map((m) => ({ value: m, label: m }))} ariaLabel="Moneda" />
              </Field>
              <Field label="Inicio" htmlFor="formacion-inicio" hint={formacion?.fecha_inicio_texto ? `En la web: «${formacion.fecha_inicio_texto}».` : undefined}>
                <input id="formacion-inicio" type="date" value={form.fecha_inicio} disabled={!puedeEditar}
                  onChange={(e) => cambiar({ fecha_inicio: e.target.value })} className={inputClass} />
              </Field>
              <Field label="Fin" htmlFor="formacion-fin">
                <input id="formacion-fin" type="date" value={form.fecha_fin} min={form.fecha_inicio || undefined} disabled={!puedeEditar}
                  onChange={(e) => cambiar({ fecha_fin: e.target.value })} className={inputClass} />
              </Field>
            </div>
            </div>
          </Seccion>

          <Seccion
            data-recorrido="formacion-modulos"
            titulo={(
              <>
                Módulos{' '}
                <span className="ml-1 font-normal tabular-nums text-muted-foreground">{form.modulos.length}{suma > 0 ? ` · ${suma} h` : ''}</span>
              </>
            )}
            accion={puedeEditar && (
              <Button variant="outline" onClick={() => {
                const nuevo = moduloVacio();
                setNuevosSinTocar((s) => new Set(s).add(nuevo.clave));
                cambiar({ modulos: [...form.modulos, nuevo] });
              }}>
                <Plus size={16} aria-hidden="true" /> Añadir módulo
              </Button>
            )}
            sinRelleno
          >
            {conAvisosDeMoodle && (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-4 pb-2 text-[13px] text-muted-foreground lg:px-6" data-testid="desbloqueo-comprobado">
                <span className={distintos ? 'rounded-md bg-warning-soft px-2 py-1 text-warning-soft-foreground' : undefined}>
                  {distintos === 0 ? 'Los días de «se desbloquea» coinciden con Moodle.'
                    : distintos === 1 ? 'En Moodle, un módulo tiene otros días de «se desbloquea» que aquí.'
                      : `En Moodle, ${distintos} módulos tienen otros días de «se desbloquea» que aquí.`}
                </span>
                {desbloqueo?.comprobado_at && <span>Comprobado {cuandoSeComprobo(desbloqueo.comprobado_at)}.</span>}
                <Button variant="ghost" size="sm" onClick={comprobarEnMoodle} disabled={comprobando}>
                  <ArrowClockwise size={16} aria-hidden="true" className={comprobando ? 'animate-spin motion-reduce:animate-none' : undefined} />
                  {comprobando ? 'Comprobando…' : 'Comprobar ahora'}
                </Button>
              </div>
            )}
            {form.modulos.length === 0 && (
              <p className="px-4 pb-4 text-[13px] text-muted-foreground lg:px-6">
                Sin módulos. Son los que imprime el diploma y, en la fase siguiente, las secciones del curso de Moodle.
              </p>
            )}
            <ol>
              {form.modulos.map((m, i) => {
                // CRM#873: este módulo tiene otros días de «se desbloquea» en Moodle (los cambiaron allí a mano).
                const distinto = conAvisosDeMoodle ? distintoDelModulo(desbloqueo, m.id, i) : null;
                return (
                <li key={m.clave} className="space-y-2 border-t border-border/60 px-4 py-3 lg:px-6">
                  {/* En el móvil no caben título, horas y flechas en una línea: el título se
                      encogía hasta una cajita de 20 px. Ahora las horas y los botones bajan. */}
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="w-6 shrink-0 text-[13px] tabular-nums text-muted-foreground">{i + 1}.</span>
                    <input value={m.titulo} disabled={!puedeEditar} onChange={(e) => { tocado(m.clave); cambiarModulo(i, { titulo: e.target.value }); }}
                      onBlur={() => tocado(m.clave)}
                      placeholder="Título del módulo" aria-label={`Título del módulo ${i + 1}`} className={`${inputClass} min-w-0 flex-1 basis-40`} autoComplete="off" />
                    <input type="number" min={0} max={2000} inputMode="numeric" value={m.horas} disabled={!puedeEditar}
                      onChange={(e) => cambiarModulo(i, { horas: e.target.value })} placeholder="Horas" aria-label={`Horas del módulo ${i + 1}`}
                      className={`${inputClass} !w-24 shrink-0`} />
                    {puedeEditar && (
                      <div className="flex shrink-0 items-center">
                        <button type="button" onClick={() => cambiar({ modulos: moverModulo(form.modulos, i, -1) })} disabled={i === 0}
                          aria-label={`Subir el módulo ${i + 1}`} title="Subir" className={BOTON_ICONO}>
                          <ArrowUp size={16} aria-hidden="true" />
                        </button>
                        <button type="button" onClick={() => cambiar({ modulos: moverModulo(form.modulos, i, 1) })} disabled={i === form.modulos.length - 1}
                          aria-label={`Bajar el módulo ${i + 1}`} title="Bajar" className={BOTON_ICONO}>
                          <ArrowDown size={16} aria-hidden="true" />
                        </button>
                        <button type="button" onClick={() => cambiar({ modulos: form.modulos.filter((_, j) => j !== i) })}
                          aria-label={`Quitar el módulo ${i + 1}`} title="Quitar" className={BOTON_BORRAR}>
                          <Trash size={16} aria-hidden="true" />
                        </button>
                      </div>
                    )}
                  </div>
                  <textarea value={m.descripcion} disabled={!puedeEditar} onChange={(e) => cambiarModulo(i, { descripcion: e.target.value })}
                    placeholder="Temario o descripción del módulo" aria-label={`Temario del módulo ${i + 1}`} rows={2}
                    className={`${inputClass} !h-auto py-1.5 sm:ml-8 sm:!w-[calc(100%-2rem)]`} />
                  {conDesbloqueo && (
                    <div data-recorrido={i === 0 ? 'formacion-desbloqueo' : undefined} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted-foreground sm:pl-8">
                      <label htmlFor={`modulo-dias-${m.clave}`}>Se desbloquea a los</label>
                      <input id={`modulo-dias-${m.clave}`} type="number" min={1} max={MAX_DIAS_DESBLOQUEO} step={1} inputMode="numeric"
                        value={m.dias} disabled={!puedeEditar} onChange={(e) => cambiarModulo(i, { dias: e.target.value })}
                        placeholder="—" aria-label={`Se desbloquea a los … días, módulo ${i + 1}`}
                        className={`${inputClass} !h-8 !w-20 tabular-nums`} />
                      <span>días del inicio del curso{Number(m.dias) > 0 || diasEnMoodle[i] ? '' : ' (vacío: desde el principio)'}</span>
                      {/* El aviso de lo leído en Moodle ya dice qué pasará al llevarlo: no se repite. */}
                      {!distinto && !(Number(m.dias) > 0) && diasEnMoodle[i] ? (
                        <span className="basis-full text-warning-soft-foreground">
                          Ahora tiene {diasEnMoodle[i]} días en Moodle: se quitará la restricción al llevarlo a Moodle.
                        </span>
                      ) : null}
                      {distinto && (
                        <div className="basis-full space-y-2" data-testid="modulo-desbloqueo-distinto">
                          <p className="flex items-start gap-1.5 font-medium text-warning" role="status">
                            <Warning size={16} className="mt-px shrink-0" aria-hidden="true" />
                            {textoDelDesbloqueoDistinto(distinto)}
                          </p>
                          <div className="flex flex-wrap items-center gap-2">
                            <Button variant="outline" size="sm" className="text-foreground" onClick={() => setPedirLlevar((n) => n + 1)} disabled={cambiado}
                              title={cambiado ? 'Guarda antes los cambios.' : 'Se actualiza el curso en Moodle con lo de aquí'}>
                              <UploadSimple size={16} aria-hidden="true" /> Llevar a Moodle
                            </Button>
                            {puedeEditar && sePuedeTraer(distinto) && Boolean(m.id) && (
                              <Button variant="outline" size="sm" className="text-foreground" onClick={() => m.id && traerDeMoodle(m.id)} disabled={cambiado || trayendo}
                                title={cambiado ? 'Guarda antes los cambios.' : 'Se ponen aquí los días que tiene en Moodle'}>
                                <DownloadSimple size={16} aria-hidden="true" /> {trayendo ? 'Trayendo…' : 'Traer lo de Moodle'}
                              </Button>
                            )}
                            {cambiado && <span>Guarda antes los cambios.</span>}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </li>
                );
              })}
            </ol>
          </Seccion>

          {formacion && <Tutoras formacion={formacion} campusId={campusId} alCambiar={cargar} />}

          {formacion && campusId && <AlumnosDeFormacion productId={formacion.id} campusId={campusId} />}

          {formacion && (
            <Seccion titulo="Curso de Moodle" data-recorrido="formacion-moodle">
              {formacion.cursos_moodle.length > 0 ? (
                <ul className="text-sm text-foreground">
                  {formacion.cursos_moodle.map((c) => (
                    <li key={c.curso_moodle_id}>
                      {c.url
                        ? <a href={c.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-primary hover:underline">{c.curso_nombre || `Curso ${c.curso_moodle_id}`} <ArrowSquareOut size={14} aria-hidden="true" /></a>
                        : (c.curso_nombre || `Curso ${c.curso_moodle_id}`)}
                      {' '}<span className="text-xs text-muted-foreground">(id {c.curso_moodle_id})</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">Sin curso de Moodle unido.</p>
              )}
              <LlevarAMoodle formacion={formacion} campusId={campusId} pendiente={cambiado}
                alGuardar={(f) => { setFormacion(f); setForm(formDesde(f)); setCambiado(false); }}
                alLeerDesbloqueo={setDesbloqueo} pedirLlevar={pedirLlevar} />
              <p className="mt-3 text-[13px] text-muted-foreground">
                También se une a mano en <Link to="/products/cursos-moodle" className="font-medium text-primary hover:underline">Cursos de Moodle</Link>.
              </p>
            </Seccion>
          )}
        </>
      )}
    </Pantalla>
  );
}

/**
 * Las tutoras de la formación: las colaboraciones de Tutores. Quien gestiona
 * colaboraciones (`tutores.gestionar`) añade y quita aquí; los demás solo ven.
 */
function Tutoras({ formacion, campusId, alCambiar }: { formacion: Formacion; campusId: number; alCambiar: () => void }) {
  const { can } = usePermission();
  const gestiona = can('tutores.gestionar');
  const [tutores, setTutores] = useState<Array<{ id: number; nombre: string }>>([]);
  const [tutorId, setTutorId] = useState<number | null>(null);
  const [desde, setDesde] = useState(hoyEnMadrid());
  const [enviando, setEnviando] = useState(false);
  const [otroCampus, setOtroCampus] = useState<string | null>(null);
  const [quitando, setQuitando] = useState<{ colaboracion_id: number; nombre: string } | null>(null);

  useEffect(() => {
    if (!gestiona) return;
    tutoresApi.listar(campusId).then((r) => setTutores((r.data ?? []).map((t) => ({ id: t.id, nombre: t.nombre })))).catch(() => setTutores([]));
  }, [gestiona, campusId]);

  const yaEstan = new Set(formacion.tutoras.map((t) => t.tutor_id));
  const opciones = tutores.filter((t) => !yaEstan.has(t.id)).map((t) => ({ value: t.id as number | null, label: t.nombre }));

  async function anadir(anadirAlCampus = false) {
    if (!tutorId) return;
    setEnviando(true);
    try {
      // Sin «% de comisión» (Diego, 24/11: «no va»): solo la tutora y desde cuándo. El %,
      // si hace falta, se pone en Tutores; sin él la colaboración no cobra (0 %).
      await tutoresApi.crearColaboracion({ tutorId, productId: formacion.id, desde, anadirAlCampus });
      toast({ title: 'Tutora añadida', description: tutores.find((t) => t.id === tutorId)?.nombre });
      setTutorId(null); setOtroCampus(null);
      alCambiar();
    } catch (e) {
      // La tutora no está en el campus de la formación: se pregunta, como en Tutores (#384).
      const otro = campusDelRechazo(e);
      if (otro) setOtroCampus(otro.proyecto || 'otro campus');
      else toast({ title: 'No se ha podido añadir', description: (e as Error).message, variant: 'destructive' });
    } finally { setEnviando(false); }
  }

  async function quitar() {
    if (!quitando) return;
    setEnviando(true);
    try {
      const r = await tutoresApi.borrarColaboracion(quitando.colaboracion_id);
      toast({ title: r.data?.desactivada ? 'Colaboración cerrada (tenía comisiones)' : 'Tutora quitada', description: quitando.nombre });
      setQuitando(null);
      alCambiar();
    } catch (e) {
      toast({ title: 'No se ha podido quitar', description: (e as Error).message, variant: 'destructive' });
    } finally { setEnviando(false); }
  }

  return (
    <Seccion titulo="Tutoras" data-recorrido="formacion-tutoras" sinRelleno>
      {formacion.tutoras.length === 0 && <p className="px-4 pb-3 text-[13px] text-muted-foreground lg:px-6">Sin tutora.</p>}
      {formacion.tutoras.length > 0 && (
        <ul className="divide-y divide-border/60">
          {formacion.tutoras.map((t) => (
            <li key={t.colaboracion_id} className="flex items-center gap-2 px-4 py-2 text-[13.5px] lg:px-6">
              <Persona nombre={t.nombre} debajo={t.vigente_desde ? `desde ${t.vigente_desde}` : undefined} className="flex-1" />
              {gestiona && (
                <button type="button" onClick={() => setQuitando({ colaboracion_id: t.colaboracion_id, nombre: t.nombre })}
                  aria-label={`Quitar a ${t.nombre}`} title="Quitar" className={BOTON_BORRAR}>
                  <Trash size={16} aria-hidden="true" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {gestiona && (
        <div className="flex flex-wrap items-end gap-2 px-4 pb-4 pt-2 lg:px-6">
          <Field label="Tutora" className="min-w-48 flex-1 sm:max-w-sm">
            <Select<number | null> value={tutorId} onChange={setTutorId} options={opciones} placeholder="Elegir tutora" ariaLabel="Tutora" />
          </Field>
          <Field label="Desde" className="w-40">
            <input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} aria-label="Desde" className={inputClass} />
          </Field>
          <Button variant="outline" onClick={() => anadir()} disabled={!tutorId || enviando}>
            <UserPlus size={16} aria-hidden="true" /> Añadir
          </Button>
        </div>
      )}
      {!gestiona && <p className="px-4 pb-4 pt-1 text-[13px] text-muted-foreground lg:px-6">Las tutoras se asignan en Tutores (permiso «Gestionar colaboraciones»).</p>}
      <ConfirmDialog
        open={Boolean(otroCampus)} title="La tutora no está en este campus"
        message={`La formación es de ${otroCampus}. ¿La damos de alta en ese campus y le asignamos la formación?`}
        confirmLabel="Sí, añadirla" onConfirm={() => anadir(true)} onCancel={() => setOtroCampus(null)} loading={enviando}
      />
      <ConfirmDialog
        open={Boolean(quitando)} title="Quitar tutora" tone="destructive"
        message={`¿Quitar a ${quitando?.nombre} de esta formación? Si ya tiene comisiones, la colaboración se cierra con fecha de hoy y no se borra.`}
        confirmLabel="Quitar" onConfirm={quitar} onCancel={() => setQuitando(null)} loading={enviando}
      />
    </Seccion>
  );
}
