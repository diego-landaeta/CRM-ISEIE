import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CaretDown, CaretUp,
  PhoneCall, PhoneSlash, PhoneIncoming, Microphone, MicrophoneSlash, X, WarningCircle,
} from '@phosphor-icons/react';
import Iniciales from '@/shared/components/ui/Iniciales';
import { getEstado, pedirTelefono, marcar, getLinea, seguirLinea, type CampusZadarma } from '../api/zadarma.api';
import HistorialDeLlamadas from './HistorialDeLlamadas';
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import { EVENTO_TELEFONO, type PeticionDeLlamada } from '../lib/telefono';

/*
  EL TELÉFONO DEL CRM (Diego, 23/12/2026: «tenemos que llamar desde el CRM»).

  Se habla desde el navegador, con el micrófono, sin instalar nada: el número de una
  ficha con su botón «Zadarma», o uno escrito aquí. Por dentro es el teléfono web de
  Zadarma, metido en un marco que no se ve (public/telefono-zadarma.html); aquí están
  los botones. Al colgar, la llamada se apunta sola, como antes, con el aviso de Zadarma.

  El teléfono se conecta al abrirlo, no al entrar en el CRM: la extensión puede ser de
  varias personas y, conectado, también le entran las llamadas.

  Y una llamada a la vez: si otra persona está llamando por la misma extensión, se dice
  quién y no se deja marcar hasta que termine. Lo decide el servidor (zadarma.linea.js).
*/

type Fase = 'conectando' | 'listo' | 'marcando' | 'entrante' | 'hablando';
type Empresa = { clave: string; nombre: string; projectId: number; issuerId: number | null; extension: string };

const TECLAS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'];
const ESPERA_AL_CONECTAR_MS = 30_000;
const MIRAR_LINEA_MS = 5_000;
const SIGO_HABLANDO_MS = 20_000;
const FIN: Record<string, string> = {
  busy: 'Comunica.', rejected: 'No ha cogido la llamada.', canceled: 'Llamada terminada.', fin: 'Llamada terminada.',
};
const reloj = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
const motivo = (e: unknown) => {
  const err = e as { data?: { error?: string }; message?: string };
  return err?.data?.error || err?.message || 'Error de red';
};

/** Las cuentas desde las que puede llamar esta persona: una por empresa, no por campus. */
export function empresasDe(lista: CampusZadarma[]): Empresa[] {
  const m = new Map<string, Empresa>();
  for (const c of lista) {
    if (!c.extension) continue;
    const clave = `${c.issuer_id ?? `c${c.project_id}`}|${c.extension}`;
    if (!m.has(clave)) m.set(clave, { clave, nombre: c.empresa || 'Zadarma', projectId: c.project_id, issuerId: c.issuer_id ?? null, extension: c.extension });
  }
  return [...m.values()];
}

function Reloj({ desde }: { desde: number }) {
  const [ahora, setAhora] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setAhora(Date.now()), 1000); return () => clearInterval(t); }, []);
  return <span className="tabular-nums">{reloj(Math.max(0, Math.floor((ahora - desde) / 1000)))}</span>;
}

