import { useEffect, useState } from 'react';
import { BellSimple, BellSlash, Warning, FloppyDisk, CaretDown } from '@phosphor-icons/react';
import { toast } from '@/shared/hooks/useToast';
import {
  leerPreferencias, guardarPreferencias, type Preferencias, type TipoDeAviso,
} from '../api/avisos.api';

/**
 * Apagar avisos por tipo (#111).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * POR QUE ESTO SUSTITUYE A LO QUE HABIA
 *
 * Diego, el 07/09: «que se puedan apagar por tipo, por persona. Hoy o los
 * recibes todos o ninguno».
 *
 * Había una pantalla de preferencias con siete interruptores. No apagaba nada,
 * por dos motivos a la vez:
 *
 *   1. guardaba en `localStorage`, o sea en ESE navegador — cambiabas de
 *      ordenador y volvías a recibirlo todo;
 *   2. y los tipos que listaba no existen. Decía `lead_assigned`,
 *      `reminder_due`, `conversion_won`; el backend emite `lead_asignado`,
 *      `lead_reminder`, `venta_automatica`. Ningún interruptor casaba con
 *      ningún aviso real.
 *
 * O sea que apagabas, se veía apagado, y seguías recibiéndolo. Eso es peor que
 * no tener la pantalla: quien la usa cree que ya está resuelto.
 *
 * Ahora los tipos los manda el backend —de `tipos.js`, que es de donde salen
 * los avisos— así que no pueden desincronizarse. Y se guardan por usuario.
 * ─────────────────────────────────────────────────────────────────────────────
 */

