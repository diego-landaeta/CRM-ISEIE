/*
  La cola del día (#90). Lo que una gestora abre por la mañana.

  UNA FILA POR PERSONA, no una por paso. Si alguien lleva tres pasos sin hacer
  sale una vez, con el más urgente: lo que necesita es que la llamen, no salir
  tres veces en la lista.

  Y no hay botón de «hecho». El paso se cierra solo cuando se registra un
  contacto —el contacto n.º N cierra el paso n.º N—, que es la misma regla que
  usa el embudo de Reportes. Un plan que hay que mantener a mano acaba
  mintiendo, y de ahí no se vuelve. Lo que sí se puede a mano es mover la fecha
  o saltarse un paso, y eso se hace desde la ficha de la persona.
*/
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CalendarCheck } from '@phosphor-icons/react';
import PageHeader from '@/shared/components/ui/PageHeader';
import { Pantalla } from '@/shared/components/ui/Seccion';
import { FranjaCifras, CifraFranja } from '@/shared/components/ui/FranjaCifras';
// El recorrido guiado de la pantalla (#619, gemela de CRM#941).
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import EmptyState from '@/shared/components/ui/EmptyState';
import { useProjectContext } from '@/contexts/ProjectContext';
import usePermission from '@/shared/hooks/usePermission';
import client from '@/shared/api/client';
import { traerCola, traerPrioridadesIA, traerResumen, type PasoEnCola, type ResumenCola, type FormacionDeLaLista } from '../api/agenda.api';
import { useRecorridoActivo } from '@/shared/lib/lanzadorRecorridos';
import { contarPorPaso, trasSacar } from '../lib/cola';
import { cuandoToca, diaCorto } from '../lib/cuandoToca';
import FilaDeCola from '../components/FilaDeCola';
import FiltrosDeCola, { type ValoresDeFiltro } from '../components/FiltrosDeCola';
import PanelDeCola from '../components/PanelDeCola';
import PrioridadesIA, { SinPrioridades } from '../components/PrioridadesIA';
// El seguimiento de WhatsApp de hoy (CRM-ISEIE#1186).
import SeguimientoWhatsapp from '@/modules/whatsapp/components/SeguimientoWhatsapp';
import { toast } from '@/shared/hooks/useToast';
import { tramosDeSalud, fraseDeSalud, totalDeLaCola } from '../lib/salud';

/** El título de una cifra con el color de su tramo en la barra: así la barra se lee sin repetir las cuatro cifras en una leyenda. */
function ConPunto({ color, children }: { color: string; children: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={`h-2 w-2 shrink-0 rounded-full ${color}`} aria-hidden="true" />
      {children}
    </span>
  );
}

