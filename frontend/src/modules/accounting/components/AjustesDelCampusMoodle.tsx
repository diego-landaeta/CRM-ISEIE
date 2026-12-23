import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowCounterClockwise, ArrowsClockwise, FloppyDisk } from '@phosphor-icons/react';
import { Button } from '@/shared/components/ui/button';
import Casilla from '@/shared/components/ui/Casilla';
import { toast } from '@/shared/hooks/useToast';
import usePermission from '@/shared/hooks/usePermission';
import {
  ajustesMoodleApi, type AjusteMoodle, type AjustesMoodleDelCampus, type EstadoMatricula, type PlazosPorTipo, type ValorAjuste,
} from '../api/ajustesMoodle.api';

/**
 * Integraciones › Moodle › «Ajustes del campus» (CRM-ISEIE#840, gemela de CRM#1207).
 *
 * Lo que antes se ponía en el `.env` del servidor, igual para todos los campus: la matrícula
 * automática (sí o no, la hora y el correo a quien ya tenía cuenta), los plazos y avisos de
 * consultas, de cursos pendientes y de las subidas, y los días de «sin acceso» del avance.
 * Aquí, campus a campus. Lo de esta pantalla manda; si un campo no tiene nada, vale lo del
 * servidor y, si tampoco, el de siempre. Cada campo dice de dónde sale lo que se usa hoy.
 *
 * Cambiarlo pide «Cambiar los ajustes de Moodle del campus» (`integrations.moodle_ajustes`):
 * sin él, todo sale en gris (y el servidor lo rechaza igual). Nada de secretos aquí.
 */

const SIN_PERMISO = 'Hace falta «Cambiar los ajustes de Moodle del campus»';
const TIPOS_CURSO: { clave: keyof PlazosPorTipo; nombre: string }[] = [
  { clave: 'curso', nombre: 'Curso' }, { clave: 'diplomado', nombre: 'Diplomado' }, { clave: 'master', nombre: 'Máster' },
];
const campo = 'h-8 rounded-[7px] border border-border bg-card px-2 text-[13px] tabular-nums disabled:opacity-60 disabled:cursor-not-allowed';

/** Sin respuesta del servidor, el navegador dice «Failed to fetch»: se dice en español. */
const SIN_CONEXION = /failed to fetch|networkerror|load failed|fetch failed/i;
const mensajeDe = (e: unknown) => {
  const delServidor = (e as { data?: { error?: string } })?.data?.error;
  if (delServidor) return delServidor;
  const m = (e as Error)?.message;
  if (!m || SIN_CONEXION.test(m)) return 'No hay conexión con el servidor. Comprueba la red y vuelve a intentarlo.';
  return m;
};

const fecha = (iso: string | null) => (iso
  ? new Date(iso).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
  : '');

/** Un valor para leerlo: «sí», «no», «48 h», «curso 30 · diplomado 45 · máster 60 días». */
export function textoDelValor(a: Pick<AjusteMoodle, 'tipo' | 'unidad'>, v: ValorAjuste): string {
  if (v === null || v === undefined) return a.tipo === 'horas' ? 'calculado' : '—';
  if (typeof v === 'boolean') return v ? 'sí' : 'no';
  if (typeof v === 'object') return `curso ${v.curso} · diplomado ${v.diplomado} · máster ${v.master} días`;
  if (a.unidad === 'h' && a.tipo === 'entero') return `${String(v).padStart(2, '0')}:00`;
  return `${v}${a.unidad ? ` ${a.unidad}` : ''}`;
}

/** Lo que se escribe en cada campo (texto, como lo deja el navegador). */
type Borrador = boolean | string | Record<keyof PlazosPorTipo, string>;

function borradorDe(a: AjusteMoodle): Borrador {
  if (a.tipo === 'si_no') return a.valor === true;
  if (a.tipo === 'plazos_tipo') {
    const v = (a.valor || a.de_serie) as PlazosPorTipo;
    return { curso: String(v?.curso ?? ''), diplomado: String(v?.diplomado ?? ''), master: String(v?.master ?? '') };
  }
  return a.valor === null || a.valor === undefined ? '' : String(a.valor);
}

/** Lo mismo que valida el servidor: un entero entre min y max. null si vale. */
function errorDeEntero(texto: string, a: AjusteMoodle, nombre = a.titulo): string | null {
  if (!/^\d+$/.test(texto.trim())) return `«${nombre}» es un número entero.`;
  const n = Number(texto);
  if (a.min !== null && n < a.min) return `«${nombre}» va de ${a.min} a ${a.max}${a.unidad ? ` ${a.unidad}` : ''}.`;
  if (a.max !== null && n > a.max) return `«${nombre}» va de ${a.min} a ${a.max}${a.unidad ? ` ${a.unidad}` : ''}.`;
  return null;
}