export default function TelefonoZadarma() {
  const [abierto, setAbierto] = useState(false);
  const [lista, setLista] = useState<CampusZadarma[]>([]);
  const [elegida, setElegida] = useState('');
  // La cuenta conectada en el marco; null, sin conectar. `vuelta` lo recarga entero.
  const [marco, setMarco] = useState<{ clave: string; vuelta: number } | null>(null);
  const [fase, setFase] = useState<Fase>('conectando');
  const [numero, setNumero] = useState('');
  const [con, setCon] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mudo, setMudo] = useState(false);
  const [desde, setDesde] = useState<number | null>(null);
  const [segundos, setSegundos] = useState(0);
  // Otra persona llamando por la misma extensión, y desde cuándo; `enEspera`, la ficha que se quiso llamar.
  const [ocupada, setOcupada] = useState<{ nombre: string; desde: number } | null>(null);
  const [historial, setHistorial] = useState(false);
  const [plegado, setPlegado] = useState(false);
  const [enEspera, setEnEspera] = useState<PeticionDeLlamada | null>(null);
  const iframe = useRef<HTMLIFrameElement>(null);
  const pendiente = useRef<PeticionDeLlamada | null>(null);
  const faseRef = useRef<Fase>('conectando');
  faseRef.current = fase;
  const marcoRef = useRef(marco);
  marcoRef.current = marco;
  const empresas = useMemo(() => empresasDe(lista), [lista]);
  const actual = empresas.find((e) => e.clave === elegida) || empresas[0] || null;
  const campusConectado = empresas.find((e) => e.clave === marco?.clave)?.projectId ?? null;
  const enLlamada = fase === 'marcando' || fase === 'hablando' || fase === 'entrante';

  const ordenar = useCallback((orden: string, datos: Record<string, unknown> = {}) => {
    iframe.current?.contentWindow?.postMessage({ orden, ...datos }, window.location.origin);
  }, []);

  const conectar = useCallback((clave: string) => {
    setError(null); setAviso(null); setFase('conectando'); setMudo(false); setDesde(null);
    setMarco((m) => ({ clave, vuelta: (m?.vuelta ?? 0) + 1 }));
  }, []);

  const hacerLlamada = useCallback(async (p: PeticionDeLlamada) => {
    setError(null); setAviso(null); setMudo(false); setDesde(null); setSegundos(0);
    setCon(p.nombre || null); setFase('marcando'); setEnEspera(null);
    try {
      // Primero se apunta quién llama y a qué número; después se marca.
      const r = await marcar(p.leadId ? { lead_id: p.leadId } : { project_id: p.projectId, numero: p.numero || '' });
      setNumero(r.numero);
      ordenar('marcar', { numero: r.numero });
    } catch (e) {
      setFase('listo'); setCon(null);
      if ((e as { data?: { code?: string } })?.data?.code === 'LINEA_OCUPADA') {
        setOcupada((o) => o || { nombre: 'Otra persona', desde: Date.now() });
        if (p.leadId) setEnEspera(p);
      } else setError(motivo(e));
    }
  }, [ordenar]);

  // Alguien pide el teléfono: el botón de la cabecera (sin número) o el de una ficha.
  useEffect(() => {
    const alPedir = async (ev: Event) => {
      const p = ((ev as CustomEvent).detail || null) as PeticionDeLlamada | null;
      setAbierto(true);
      if (['marcando', 'hablando', 'entrante'].includes(faseRef.current)) {
        if (p) setAviso('Ya hay una llamada en curso. Cuelga antes de hacer otra.');
        return;
      }
      const l = await getEstado();
      setLista(l);
      const es = empresasDe(l);
      const suya = p && l.find((c) => c.project_id === Number(p.projectId));
      const destino = p
        ? es.find((e) => suya && e.clave === `${suya.issuer_id ?? `c${suya.project_id}`}|${suya.extension}`)
        : null;
      if (p && !destino) { setError('No tienes extensión de Zadarma en este campus. Pídesela a un admin (Integraciones › Zadarma).'); return; }
      const clave = destino?.clave;
      if (clave) setElegida(clave);
      if (!p) return;
      setCon(p.nombre || null);
      if (marcoRef.current?.clave === clave && faseRef.current === 'listo') { hacerLlamada(p); return; }
      // Sin conectar, o con la cuenta de otra empresa: se conecta con la suya y, al estar lista, llama.
      pendiente.current = p;
      conectar(clave!);
    };
    window.addEventListener(EVENTO_TELEFONO, alPedir);
    return () => window.removeEventListener(EVENTO_TELEFONO, alPedir);
  }, [hacerLlamada, conectar]);

  // Abierto sin pedir ninguna llamada: se conecta con la cuenta elegida.
  useEffect(() => {
    if (abierto && actual && !marco && !pendiente.current) conectar(actual.clave);
  }, [abierto, actual, marco, conectar]);

  // Lo que cuenta el teléfono de Zadarma desde su marco.
  useEffect(() => {
    if (!marco) return undefined;
    let vivo = true;
    const cuenta = empresas.find((e) => e.clave === marco.clave);
    const tope = setTimeout(() => {
      if (vivo && faseRef.current === 'conectando') setError('Zadarma no contesta. Vuelve a intentarlo.');
    }, ESPERA_AL_CONECTAR_MS);
    const terminar = (que: string) => {
      if (['marcando', 'hablando', 'entrante'].includes(faseRef.current)) setAviso(FIN[que] || 'Llamada terminada.');
      setFase('listo'); setDesde(null); setMudo(false); setCon(null);
    };
    const alRecibir = async (e: MessageEvent) => {
      if (e.origin !== window.location.origin || e.source !== iframe.current?.contentWindow || !e.data?.telefono) return;
      const { telefono: tipo, que, numero: quien, nombre, mensaje } = e.data;
      if (tipo === 'cargado' && cuenta) {
        try {
          const t = await pedirTelefono(cuenta.projectId);
          if (vivo) ordenar('empezar', { clave: t.clave, sip: t.sip });
        } catch (err) { if (vivo) setError(motivo(err)); }
      } else if (tipo === 'error') {
        setError(String(mensaje));
      } else if (tipo === 'listo') {
        setFase('listo'); setError(null);
        const p = pendiente.current; pendiente.current = null;
        if (p) hacerLlamada(p);
      } else if (tipo === 'estado') {
        if (que === 'incoming') {
          setAbierto(true); setPlegado(false); setAviso(null); setFase('entrante'); setNumero(quien ? String(quien) : 'Número oculto'); setCon(nombre || null);
        } else if (que === 'confirmed') {
          setFase('hablando'); setDesde(Date.now()); setSegundos(0);
        } else if (que === 'noMicrophone') {
          terminar('fin'); setAviso(null);
          setError('El navegador no deja usar el micrófono. Pulsa el candado junto a la dirección, permite el micrófono y vuelve a llamar.');
        } else if (que === 'BROWSER_NOT_SUPPORTED') {
          setError('Este navegador no sirve para llamar. Usa Chrome, Edge o Firefox.');
        } else if (FIN[que]) terminar(que);
      }
    };
    window.addEventListener('message', alRecibir);
    return () => { vivo = false; clearTimeout(tope); window.removeEventListener('message', alRecibir); };
  }, [marco, empresas, ordenar, hacerLlamada]);

  useEffect(() => {
    if (!desde) return undefined;
    const t = setInterval(() => setSegundos(Math.floor((Date.now() - desde) / 1000)), 1000);
    return () => clearInterval(t);
  }, [desde]);

  // Sin llamar: ¿está hablando otra persona por esta extensión? Al terminar, se avisa.
  const espera = useRef<PeticionDeLlamada | null>(null);
  espera.current = enEspera;
  const estabaOcupada = useRef(false);
  estabaOcupada.current = !!ocupada;
  useEffect(() => {
    if (fase !== 'listo' || !campusConectado) return undefined;
    let vivo = true;
    const mirar = async () => {
      try {
        const l = await getLinea(campusConectado);
        if (!vivo) return;
        if (l) { setAviso(null); setOcupada({ nombre: l.nombre, desde: Date.now() - l.segundos * 1000 }); return; }
        if (estabaOcupada.current) setAviso(`Línea libre: ya puedes llamar${espera.current?.nombre ? ` a ${espera.current.nombre}` : ''}.`);
        setOcupada(null);
      } catch { /* sin respuesta: al marcar lo vuelve a decidir el servidor */ }
    };
    mirar();
    const t = setInterval(mirar, MIRAR_LINEA_MS);
    return () => { vivo = false; clearInterval(t); };
  }, [fase, campusConectado]);

  // En llamada (también si se ha contestado): la línea es de esta persona hasta que cuelgue.
  useEffect(() => {
    if (!campusConectado || (fase !== 'marcando' && fase !== 'hablando')) return undefined;
    if (fase === 'hablando') seguirLinea(campusConectado, true);
    const t = setInterval(() => seguirLinea(campusConectado, true), SIGO_HABLANDO_MS);
    return () => {
      clearInterval(t);
      if (!['marcando', 'hablando'].includes(faseRef.current)) seguirLinea(campusConectado, false);
    };
  }, [fase, campusConectado]);

  // Salir de la página a mitad de una llamada la corta: que el navegador lo pregunte.
  useEffect(() => {
    if (!enLlamada) return undefined;
    const alSalir = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', alSalir);
    return () => window.removeEventListener('beforeunload', alSalir);
  }, [enLlamada]);

  const llamarAlEscrito = () => {
    if (fase !== 'listo' || ocupada) return;
    if (enEspera) { hacerLlamada(enEspera); return; }
    if (!actual || !numero.trim()) return;
    hacerLlamada({ projectId: actual.projectId, numero });
  };
  const pulsarTecla = (t: string) => {
    if (fase === 'hablando') ordenar('tono', { tecla: t });
    else if (!enLlamada) { setEnEspera(null); setNumero((n) => n + t); }
  };
  // Cerrar el panel desconecta el teléfono; en llamada no se puede cerrar sin colgar.
  const cerrar = () => { setAbierto(false); setMarco(null); setFase('conectando'); setError(null); setAviso(null); setCon(null); setNumero(''); setOcupada(null); setEnEspera(null); setHistorial(false); setPlegado(false); pendiente.current = null; };

  if (!abierto) return null;
  // En llamada mandan los botones de la llamada, aunque se estuviera mirando el historial.
  const enHistorial = historial && !enLlamada && !!actual;
  const estado = {
    conectando: 'Conectando…', listo: ocupada ? 'Línea ocupada' : 'Listo para llamar', marcando: 'Llamando…', entrante: 'Te están llamando', hablando: `Hablando · ${reloj(segundos)}`,
  }[fase];
  const redondo = 'h-12 w-12 rounded-full inline-flex items-center justify-center transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-40';
  const punto = error && fase === 'conectando' ? 'bg-destructive' : ocupada && !enLlamada ? 'bg-warning'
    : fase === 'conectando' ? 'bg-muted-foreground/50' : 'bg-success';
  const deIcono = 'grid h-8 w-8 flex-none place-items-center rounded-[7px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40';

  // Rediseño (#1441): cabecera, avisos y botones de la llamada fijos; en medio, lo que se
  // desplaza. Así «Colgar» y la línea ocupada se ven siempre, también en un móvil bajo.
  // Plegado queda en una barra y no tapa lo de debajo; sigue montado: no corta la llamada.
  return (
    <section role="dialog" aria-label="Teléfono"
      className="fixed bottom-4 left-4 right-4 z-[68] flex max-h-[calc(100dvh-2rem)] flex-col overflow-hidden rounded-xl border border-border bg-card shadow-lg max-lg:bottom-[calc(4.5rem+env(safe-area-inset-bottom))] max-lg:max-h-[calc(100dvh-6rem)] sm:left-auto sm:w-[320px]">
      {marco && (
        <iframe key={marco.vuelta} ref={iframe} title="Teléfono de Zadarma" aria-hidden="true" tabIndex={-1}
          src={`${import.meta.env.BASE_URL}telefono-zadarma.html`} allow="microphone; autoplay"
          className="absolute h-px w-px opacity-0 pointer-events-none" />
      )}
      <header className="flex flex-none items-center gap-1 border-b border-border py-2.5 pl-4 pr-2">
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold leading-tight">Teléfono</h2>
          <p role="status" className="mt-0.5 flex items-center gap-1.5 text-xs tabular-nums text-muted-foreground">
            <span className={`h-1.5 w-1.5 flex-none rounded-full ${punto}`} aria-hidden="true" />
            <span className="truncate">{!actual && lista.length === 0 && !error ? 'Cargando…' : error && fase === 'conectando' ? 'Sin conectar' : estado}</span>
          </p>
        </div>
        {!enLlamada && <VerRecorrido id="telefono" compacto />}
        <button type="button" onClick={() => setPlegado((v) => !v)} aria-expanded={!plegado} className={deIcono}
          aria-label={plegado ? 'Desplegar el teléfono' : 'Plegar el teléfono'} title={plegado ? 'Desplegar' : 'Plegar'}>
          {plegado ? <CaretUp size={16} /> : <CaretDown size={16} />}
        </button>
        <button type="button" onClick={cerrar} disabled={enLlamada} aria-label="Cerrar el teléfono"
          title={enLlamada ? 'Cuelga antes de cerrar' : 'Cerrar'} className={deIcono}>
          <X size={16} />
        </button>
      </header>

      {error && (
        <div role="alert" className="flex flex-none gap-2 border-b border-border bg-destructive-soft px-4 py-2.5 text-xs text-destructive-soft-foreground">
          <WarningCircle size={16} className="flex-none" aria-hidden="true" />
          <div>{error}
            {fase === 'conectando' && actual && (
              <button type="button" onClick={() => conectar(actual.clave)} className="ml-1 font-semibold underline">Reintentar</button>
            )}
          </div>
        </div>
      )}
      {ocupada && !enLlamada && (
        <div role="alert" className="flex flex-none gap-2 border-b border-border bg-warning-soft px-4 py-2.5 text-xs text-warning-soft-foreground">
          <PhoneCall size={16} weight="fill" className="flex-none" aria-hidden="true" />
          <div><p className="font-semibold">Hay una llamada en proceso</p>
            <p>{ocupada.nombre} está llamando · <Reloj desde={ocupada.desde} />. Espera a que termine: te avisamos aquí.</p>
          </div>
        </div>
      )}

      {!plegado && (
        <div className="min-h-0 flex-1 overflow-y-auto">
          {actual && !enLlamada && (
            <div role="tablist" aria-label="Teléfono" className="flex gap-0.5 border-b border-border px-2">
              {[false, true].map((h) => (
                <button key={String(h)} type="button" role="tab" aria-selected={historial === h} onClick={() => setHistorial(h)}
                  className={`-mb-px border-b-2 px-2 py-2 text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${historial === h ? 'border-foreground text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>
                  {h ? 'Historial' : 'Llamar'}
                </button>
              ))}
            </div>
          )}

          {empresas.length > 1 && (
            <label className="flex items-center gap-2 border-b border-border/60 px-4 py-2 text-xs text-muted-foreground">
              <span className="flex-none">Llamar desde</span>
              <select value={actual?.clave || ''} disabled={enLlamada} onChange={(e) => { setElegida(e.target.value); setOcupada(null); setEnEspera(null); conectar(e.target.value); }}
                className="h-7 min-w-0 flex-1 rounded-md border border-border bg-card px-2 text-sm font-medium text-foreground disabled:opacity-60">
                {empresas.map((e) => <option key={e.clave} value={e.clave}>{e.nombre} · ext. {e.extension}</option>)}
              </select>
            </label>
          )}

          {enHistorial ? (
            <HistorialDeLlamadas cuenta={actual} bloqueado={fase !== 'listo' || !!ocupada} onLlamar={(p) => { setHistorial(false); setNumero(''); hacerLlamada(p); }} />
          ) : (
            <div className="px-4 pb-1 pt-4">
              {con && enLlamada && (
                <div className="flex flex-col items-center gap-2 pb-1">
                  <Iniciales nombre={con} neutro />
                  <p className="max-w-full truncate text-base font-semibold">{con}</p>
                </div>
              )}
              <input type="tel" value={numero} readOnly={enLlamada} onChange={(e) => { setEnEspera(null); setNumero(e.target.value); }}
                onKeyDown={(e) => { if (e.key === 'Enter') llamarAlEscrito(); }}
                aria-label="Número al que llamar" placeholder="+34 600 000 000"
                className={`w-full rounded-md bg-transparent text-center tabular-nums placeholder:text-muted-foreground/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 ${enLlamada && con ? 'h-7 text-sm text-muted-foreground' : 'h-11 text-[22px] font-medium tracking-[-0.01em]'}`} />
              <div className="mt-2 grid grid-cols-3 gap-1">
                {TECLAS.map((t) => (
                  <button key={t} type="button" onClick={() => pulsarTecla(t)} aria-label={`Tecla ${t}`}
                    className="h-11 rounded-[7px] text-lg font-medium tabular-nums transition-colors hover:bg-muted active:bg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    {t}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {aviso && !error && <p className="flex-none px-4 pt-2 text-center text-xs text-muted-foreground">{aviso}</p>}

      {!enHistorial && (!plegado || enLlamada) && (
        <div className={`flex flex-none items-center justify-center gap-4 px-4 ${plegado ? 'py-2.5' : 'pb-4 pt-2'}`}>
          {plegado && <p className="mr-auto min-w-0 truncate text-sm font-medium tabular-nums">{con || numero}</p>}
          {fase === 'entrante' && (
            <button type="button" onClick={() => ordenar('contestar')} aria-label="Contestar" title="Contestar"
              className={`${redondo} bg-success text-success-foreground animate-pulse`}><PhoneIncoming size={22} weight="fill" /></button>
          )}
          {fase === 'hablando' && (
            <button type="button" aria-pressed={mudo} aria-label={mudo ? 'Activar el micrófono' : 'Silenciar el micrófono'} title={mudo ? 'Activar el micrófono' : 'Silenciar'}
              onClick={() => { ordenar('silenciar', { si: !mudo }); setMudo(!mudo); }}
              className={`${redondo} border border-border ${mudo ? 'bg-warning-soft text-warning-soft-foreground' : 'bg-card hover:bg-muted'}`}>
              {mudo ? <MicrophoneSlash size={20} /> : <Microphone size={20} />}
            </button>
          )}
          {enLlamada ? (
            <button type="button" onClick={() => ordenar('colgar')} aria-label="Colgar" title="Colgar"
              className={`${redondo} bg-destructive text-destructive-foreground`}><PhoneSlash size={22} weight="fill" /></button>
          ) : (
            <button type="button" onClick={llamarAlEscrito} disabled={fase !== 'listo' || !!ocupada || (!enEspera && !numero.trim())} aria-label="Llamar" title="Llamar"
              className={`${redondo} bg-success text-success-foreground`}><PhoneCall size={22} weight="fill" /></button>
          )}
        </div>
      )}
    </section>
  );
}
