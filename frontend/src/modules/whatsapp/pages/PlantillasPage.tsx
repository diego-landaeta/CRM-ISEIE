import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Plus, Trash, FloppyDisk, Users, User,
  MagnifyingGlass, Copy, Check, ImageSquare, PencilSimple, ChatText, Question,
} from '@phosphor-icons/react';
import { useProjectContext } from '@/contexts/ProjectContext';
import { toast } from '@/shared/hooks/useToast';
import { VARIABLES as VARIABLES_PLANTILLA } from '../lib/plantilla';
import Tour from '../components/Tour';
import { useRegistrarRecorrido } from '@/shared/lib/lanzadorRecorridos';
import { PASOS_DE_PLANTILLAS, VISTO_PLANTILLAS } from '../components/tourDePlantillas';
import { whatsappApi, type PlantillaWhatsapp } from '../api/whatsapp.api';
import usePermission from '@/shared/hooks/usePermission';
import PageHeader from '@/shared/components/ui/PageHeader';
import NoSeHaPodidoLeer from '@/shared/components/ui/NoSeHaPodidoLeer';
import { Button } from '@/shared/components/ui/button';
import { Pantalla, Seccion } from '@/shared/components/ui/Seccion';

/**
 * Las plantillas de WhatsApp, para CONSULTARLAS y para editarlas.
 *
 * Diego: «necesitamos un apartado para plantillas de WhatsApp que las gestoras
 * puedan usar».
 *
 * Esta pantalla era solo un editor: diez cuadros de texto grises y en desorden.
 * Para una gestora eso no es un sitio donde buscar el mensaje que le toca — es
 * un formulario que ademas no puede tocar, porque las compartidas solo las
 * cambia un administrador.
 *
 * Asi que la pantalla abre en modo CONSULTA: los mensajes agrupados por el dia
 * del proceso, con su letra pequena, la marca de los que llevan imagen, un
 * boton de copiar y el enlace al chat. El editor sigue entero, detras de
 * «Editar»: no se ha quitado nada.
 *
 * QUE NO HACE Y ES A PROPOSITO: no envia. Enviar es del chat, donde ademas se
 * rellenan los huecos con los datos de esa persona. Aqui el texto sale con los
 * huecos a la vista, que es como hay que leerlo antes de usarlo.
 */

// La lista SALE de `plantilla.ts`, que es quien de verdad los rellena.
//
// Escrita aquí aparte decía `{teléfono}` con tilde, y ese hueco no se rellenaba
// nunca: quien lo copiaba de aquí mandaba «tu teléfono {teléfono}» al cliente.
// Dos listas para lo mismo siempre acaban así.
const VARIABLES = VARIABLES_PLANTILLA;

// Sin tildes y en minuscula, para que «matricula» encuentre «Matrícula». Con un
// mapa y no con normalize('NFD'): se lee, y no hace falta una expresion regular
// de rangos Unicode para quitar cuatro acentos.
const TILDES: Record<string, string> = {
  á: 'a', à: 'a', ä: 'a', â: 'a', é: 'e', è: 'e', ë: 'e', ê: 'e',
  í: 'i', ì: 'i', ï: 'i', î: 'i', ó: 'o', ò: 'o', ö: 'o', ô: 'o',
  ú: 'u', ù: 'u', ü: 'u', û: 'u', ñ: 'n', ç: 'c',
};
const plano = (s: string) =>
  (s || '').toLowerCase().split('').map((c) => TILDES[c] || c).join('');

/**
 * De que dia del proceso es cada plantilla.
 *
 * Sale del NOMBRE y no de una columna nueva: las del proceso se llaman «Día 1 ·
 * …», «Día X · …» porque asi las cargo la migracion 151, y las que alguien cree
 * a mano caen en «Otras», que es donde deben caer. Una columna obligaria a
 * rellenarla cada vez que una gestora crea una plantilla suya.
 */