/** Valida un campo y, si vale, da lo que se manda. Un campo de horas vacío es «calculado» (null). */
export function leerCampo(a: AjusteMoodle, b: Borrador): { error: string | null; valor: ValorAjuste } {
  if (a.tipo === 'si_no') return { error: null, valor: b === true };
  if (a.tipo === 'plazos_tipo') {
    const p = b as Record<keyof PlazosPorTipo, string>;
    for (const t of TIPOS_CURSO) {
      const e = errorDeEntero(p[t.clave] ?? '', a, `${a.titulo} · ${t.nombre}`);
      if (e) return { error: e, valor: null };
    }
    return { error: null, valor: { curso: Number(p.curso), diplomado: Number(p.diplomado), master: Number(p.master) } };
  }
  const texto = String(b ?? '').trim();
  // Sin tocar, lo de hoy vale tal cual (el `.env` admite horas con decimales: «36.5»).
  if (typeof a.valor === 'number' && texto === String(a.valor)) return { error: null, valor: a.valor };
  if (texto === '' && a.de_serie === null) return { error: null, valor: null };
  const e = errorDeEntero(texto, a);
  return e ? { error: e, valor: null } : { error: null, valor: Number(texto) };
}

const igual = (x: ValorAjuste, y: ValorAjuste) => JSON.stringify(x ?? null) === JSON.stringify(y ?? null);

/** De dónde sale lo que se usa hoy, dicho para quien no entra al servidor. */
function Origen({ a }: { a: AjusteMoodle }) {
  if (a.origen === 'pantalla') {
    return (
      <>
        Puesto aquí{a.cambiado_por ? ` por ${a.cambiado_por}` : ''}{a.cambiado_at ? ` el ${fecha(a.cambiado_at)}` : ''}.
        {' '}Sin esto, valdría {a.servidor !== null ? <>lo del servidor ({textoDelValor(a, a.servidor)})</> : <>el de siempre ({textoDelValor(a, a.de_serie)})</>}.
      </>
    );
  }
  if (a.origen === 'servidor') return <>Sale del servidor (.env): {textoDelValor(a, a.servidor)}. Si lo cambias aquí, manda lo de aquí.</>;
  return <>El de siempre: {textoDelValor(a, a.de_serie)}.</>;
}

const ESTADOS: Record<string, string> = { hecha: 'hecha en Moodle', lista: 'lista para hacer a mano', fallo: 'con fallo', cancelada: 'cancelada' };

function EstadoDeLaMatricula({ m }: { m: EstadoMatricula | null }) {
  if (!m) return <p className="text-xs text-muted-foreground">El estado de la matrícula automática no está disponible (falta su migración).</p>;
  return (
    <div className="rounded-[7px] border border-border bg-muted/40 px-3 py-2 text-xs space-y-0.5" data-testid="moodle-ajustes-matricula-estado">
      <p>
        <span className="font-semibold">Última matrícula automática: </span>
        {m.ultima
          ? <>{ESTADOS[m.ultima.estado] || m.ultima.estado}{m.ultima.cuando ? ` el ${fecha(m.ultima.cuando)}` : ''}{m.ultima.motivo ? ` · ${m.ultima.motivo}` : ''}</>
          : 'ninguna todavía en este campus.'}
      </p>
      <p className="text-muted-foreground">
        Esperan su momento: {m.programadas}.{m.con_fallo ? ` Con fallo, para revisar: ${m.con_fallo}.` : ''}
      </p>
    </div>
  );
}

/**
 * Con `key`, cambiar de campus monta los ajustes de cero: la respuesta tardía del campus anterior
 * no puede pisar la del nuevo, ni «Guardar» llevarle los valores de otro.
 */
export default function AjustesDelCampusMoodle({ projectId }: { projectId: number }) {
  return <AjustesDeUnCampus key={projectId} projectId={projectId} />;
}

