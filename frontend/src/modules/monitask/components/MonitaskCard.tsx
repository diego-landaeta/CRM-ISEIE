import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from '@/shared/hooks/useToast';
import usePermission from '@/shared/hooks/usePermission';
import { useFuncionEncendida } from '@/shared/lib/funcionesDelServidor';
import {
  Timer, Eye, EyeSlash, FloppyDisk, PlugsConnected, Trash, ArrowsClockwise, Question, CheckCircle, WarningCircle, Copy,
  Plus, PencilSimple, Buildings,
} from '@phosphor-icons/react';
import { monitaskApi, errorDe, type EstadoMonitask, type ConexionMonitask } from '../api/monitask.api';

/*
  MONITASK EN INTEGRACIONES (#236).

  Es de todo el CRM, no de un campus. Desde CRM-ISEIE#1064 (gemela de CRM#1453)
  hay una cuenta de Monitask POR SOCIEDAD: cada una con su aplicación, su
  «Conectar» y sus tokens. La 1 es la de serie: la que ya había. Solo sale si el servidor tiene
  MONITASK_ACTIVO encendido (si no, /monitask/estado contesta 404) y a quien
  puede configurarla.

  Pasos: pegar el Client ID y el Client Secret de la aplicación de Monitask
  (el secreto se cifra), guardar y pulsar «Conectar con Monitask». Monitask
  pregunta si se da permiso y vuelve aquí con ?monitask=conectado.
*/

const MOTIVOS: Record<string, string> = {
  sin_estado: 'Monitask no devolvió la comprobación de la petición.',
  estado_no_valido: 'La vuelta no corresponde a un «Conectar» de este CRM (o ya se usó). Pulsa otra vez «Conectar con Monitask».',
  caducado: 'Pasaron más de 10 minutos desde que pulsaste «Conectar». Vuelve a pulsarlo.',
  denegado: 'En Monitask no se dio el permiso.',
  sin_codigo: 'Monitask no mandó el código de acceso.',
  token: 'Monitask no dio el acceso: revisa el Client Secret y que la «Redirect Uri» de la aplicación sea exactamente la de abajo.',
  error: 'Algo falló al completar la conexión.',
};

