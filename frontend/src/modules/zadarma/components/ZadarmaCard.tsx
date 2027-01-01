import { useCallback, useEffect, useState } from 'react';
import {
  Eye, EyeSlash, FloppyDisk, PlugsConnected, Trash, Copy, Check, Question,
} from '@phosphor-icons/react';
import { apiPublicUrl } from '@/shared/lib/direccionesPublicas';
import VerComoFunciona from '@/shared/components/ui/VerComoFunciona';
import { toast } from '@/shared/hooks/useToast';
import ConfirmDialog from '@/shared/components/ui/ConfirmDialog';
import {
  getEmpresas, guardarCuenta, probarCuenta, quitarCuenta, getCentralita, getExtensiones, guardarExtensiones,
  type EmpresaZadarma, type ExtensionDePersona, type ExtensionReal,
} from '../api/zadarma.api';
import { buttonVariants } from '@/shared/components/ui/button';
import { Badge } from '@/shared/components/ui/badge';
import Iniciales from '@/shared/components/ui/Iniciales';
import Persona from '@/shared/components/ui/Persona';
import { claveCorta } from '@/shared/lib/claveCorta';

/**
 * Zadarma en Integraciones (CRM#137), con el mismo trato que Stripe: la clave y el
 * secreto se guardan cifrados en la base y nunca vuelven en claro; «Probar
 * conexión» pide el saldo, que es de solo lectura.
 *
 * Debajo, lo que hace falta para que funcione de verdad: la URL que hay que
 * pegar en el panel de Zadarma (avisos de fin de llamada) y la extensión de
 * cada persona. Va POR EMPRESA (Diego, 23/12): la cuenta es de la empresa y vale
 * en todos sus campus. Sin extensión, esa persona ve el botón pero no puede
 * llamar (y se le dice).
 *
 * Todo se configura aquí, sin tocar el servidor (norma de Diego, revisión del
 * 01/12): clave y secreto, zona horaria, la URL del aviso y las extensiones, con
 * su paso a paso a la vista mientras la empresa no está conectado.
 */

const urlDelAviso = () => apiPublicUrl('/zadarma/webhook');

const ROL: Record<string, string> = {
  gestor: 'Gestora', admin: 'Admin', project_manager: 'Project manager', soporte: 'Soporte', superadmin: 'Superadmin',
};

const fmt = (d: string | null) => (d
  ? new Date(d).toLocaleString('es-ES', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
  : 'Nunca');

function Estado({ data }: { data: EmpresaZadarma }) {
  if (!data.has_secret) return <Badge variant="secondary">Sin configurar</Badge>;
  if (data.last_test_status === 'success') return <Badge variant="exito">Conectado</Badge>;
  if (data.last_test_status === 'error') return <Badge variant="destructive">Error</Badge>;
  return <Badge>Guardado, sin probar</Badge>;
}

function CampoSecreto({ id, etiqueta, valor, setValor, actual, placeholder }: {
  id: string; etiqueta: string; valor: string; setValor: (v: string) => void; actual?: string | null; placeholder: string;
}) {
  const [ver, setVer] = useState(false);
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium">
        {etiqueta}
        {actual && (
          <span className="font-normal text-muted-foreground/80 ml-1">
            (actual: <code className="bg-muted px-1 rounded text-[11px] break-words">{claveCorta(actual)}</code> — vacío para no cambiar)
          </span>
        )}
      </label>
      <div className="relative">
        <input id={id} type={ver ? 'text' : 'password'} value={valor} autoComplete="off"
          onChange={(e) => setValor(e.target.value)} placeholder={actual ? 'Sin cambios' : placeholder}
          className="w-full h-9 pl-3 pr-10 rounded-[7px] border border-border bg-card text-sm font-mono" />
        <button type="button" onClick={() => setVer((v) => !v)} aria-label={ver ? 'Ocultar' : 'Mostrar'}
          className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground rounded
                     focus:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {ver ? <EyeSlash size={14} /> : <Eye size={14} />}
        </button>
      </div>
    </div>
  );
}