function AjustesDeUnCampus({ projectId }: { projectId: number }) {
  const { can } = usePermission();
  const puedeEditar = can('integrations.moodle_ajustes');
  const [datos, setDatos] = useState<AjustesMoodleDelCampus | null>(null);
  const [borrador, setBorrador] = useState<Record<string, Borrador>>({});
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  const aplicar = useCallback((d: AjustesMoodleDelCampus | null | undefined) => {
    if (!d || !Array.isArray(d.ajustes)) { setDatos(null); return; }
    setDatos(d);
    setBorrador(Object.fromEntries(d.ajustes.map((a) => [a.clave, borradorDe(a)])));
  }, []);

  const cargar = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      const r = await ajustesMoodleApi.ver(projectId);
      aplicar(r.data);
    } catch (e) {
      setError(mensajeDe(e));
    } finally { setCargando(false); }
  }, [projectId, aplicar]);
  useEffect(() => { cargar(); }, [cargar]);

  // Lo que ha cambiado respecto a lo que se usa hoy, y los errores de cada campo.
  const { cambios, errores } = useMemo(() => {
    const c: Record<string, ValorAjuste> = {};
    const e: Record<string, string> = {};
    for (const a of datos?.ajustes ?? []) {
      if (!(a.clave in borrador)) continue;
      const r = leerCampo(a, borrador[a.clave]);
      if (r.error) { e[a.clave] = r.error; continue; }
      if (!igual(r.valor, a.valor)) c[a.clave] = r.valor;
    }
    return { cambios: c, errores: e };
  }, [datos, borrador]);
  const hayCambios = Object.keys(cambios).length > 0;
  const hayErrores = Object.keys(errores).length > 0;

  async function guardar(lo: Record<string, ValorAjuste>, mensaje: { title: string; description: string }) {
    setGuardando(true);
    try {
      const r = await ajustesMoodleApi.guardar(projectId, lo);
      aplicar(r.data);
      // Lo escrito en otros campos y aún sin guardar se queda como estaba.
      const sinGuardar = Object.entries(borrador)
        .filter(([clave]) => !(clave in lo) && (clave in cambios || clave in errores));
      if (sinGuardar.length) setBorrador((b) => ({ ...b, ...Object.fromEntries(sinGuardar) }));
      toast(mensaje);
    } catch (e) {
      toast({ title: 'No se han podido guardar los ajustes', description: mensajeDe(e), variant: 'destructive' });
    } finally { setGuardando(false); }
  }

  const bloqueado = !puedeEditar || guardando;
  const poner = (clave: string, v: Borrador) => setBorrador((b) => ({ ...b, [clave]: v }));

  // Una función y no un componente: un componente definido aquí dentro se volvería a montar en
  // cada tecla y el campo perdería el foco.
  function campoDe(a: AjusteMoodle) {
    const id = `moodle-ajuste-${a.clave}-${projectId}`;
    const err = errores[a.clave];
    const b = borrador[a.clave];
    const pie = (
      <p className="text-[11px] text-muted-foreground" data-testid={`origen-${a.clave}`}>
        <Origen a={a} />
        {a.origen === 'pantalla' && (
          <button type="button" disabled={bloqueado} onClick={() => guardar({ [a.clave]: null }, { title: 'Vuelve el valor de serie', description: `«${a.titulo}»: vale lo del servidor o el de siempre.` })}
            title={puedeEditar ? 'Borra lo puesto aquí' : SIN_PERMISO}
            className="ml-1 inline-flex items-center gap-1 font-semibold text-foreground underline-offset-2 hover:underline disabled:opacity-50">
            <ArrowCounterClockwise size={11} weight="bold" aria-hidden="true" /> Volver al de serie
          </button>
        )}
      </p>
    );

    if (a.tipo === 'si_no') {
      return (
        <div className="space-y-1">
          <Casilla id={id} marcada={b === true} deshabilitada={bloqueado} onCambiar={(v) => poner(a.clave, v)}
            etiqueta={<span className="text-[13px] font-medium">{a.titulo}</span>} descripcion={a.frase} />
          <div className="pl-6">{pie}</div>
        </div>
      );
    }
    if (a.tipo === 'plazos_tipo') {
      const p = (b || {}) as Record<keyof PlazosPorTipo, string>;
      return (
        <fieldset className="space-y-1" disabled={bloqueado}>
          <legend className="text-[13px] font-medium">{a.titulo}</legend>
          <p className="text-xs text-muted-foreground">{a.frase}</p>
          <div className="flex flex-wrap gap-3">
            {TIPOS_CURSO.map((t) => (
              <label key={t.clave} className="flex items-center gap-1.5 text-xs" htmlFor={`${id}-${t.clave}`}>
                {t.nombre}
                <input id={`${id}-${t.clave}`} type="number" inputMode="numeric" min={a.min ?? undefined} max={a.max ?? undefined}
                  value={p[t.clave] ?? ''} onChange={(e) => poner(a.clave, { ...p, [t.clave]: e.target.value })}
                  aria-invalid={err ? true : undefined} aria-describedby={err ? `${id}-error` : undefined}
                  className={`${campo} w-20`} />
                <span className="text-muted-foreground">días</span>
              </label>
            ))}
          </div>
          {err && <p id={`${id}-error`} className="text-xs text-destructive" role="alert">{err}</p>}
          {pie}
        </fieldset>
      );
    }
    const vacioCalcula = a.de_serie === null;
    return (
      <div className="space-y-1">
        <label htmlFor={id} className="block text-[13px] font-medium">{a.titulo}</label>
        <p className="text-xs text-muted-foreground">{a.frase}</p>
        <div className="flex items-center gap-1.5">
          <input id={id} type="number" inputMode="numeric" min={a.min ?? undefined} max={a.max ?? undefined}
            value={typeof b === 'string' ? b : ''} disabled={bloqueado}
            placeholder={vacioCalcula ? 'calculado' : undefined}
            onChange={(e) => poner(a.clave, e.target.value)}
            aria-invalid={err ? true : undefined} aria-describedby={err ? `${id}-error` : undefined}
            className={`${campo} w-24`} />
          {a.unidad && <span className="text-xs text-muted-foreground">{a.unidad === 'h' && a.tipo === 'entero' ? 'h (0-23)' : a.unidad}</span>}
        </div>
        {err && <p id={`${id}-error`} className="text-xs text-destructive" role="alert">{err}</p>}
        {pie}
      </div>
    );
  }

  // El aviso a administración nunca va antes que el recordatorio: si se pone antes, se dice.
  const recordatorio = Number(borrador.CONSULTAS_RECORDATORIO_HORAS);
  const administracion = Number(borrador.CONSULTAS_AVISO_ADMIN_HORAS);
  const avisoAntes = recordatorio > 0 && administracion > 0 && administracion < recordatorio;

  return (
    <section className="rounded-md border border-border p-3 space-y-3" data-testid="moodle-ajustes-campus"
      aria-labelledby={`moodle-ajustes-titulo-${projectId}`}>
      <div className="space-y-1">
        <h4 id={`moodle-ajustes-titulo-${projectId}`} className="text-sm font-semibold">Ajustes del campus</h4>
        <ol className="list-decimal pl-4 text-xs text-muted-foreground space-y-0.5">
          <li>Lo que pongas aquí vale <strong>solo en este campus</strong> y manda sobre lo del servidor.</li>
          <li>Cada campo dice de dónde sale lo que se usa hoy: de aquí, del servidor o el de siempre.</li>
          <li>Pulsa «Guardar ajustes». Vale en la siguiente vuelta de cada tarea, sin reiniciar nada, y queda en el Registro.</li>
        </ol>
      </div>

      {cargando && !datos && <p className="text-xs text-muted-foreground">Cargando los ajustes…</p>}
      {error && !datos && (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-xs text-destructive" role="alert">No se han podido leer los ajustes: {error}</p>
          <Button type="button" variant="outline" onClick={cargar} disabled={cargando}
            className="h-8 gap-1.5 rounded-[7px] px-3 text-[13px]">
            <ArrowsClockwise size={12} weight="bold" aria-hidden="true" /> Reintentar
          </Button>
        </div>
      )}

      {datos && (
        <div className="space-y-4">
          {datos.grupos.map((g) => {
            const del = datos.ajustes.filter((a) => a.grupo === g.clave);
            if (!del.length) return null;
            return (
              <div key={g.clave} className="space-y-2.5" data-testid={`moodle-ajustes-grupo-${g.clave}`}>
                <h5 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{g.titulo}</h5>
                {g.clave === 'matricula' && <EstadoDeLaMatricula m={datos.matricula} />}
                {del.map((a) => <div key={a.clave}>{campoDe(a)}</div>)}
                {g.clave === 'consultas' && avisoAntes && (
                  <p className="text-xs text-warning-soft-foreground" aria-live="polite">
                    El aviso a administración no sale antes que el recordatorio: saldrá a la vez, a las {recordatorio} h.
                  </p>
                )}
              </div>
            );
          })}

          {hayCambios && !hayErrores && (
            <p className="text-xs font-medium text-warning-soft-foreground" data-testid="moodle-ajustes-sin-guardar" aria-live="polite">
              Hay cambios sin guardar: pulsa «Guardar ajustes». El «Guardar» del campus no los guarda.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={() => guardar(cambios, { title: 'Ajustes del campus guardados', description: 'Valen ya en este campus, sin reiniciar.' })}
              disabled={bloqueado || !hayCambios || hayErrores}
              title={puedeEditar ? (hayErrores ? 'Corrige los campos en rojo' : (hayCambios ? undefined : 'No hay cambios que guardar')) : SIN_PERMISO}
              className="h-8 gap-1.5 rounded-[7px] px-3 text-[13px]">
              <FloppyDisk size={12} weight="bold" aria-hidden="true" /> {guardando ? 'Guardando…' : 'Guardar ajustes'}
            </Button>
          </div>
          {!puedeEditar && <p className="text-xs text-muted-foreground">Solo lo cambia quien tiene «Cambiar los ajustes de Moodle del campus».</p>}
        </div>
      )}
    </section>
  );
}
