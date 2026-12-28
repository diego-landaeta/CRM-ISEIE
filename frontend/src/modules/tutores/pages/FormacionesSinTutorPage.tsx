// Formaciones que ya venden y no tienen tutor.
//
// La pidió Carlos: «dentro del catálogo de formaciones, tiene que existir al
// menos 1 pago / 1 alumno y que no tenga relacionado un tutor».
//
// El filtro de «al menos un pago» es lo que la hace útil. El catálogo tiene
// miles de formaciones y casi ninguna se ha vendido nunca; sin ese corte, esta
// pantalla sería el catálogo entero. Así salen solo las que están generando
// dinero sin que nadie cobre por ellas.
//
// Se cuenta por PAGOS y no por ventas: una venta a plazos con seis cobros lleva
// seis comisiones sin dueño, y eso es lo que mide el agujero de verdad.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { GraduationCap, Warning, ArrowRight, MagnifyingGlass, PencilSimple } from '@phosphor-icons/react';
import { useProjectContext } from '@/contexts/ProjectContext';
import { tutoresApi, type AnuncioMeta, type FormacionSinTutor } from '../api/tutores.api';
import DialogoBusquedaTutor from '../components/DialogoBusquedaTutor';
import PageHeader from '@/shared/components/ui/PageHeader';
import EmptyState from '@/shared/components/ui/EmptyState';
import { Pantalla } from '@/shared/components/ui/Seccion';
import { Tabla, Th, Td, Fila } from '@/shared/components/ui/Tabla';
import { toast } from '@/shared/hooks/useToast';
// El recorrido guiado de la pantalla (#619, tanda I).
import VerRecorrido from '@/shared/components/ui/VerRecorrido';

const euros = (n: unknown) =>
  new Intl.NumberFormat('es-ES', { style: 'currency', useGrouping: 'always' as unknown as boolean, currency: 'EUR' }).format(Number(n || 0));

const fecha = (d: unknown) =>
  d ? new Date(String(d)).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

/**
 * La columna META: si se está buscando tutor para esta formación y con qué
 * anuncio.
 *
 * Diego: «necesito la columna de META para saber qué tiene publicidad — eso es
 * publicidad para buscar tutores de los que falten».
 *
 * Cinco respuestas distintas, y ninguna es «vacío»: un hueco en blanco no
 * distingue «no se busca» de «nadie lo ha mirado todavía», que es justo lo que
 * esta columna viene a resolver.
 */
function Meta({ f }: { f: FormacionSinTutor }) {
  const base = 'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap';

  // El anuncio se apuntó y en Meta ya no está: archivado o borrado allí. Se
  // avisa, porque para el CRM «tiene anuncio» y la realidad es que no gasta.
  if (f.anuncio_desaparecido) {
    return (
      <span className={`${base} bg-warning-soft text-warning-soft-foreground`}
        title="Se apuntó un anuncio y ya no está en Meta: archivado o borrado allí">
        Ya no está en Meta
      </span>
    );
  }

  if (f.anuncio_estado) {
    const activo = f.anuncio_estado === 'ACTIVE';
    return (
      <span className="inline-flex flex-col items-start gap-0.5">
        <span className={`${base} ${activo
          ? 'bg-success-soft text-success-soft-foreground'
          : 'bg-muted text-muted-foreground'}`}
          title={f.anuncio_nombre || ''}>
          {activo ? 'Anuncio activo' : 'Anuncio pausado'}
        </span>
        <span className="text-xs text-muted-foreground tabular-nums">
          {euros(f.anuncio_gasto)}{f.anuncio_leads ? ` · ${f.anuncio_leads} leads` : ''}
        </span>
      </span>
    );
  }

  if (f.buscando) {
    // «buscando» a secas y no «buscando, sin anuncio».
    //
    // Diego: «no únicamente sin anuncios, luego lo estaremos vinculando por
    // anuncio». Que todavía no haya anuncio enganchado no es un defecto de la
    // búsqueda, es el estado normal al empezar. En el titular parecía que
    // faltaba algo por arreglar cuando lo que falta es tiempo.
    return (
      <span className="inline-flex flex-col items-start gap-0.5">
        <span className={`${base} bg-info-soft text-info-soft-foreground`}>
          Buscando
        </span>
        <span className="text-xs text-muted-foreground">Sin anuncio aún</span>
      </span>
    );
  }

  return <span className="text-xs text-muted-foreground">No se busca</span>;
}