export default function ColaDelDiaPage() {
  const { activeProject, activeIssuer } = useProjectContext();
  // La cola del equipo y el filtro de gestora: por permiso y alcance, no por rol
  // (Diego, 25/11/2026: a la líder de equipo le salía «Tu día» sin filtro).
  const { veGestoras: esAdmin, can } = usePermission();

  const [cola, setCola] = useState<PasoEnCola[]>([]);
  const [resumen, setResumen] = useState<ResumenCola | null>(null);
  const [cargando, setCargando] = useState(true);
  const [gestoraId, setGestoraId] = useState<number | null>(null);
  const [estado, setEstado] = useState('');
  // El buscador va con freno: una peticion por tecla serian veinte consultas
  // para escribir «gabriela».
  const [busca, setBusca] = useState('');
  const [buscaLenta, setBuscaLenta] = useState('');
  const [producto, setProducto] = useState('');
  // El desde lo elige quien mira; el hasta sale del tramo, salvo que lo pise.
  const [desdeFecha, setDesdeFecha] = useState('');
  const [hastaFecha, setHastaFecha] = useState('');
  // El historial del panel: abierto o no. Vive AQUI y no en el panel para que
  // se quede como esta al pasar a la siguiente persona.
  const [historialAbierto, setHistorialAbierto] = useState(false);
  const [gestoras, setGestoras] = useState<Array<{ id: number; nombre: string }>>([]);

  useEffect(() => {
    const id = setTimeout(() => setBuscaLenta(busca.trim()), 350);
    return () => clearTimeout(id);
  }, [busca]);

  /** Las formaciones del ambito, para el filtro. */
  const [productos, setProductos] = useState<FormacionDeLaLista[]>([]);
  // Qué tramo se está mirando. Por defecto todo lo que ya toca —atrasado y hoy—,
  // que es con lo que se abre el día.
  //
  // Vive en la DIRECCIÓN y no en el estado del componente (#130). Guardado
  // dentro, el dashboard puede decir «mañana tienes 12» y el enlace te deja en
  // la lista entera, buscándolos — que es exactamente lo que el #132 dio por
  // inútil: «un aviso que te deja buscándolos no sirve de nada». Con el tramo
  // en la URL, el enlace deja la cola ya puesta, y además se puede compartir y
  // sobrevive a recargar.
  const [params, setParams] = useSearchParams();
  const TRAMOS = ['pendiente', 'atrasados', 'hoy', 'manana', 'semana'] as const;
  type Tramo = typeof TRAMOS[number];
  const pedido = params.get('tramo') as Tramo | null;
  const tramo: Tramo = pedido && TRAMOS.includes(pedido) ? pedido : 'pendiente';
  const setTramo = (t: Tramo) => {
    const p = new URLSearchParams(params);
    // «pendiente» es el estado de partida: no ensucia la direccion.
    if (t === 'pendiente') p.delete('tramo'); else p.set('tramo', t);
    setParams(p, { replace: true });
  };

  // ISEIE lleva una sola marca: aqui no hay sociedades ni campus que sumar,
  // asi que la cola es la del proyecto elegido y punto.
  const proyecto = activeProject?.id && activeProject.id !== -1 ? activeProject.id : null;


  // La página de la cola, y cuántos hay de verdad detrás.
  const [pagina, setPagina] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPaginas, setTotalPaginas] = useState(1);

  // Cualquier cambio de filtro vuelve al principio: quedarse en la página siete
  // después de filtrar enseña una lista vacía que parece que no hay nada.
  useEffect(() => { setPagina(1); }, [proyecto, gestoraId, tramo, estado, buscaLenta, producto, desdeFecha, hastaFecha]);

  useEffect(() => {
    let vivo = true;
    setCargando(true);
    Promise.all([
      traerCola({
        projectId: proyecto,
        // El tramo va al SERVIDOR: filtrar aquí la página que llega dejaba «Para hoy»
        // vacío en cuanto había más de 100 en la cola. Y con su «hoy», no el del navegador.
        gestoraId, hasta: hastaFecha || null, tramo: tramo === 'pendiente' ? null : tramo,
        limite: 100,
        pagina,
        estado: estado || null,
        busca: buscaLenta || null,
        productoIds: producto || null,
        desde: desdeFecha || null,
      }),
      traerResumen({ projectId: proyecto, gestoraId }),
    ]).then(([c, r]) => {
      if (!vivo) return;
      setCola(c.filas);
      setProductos(c.formaciones);
      // Si la elegida ya no la tiene nadie de la lista --otro campus, otro
      // estado--, se suelta: dejarla puesta enseña una lista vacia sin decir por que.
      if (producto && !c.formaciones.some((f) => f.ids.join(',') === producto)) setProducto('');
      setTotal(c.total);
      setTotalPaginas(c.totalPaginas);
      setResumen(r);
    }).finally(() => { if (vivo) setCargando(false); });
    return () => { vivo = false; };
  }, [proyecto, gestoraId, tramo, pagina, estado, buscaLenta, producto, desdeFecha, hastaFecha]);

  // Las prioridades según la IA van aparte: no dependen del tramo ni de los
  // filtros de abajo, y si fallan la cola sale igual.
  const [prioridades, setPrioridades] = useState<PasoEnCola[] | null>(null);
  useEffect(() => {
    let vivo = true;
    setPrioridades(null);
    traerPrioridadesIA({ projectId: proyecto, gestoraId })
      .then((f) => { if (vivo) setPrioridades(f); })
      .catch(() => { if (vivo) setPrioridades([]); });
    return () => { vivo = false; };
  }, [proyecto, gestoraId]);

  // La lista de gestoras, solo para quien puede filtrar por ellas.
  useEffect(() => {
    if (!esAdmin) return;
    // alcance=comercial: a quien lleva un equipo, solo su equipo (QA 09/11/2026).
    client.get(`/users?limit=100&alcance=comercial${proyecto ? `&projectId=${proyecto}` : ''}`)
      .then((r: any) => {
        if (!r?.success) return;
        setGestoras((r.data || [])
          .filter((u: any) => u.active !== false)
          .map((u: any) => ({ id: u.id, nombre: u.nombre })));
      })
      .catch(() => { /* si falla, se queda sin filtro y ya */ });
  }, [esAdmin, proyecto]);

  // Las formaciones del desplegable las manda el servidor CON la cola: solo
  // las que tiene la gente de esta lista. Antes se pedia el catalogo entero
  // del ambito --500 formaciones con CEDIA-- y elegir una que nadie tenia
  // dejaba la lista vacia. Diego, 28/09.

  // Qué paso se está mirando, si es que se ha elegido uno. Va aparte del tramo
  // de fechas: se cruzan, no se sustituyen —«los atrasados del paso 2» es la
  // pregunta que de verdad se hace por la mañana—.
  const [paso, setPaso] = useState<string | null>(null);
  // A quién se está atendiendo ahora mismo. Un índice, no una fila: la lista
  // cambia debajo al ir sacando gente, y guardar la fila dejaría el panel
  // enseñando a alguien que ya no está.
  const [enFoco, setEnFoco] = useState<number | null>(null);
  // De qué lista es ese índice: la de siempre o la de la IA.
  const [focoIA, setFocoIA] = useState(false);
  const [apuntando, setApuntando] = useState(false);

  const porTramo = useMemo(() => {
    if (tramo === 'atrasados') return cola.filter((x) => x.dias_de_retraso > 0);
    if (tramo === 'hoy') return cola.filter((x) => x.dias_de_retraso === 0);
    if (tramo === 'manana') return cola.filter((x) => x.dias_de_retraso === -1);
    // «pendiente» es el arranque: lo atrasado y lo de hoy. Ya lo recorta el
    // SERVIDOR desde el 29/09 (`hasta` = hoy); volver a filtrarlo aquí sobra.
    return cola;
  }, [cola, tramo]);

  // Las cuentas por paso se sacan de lo que hay en el tramo, no de la cola
  // entera: si se está mirando lo atrasado, «paso 2: 14» tiene que ser catorce
  // atrasados y no catorce en total.
  const grupos = useMemo(() => contarPorPaso(porTramo), [porTramo]);

  // Al atender al último de un paso, o con otra lista, el filtro de ese paso se suelta:
  // dejarlo puesto enseñaría una lista vacía con «Todos los pasos» elegido.
  useEffect(() => {
    if (!cargando && paso && !grupos.some((g) => g.clave === paso)) setPaso(null);
  }, [cargando, paso, grupos]);

  const visibles = useMemo(
    () => (paso ? porTramo.filter((x) => x.clave === paso) : porTramo),
    [porTramo, paso],
  );

  // La lista por la que se avanza con el panel abierto.
  const enCurso = focoIA ? (prioridades || []) : visibles;

  // Si el filtro deja la lista sin la fila que se estaba atendiendo, se cierra
  // el panel en vez de enseñar a otra persona en su sitio.
  useEffect(() => {
    if (enFoco !== null && enFoco >= enCurso.length) setEnFoco(null);
  }, [enCurso.length, enFoco]);

  /**
   * Apunta el contacto, marca hecho el paso de la fila y pasa al siguiente.
   *
   * Se manda el paso (`paso_id`) y el servidor lo marca por el mismo camino que
   * la checklist de la ficha (#212). Antes solo se apuntaba el contacto y el
   * paso se deducía de los contactos, una regla que cierra un paso por día: si
   * esa mañana ya se había hablado con la persona, el seguimiento 3 se quedaba
   * abierto, volvía a la cola, y la checklist lo enseñaba «por hacer».
   */
  async function apuntarContacto(tipo: string, nota: string) {
    if (enFoco === null) return;
    const fila = enCurso[enFoco];
    if (!fila) return;
    setApuntando(true);
    try {
      const res = await client.post<{ ya_apuntado?: boolean; paso_hecho?: number | null }>(`/leads/${fila.lead_id}/interactions`, {
        tipo,
        nota: nota || `Contacto del seguimiento ${fila.orden}`,
        fecha: new Date().toISOString(),
        ...(fila.paso_id ? { paso_id: fila.paso_id } : {}),
      });
      // Se saca de la lista aquí mismo en vez de recargar: recargar 300 filas
      // para quitar una parpadea y pierde el sitio donde ibas.
      setCola((c) => c.filter((x) => x.lead_id !== fila.lead_id));
      setPrioridades((c) => c && c.filter((x) => x.lead_id !== fila.lead_id));
      setEnFoco(trasSacar(enCurso.length, enFoco));
      // Si ya habia apuntado algo suyo en esta persona, el servidor no crea
      // otro contacto: solo sale de la lista (Diego, 29/10).
      // Lo dice solo si el servidor lo ha marcado de verdad.
      const paso = res?.data?.paso_hecho ? `${fila.paso_nombre || `Seguimiento ${fila.orden}`} hecho: ` : '';
      toast(res?.data?.ya_apuntado
        ? { title: 'Ya lo tenías apuntado', description: `${paso}${fila.lead_nombre || 'Sin nombre'} sale de la cola sin apuntar otro contacto.` }
        : { title: 'Contacto apuntado', description: `${paso}${fila.lead_nombre || 'Sin nombre'} sale de la cola.` });
      // Los contadores de arriba sí se rehacen contra el servidor, en segundo
      // plano: son los que dicen cuánto queda del día.
      traerResumen({ projectId: proyecto, gestoraId }).then((r) => { if (r) setResumen(r); }).catch(() => {});
    } catch (e) {
      const err = e as { message?: string };
      toast({
        title: 'No se ha podido apuntar',
        description: err?.message || 'Inténtalo otra vez; no se ha guardado nada.',
        variant: 'destructive',
      });
    } finally {
      setApuntando(false);
    }
  }

  /**
   * Copiar el mensaje deja rastro en su ficha — pero NO cuenta como contacto.
   *
   * El issue lo pide: «lo que copia queda apuntado; sin eso, mañana la cola
   * miente». Y va como NOTA a propósito, que es el único tipo que el recuento
   * de contactos no suma: copiar no es hablar con nadie. Si contara, la
   * persona saldría de la cola por haber copiado un texto que igual no llegó a
   * enviarse nunca — y la cola mentiría en la otra dirección, que es peor
   * porque nadie la echaría de menos.
   *
   * Si falla, se calla: el texto ya está copiado y lo que toca es escribirle,
   * no leer un aviso de que no se apuntó una nota.
   */
  function apuntarCopia(leadId: number, nombrePlantilla: string) {
    client.post(`/leads/${leadId}/interactions`, {
      tipo: 'nota',
      nota: `Copiado el mensaje «${nombrePlantilla}»`,
      fecha: new Date().toISOString(),
    }).catch(() => { /* el trabajo es escribirle, no apuntar la nota */ });
  }

  const titulo = esAdmin && !gestoraId ? 'La cola del equipo' : 'Tu día';

  // UNA LISTA A LA VEZ (Diego, 29/12: «agrupa mucho en pantalla»). Con orden de
  // la IA se empieza por él; quien llega con un tramo en el enlace («mañana
  // tienes 12») va a la cola, que es lo que ha pedido.
  const [vistaElegida, setVistaElegida] = useState<'ia' | 'todo' | null>(null);
  const hayOrdenIA = Boolean(prioridades?.length);
  // El recorrido guiado explica los filtros y la lista: mientras dura, se ven.
  const enRecorrido = Boolean(useRecorridoActivo().recorrido?.clave.includes('cola-del-dia'));
  const vista = hayOrdenIA && !enRecorrido ? (vistaElegida ?? (pedido ? 'todo' : 'ia')) : 'todo';
  const hayFiltros = Boolean(busca || producto || estado || desdeFecha || hastaFecha);
  const cambiarFiltros = (c: Partial<ValoresDeFiltro>) => {
    if (c.busca !== undefined) setBusca(c.busca);
    if (c.producto !== undefined) setProducto(c.producto);
    if (c.estado !== undefined) setEstado(c.estado);
    if (c.desde !== undefined) setDesdeFecha(c.desde);
    if (c.hasta !== undefined) setHastaFecha(c.hasta);
  };

  return (
    // El margen de scroll de lo que señala el recorrido (#619): al ir hasta lo
    // señalado, la barra fija de arriba no le tapa el principio.
    <Pantalla className="max-sm:[&_[data-recorrido]]:scroll-mt-72">
      <PageHeader
        title={titulo}
        // En el móvil no cabe junto al título: lo dicen los contadores.
        detalle={resumen ? <span className="max-sm:hidden">{fraseDeSalud(resumen).texto}</span> : null}
        subtitle="A quién le toca hoy, y quién viene arrastrado. Una fila por persona."
        actions={(
          <div className="flex flex-wrap items-center gap-2">
            {esAdmin && gestoras.length > 0 && (
              <select
                data-recorrido="cola-equipo"
                value={gestoraId ?? ''}
                onChange={(e) => setGestoraId(e.target.value ? Number(e.target.value) : null)}
                className="h-8 px-2.5 rounded-[7px] border border-border bg-card text-sm focus:outline-none focus:ring-2 focus:ring-primary/40 max-sm:max-w-[8.5rem]"
                aria-label="Filtrar por gestora"
              >
                <option value="">Todo el equipo</option>
                {gestoras.map((g) => <option key={g.id} value={g.id}>{g.nombre}</option>)}
              </select>
            )}
            {/* «Ver recorrido» (#619, gemela de CRM#941). */}
            {vista === 'ia' ? <VerRecorrido id="prioridades-ia" /> : <VerRecorrido id="cola-del-dia" listo={!cargando} />}
          </div>
        )}
      />

      {/* EL WHATSAPP DE HOY (CRM-ISEIE#1186): a quién contestar y a quién volver a
          escribir. El suyo o, con una gestora elegida en el filtro, el de ella. */}
      {(gestoraId ? can('whatsapp.supervisar') : can('whatsapp.usar')) && (
        <SeguimientoWhatsapp
          usuarioId={gestoraId}
          abiertoAlEmpezar={params.get('seguimiento') === '1'}
          plegado={hayOrdenIA}
        />
      )}

      {prioridades && !hayOrdenIA && esAdmin && (
        <div className="border-b border-border px-4 py-3 lg:px-6"><SinPrioridades puedeConectar={can('whatsapp.evaluar_ia')} /></div>
      )}

      {hayOrdenIA && (
        <div data-recorrido="cola-ia-pestanas" role="tablist" aria-label="Qué lista ver" className="flex gap-6 border-b border-border px-4 lg:px-6">
          {([['ia', 'Prioridades según la IA', prioridades!.length], ['todo', 'Toda la cola', null]] as const).map(([clave, texto, cuantos]) => (
            <button
              key={clave}
              type="button"
              role="tab"
              aria-selected={vista === clave}
              onClick={() => { setEnFoco(null); setVistaElegida(clave); }}
              className={
                '-mb-px inline-flex min-h-11 items-center gap-2 border-b-2 text-normal transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 '
                + (vista === clave ? 'border-primary font-semibold text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground')
              }
            >
              {texto}
              {cuantos != null && <span className="text-secundario font-normal tabular-nums text-muted-foreground">{cuantos}</span>}
            </button>
          ))}
        </div>
      )}

      {vista === 'ia' ? (
        <div className="p-4 lg:p-6">
          <PrioridadesIA
            filas={prioridades || []}
            conCampus={false}
            conGestora={esAdmin && !gestoraId}
            onAbrir={(i) => { setFocoIA(true); setEnFoco(i); }}
          />
        </div>
      ) : prioridades === null ? (
        // Hasta saber si hay orden de la IA no se pinta la cola: saltaría de una a otra.
        <div className="h-40 animate-pulse rounded-lg bg-muted" />
      ) : (
        <>
      {/* CÓMO VA EL DÍA (Diego, 15/09): la barra dice el reparto y los contadores, la
          cifra y el filtro. Son lo mismo, así que van juntos; cuántos llegan tarde se
          lee al lado del título. */}
      {resumen && (
        <section aria-label="Cómo va la cola" data-recorrido="cola-salud">
          <FranjaCifras etiqueta="La cola por tramo" recorrido="cola-tramos">
            <CifraFranja titulo={<ConPunto color="bg-destructive">Atrasados</ConPunto>} cifra={resumen.atrasados} tono={resumen.atrasados > 0 ? 'peligro' : 'neutro'}
              activo={tramo === 'atrasados'}
              onClick={() => setTramo(tramo === 'atrasados' ? 'pendiente' : 'atrasados')} />
            <CifraFranja titulo={<ConPunto color="bg-warning">Para hoy</ConPunto>} cifra={resumen.hoy}
              activo={tramo === 'hoy'}
              onClick={() => setTramo(tramo === 'hoy' ? 'pendiente' : 'hoy')} />
            <CifraFranja titulo={<ConPunto color="bg-info">Para mañana</ConPunto>} cifra={resumen.manana}
              activo={tramo === 'manana'}
              onClick={() => setTramo(tramo === 'manana' ? 'pendiente' : 'manana')} />
            <CifraFranja titulo={<ConPunto color="bg-muted-foreground/30">Esta semana</ConPunto>} cifra={resumen.esta_semana}
              activo={tramo === 'semana'}
              onClick={() => setTramo(tramo === 'semana' ? 'pendiente' : 'semana')} />
          </FranjaCifras>
          {totalDeLaCola(resumen) > 0 && (
            <div className="flex h-1 overflow-hidden bg-muted" aria-hidden="true">
              {tramosDeSalud(resumen).filter((t) => t.valor > 0).map((t) => (
                <div
                  key={t.clave}
                  style={{ width: `${t.porcentaje}%` }}
                  className={{
                    destructive: 'bg-destructive',
                    warning: 'bg-warning',
                    info: 'bg-info',
                    muted: 'bg-muted-foreground/30',
                  }[t.tono]}
                />
              ))}
            </div>
          )}
        </section>
      )}

      <FiltrosDeCola
        recorrido="cola-filtros"
        valores={{ busca, producto, estado, desde: desdeFecha, hasta: hastaFecha }}
        onCambiar={cambiarFiltros}
        formaciones={productos}
        pasos={grupos}
        paso={paso}
        onPaso={setPaso}
        total={total}
        cargando={cargando}
      />

      {cargando ? (
        <div className="space-y-2 px-4 py-4 lg:px-6">
          {[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="h-12 rounded-md bg-muted animate-pulse" />)}
        </div>
      ) : visibles.length === 0 ? (
        <div className="border-b border-border bg-card"><EmptyState
          icon={CalendarCheck}
          title={hayFiltros ? 'Nada coincide con estos filtros' : tramo === 'atrasados' ? 'Nada atrasado' : 'Nada pendiente'}
          description={
            hayFiltros ? 'Quita alguno, o cambia de tramo arriba.'
              : resumen && resumen.atrasados + resumen.hoy === 0
                ? 'Todo el proceso al día. Un contacto cierra el paso que toca, en su día o después.'
                : 'No hay nada en este tramo. Prueba con otro de los de arriba.'
          }
        /></div>
      ) : (
        <ul data-recorrido="cola-lista" className="divide-y divide-border border-b border-border bg-card">
          {visibles.map((p, i) => {
            const c = cuandoToca(p.fecha_prevista, p.dias_de_retraso);
            return (
              // Abre el panel, no la ficha: salir a la ficha por cada persona rompía el hilo.
              <li key={p.lead_id}>
                <FilaDeCola
                  nombre={p.lead_nombre}
                  detalle={[`Paso ${p.orden} · ${p.paso_nombre || p.clave}`, p.producto].filter(Boolean).join(' · ')}
                  cuando={c.texto}
                  urgente={c.urgente}
                  dia={diaCorto(p.fecha_prevista)}
                  gestora={p.gestora}
                  onAbrir={() => { setFocoIA(false); setEnFoco(i); }}
                />
              </li>
            );
          })}
        </ul>
      )}

      {/* LA PAGINACIÓN. Antes la cola cortaba en 300 sin decirlo mientras los
          contadores de arriba contaban todas, así que quien la trabajaba de
          arriba abajo creía haberla terminado con gente sin tocar. */}
      {totalPaginas > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-2.5 lg:px-6">
          <span className="text-secundario tabular-nums text-muted-foreground">
            Página {pagina} de {totalPaginas} · {total} en la cola
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={pagina <= 1 || cargando}
              onClick={() => setPagina((n) => Math.max(1, n - 1))}
              className="rounded-[7px] px-2.5 py-1.5 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
            >
              Anterior
            </button>
            <button
              type="button"
              disabled={pagina >= totalPaginas || cargando}
              onClick={() => setPagina((n) => Math.min(totalPaginas, n + 1))}
              className="rounded-[7px] px-2.5 py-1.5 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
            >
              Siguiente
            </button>
          </div>
        </div>
      )}

      <p className="px-4 py-3 text-xs text-muted-foreground lg:px-6">
        Registrar un contacto con la persona <strong className="text-foreground">tacha el paso que toca</strong>,
        uno por día como mucho: apuntar varios el mismo día no adelanta los siguientes. Para mover una fecha o
        saltarse un paso, entra en su ficha.
      </p>
        </>
      )}

      {enFoco !== null && enCurso[enFoco] && (
        <PanelDeCola
          fila={enCurso[enFoco]}
          posicion={enFoco + 1}
          total={enCurso.length}
          guardando={apuntando}
          onContactado={(tipo, nota) => apuntarContacto(tipo, nota)}
          onPlantillaCopiada={(nombre) => apuntarCopia(enCurso[enFoco].lead_id, nombre)}
          historialAbierto={historialAbierto}
          onAlternarHistorial={() => setHistorialAbierto((x) => !x)}
          onAnterior={() => setEnFoco((n) => (n === null ? null : Math.max(0, n - 1)))}
          onSiguiente={() => setEnFoco((n) => (n === null ? null : Math.min(enCurso.length - 1, n + 1)))}
          onCerrar={() => setEnFoco(null)}
        />
      )}
    </Pantalla>
  );
}