const GRUPOS: { clave: string; titulo: string; desc: string; casa: (l: string) => boolean }[] = [
  { clave: 'd1', titulo: 'Día 1 · Primer contacto', desc: 'Saludo, ficha de la formación y aviso del correo', casa: (l) => l.startsWith('Día 1') },
  { clave: 'd2', titulo: 'Día 2 · Prueba social', desc: 'Las opiniones, en tres mensajes seguidos', casa: (l) => l.startsWith('Día 2') },
  { clave: 'd3', titulo: 'Día 3 · Última plaza', desc: 'Cierre de convocatoria y facilidades de pago', casa: (l) => l.startsWith('Día 3') },
  { clave: 'd4', titulo: 'Día 4 · Último recurso', desc: 'El descuento o la beca, según el CRM', casa: (l) => l.startsWith('Día 4') },
  { clave: 'dx', titulo: 'Fin de mes · Seguimiento', desc: 'Para toda la base, sin presión de venta', casa: (l) => l.startsWith('Día X') },
  { clave: 'otras', titulo: 'Otras', desc: 'Las que no son del proceso comercial', casa: () => true },
];

export default function PlantillasWhatsappPage() {
  const { activeProject, activeIssuerId } = useProjectContext() as {
    activeProject: { id: number; nombre?: string } | null;
    activeIssuerId: number | null;
  };
  // Lo que dice el servidor: `whatsapp.plantillas_compartidas` y nada más
  // (whatsapp.controller.js). Antes se pedía además ser admin, y soporte, que
  // lo trae de serie, no podía crear ni tocar las compartidas.
  const { can } = usePermission();
  const esAdmin = can('whatsapp.plantillas_compartidas');
  const projectId = activeProject?.id && activeProject.id !== -1 ? activeProject.id : null;
  // Se LEEN las de toda la empresa; para CREAR una sigue haciendo falta un
  // campus, porque la plantilla se guarda en un proyecto concreto.
  const issuerId = !projectId ? (activeIssuerId ?? null) : null;

  const [lista, setLista] = useState<PlantillaWhatsapp[]>([]);
  const [cargando, setCargando] = useState(true);

  /**
   * El tutorial guiado (#129), solo cuando se pide (CRM#1012).
   */
  const [tour, setTour] = useState(false);
  const [borrador, setBorrador] = useState<Record<number, { label: string; body: string }>>({});
  const [nueva, setNueva] = useState<{ label: string; body: string; ambito: 'compartida' | 'personal' } | null>(null);
  // Borrado en dos pasos en vez de un diálogo: ISEIE tiene useConfirm() y el
  // CRM hermano un componente distinto, así que depender de cualquiera de los
  // dos obligaría a tener dos versiones de esta pantalla.
  const [porBorrar, setPorBorrar] = useState<number | null>(null);
  // Abre en consulta. El editor es la excepción: se entra aquí a buscar qué
  // mandar mucho más a menudo que a cambiar un texto.
  const [modo, setModo] = useState<'consulta' | 'editar'>('consulta');
  const [busca, setBusca] = useState('');
  const [copiada, setCopiada] = useState<number | null>(null);

  const [fallo, setFallo] = useState(false);
  const cargar = useCallback(async () => {
    if (!projectId && !issuerId) return;
    setCargando(true);
    setFallo(false);
    try {
      const r = await whatsappApi.plantillas(projectId, issuerId);
      setLista(r.success ? (r.data || []) : []);
      setBorrador({});
    } catch { setFallo(true);
    } finally { setCargando(false); }
  }, [projectId, issuerId]);

  // NUNCA se abre solo (CRM#1012, Diego 23/11): con «Tutorial» o con «Recorrido»
  // en la cabecera.
  useRegistrarRecorrido({ id: 'whatsapp-plantillas', titulo: 'Las plantillas de WhatsApp', abrir: () => setTour(true) });

  useEffect(() => { cargar(); }, [cargar]);

  // Las apagadas no llegan: el backend ya filtra por `active`, asi que las
  // cuatro genericas viejas --«Saludo inicial», «Oferta»...-- no salen ni aqui
  // ni en el editor.
  //
  // Cada una cae en UN grupo, el primero que la reconoce: «Otras» acepta a
  // cualquiera, asi que sin esto la del dia 1 saldria dos veces.
  const agrupadas = useMemo(() => {
    const q = plano(busca.trim());
    const filtradas = q
      ? lista.filter((t) => plano(t.label).includes(q) || plano(t.body).includes(q))
      : lista;
    const puestas = new Set<number>();
    return GRUPOS
      .map((g) => {
        const suyas = filtradas.filter((t) => !puestas.has(t.id) && g.casa(t.label || ''));
        suyas.forEach((t) => puestas.add(t.id));
        return { ...g, plantillas: suyas };
      })
      .filter((g) => g.plantillas.length > 0);
  }, [lista, busca]);

  const cuantas = agrupadas.reduce((n, g) => n + g.plantillas.length, 0);

  // El último cuadro de texto que se tocó, para saber DÓNDE insertar el dato.
  //
  // Hay dos sitios donde se escribe —la plantilla nueva y cada una de las que ya
  // existen— y el botón de insertar es uno solo, arriba. Sin esto habría que
  // repetir la fila de botones dentro de cada editor.
  const ultimoFoco = useRef<HTMLTextAreaElement | null>(null);

  function insertarVariable(hueco: string) {
    const el = ultimoFoco.current;
    if (!el) {
      toast({
        title: 'Pon el cursor primero',
        description: 'Pincha en el texto de una plantilla y vuelve a pulsar el dato.',
      });
      return;
    }
    const ini = el.selectionStart ?? el.value.length;
    const fin = el.selectionEnd ?? ini;
    const texto = el.value.slice(0, ini) + hueco + el.value.slice(fin);
    // Se actualiza por estado y no tocando el DOM: los dos cuadros son
    // controlados, y escribir en `el.value` se perdería al siguiente render.
    const cual = el.dataset.plantilla;
    if (cual === 'nueva') setNueva((n) => (n ? { ...n, body: texto } : n));
    else if (cual) {
      const id = Number(cual);
      setBorrador((b) => ({ ...b, [id]: { ...b[id], body: texto } }));
    }
    // El cursor queda DETRÁS de lo insertado, que es donde se sigue escribiendo.
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(ini + hueco.length, ini + hueco.length);
    });
  }

  async function copiar(t: PlantillaWhatsapp) {
    try {
      await navigator.clipboard.writeText(t.body);
      setCopiada(t.id);
      setTimeout(() => setCopiada((v) => (v === t.id ? null : v)), 2000);
    } catch {
      // Sin permiso de portapapeles no se puede copiar por codigo, y callarlo
      // haria creer que se copio. Se dice, y se selecciona a mano.
      toast({ title: 'No se pudo copiar', description: 'Selecciona el texto y cópialo a mano.', variant: 'destructive' });
    }
  }

  async function guardar(t: PlantillaWhatsapp) {
    const b = borrador[t.id];
    if (!b) return;
    const r = await whatsappApi.editarPlantilla(t.id, { label: b.label, body: b.body });
    if (r.success) {
      toast({ title: 'Plantilla guardada' });
      cargar();
    } else {
      toast({ title: 'No se pudo guardar', description: r.error, variant: 'destructive' });
    }
  }

  async function borrar(t: PlantillaWhatsapp) {
    if (porBorrar !== t.id) { setPorBorrar(t.id); setTimeout(() => setPorBorrar(null), 4000); return; }
    setPorBorrar(null);
    const r = await whatsappApi.borrarPlantilla(t.id);
    if (r.success) { toast({ title: 'Plantilla borrada' }); cargar(); }
  }

  async function crear() {
    if (!projectId || !nueva) return;
    if (!nueva.label.trim() || !nueva.body.trim()) {
      toast({ title: 'Falta el nombre o el texto', variant: 'destructive' }); return;
    }
    const r = await whatsappApi.crearPlantilla({ projectId, ...nueva });
    if (r.success) { toast({ title: 'Plantilla creada' }); setNueva(null); cargar(); }
    else toast({ title: 'No se pudo crear', description: r.error, variant: 'destructive' });
  }

  if (!projectId) {
    return (
      <Pantalla>
        <PageHeader title="Plantillas de WhatsApp" />
        <p className="px-4 py-10 text-center text-sm text-muted-foreground lg:px-6">
          Elige un proyecto concreto para ver sus plantillas.
        </p>
      </Pantalla>
    );
  }

  // Lo de los campos, como el buscador de Cobros (rediseño CRM#1441).
  const campo = 'h-8 rounded-[7px] border border-border bg-card px-2.5 text-sm placeholder:text-tenue focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40';
  const caja = 'w-full rounded-[7px] border border-border bg-card px-3 py-2 text-sm leading-relaxed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40';

  // `color-scheme` oscuro en el tema oscuro: la lista del desplegable y las barras de desplazamiento los pinta el
  // navegador y no siguen los tokens; sin esto salian claros (#128).
  // Rediseño CRM#1441: de borde a borde, sin tarjetas; cada día del proceso es una sección.
  return (
    <Pantalla className="dark:[color-scheme:dark]">
      <PageHeader
        title="Plantillas de WhatsApp"
        subtitle={modo === 'consulta'
          ? 'Los mensajes del proceso, por el día que toca. Copia el que necesites o úsalo desde el chat.'
          : 'Las compartidas las ve todo el equipo. Las tuyas, solo tú.'}
        actions={(
          <>
            {/* El tutorial (#576): solo al pulsarlo, aquí o en «Recorrido» arriba (CRM#1012). */}
            <Button variant="ghost" onClick={() => setTour(true)}
              aria-label="Ver el tutorial" title="Ver el recorrido por esta pantalla">
              <Question size={14} weight="bold" aria-hidden="true" /> Tutorial
            </Button>
            <Button variant="outline" data-tour="modo"
              onClick={() => { setModo(modo === 'consulta' ? 'editar' : 'consulta'); setNueva(null); }}>
              {modo === 'consulta'
                ? <><PencilSimple size={14} weight="bold" aria-hidden="true" /> Editar</>
                : <><MagnifyingGlass size={14} weight="bold" aria-hidden="true" /> Consultar</>}
            </Button>
            {modo === 'editar' && !nueva && (
              <Button data-tour="nueva"
                disabled={!projectId}
                title={projectId
                  ? 'Escribir una plantilla nueva'
                  : 'Para escribir una hay que elegir un campus: la plantilla se guarda en uno concreto'}
                onClick={() => setNueva({ label: '', body: '', ambito: esAdmin ? 'compartida' : 'personal' })}
                className="disabled:pointer-events-auto disabled:cursor-not-allowed disabled:opacity-40">
                <Plus size={14} weight="bold" aria-hidden="true" /> Nueva
              </Button>
            )}
          </>
        )}
      />

      {modo === 'consulta' && (
        <>
          <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2.5 lg:px-6">
            <label className="relative w-full sm:flex-1">
              <span className="sr-only">Buscar plantilla</span>
              <MagnifyingGlass size={15} aria-hidden="true" className="pointer-events-none absolute left-[9px] top-1/2 -translate-y-1/2 text-tenue" />
              <input value={busca} onChange={(e) => setBusca(e.target.value)}
                placeholder="Buscar por nombre o por lo que dice el mensaje…"
                className={`${campo} w-full pl-8`} />
            </label>
            <Button variant="ghost" asChild>
              <Link to="/whatsapp/chat">
                <ChatText size={14} weight="bold" aria-hidden="true" /> Ir al chat
              </Link>
            </Button>
          </div>

          {cargando && <div className="h-40 animate-pulse bg-muted/40" aria-busy="true" aria-label="Cargando las plantillas" />}

          {!cargando && fallo && <NoSeHaPodidoLeer que="las plantillas" onReintentar={cargar} />}

          {!cargando && !fallo && cuantas === 0 && (
            <p className="px-4 py-10 text-center text-sm text-muted-foreground lg:px-6">
              {busca.trim()
                ? 'No hay ninguna que diga eso.'
                : 'Este proyecto no tiene plantillas todavía.'}
            </p>
          )}

          {agrupadas.map((g) => (
            <Seccion key={g.clave} titulo={g.titulo} detalle={g.desc} sinRelleno>
              <ul>
                {g.plantillas.map((t) => (
                  <li key={t.id} className="border-t border-border/60 px-4 py-3 lg:px-6">
                    <article className="max-w-4xl">
                      <div className="mb-1.5 flex items-start justify-between gap-3">
                        <h3 className="flex min-w-0 items-center gap-1.5 text-sm font-medium">
                          <span className="truncate">{t.label}</span>
                          {t.pide_adjunto && (
                            <span title="Va con una imagen detrás"
                              className="inline-flex flex-shrink-0 items-center gap-1 rounded bg-info-soft px-1.5 py-0.5 text-[11px] font-medium text-info-soft-foreground">
                              <ImageSquare size={11} weight="bold" /> Imagen
                            </span>
                          )}
                          {t.ambito === 'personal' && (
                            <span title="Solo tuya" className="flex-shrink-0 text-tenue">
                              <User size={13} weight="duotone" />
                            </span>
                          )}
                        </h3>
                        <Button variant="outline" size="sm" onClick={() => copiar(t)} data-tour="copiar" className="flex-shrink-0">
                          {copiada === t.id
                            ? <><Check size={13} weight="bold" className="text-success" /> Copiado</>
                            : <><Copy size={13} weight="bold" /> Copiar</>}
                        </Button>
                      </div>
                      {/* El texto tal cual, con los huecos a la vista: es como hay
                          que leerlo antes de mandarlo. Quien los rellena es el chat. */}
                      <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground/90">{t.body}</p>
                      {t.pista && (
                        <p className="mt-2 rounded bg-warning-soft px-2 py-1.5 text-xs text-warning-soft-foreground">
                          {t.pista}
                        </p>
                      )}
                    </article>
                  </li>
                ))}
              </ul>
            </Seccion>
          ))}
        </>
      )}

      {modo === 'editar' && (
        <>
          {/* «Que puedan mapear», del ticket: la gestora ve qué datos hay y los
              mete sin escribirlos de memoria — que es de donde salían los
              `{telefono}` mal escritos que nunca se rellenaban.
              Se inserta donde tenga el cursor, no al final: si no, hay que
              cortar y pegar para ponerlo en su sitio. */}
          <div className="border-b border-border px-4 py-2.5 text-xs text-muted-foreground lg:px-6" data-tour="insertar">
            <span className="mr-1">Insertar dato:</span>
            {VARIABLES.map((v) => (
              <button
                key={v.clave}
                type="button"
                onClick={() => insertarVariable(`{${v.clave}}`)}
                title={`${v.pista} — se pone al escribir el mensaje`}
                className="mx-0.5 my-0.5 rounded border border-transparent bg-muted/60 px-1 py-0.5 font-mono text-[11px] hover:border-border hover:bg-muted"
              >
                {`{${v.clave}}`}
              </button>
            ))}
            <span className="mt-1 block text-tenue">
              Lo que va [entre corchetes] no lo pone el CRM: lo completa la gestora antes de enviar.
            </span>
          </div>

          {nueva && (
            <div className="space-y-3 border-b border-l-2 border-border border-l-primary bg-card px-4 py-3 lg:px-6">
              <div className="flex flex-wrap items-center gap-2">
                <input value={nueva.label} onChange={(e) => setNueva({ ...nueva, label: e.target.value })}
                  placeholder="Nombre (p. ej. «Primer contacto»)" autoFocus
                  className={`${campo} min-w-[12rem] flex-1`} />
                {esAdmin && (
                  <select value={nueva.ambito}
                    onChange={(e) => setNueva({ ...nueva, ambito: e.target.value as 'compartida' | 'personal' })}
                    className={campo}>
                    <option value="compartida">Para todo el equipo</option>
                    <option value="personal">Solo para mí</option>
                  </select>
                )}
              </div>
              <textarea value={nueva.body} onChange={(e) => setNueva({ ...nueva, body: e.target.value })}
                data-plantilla="nueva"
                onFocus={(e) => { ultimoFoco.current = e.currentTarget; }}
                rows={4} placeholder="Hola {nombre}, te escribo por {producto}…"
                className={caja} />
              <div className="flex gap-2">
                <Button onClick={crear}>Crear</Button>
                <Button variant="ghost" onClick={() => setNueva(null)}>Cancelar</Button>
              </div>
            </div>
          )}

          {cargando && <div className="h-40 animate-pulse bg-muted/40" aria-busy="true" aria-label="Cargando las plantillas" />}

          {!cargando && fallo && <NoSeHaPodidoLeer que="las plantillas" onReintentar={cargar} />}

          {!cargando && !fallo && lista.length === 0 && !nueva && (
            <p className="px-4 py-10 text-center text-sm text-muted-foreground lg:px-6">
              Este proyecto no tiene plantillas todavía.
            </p>
          )}

          <ul>
            {lista.map((t) => {
              const b = borrador[t.id] || { label: t.label, body: t.body };
              const tocada = b.label !== t.label || b.body !== t.body;
              // Las compartidas solo las toca un admin; las personales, su dueño.
              const puedo = t.ambito === 'personal' || esAdmin;
              return (
                <li key={t.id} className="border-b border-border/60 bg-card px-4 py-3 lg:px-6">
                  <div className="max-w-4xl">
                    <div className="mb-2 flex items-center gap-2">
                      <span title={t.ambito === 'compartida' ? 'La ve todo el equipo' : 'Solo tuya'}>
                        {t.ambito === 'compartida'
                          ? <Users size={15} weight="duotone" className="text-tenue" />
                          : <User size={15} weight="duotone" className="text-tenue" />}
                      </span>
                      <input value={b.label} disabled={!puedo}
                        onChange={(e) => setBorrador({ ...borrador, [t.id]: { ...b, label: e.target.value } })}
                        className="h-8 min-w-0 flex-1 rounded-[7px] border border-transparent bg-transparent px-2 text-sm font-medium hover:border-border focus:border-border focus-visible:outline-none disabled:opacity-70" />
                      {puedo && tocada && (
                        <Button size="sm" onClick={() => guardar(t)}>
                          <FloppyDisk size={13} weight="bold" aria-hidden="true" /> Guardar
                        </Button>
                      )}
                      {puedo && (
                        <button type="button" onClick={() => borrar(t)}
                          title={t.ambito === 'compartida' ? 'Desaparece para todo el equipo' : 'Solo desaparece para ti'}
                          className={`grid h-7 place-items-center rounded-[7px] border text-sm font-medium transition-colors ${
                            porBorrar === t.id
                              ? 'border-destructive px-2.5 text-destructive-soft-foreground'
                              : 'w-7 border-border text-muted-foreground hover:text-destructive-soft-foreground'
                          }`}>
                          {porBorrar === t.id ? '¿Seguro?' : <Trash size={14} />}
                        </button>
                      )}
                    </div>
                    <textarea value={b.body} disabled={!puedo} rows={3}
                      data-plantilla={String(t.id)}
                      onFocus={(e) => { ultimoFoco.current = e.currentTarget; }}
                      onChange={(e) => setBorrador({ ...borrador, [t.id]: { ...b, body: e.target.value } })}
                      className={`${caja} disabled:opacity-70`} />
                    {!puedo && (
                      <p className="mt-1 text-xs text-tenue">
                        Es compartida: solo un administrador puede cambiarla.
                      </p>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}

      {/* El tutorial guiado que pidio Diego. Cuatro pasos, no veinte: uno
          largo se cierra a la mitad y no ha servido de nada. */}
      {tour && (
        <Tour
          pasos={PASOS_DE_PLANTILLAS}
          clave={VISTO_PLANTILLAS}
          alCerrar={() => setTour(false)}
          alEntrar={(p) => { if (p.vista === 'editar' || p.vista === 'consulta') setModo(p.vista); }}
        />
      )}
    </Pantalla>
  );
}