function fmt(d: string | null): string {
  if (!d) return 'Nunca';
  return new Date(d).toLocaleString('es-ES', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

type Sociedad = { id: number; razon_social: string };
type Ocupado = null | 'guardar' | 'conectar' | 'sync' | 'quitar' | 'nombre';

const BOTON = 'inline-flex items-center gap-1.5 h-9 px-3 rounded-md border border-border bg-card text-sm font-semibold hover:bg-muted disabled:opacity-50';
const ENTRADA = 'w-full h-10 px-3 rounded-md border border-border bg-card text-sm';

/** El nombre de una conexión en pantalla: el suyo, el de su sociedad o «Cuenta principal». */
function tituloDe(c: ConexionMonitask): string {
  return c.nombre || c.issuer_nombre || (c.id === 1 ? 'Cuenta principal' : `Cuenta ${c.id}`);
}

/** El nombre y la sociedad de una conexión: para crearla o para cambiarlos. */
function FormNombre({ inicial, sociedades, usadas, ocupado, textoBoton, onGuardar, onCancelar }: {
  inicial?: { nombre: string; issuer_id: number | null };
  sociedades: Sociedad[];
  usadas: number[];
  ocupado: boolean;
  textoBoton: string;
  onGuardar: (b: { nombre: string; issuer_id: number | null }) => void;
  onCancelar: () => void;
}) {
  const [nombre, setNombre] = useState(inicial?.nombre || '');
  const [issuer, setIssuer] = useState<string>(inicial?.issuer_id ? String(inicial.issuer_id) : '');
  return (
    <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-2 items-end" data-testid="monitask-form-nombre">
      <div>
        <label className="text-[11px] font-semibold text-muted-foreground mb-1 block">Sociedad</label>
        <select value={issuer} className={ENTRADA}
          onChange={(e) => {
            setIssuer(e.target.value);
            const s = sociedades.find((x) => String(x.id) === e.target.value);
            if (s && !nombre.trim()) setNombre(s.razon_social);
          }}>
          <option value="">Sin sociedad</option>
          {sociedades.map((s) => (
            <option key={s.id} value={s.id} disabled={usadas.includes(s.id) && String(s.id) !== issuer}>
              {s.razon_social}{usadas.includes(s.id) && String(s.id) !== issuer ? ' (ya tiene la suya)' : ''}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label className="text-[11px] font-semibold text-muted-foreground mb-1 block">Nombre en pantalla *</label>
        <input value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={120} className={ENTRADA}
          placeholder="Por ejemplo, el de la sociedad" />
      </div>
      <div className="flex gap-2">
        <button disabled={ocupado || !nombre.trim()} onClick={() => onGuardar({ nombre: nombre.trim(), issuer_id: issuer ? Number(issuer) : null })}
          className="inline-flex items-center gap-1.5 h-10 px-3 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 disabled:opacity-50">
          {textoBoton}
        </button>
        <button onClick={onCancelar} className="h-10 px-3 rounded-md border border-border text-sm hover:bg-muted">Cancelar</button>
      </div>
    </div>
  );
}

/** Una cuenta de Monitask: su aplicación, su estado y sus botones. */
function BloqueConexion({ c, sincronizando, sociedades, usadas, onEstado, recargar }: {
  c: ConexionMonitask;
  sincronizando: boolean;
  sociedades: Sociedad[];
  usadas: number[];
  onEstado: (e: EstadoMonitask | null) => void;
  recargar: () => Promise<unknown>;
}) {
  const [clientId, setClientId] = useState(c.client_id || '');
  const [secreto, setSecreto] = useState('');
  const [margen, setMargen] = useState(String(c.margen_pct ?? 10));
  const [verSecreto, setVerSecreto] = useState(false);
  const [editando, setEditando] = useState(false);
  const [ocupado, setOcupado] = useState<Ocupado>(null);
  const titulo = tituloDe(c);

  useEffect(() => { setClientId(c.client_id || ''); setMargen(String(c.margen_pct ?? 10)); }, [c.client_id, c.margen_pct]);

  async function guardar() {
    setOcupado('guardar');
    try {
      const body: { client_id: string; client_secret?: string; margen_pct?: number; conexion_id: number } = { client_id: clientId.trim(), conexion_id: c.id };
      if (secreto.trim()) body.client_secret = secreto.trim();
      const m = Number(margen.replace(',', '.'));
      if (c.id === 1 && Number.isFinite(m)) body.margen_pct = m;
      const r = await monitaskApi.guardar(body);
      onEstado(r.data || null);
      setSecreto('');
      toast({ title: `Monitask guardado: ${titulo}`, description: 'El secreto queda cifrado en la base.' });
    } catch (e) {
      toast({ title: 'No se pudo guardar', description: errorDe(e), variant: 'destructive' });
    } finally { setOcupado(null); }
  }

  async function conectar() {
    setOcupado('conectar');
    try {
      const r = await monitaskApi.autorizar(c.id);
      if (r.data?.url) window.location.assign(r.data.url);
    } catch (e) {
      toast({ title: 'No se pudo empezar la conexión', description: errorDe(e), variant: 'destructive' });
      setOcupado(null);
    }
  }

  async function sincronizar() {
    setOcupado('sync');
    try {
      const r = await monitaskApi.sincronizar({ conexion_id: c.id });
      toast({ title: `Sincronizando ${titulo}`, description: `Del ${r.data?.desde} al ${r.data?.hasta}. Tarda unos segundos por persona.` });
      await recargar();
    } catch (e) {
      toast({ title: 'No se pudo sincronizar', description: errorDe(e), variant: 'destructive' });
    } finally { setOcupado(null); }
  }

  async function quitar(todo: boolean) {
    const pregunta = todo
      ? `¿Borrar la cuenta «${titulo}» de Monitask (aplicación y conexión)? Las horas ya traídas se quedan.`
      : `¿Desconectar «${titulo}»? Habrá que volver a pulsar «Conectar» para seguir trayendo sus horas.`;
    if (!confirm(pregunta)) return;
    setOcupado('quitar');
    try {
      const r = await monitaskApi.desconectar(todo, c.id);
      onEstado(r.data || null);
      if (todo) { setClientId(''); setSecreto(''); }
      toast({ title: todo ? 'Cuenta de Monitask eliminada' : 'Monitask desconectado' });
    } catch (e) {
      toast({ title: 'Error', description: errorDe(e), variant: 'destructive' });
    } finally { setOcupado(null); }
  }

  async function renombrar(b: { nombre: string; issuer_id: number | null }) {
    setOcupado('nombre');
    try {
      const r = await monitaskApi.renombrarConexion(c.id, b);
      onEstado(r.data || null);
      setEditando(false);
    } catch (e) {
      toast({ title: 'No se pudo cambiar', description: errorDe(e), variant: 'destructive' });
    } finally { setOcupado(null); }
  }

  const s = c.ultima_sync;
  return (
    <section className="rounded-lg border border-border p-4 space-y-3" data-testid={`monitask-conexion-${c.id}`}>
      <div className="flex flex-wrap items-center gap-2">
        <Buildings size={16} weight="duotone" className="text-muted-foreground" />
        <h4 className="font-semibold text-sm">{titulo}</h4>
        {c.issuer_nombre && c.nombre && c.nombre !== c.issuer_nombre && (
          <span className="text-xs text-muted-foreground">Sociedad: {c.issuer_nombre}</span>
        )}
        {!editando && (
          <button onClick={() => setEditando(true)} className="inline-flex items-center gap-1 text-xs text-primary hover:underline">
            <PencilSimple size={12} /> Cambiar nombre o sociedad
          </button>
        )}
        <span className={`ml-auto inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold ${c.conectada ? 'bg-success-soft text-success-soft-foreground' : 'bg-muted text-muted-foreground'}`}>
          {c.conectada ? <CheckCircle size={12} weight="bold" /> : <WarningCircle size={12} weight="bold" />}
          {c.conectada ? 'Conectado' : 'Sin conectar'}
        </span>
      </div>
      {editando && (
        <FormNombre inicial={{ nombre: c.nombre || c.issuer_nombre || '', issuer_id: c.issuer_id }} sociedades={sociedades}
          usadas={usadas} ocupado={ocupado === 'nombre'} textoBoton="Guardar" onGuardar={renombrar} onCancelar={() => setEditando(false)} />
      )}

      <div className={`grid grid-cols-1 gap-3 ${c.id === 1 ? 'sm:grid-cols-3' : ''}`}>
        <div className={c.id === 1 ? 'sm:col-span-2' : ''}>
          <label className="text-[11px] font-semibold text-muted-foreground mb-1 block">Client ID *</label>
          <input value={clientId} onChange={(e) => setClientId(e.target.value)} aria-label={`Client ID de ${titulo}`}
            className={`${ENTRADA} font-mono`} />
        </div>
        {c.id === 1 && (
          <div>
            <label className="text-[11px] font-semibold text-muted-foreground mb-1 block">Margen del cotejo (%)</label>
            <input value={margen} onChange={(e) => setMargen(e.target.value)} inputMode="decimal" className={ENTRADA}
              title="Vale para el cotejo de todas las cuentas" />
          </div>
        )}
      </div>
      <div>
        <label className="text-[11px] font-semibold text-muted-foreground mb-1 block">
          Client Secret {c.tiene_secreto && (
            <span className="font-normal ml-1">(guardado, termina en <code className="bg-muted px-1 rounded text-[10px]">{c.secreto_cola}</code> — deja vacío para no cambiarlo)</span>
          )}
        </label>
        <div className="relative">
          <input type={verSecreto ? 'text' : 'password'} value={secreto} onChange={(e) => setSecreto(e.target.value)}
            aria-label={`Client Secret de ${titulo}`} autoComplete="off"
            placeholder={c.tiene_secreto ? 'Sin cambios' : 'El secreto de la aplicación (se ve una sola vez en Monitask)'}
            className="w-full h-10 pl-3 pr-10 rounded-md border border-border bg-card text-sm font-mono" />
          <button type="button" onClick={() => setVerSecreto((v) => !v)} aria-label={verSecreto ? 'Ocultar el secreto' : 'Ver el secreto'}
            className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground">
            {verSecreto ? <EyeSlash size={14} /> : <Eye size={14} />}
          </button>
        </div>
      </div>

      {c.cuenta_repetida_con && (
        <p data-testid="monitask-cuenta-repetida" className="rounded-md border border-warning/30 bg-warning-soft p-2 text-xs text-warning-soft-foreground">
          Es la misma cuenta de Monitask que «{c.cuenta_repetida_con}». Pulsa «Volver a conectar» y entra con la de {titulo}.
        </p>
      )}
      <div className="text-xs text-muted-foreground space-y-1">
        {c.conectada && c.cuenta && <p>Cuenta de Monitask: <strong className="text-foreground">{c.cuenta}</strong></p>}
        {c.conectada && (
          <p>Conectado {c.conectada_at ? `el ${fmt(c.conectada_at)}` : ''}{c.conectada_por ? ` por ${c.conectada_por}` : ''}.
            {c.renueva_sola ? ' El acceso se renueva solo.' : ' Sin renovación: habrá que volver a conectar cuando caduque.'}</p>
        )}
        <p>Última sincronización: {sincronizando ? 'en marcha…' : fmt(c.ultima_sync_at)}
          {s && !sincronizando && s.personas !== undefined && ` · ${s.personas} personas, ${s.dias} días${s.avisos ? `, ${s.avisos} avisos` : ''}`}
          {s?.sin_actividad && ' · Monitask no dio el % de actividad'}</p>
        {c.ultimo_error && (
          <p className="text-destructive">Último error ({fmt(c.ultimo_error_at)}): {c.ultimo_error}</p>
        )}
        {s?.fallo && !c.ultimo_error && <p className="text-destructive">La última sincronización falló: {s.fallo}</p>}
        {!sincronizando && (s?.errores?.length ?? 0) > 0 && (
          // Lo que no fue bien en la última vuelta (una persona, la actividad, o datos de
          // Monitask que el CRM no sabe leer). Sin esto, solo se veía «0 personas».
          <div className="rounded-md border border-warning/30 bg-warning-soft p-2 text-warning-soft-foreground" data-testid="monitask-avisos">
            <p className="font-semibold">Avisos de la última sincronización ({s?.errores?.length})</p>
            <ul className="list-disc list-inside">
              {(s?.errores || []).slice(0, 6).map((e, i) => (
                <li key={`${e.que}-${i}`} className="break-words">{e.que === 'formato' ? '' : `${e.que}: `}{e.error}</li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-2 pt-2 border-t border-border">
        <button onClick={guardar} disabled={!!ocupado || !clientId.trim() || (!c.tiene_secreto && !secreto.trim())}
          className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 disabled:opacity-50">
          <FloppyDisk size={14} weight="bold" /> {ocupado === 'guardar' ? 'Guardando…' : 'Guardar'}
        </button>
        <button onClick={conectar} disabled={!!ocupado || !c.client_id || !c.tiene_secreto || !c.redirect_uri}
          title={!c.tiene_secreto ? 'Guarda primero el Client ID y el secreto' : 'Ir a Monitask a dar permiso'} className={BOTON}>
          <PlugsConnected size={14} weight="bold" /> {c.conectada ? 'Volver a conectar' : 'Conectar con Monitask'}
        </button>
        <button onClick={sincronizar} disabled={!!ocupado || !c.conectada || sincronizando} className={BOTON}>
          <ArrowsClockwise size={14} weight="bold" /> {sincronizando ? 'Sincronizando…' : 'Sincronizar'}
        </button>
        {c.conectada && (
          <button onClick={() => quitar(false)} disabled={!!ocupado} className={`${BOTON} ml-auto`}>Desconectar</button>
        )}
        {(c.client_id || c.tiene_secreto || c.id !== 1) && (
          <button onClick={() => quitar(true)} disabled={!!ocupado}
            className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-md border border-destructive/30 bg-card text-sm font-semibold text-destructive hover:bg-destructive-soft ${c.conectada ? '' : 'ml-auto'}`}>
            <Trash size={14} weight="bold" /> Eliminar
          </button>
        )}
      </div>
    </section>
  );
}

export default function MonitaskCard() {
  const { can } = usePermission();
  // Con MONITASK_ACTIVO apagado en el servidor no se pregunta nada (contestaría 404).
  const encendido = useFuncionEncendida('monitask');
  // Solo la ve quien la configura: a los demás no se les pide el estado (contestaría 403).
  const puedeConfigurar = can('monitask.configurar');
  const [estado, setEstado] = useState<EstadoMonitask | null>(null);
  const [sociedades, setSociedades] = useState<Sociedad[]>([]);
  const [ayuda, setAyuda] = useState(false);
  const [nueva, setNueva] = useState(false);
  const [creando, setCreando] = useState(false);

  const cargar = useCallback(async () => {
    if (!encendido || !puedeConfigurar) { setEstado(null); return null; }
    try {
      const r = await monitaskApi.estado();
      const e = r.data || null;
      setEstado(e);
      return e;
    } catch {
      setEstado(null);   // apagado o sin permiso: la tarjeta no sale
      return null;
    }
  }, [encendido, puedeConfigurar]);

  useEffect(() => { cargar(); }, [cargar]);

  // Las sociedades, para elegir de cuál es cada cuenta. Sin permiso, la lista queda vacía.
  useEffect(() => {
    if (!estado?.activo) return;
    monitaskApi.sociedades()
      .then((r) => setSociedades((r.data || []).map((x) => ({ id: Number(x.id), razon_social: x.razon_social }))))
      .catch(() => setSociedades([]));
  }, [estado?.activo]);

  // La vuelta del OAuth: ?monitask=conectado|error&motivo=…
  useEffect(() => {
    const qs = new URLSearchParams(window.location.search);
    const r = qs.get('monitask');
    if (!r) return;
    if (r === 'conectado') toast({ title: 'Monitask conectado', description: 'Se está trayendo el último mes de horas y actividad.' });
    else toast({ title: 'No se pudo conectar Monitask', description: MOTIVOS[qs.get('motivo') || 'error'] || MOTIVOS.error, variant: 'destructive' });
    qs.delete('monitask'); qs.delete('motivo');
    const limpia = `${window.location.pathname}${qs.toString() ? `?${qs}` : ''}`;
    window.history.replaceState(null, '', limpia);
  }, []);

  // Mientras sincroniza, se mira cada pocos segundos cómo va.
  useEffect(() => {
    if (!estado?.sincronizando) return undefined;
    const t = setInterval(() => { cargar(); }, 4000);
    return () => clearInterval(t);
  }, [estado?.sincronizando, cargar]);

  if (!estado?.activo || !puedeConfigurar) return null;

  async function crear(b: { nombre: string; issuer_id: number | null }) {
    setCreando(true);
    try {
      const r = await monitaskApi.crearConexion(b);
      setEstado(r.data || null);
      setNueva(false);
      toast({ title: `Cuenta «${b.nombre}» creada`, description: 'Pega su Client ID y su Client Secret y pulsa «Conectar con Monitask».' });
    } catch (e) {
      toast({ title: 'No se pudo crear', description: errorDe(e), variant: 'destructive' });
    } finally { setCreando(false); }
  }

  async function copiar(texto: string) {
    try { await navigator.clipboard.writeText(texto); toast({ title: 'Copiado' }); } catch { /* sin portapapeles */ }
  }

  // Sin ninguna guardada, la 1 vacía, como antes.
  const lista: ConexionMonitask[] = estado.conexiones?.length ? estado.conexiones : [{ ...estado, id: 1 }];
  const usadas = lista.map((c) => c.issuer_id).filter((x): x is number => !!x);
  const conectadas = lista.filter((c) => c.conectada).length;

  return (
    <div className="bg-card border border-border rounded-lg overflow-hidden">
      <div className="px-5 py-4 border-b border-border flex items-start gap-3">
        <div className="w-10 h-10 rounded-lg bg-info-soft text-info-soft-foreground flex items-center justify-center flex-shrink-0">
          <Timer size={22} weight="duotone" />
        </div>
        <div className="flex-1">
          <h3 className="font-semibold text-base flex items-center gap-2">Monitask</h3>
          <p className="text-xs text-muted-foreground">
            Una cuenta por sociedad. Cada noche trae las horas, el % de actividad, los proyectos y las tareas
            de cada persona (nunca las capturas) y las coteja con las facturas de colaboradores.
            Se ven en <Link to="/equipo/actividad" className="text-primary hover:underline">Equipo › Actividad</Link>.
          </p>
        </div>
        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold ${conectadas ? 'bg-success-soft text-success-soft-foreground' : 'bg-muted text-muted-foreground'}`}>
          {conectadas ? <CheckCircle size={12} weight="bold" /> : <WarningCircle size={12} weight="bold" />}
          {conectadas ? `${conectadas} de ${lista.length} conectada${lista.length === 1 ? '' : 's'}` : 'Sin conectar'}
        </span>
      </div>

      <div className="p-5 space-y-4">
        <button onClick={() => setAyuda((v) => !v)} className="inline-flex items-center gap-1.5 text-xs text-primary hover:underline">
          <Question size={12} weight="bold" /> {ayuda ? 'Ocultar los pasos' : 'Cómo se conecta'}
        </button>
        {ayuda && (
          <ol className="rounded-md border border-border bg-muted/30 p-3 text-xs space-y-1 list-decimal list-inside text-muted-foreground">
            <li>Cada sociedad tiene su cuenta de Monitask. Si falta la suya, pulsa <strong>Conectar otra sociedad</strong> (abajo) y elígela.</li>
            <li>En <strong>app.monitask.com/developer</strong>, entrando con la cuenta de ESA sociedad, en la aplicación de este CRM pon como <strong>Redirect Uri</strong> exactamente la dirección de abajo (es la misma para todas).</li>
            <li>Que tenga marcados, como mínimo, los scopes <strong>ExternalApi</strong> y <strong>offline_access</strong>.</li>
            <li>Pega en su bloque su <strong>Client ID</strong> y su <strong>Client Secret</strong> y pulsa <strong>Guardar</strong>.</li>
            <li>Pulsa <strong>Conectar con Monitask</strong> con el usuario <strong>administrador</strong> de esa cuenta y acepta.</li>
            <li>Al volver se trae el último mes. Después, en <strong>Equipo › Actividad › Personas</strong>, revisa quién es quién.</li>
          </ol>
        )}

        <div>
          <p className="text-[11px] font-semibold text-muted-foreground mb-1">Redirect Uri (para la aplicación de Monitask de cada sociedad)</p>
          {estado.redirect_uri ? (
            <div className="flex items-center gap-2">
              <code className="flex-1 px-2 py-1.5 rounded bg-muted text-xs break-all">{estado.redirect_uri}</code>
              <button onClick={() => copiar(estado.redirect_uri || '')} title="Copiar" aria-label="Copiar la Redirect Uri"
                className="p-1.5 rounded border border-border hover:bg-muted"><Copy size={14} /></button>
            </div>
          ) : (
            <p className="text-xs text-destructive">Falta CRM_BASE_URL en el servidor: sin ella no se sabe a dónde vuelve Monitask.</p>
          )}
        </div>

        {lista.map((c) => (
          <BloqueConexion key={c.id} c={c} sincronizando={estado.sincronizando} sociedades={sociedades}
            usadas={usadas} onEstado={setEstado} recargar={cargar} />
        ))}

        {nueva ? (
          <div className="rounded-lg border border-dashed border-border p-4 space-y-2">
            <p className="text-sm font-semibold">Otra sociedad con su cuenta de Monitask</p>
            <FormNombre sociedades={sociedades} usadas={usadas} ocupado={creando} textoBoton="Crear"
              onGuardar={crear} onCancelar={() => setNueva(false)} />
          </div>
        ) : (
          <button onClick={() => setNueva(true)} className={BOTON} data-testid="monitask-otra-sociedad">
            <Plus size={14} weight="bold" /> Conectar otra sociedad
          </button>
        )}
      </div>
    </div>
  );
}