function Extensiones({ issuerId }: { issuerId: number }) {
  const [personas, setPersonas] = useState<ExtensionDePersona[] | null>(null);
  const [editadas, setEditadas] = useState<Record<number, string>>({});
  const [fallo, setFallo] = useState(false);
  const [guardando, setGuardando] = useState(false);
  // Las que hay de verdad en Zadarma. Si no contesta, el número se escribe a mano.
  const [reales, setReales] = useState<ExtensionReal[]>([]);
  useEffect(() => { getCentralita(issuerId).then(setReales).catch(() => setReales([])); }, [issuerId]);

  const cargar = useCallback(async () => {
    setFallo(false);
    try {
      const lista = await getExtensiones(issuerId);
      setPersonas(lista);
      setEditadas(Object.fromEntries(lista.map((p) => [p.user_id, p.extension || ''])));
    } catch { setFallo(true); }
  }, [issuerId]);
  useEffect(() => { cargar(); }, [cargar]);

  const cambiadas = (personas || []).filter((p) => p.incompleta || (editadas[p.user_id] ?? '') !== (p.extension || ''));

  // Una extensión puede ser de varias personas (Diego, 23/12).
  const deQuien = (ext: string) => {
    const suyas = (personas || []).filter((p) => (editadas[p.user_id] || '') === ext);
    return suyas.length > 1 ? `compartida por ${suyas.length}` : suyas[0]?.nombre || 'sin asignar';
  };
  const ponerATodas = (ext: string) => setEditadas((x) => Object.fromEntries((personas || []).map((p) => [p.user_id, x[p.user_id] || ext])));
  const textoDe = (r: ExtensionReal) => `${r.extension}${r.nombre && !/^Extension \d+$/i.test(r.nombre) ? ` · ${r.nombre}` : ''}`;

  async function guardar() {
    setGuardando(true);
    try {
      const lista = await guardarExtensiones(issuerId, cambiadas.map((p) => ({
        user_id: p.user_id, extension: (editadas[p.user_id] || '').trim() || null,
      })));
      setPersonas(lista);
      setEditadas(Object.fromEntries(lista.map((p) => [p.user_id, p.extension || ''])));
      toast({ title: 'Extensiones guardadas' });
    } catch (e: unknown) {
      const err = e as { data?: { error?: string }; message?: string };
      toast({ title: 'No se guardaron las extensiones', description: err?.data?.error || err?.message, variant: 'destructive' });
    } finally { setGuardando(false); }
  }

  return (
    <div className="space-y-3 border-t border-border/60 pt-4" data-recorrido="zadarma-extensiones">
      <div>
        <h5 className="text-sm font-semibold">Extensión de cada persona</h5>
        <p className="text-sm text-muted-foreground">
          La de la centralita (100, 101…). Vale en todos los campus de la empresa y se puede compartir: la llamada cuenta para quien pulsó el botón.
        </p>
      </div>
      {reales.length > 0 && !!personas?.length && (
        <label className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          Poner a quien no tiene:
          <select value="" onChange={(e) => e.target.value && ponerATodas(e.target.value)} aria-label="Poner la misma extensión a quien no tiene"
            className="h-8 px-2 rounded-md border border-border bg-card text-sm text-foreground">
            <option value="">Elige una extensión</option>
            {reales.map((r) => <option key={r.extension} value={r.extension}>{textoDe(r)}</option>)}
          </select>
        </label>
      )}
      {reales.length > 0 && personas && (
        <ul data-testid="zadarma-centralita" className="flex flex-wrap gap-1.5 text-xs" aria-label="Extensiones que hay en Zadarma">
          {reales.map((r) => (
            <li key={r.extension} className="inline-flex items-center gap-1.5 rounded-full border border-border px-2 py-0.5">
              <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${r.conectada ? 'bg-success' : 'bg-muted-foreground/40'}`} />
              <strong className="font-semibold">{textoDe(r)}</strong>
              <span className="text-muted-foreground">{deQuien(r.extension)} · {r.conectada ? 'conectada' : r.conectada === false ? 'sin conectar' : 'estado desconocido'}</span>
            </li>
          ))}
        </ul>
      )}
      {fallo ? (
        <p className="text-xs text-destructive">
          No se pudieron cargar. <button type="button" onClick={cargar} className="underline">Reintentar</button>
        </p>
      ) : !personas ? (
        <div className="h-16 bg-muted/50 rounded-md animate-pulse" />
      ) : !personas.length ? (
        <p className="text-xs text-muted-foreground">Nadie tiene asignado un campus de esta empresa todavía (Usuarios › la ficha de cada persona).</p>
      ) : (
        <div className="border-y border-border">
          <table className="w-full text-sm">
            <thead className="text-xs text-muted-foreground">
              <tr>
                <th className="py-2 pr-3 text-left font-medium">Persona</th>
                <th className="w-28 py-2 text-left font-medium sm:w-48">Extensión</th>
              </tr>
            </thead>
            <tbody>
              {personas.map((p) => (
                <tr key={p.user_id} className="border-t border-border/60">
                  <td className="py-2 pr-3">
                    <Persona anchoClassName="max-w-52 2xl:max-w-80" nombre={p.nombre} debajo={<>{ROL[p.role] || p.role}{p.incompleta ? ' · falta en algún campus: guarda para completarla' : ''}</>} />
                  </td>
                  <td className="py-2">
                    {reales.length > 0 ? (
                      <select value={editadas[p.user_id] ?? ''} aria-label={`Extensión de ${p.nombre}`}
                        onChange={(e) => setEditadas((x) => ({ ...x, [p.user_id]: e.target.value }))}
                        className="h-8 w-full max-w-44 rounded-[7px] border border-border bg-card px-2 text-sm">
                        <option value="">Sin extensión</option>
                        {editadas[p.user_id] && !reales.some((r) => r.extension === editadas[p.user_id]) && (
                          <option value={editadas[p.user_id]}>{editadas[p.user_id]} (no está en Zadarma)</option>
                        )}
                        {reales.map((r) => <option key={r.extension} value={r.extension}>{textoDe(r)}</option>)}
                      </select>
                    ) : (
                    <input inputMode="numeric" value={editadas[p.user_id] ?? ''} aria-label={`Extensión de ${p.nombre}`}
                      onChange={(e) => setEditadas((x) => ({ ...x, [p.user_id]: e.target.value.replace(/\D/g, '').slice(0, 8) }))}
                      placeholder="—"
                      className="h-8 w-24 rounded-[7px] border border-border bg-card px-2 text-sm tabular-nums" />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {personas && personas.length > 0 && (
        <button type="button" onClick={guardar} disabled={guardando || !cambiadas.length}
          className="inline-flex h-8 items-center gap-1.5 rounded-[7px] border border-border bg-card px-3 text-sm font-medium hover:bg-muted disabled:opacity-50">
          <FloppyDisk size={14} aria-hidden="true" />
          {guardando ? 'Guardando…' : cambiadas.length ? `Guardar extensiones (${cambiadas.length})` : 'Guardar extensiones'}
        </button>
      )}
    </div>
  );
}

/** La cuenta de Zadarma de UNA empresa. */
function TarjetaDeEmpresa({ inicial }: { inicial: EmpresaZadarma }) {
  const [data, setData] = useState(inicial);
  const issuerId = inicial.issuer_id;
  const [clave, setClave] = useState('');
  const [secreto, setSecreto] = useState('');
  const [zona, setZona] = useState(inicial.zona_horaria);
  const [avisarA, setAvisarA] = useState(inicial.aviso_saldo_correo || '');
  const [minimo, setMinimo] = useState(String(inicial.aviso_saldo_minimo ?? 5));
  const [guardando, setGuardando] = useState(false);
  const [probando, setProbando] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const [quitarAbierto, setQuitarAbierto] = useState(false);
  // Al guardar la cuenta se reparten las extensiones: la tabla se vuelve a pedir.
  const [vuelta, setVuelta] = useState(0);
  // El paso a paso: abierto mientras no esté conectado; luego, a mano.
  const [verPasos, setVerPasos] = useState<boolean | null>(null);
  const pasos = verPasos ?? data.last_test_status !== 'success';

  async function guardar() {
    setGuardando(true);
    try {
      const nueva = await guardarCuenta(issuerId, {
        zona_horaria: zona.trim() || 'Europe/Madrid',
        ...(clave.trim() ? { api_key: clave.trim() } : {}),
        ...(secreto.trim() ? { api_secret: secreto.trim() } : {}),
        ...(avisarA.trim() !== (data.aviso_saldo_correo || '') ? { aviso_saldo_correo: avisarA.trim() } : {}),
        ...(minimo.trim() && Number(minimo) !== (data.aviso_saldo_minimo ?? 5) ? { aviso_saldo_minimo: Number(minimo) } : {}),
      });
      setData(nueva);
      setClave(''); setSecreto(''); setVuelta((v) => v + 1);
      toast({ title: `Zadarma guardado: ${nueva.empresa}`, description: 'Vale para todos sus campus. Pulsa «Probar conexión».' });
    } catch (e: unknown) {
      const err = e as { data?: { error?: string }; message?: string };
      toast({ title: 'Error', description: err?.data?.error || err?.message, variant: 'destructive' });
    } finally { setGuardando(false); }
  }

  async function probar() {
    setProbando(true);
    try {
      const r = await probarCuenta(issuerId);
      setData((d) => ({ ...d, last_test_status: r.ok ? 'success' : 'error', last_test_message: r.message, last_test_at: new Date().toISOString() }));
      toast({ title: r.ok ? 'Conexión OK' : 'La prueba falló', description: r.message, variant: r.ok ? undefined : 'destructive' });
    } catch (e: unknown) {
      const err = e as { data?: { error?: string } };
      toast({ title: 'La prueba falló', description: err?.data?.error || 'Error de red', variant: 'destructive' });
    } finally { setProbando(false); }
  }

  async function borrar() {
    setQuitarAbierto(false);
    try {
      setData(await quitarCuenta(issuerId));
      setClave(''); setSecreto('');
      toast({ title: `Zadarma quitado: ${data.empresa}` });
    } catch (e: unknown) {
      const err = e as { message?: string };
      toast({ title: 'Error', description: err?.message, variant: 'destructive' });
    }
  }

  async function copiar() {
    try { await navigator.clipboard.writeText(urlDelAviso()); setCopiado(true); setTimeout(() => setCopiado(false), 2000); } catch { /* se puede seleccionar a mano */ }
  }

  return (
    <section className="py-5 first:pt-0 last:pb-0" data-testid={`zadarma-empresa-${issuerId}`} aria-label={`Zadarma de ${data.empresa}`}>
      {/* La empresa, lo primero que se lee: cada una tiene su cuenta (Diego, 23/12). */}
      <div className="mb-4 flex items-start gap-3">
        <Iniciales nombre={data.empresa} />
        <div className="min-w-0 flex-1">
          <h4 className="text-base font-semibold">{data.empresa}</h4>
          <p className="text-sm text-muted-foreground">{data.campus.map((c) => c.nombre).join(' · ')}</p>
        </div>
        <Estado data={data} />
      </div>

      <div className="space-y-4">
        {data.faltan.length > 0 && (
          <p data-testid="zadarma-faltan" className="rounded-md bg-warning-soft px-3 py-2 text-sm text-warning-soft-foreground">
            Aún no la tienen: {data.faltan.join(', ')}. Pulsa «Guardar» para ponerla en todos, sin volver a pegar las claves.
          </p>
        )}
        <div>
          <button type="button" onClick={() => setVerPasos(!pasos)} aria-expanded={pasos}
            className="inline-flex items-center gap-1.5 text-sm text-primary hover:underline">
            <Question size={12} aria-hidden="true" /> {pasos ? 'Ocultar los pasos' : 'Cómo conectarlo, paso a paso'}
          </button>
          {pasos && (
            <ol data-testid="zadarma-pasos" className="list-decimal list-inside space-y-1.5 mt-2 text-sm text-muted-foreground">
              <li>En el panel de <a href="https://my.zadarma.com" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">Zadarma</a>,
                entra en <strong className="text-foreground">Ajustes › Integraciones y API</strong> y copia la <strong className="text-foreground">Key</strong> y
                el <strong className="text-foreground">Secret</strong> de la API.</li>
              <li>Pégalos aquí abajo, revisa la <strong className="text-foreground">zona horaria</strong> de la cuenta (la que tenga puesta en Zadarma) y pulsa
                <strong className="text-foreground"> «Guardar»</strong>.</li>
              <li>Pulsa <strong className="text-foreground">«Probar conexión»</strong>: el CRM lee el saldo, que no cambia nada en Zadarma.</li>
              <li>Copia la <strong className="text-foreground">dirección de los avisos</strong> que sale al guardar y pégala en Zadarma, en
                <strong className="text-foreground"> Integraciones y API › Notificaciones</strong>, con el fin de llamada entrante (NOTIFY_END) y saliente (NOTIFY_OUT_END).</li>
              <li>Pon la <strong className="text-foreground">extensión</strong> de cada persona que vaya a llamar (la de su usuario en la centralita de Zadarma) y pulsa
                <strong className="text-foreground"> «Guardar extensiones»</strong>.</li>
              <li>Listo: sale «Zadarma» en la ficha del prospecto y «Llamar con Zadarma» en el chat, y las llamadas, en
                <strong className="text-foreground"> Reportes › Llamadas por Zadarma</strong>.</li>
            </ol>
          )}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" data-recorrido="zadarma-claves">
          <CampoSecreto id={`zadarma-clave-${issuerId}`} etiqueta="Clave (Key)" valor={clave} setValor={setClave}
            actual={data.has_secret ? data.secret_preview : null} placeholder="La «Key» de la API" />
          <CampoSecreto id={`zadarma-secreto-${issuerId}`} etiqueta="Secreto (Secret)" valor={secreto} setValor={setSecreto}
            actual={data.zadarma_secret_preview} placeholder="El «Secret» de la API" />
        </div>
        <div className="max-w-xs">
          <label htmlFor={`zadarma-zona-${issuerId}`} className="mb-1 block text-sm font-medium">Zona horaria de la cuenta</label>
          <input id={`zadarma-zona-${issuerId}`} value={zona} onChange={(e) => setZona(e.target.value)} placeholder="Europe/Madrid"
            className="w-full h-9 px-3 rounded-[7px] border border-border bg-card text-sm" />
          <p className="text-xs text-muted-foreground mt-1">Zadarma manda la hora de cada llamada en la de la cuenta.</p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor={`zadarma-saldo-correo-${issuerId}`} className="text-[11px] font-semibold text-muted-foreground mb-1 block">Avisar del saldo bajo a</label>
            <input id={`zadarma-saldo-correo-${issuerId}`} type="email" value={avisarA} onChange={(e) => setAvisarA(e.target.value)} placeholder="correo@empresa.com"
              className="w-full h-10 px-3 rounded-md border border-border bg-card text-sm" />
            <p className="text-[11px] text-muted-foreground mt-1">Un correo al día, como mucho. Vacío: no se avisa.</p>
          </div>
          <div>
            <label htmlFor={`zadarma-saldo-minimo-${issuerId}`} className="text-[11px] font-semibold text-muted-foreground mb-1 block">Cuando quede esto o menos (€)</label>
            <input id={`zadarma-saldo-minimo-${issuerId}`} type="number" min={0} step="0.5" value={minimo} onChange={(e) => setMinimo(e.target.value)}
              className="w-full h-10 px-3 rounded-md border border-border bg-card text-sm" />
          </div>
        </div>

        {data.last_test_at && (
          <div className={`rounded-md px-3 py-2 text-sm ${data.last_test_status === 'success'
            ? 'bg-success-soft text-success-soft-foreground' : 'bg-destructive-soft text-destructive-soft-foreground'}`}>
            <strong>Última prueba:</strong> {fmt(data.last_test_at)} · {data.last_test_message || '(sin mensaje)'}
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={guardar} disabled={guardando}
            className={buttonVariants()}>
            <FloppyDisk size={14} aria-hidden="true" /> {guardando ? 'Guardando…' : 'Guardar'}
          </button>
          <button type="button" onClick={probar} disabled={probando || !data.has_secret}
            title={!data.has_secret ? 'Guarda primero la clave y el secreto' : 'Probar la conexión con Zadarma'}
            className="inline-flex h-8 items-center gap-1.5 rounded-[7px] border border-border bg-card px-3 text-sm font-medium hover:bg-muted disabled:opacity-50">
            <PlugsConnected size={14} aria-hidden="true" /> {probando ? 'Probando…' : 'Probar conexión'}
          </button>
          {data.has_secret && (
            <button type="button" onClick={() => setQuitarAbierto(true)}
              className="inline-flex h-8 items-center gap-1.5 rounded-[7px] px-3 text-sm font-medium text-destructive hover:bg-destructive-soft sm:ml-auto">
              <Trash size={14} aria-hidden="true" /> Quitar
            </button>
          )}
        </div>

        {data.has_secret && (
          <>
            <div className="space-y-1.5 border-t border-border/60 pt-4" data-recorrido="zadarma-avisos">
              <h5 className="text-sm font-semibold">Avisos de llamada</h5>
              <p className="text-sm text-muted-foreground">
                Pega esta dirección en Zadarma, en Ajustes › Integraciones y API › Notificaciones, y marca el fin de llamada entrante (NOTIFY_END) y saliente (NOTIFY_OUT_END).
              </p>
              <div className="flex items-center gap-2 min-w-0">
                <code className="flex-1 min-w-0 truncate text-xs bg-muted rounded-[7px] px-2.5 py-2 select-all">{urlDelAviso()}</code>
                <button type="button" onClick={copiar} aria-label="Copiar la dirección"
                  className="shrink-0 h-8 w-8 inline-flex items-center justify-center rounded-md border border-border hover:bg-muted
                             focus:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  {copiado ? <Check size={14} weight="bold" /> : <Copy size={14} />}
                </button>
              </div>
            </div>
            <Extensiones key={vuelta} issuerId={issuerId} />
          </>
        )}
      </div>
      <ConfirmDialog
        open={quitarAbierto}
        title={`Quitar Zadarma de ${data.empresa}`}
        message="En todos sus campus dejará de verse el botón de llamar y no entrarán más llamadas. Las ya apuntadas se quedan."
        tone="destructive"
        confirmLabel="Quitar"
        onConfirm={borrar}
        onCancel={() => setQuitarAbierto(false)}
      />
    </section>
  );
}

/**
 * Un bloque por empresa. Con una empresa elegida arriba, la suya; con un campus, la de
 * ese campus; con «Todos», todas las de quien mira.
 */
export default function ZadarmaCard({ issuerId, projectId }: { issuerId?: number | null; projectId?: number | null }) {
  const [empresas, setEmpresas] = useState<EmpresaZadarma[] | null>(null);
  const [fallo, setFallo] = useState(false);
  const cargar = useCallback(async () => {
    setFallo(false);
    try { setEmpresas(await getEmpresas()); } catch { setFallo(true); }
  }, []);
  useEffect(() => { cargar(); }, [cargar]);

  if (fallo) {
    return (
      <p className="text-sm text-destructive">
        No se pudo cargar Zadarma. <button type="button" onClick={cargar} className="underline">Reintentar</button>
      </p>
    );
  }
  if (!empresas) return <div className="h-24 animate-pulse rounded-md bg-muted/50" />;
  const lista = empresas.filter((e) => (projectId ? e.campus.some((c) => c.id === projectId) : !issuerId || e.issuer_id === issuerId));
  return (
    <div>
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-base font-semibold">Zadarma</h3>
          <p className="text-sm text-muted-foreground">Llamar desde el CRM. Una cuenta por empresa.</p>
        </div>
        <VerComoFunciona id="zadarma" compacto />
      </div>
      <div className="divide-y divide-border">
        {lista.map((e) => <TarjetaDeEmpresa key={e.issuer_id} inicial={e} />)}
      </div>
    </div>
  );
}