function Interruptor({
  tipo, apagado, alCambiar, deshabilitado,
}: { tipo: TipoDeAviso; apagado: boolean; alCambiar: () => void; deshabilitado: boolean }) {
  return (
    <li className="flex items-start gap-3 px-4 py-3">
      <div className="min-w-0 flex-1">
        {/* Sin la etiqueta «Hacer»/«Saber»: la fila ya está dentro de su
            sección, y en el móvil le quitaba el sitio al nombre. */}
        <span className="block text-sm font-semibold text-foreground">{tipo.etiqueta}</span>
        {tipo.descripcion && <p className="text-xs text-muted-foreground mt-0.5">{tipo.descripcion}</p>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={!apagado}
        aria-label={`${apagado ? 'Encender' : 'Apagar'} ${tipo.etiqueta}`}
        disabled={deshabilitado}
        onClick={alCambiar}
        className={`mt-0.5 inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border text-xs font-semibold flex-shrink-0 transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
          apagado
            ? 'border-border bg-muted text-muted-foreground'
            : 'border-primary/30 bg-primary/10 text-primary'
        }`}
      >
        {apagado ? <BellSlash size={13} weight="bold" /> : <BellSimple size={13} weight="bold" />}
        {apagado ? 'Apagado' : 'Encendido'}
      </button>
    </li>
  );
}

/**
 * Una sección plegable (#1420).
 *
 * Eran 65 interruptores seguidos: la página medía 5.500 px. Plegada, cada
 * sección dice lo que hay que saber sin abrirla —cuántos tipos y cuántos
 * apagados—, y «Guardar» se queda en la cabecera, a la vista.
 */
function Seccion({
  id, titulo, tipos, apagados, alternar, deshabilitado,
}: {
  id: string; titulo: string; tipos: TipoDeAviso[]; apagados: string[];
  alternar: (tipo: string) => void; deshabilitado: boolean;
}) {
  const [abierta, setAbierta] = useState(false);
  const n = tipos.filter((t) => apagados.includes(t.tipo)).length;
  const resumen = `${tipos.length} ${tipos.length === 1 ? 'tipo' : 'tipos'} · ${
    n === 0 ? 'todos encendidos' : `${n} ${n === 1 ? 'apagado' : 'apagados'}`}`;
  return (
    <div>
      <button
        type="button"
        aria-expanded={abierta}
        aria-controls={id}
        onClick={() => setAbierta((v) => !v)}
        className="w-full px-4 h-10 flex items-center justify-between gap-3 bg-muted/30 hover:bg-muted/50 transition-colors text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/40"
      >
        <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">{titulo}</span>
        <span className="inline-flex items-center gap-2 text-xs text-muted-foreground">
          <span className={n > 0 ? 'font-semibold text-foreground' : ''}>{resumen}</span>
          <CaretDown size={12} weight="bold" className={`transition-transform ${abierta ? 'rotate-180' : ''}`} />
        </span>
      </button>
      {abierta && (
        <ul id={id} role="list" aria-label={titulo} className="divide-y divide-border border-t border-border">
          {tipos.map((t) => (
            <Interruptor
              key={t.tipo} tipo={t} apagado={apagados.includes(t.tipo)}
              alCambiar={() => alternar(t.tipo)} deshabilitado={deshabilitado}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

export default function QueAvisosQuiero() {
  const [prefs, setPrefs] = useState<Preferencias | null>(null);
  const [apagados, setApagados] = useState<string[]>([]);
  const [guardando, setGuardando] = useState(false);
  // Si no se pueden leer, se dice: antes se quedaba en «Cargando…» para siempre.
  const [fallo, setFallo] = useState(false);

  function cargar() {
    setFallo(false);
    leerPreferencias().then((p) => {
      if (!p) { setFallo(true); return; }
      setPrefs(p);
      setApagados(p.apagados);
    });
  }
  useEffect(() => { cargar(); }, []);

  if (!prefs && fallo) {
    return (
      <section role="alert" className="bg-card border border-border rounded-xl p-6 flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
        <span>No se han podido cargar tus preferencias de avisos.</span>
        <button
          type="button" onClick={cargar}
          className="inline-flex items-center h-9 px-3 rounded-md border border-border bg-card text-xs font-medium text-foreground hover:bg-muted"
        >
          Reintentar
        </button>
      </section>
    );
  }

  if (!prefs) {
    return (
      <section className="bg-card border border-border rounded-xl p-6 text-sm text-muted-foreground">
        Cargando preferencias…
      </section>
    );
  }

  const sucio = apagados.length !== prefs.apagados.length
    || apagados.some((t) => !prefs.apagados.includes(t));

  function alternar(tipo: string) {
    setApagados((prev) => (prev.includes(tipo) ? prev.filter((t) => t !== tipo) : [...prev, tipo]));
  }

  async function guardar() {
    setGuardando(true);
    const r = await guardarPreferencias(apagados);
    setGuardando(false);
    if (r.ok) {
      setPrefs({ ...prefs!, apagados });
      toast({ title: 'Guardado', description: 'A partir de ahora la campana respeta esto.' });
    } else {
      // Lo importante es que NO se quede como si hubiera guardado. Si el
      // servidor da un motivo, se enseña; un «Error interno» o un fallo de red
      // no le dicen nada a quien guarda: lo que necesita saber es que lo que
      // ha cambiado sigue en pantalla y que puede volver a intentarlo.
      const motivo = (r.error || '').trim();
      // «Error interno del servidor» es lo que manda el servidor de verdad: con
      // solo «error interno» se colaba entero (QA de la gemela en ISEIE).
      const sinMotivo = !motivo || /^(error interno( del servidor)?|internal server error|network error|error|no se pudo guardar)\.?$/i.test(motivo)
        || /status code \d+|timeout/i.test(motivo);
      toast({
        title: 'No se ha guardado',
        description: sinMotivo
          ? 'Tus cambios siguen aquí. Vuelve a pulsar «Guardar» en un momento.'
          : `${motivo} Tus cambios siguen aquí.`,
        variant: 'destructive',
      });
    }
  }

  const hacer = prefs.tipos.filter((t) => t.clase === 'accion');
  const saber = prefs.tipos.filter((t) => t.clase !== 'accion');

  return (
    // Sin `overflow-hidden`: con él la barra de «Guardar» no se puede quedar pegada.
    <section className="bg-card border border-border rounded-xl">
      <header className="flex items-center px-4 h-12 border-b border-border">
        <h3 className="text-sm font-bold">Qué avisos quiero</h3>
      </header>

      {!prefs.guardable && (
        // Se dice y se deshabilita. Dejar los interruptores vivos sabiendo que
        // no se van a guardar es exactamente el fallo que tenia la version
        // anterior.
        <p className="flex items-start gap-2 px-4 py-3 bg-warning-soft border-b border-warning/20 text-xs text-warning-soft-foreground">
          <Warning size={14} weight="fill" className="flex-shrink-0 mt-0.5" />
          <span>{prefs.aviso}</span>
        </p>
      )}

      <div className="divide-y divide-border">
        <Seccion id="avisos-para-hacer" titulo="Para hacer" tipos={hacer} apagados={apagados} alternar={alternar} deshabilitado={!prefs.guardable} />
        <Seccion id="avisos-para-saber" titulo="Para saber" tipos={saber} apagados={apagados} alternar={alternar} deshabilitado={!prefs.guardable} />
      </div>

      <p className="px-4 py-2 border-t border-border rounded-b-xl text-[11px] text-muted-foreground">
        Apagar un aviso no lo borra: deja de enseñarse, y al encenderlo vuelve a estar con su fecha.
      </p>

      {sucio && (
        // Pegada al pie de la ventana: con una sección abierta son 47 filas, y
        // quien apaga la última tiene que seguir viendo «Guardar». Abajo y no
        // arriba, porque arriba la taparía la barra superior del CRM.
        <div className="sticky bottom-0 z-10 flex items-center justify-between gap-3 px-4 py-2 border-t border-border bg-card rounded-b-xl shadow-[0_-4px_12px_-6px_rgba(0,0,0,0.15)]">
          <span className="text-xs text-muted-foreground">Tienes cambios sin guardar.</span>
          <button
            onClick={guardar}
            disabled={guardando || !prefs.guardable}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 disabled:opacity-50"
          >
            <FloppyDisk size={13} weight="bold" /> {guardando ? 'Guardando…' : 'Guardar'}
          </button>
        </div>
      )}
    </section>
  );
}