export default function FormacionesSinTutorPage() {
  const navigate = useNavigate();
  const { activeProject } = useProjectContext();
  const projectId = activeProject?.id && activeProject.id !== -1 ? activeProject.id : null;

  const [filas, setFilas] = useState<FormacionSinTutor[]>([]);
  const [cargando, setCargando] = useState(true);
  const [busca, setBusca] = useState('');

  // La búsqueda de tutor: qué formación se está editando y los anuncios de Meta
  // para elegir. Los anuncios se piden al abrir el diálogo y no al cargar la
  // pantalla: son cientos y casi nadie los mira.
  const [editando, setEditando] = useState<FormacionSinTutor | null>(null);
  const [anuncios, setAnuncios] = useState<AnuncioMeta[]>([]);
  const [cargandoAnuncios, setCargandoAnuncios] = useState(false);
  const [guardando, setGuardando] = useState(false);

  /**
   * Si se enseñan también las de antes del corte de comisiones.
   *
   * Por defecto no, que es lo de siempre: antes del corte no se paga comisión y
   * una venta de febrero pudo tener tutor entonces. Pero Diego se encontró con
   * veintidós cursos de ICTESS sin tutor que no salían —de febrero a julio— y
   * la pantalla no lo decía por ningún sitio: quien busca qué está descubierto
   * no puede enterarse de que hay doce más solo leyendo el código.
   */
  const [conLasViejas, setConLasViejas] = useState(false);

  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      const r = await tutoresApi.formacionesSinTutor(projectId, conLasViejas);
      setFilas(r.success ? (r.data || []) : []);
      if (!r.success) toast({ title: 'No se pudo cargar', description: r.error || '', variant: 'destructive' });
    } catch (e) {
      toast({ title: 'No se pudo cargar', description: (e as Error).message, variant: 'destructive' });
    } finally { setCargando(false); }
  }, [projectId, conLasViejas]);

  useEffect(() => { cargar(); }, [cargar]);

  const abrirBusqueda = useCallback(async (f: FormacionSinTutor) => {
    setEditando(f);
    // Una vez por sesión: la lista de Meta no cambia mientras se decide.
    if (anuncios.length) return;
    setCargandoAnuncios(true);
    try {
      const r = await tutoresApi.anunciosDeTutores(projectId);
      setAnuncios(r.success ? (r.data || []) : []);
    } catch {
      // Que no haya anuncios NO impide marcar que se busca tutor: el diálogo lo
      // dice y sigue funcionando.
      setAnuncios([]);
    } finally { setCargandoAnuncios(false); }
  }, [anuncios.length, projectId]);

  const guardarBusqueda = useCallback(async (
    d: { buscando: boolean; adsetId: string | null; nota: string | null }
  ) => {
    if (!editando) return;
    setGuardando(true);
    try {
      const r = await tutoresApi.marcarBusquedaTutor(editando.id, d);
      if (!r.success) throw new Error(r.error || 'No se pudo guardar');
      setEditando(null);
      await cargar();
      toast({
        title: d.buscando ? 'Se busca tutor' : 'Ya no se busca tutor',
        description: editando.nombre,
      });
    } catch (e) {
      toast({ title: 'No se pudo guardar', description: (e as Error).message, variant: 'destructive' });
    } finally { setGuardando(false); }
  }, [editando, cargar]);

  const vistas = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return q ? filas.filter((f) => f.nombre.toLowerCase().includes(q)) : filas;
  }, [filas, busca]);

  const total = useMemo(() => ({
    cobrado: filas.reduce((s, f) => s + Number(f.cobrado), 0),
    pagos: filas.reduce((s, f) => s + f.pagos, 0),
    alumnos: filas.reduce((s, f) => s + f.alumnos, 0),
  }), [filas]);

  // Rediseño CRM#1441: de borde a borde, sin tarjetas.
  return (
    <Pantalla>
      <PageHeader
        title="Formaciones sin tutor"
        subtitle={conLasViejas
          ? 'Todas las que han vendido alguna vez y no tienen a quien pagarle'
          : 'Ya han vendido desde que las comisiones aplican, y no tienen a quien pagarle'}
        actions={(
          /* El corte de comisiones esconde las ventas anteriores, y eso está
             bien para el día a día —antes del corte no se paga nada— pero deja
             fuera formaciones que SIGUEN sin tutor. Aquí se puede mirar la
             lista entera sin cambiarle el criterio a nadie. */
          <div className="flex items-center gap-3">
          <VerRecorrido id="sin-tutor" listo={!cargando} />
          <label data-recorrido="sintutor-corte" className="inline-flex cursor-pointer items-center gap-2 text-sm text-muted-foreground">
            <input
              type="checkbox"
              checked={conLasViejas}
              onChange={(e) => setConLasViejas(e.target.checked)}
              className="h-4 w-4 rounded border-border text-primary focus:ring-2 focus:ring-ring/40"
            />
            <span>Incluir <span className="max-sm:hidden">ventas </span>anteriores<span className="max-sm:hidden"> al corte</span></span>
          </label>
          </div>
        )}
      />

      {/* El titular, antes de la lista: es la cifra que decide si esto urge. */}
      {!cargando && filas.length > 0 && (
        <div data-recorrido="sintutor-total" className="border-b border-border bg-warning-soft px-4 py-2.5 text-warning-soft-foreground lg:px-6">
          <p className="flex items-center gap-1.5 text-sm font-semibold">
            <Warning size={16} weight="fill" />
            {euros(total.cobrado)} cobrados en {filas.length}{' '}
            {filas.length === 1 ? 'formación' : 'formaciones'} sin tutor
          </p>
          <p className="mt-0.5 max-w-4xl text-xs leading-relaxed">
            {total.pagos} {total.pagos === 1 ? 'cobro' : 'cobros'} de {total.alumnos}{' '}
            {total.alumnos === 1 ? 'alumno' : 'alumnos'}. Nadie cobra comisión por ellos.
            Se arregla asignándole un tutor a cada formación.
            {' '}Solo se cuentan los cobros desde que las comisiones aplican: los de antes
            pudieron tener tutor entonces.
          </p>
        </div>
      )}

      {/* Cuántas salen y el buscador, como la barra de Cobros. */}
      <div data-recorrido="sintutor-buscar" className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-2.5 lg:px-6">
        <span className="text-sm font-medium">
          {cargando ? 'Cargando…' : `${vistas.length} ${vistas.length === 1 ? 'formación' : 'formaciones'}`}
        </span>
        <label className="relative ml-auto w-full sm:w-60">
          <span className="sr-only">Buscar formación</span>
          <MagnifyingGlass size={16} aria-hidden="true"
            className="pointer-events-none absolute left-[9px] top-1/2 -translate-y-1/2 text-tenue" />
          <input value={busca} onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar formación…"
            className="h-8 w-full rounded-[7px] border border-border bg-card pl-8 pr-2.5 text-sm placeholder:text-tenue focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40" />
        </label>
      </div>

      {!cargando && filas.length === 0 ? (
        <EmptyState icon={GraduationCap} title="Todas tienen tutor"
          description="Ninguna formación con ventas se ha quedado sin tutor asignado. Cuando entre un cobro de una que no lo tenga, aparecerá aquí." />
      ) : (
        <div data-recorrido="sintutor-lista">
        <Tabla>
          <thead>
            <tr>
              <Th>Formación</Th>
              <Th className="hidden md:table-cell">Proyecto</Th>
              <Th numero>Alumnos</Th>
              <Th numero>Cobros</Th>
              <Th numero>Cobrado</Th>
              <Th className="hidden lg:table-cell">Último</Th>
              {/* Se llama META porque es como lo llama quien la pidió, pero
                  dice más que Meta: también cuando se busca sin anuncio. */}
              <Th>Meta</Th>
              <Th><span className="sr-only">Asignar</span></Th>
            </tr>
          </thead>
          <tbody>
            {vistas.map((f) => (
              <Fila key={f.id}>
                <Td className="py-2">
                  <span className="font-medium">{f.nombre}</span>
                  {/* Las de antes del corte van marcadas: si no, se
                      mezclarian con las de ahora y nadie sabria cual
                      genera comision y cual no. */}
                  {f.antes_del_corte && (
                    <span className="ml-1.5 rounded bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                      Antes del corte
                    </span>
                  )}
                  {f.precio ? (
                    <span className="block text-xs text-tenue">
                      Catálogo {euros(f.precio)}
                    </span>
                  ) : null}
                </Td>
                <Td className="hidden text-muted-foreground md:table-cell">
                  {f.proyecto || '—'}
                </Td>
                <Td numero>{f.alumnos}</Td>
                <Td numero>{f.pagos}</Td>
                <Td numero className="font-semibold">
                  {euros(f.cobrado)}
                </Td>
                <Td className="hidden text-muted-foreground lg:table-cell">
                  {fecha(f.ultimo_cobro)}
                </Td>
                <Td className="py-2">
                  {/* Toda la celda abre el diálogo: el estado y el sitio
                      donde se cambia son la misma cosa. */}
                  {/* Se pulsaba la celda entera, pero nada decia que fuera
                      pulsable: parecia texto. Ahora es un boton con su
                      borde y su lapiz, que es lo que pidio Diego. */}
                  <button type="button" data-recorrido="sintutor-meta" onClick={() => abrirBusqueda(f)}
                    className="inline-flex items-center gap-1.5 rounded-[7px] border border-border px-2 py-1 transition-colors hover:border-foreground/30 hover:bg-muted"
                    title="Decir si se busca tutor y con qué anuncio">
                    <Meta f={f} />
                    <PencilSimple size={12} weight="bold" className="shrink-0 text-tenue" />
                  </button>
                </Td>
                <Td className="pr-5 text-right">
                  {/* Lleva a Tutores, que es donde se asigna. La formación va
                      en la dirección para no tener que buscarla otra vez. */}
                  <button type="button" data-recorrido="sintutor-asignar"
                    onClick={() => navigate(`/tutores?formacion=${f.id}`)}
                    className="inline-flex items-center gap-1 whitespace-nowrap text-sm font-medium text-primary hover:underline">
                    Asignar tutor <ArrowRight size={12} weight="bold" />
                  </button>
                </Td>
              </Fila>
            ))}
          </tbody>
        </Tabla>
        </div>
      )}

      {editando && (
        <DialogoBusquedaTutor
          formacion={editando}
          anuncios={anuncios}
          cargandoAnuncios={cargandoAnuncios}
          guardando={guardando}
          onGuardar={guardarBusqueda}
          onCerrar={() => setEditando(null)}
        />
      )}
    </Pantalla>
  );
}
