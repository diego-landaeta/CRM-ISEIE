import { useCallback, useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import { MagnifyingGlass, ArrowCounterClockwise, CheckCircle, WarningCircle, Clock, Power, Question } from '@phosphor-icons/react';
import PageHeader from '@/shared/components/ui/PageHeader';
import { Button } from '@/shared/components/ui/button';
import { Pantalla, Seccion } from '@/shared/components/ui/Seccion';
import usePermission from '@/shared/hooks/usePermission';
import { toast } from '@/shared/hooks/useToast';
import { tareasProgramadasApi, type TareaProgramada, type CambiosTarea, type Origen, type Modulo } from '../api/tareasProgramadas.api';
import ModulosSeccion from '../components/ModulosSeccion';

/**
 * Configuración › Módulos y tareas programadas (#1276). Arriba, los módulos
 * (segunda parte: los `*_EN_PRODUCCION` y los `*_ACTIVO`, ModulosSeccion.tsx).
 * Debajo, las tareas: cada una dice si está encendida, cada cuánto va, a qué hora salen
 * sus avisos, cuándo dio su última vuelta y cómo le fue. Lo que se cambia vale
 * sin reiniciar, y cada valor dice de dónde sale: «del CRM» (puesto aquí),
 * «del servidor» (su variable del .env) o «de serie».
 */

const ORIGEN: Record<Origen, string> = { pantalla: 'del CRM', servidor: 'del servidor', defecto: 'de serie' };

function Procedencia({ o, variable }: { o: Origen; variable?: string | null }) {
  return (
    <span title={o === 'servidor' && variable ? `Fijado en el servidor: ${variable} en el .env` : undefined}
      className={`inline-flex h-[22px] items-center whitespace-nowrap rounded-[6px] px-2 text-[12px] font-medium ${o === 'pantalla' ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground'}`}>
      {o === 'servidor' ? 'fijado en el servidor' : ORIGEN[o]}
    </span>
  );
}

function hace(iso: string | null | undefined): string {
  if (!iso) return 'nunca';
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 1) return 'ahora mismo';
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  if (h < 48) return `hace ${h} h`;
  return `hace ${Math.round(h / 24)} días`;
}

function ritmo(min: number): string {
  if (min < 1) return `${Math.round(min * 60)} s`;
  if (min < 60) return `${Math.round(min)} min`;
  if (min < 1440) return `${Math.round((min / 60) * 10) / 10} h`;
  return `${Math.round((min / 1440) * 10) / 10} días`;
}

function Fila({ t, puedeCambiar, onCambio }: { t: TareaProgramada; puedeCambiar: boolean; onCambio: (t: TareaProgramada) => void }) {
  const [minutos, setMinutos] = useState(String(Math.round(t.cada.minutos)));
  const [horas, setHoras] = useState<Record<string, string>>(Object.fromEntries(t.horas.map((h) => [h.variable, String(h.valor)])));
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    setMinutos(String(Math.round(t.cada.minutos)));
    setHoras(Object.fromEntries(t.horas.map((h) => [h.variable, String(h.valor)])));
  }, [t]);

  async function enviar(cambios: CambiosTarea, que: string) {
    setGuardando(true);
    try {
      const r = await tareasProgramadasApi.cambiar(t.nombre, cambios);
      if (!r.success) throw new Error((r as { error?: string }).error || 'No se pudo guardar');
      onCambio({ ...t, ...r.data.tarea });
      toast({ title: que });
    } catch (e) {
      toast({ title: 'No se pudo cambiar', description: (e as Error).message, variant: 'destructive' });
    } finally { setGuardando(false); }
  }

  const encendida = !t.apagada.valor;
  const ultima = t.ultima;
  const minutosNum = Number(minutos);
  const cambioRitmo = minutos !== '' && Number.isInteger(minutosNum) && minutosNum !== Math.round(t.cada.minutos);
  const horasCambiadas = Object.fromEntries(t.horas
    .filter((h) => horas[h.variable] !== '' && Number(horas[h.variable]) !== h.valor)
    .map((h) => [h.variable, Number(horas[h.variable])]));
  // Fuera de rango, se dice aquí y no se envía (QA de CRM-ISEIE#1000): antes no
  // pasaba nada hasta que el servidor lo rechazaba.
  const maxMin = t.cada.maxMinutos ?? 10080;
  const aviso = cambioRitmo && (minutosNum < 1 || minutosNum > maxMin)
    ? `Cada cuánto: entre 1 y ${maxMin} minutos.`
    : Object.values(horasCambiadas).some((v) => !Number.isInteger(v) || v < 0 || v > 23)
      ? 'La hora va de 0 a 23.'
      : null;
  const hayCambios = cambioRitmo || Object.keys(horasCambiadas).length > 0;
  function guardar() {
    if (!puedeCambiar || !hayCambios || aviso || guardando) return;
    enviar({
      ...(cambioRitmo ? { cada_minutos: minutosNum } : {}),
      ...(Object.keys(horasCambiadas).length ? { horas: horasCambiadas } : {}),
    }, 'Tarea guardada');
  }
  // Intro en «Cada» o en una hora guarda, como en cualquier formulario.
  const alPulsar = (e: KeyboardEvent<HTMLInputElement>) => { if (e.key === 'Enter') { e.preventDefault(); guardar(); } };

  return (
    <li className="border-b border-border/60 px-4 py-3 last:border-b-0 lg:px-6" data-tarea={t.nombre}>
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-[220px] flex-1">
          <p className="text-sm font-medium">{t.titulo}</p>
          {t.frase && <p className="text-[12.5px] text-muted-foreground">{t.frase}</p>}
          <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[12.5px] text-muted-foreground">
            {t.apagada.valor
              ? <span className="inline-flex items-center gap-1"><Power size={12} /> Apagada</span>
              : ultima
                ? ultima.ok
                  ? <span className="inline-flex items-center gap-1 text-success-soft-foreground"><CheckCircle size={12} weight="fill" /> Última vuelta {hace(ultima.cuando)}, bien</span>
                  : <span className="inline-flex items-start gap-1 text-destructive"><WarningCircle size={12} weight="fill" className="mt-0.5 flex-shrink-0" /> Última vuelta {hace(ultima.cuando)}, falló: {ultima.mensaje}</span>
                : <span className="inline-flex items-center gap-1"><Clock size={12} /> Aún no ha dado ninguna vuelta</span>}
            {t.corriendo && <span>· corriendo ahora</span>}
          </p>
          {t.modulo && !t.modulo.encendido && !t.apagada.valor && (
            <p className="flex items-start gap-1 text-[12px] text-warning-soft-foreground" data-testid={`modulo-apagado-${t.nombre}`}>
              <WarningCircle size={12} weight="fill" className="mt-0.5 flex-shrink-0" /> Su módulo ({t.modulo.clave}) está apagado: no da la vuelta hasta que lo enciendan arriba.
            </p>
          )}
          {t.cambiadoPor && <p className="text-[12px] text-tenue">Cambiada en el CRM por {t.cambiadoPor} {hace(t.cambiadoAt)}.</p>}
        </div>

        <div className="flex flex-col items-end gap-2 text-[12.5px]">
          <label className="inline-flex items-center gap-2">
            <Procedencia o={t.apagada.origen} variable={t.apagada.variable} />
            <span className="font-medium">{encendida ? 'Encendida' : 'Apagada'}</span>
            <input type="checkbox" role="switch" aria-label={`${t.titulo}: encendida`} checked={encendida}
              disabled={!puedeCambiar || guardando}
              onChange={(e) => enviar({ apagada: !e.target.checked }, e.target.checked ? 'Tarea encendida' : 'Tarea apagada')} />
            {t.apagada.origen === 'pantalla' && puedeCambiar && (
              <button type="button" onClick={() => enviar({ apagada: null }, 'Devuelta al servidor')} title="Que vuelva a mandar el servidor"
                className="rounded-[6px] p-1 text-muted-foreground hover:bg-muted hover:text-foreground"><ArrowCounterClockwise size={12} /></button>
            )}
          </label>

          <div className="flex flex-wrap items-center justify-end gap-x-2 gap-y-1">
            <Procedencia o={t.cada.origen} variable={t.cada.variable} />
            <label className="inline-flex items-center gap-1">
              Cada
              <input type="number" min={1} max={t.cada.maxMinutos ?? 10080} value={minutos} onChange={(e) => setMinutos(e.target.value)} onKeyDown={alPulsar}
                aria-invalid={!!aviso && cambioRitmo}
                disabled={!puedeCambiar || guardando} aria-label={`${t.titulo}: cada cuántos minutos`}
                className="h-7 w-20 rounded-[7px] border border-border bg-card px-2 text-[13px] tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40" />
              min
            </label>
            <span className="whitespace-nowrap text-tenue">({ritmo(t.cada.minutos)})</span>
            {t.cada.maxMinutos === 60 && (
              <span className="whitespace-nowrap text-tenue" title="Sale a una hora fija: con un ritmo más lento podría saltarse su hora">
                (como mucho 60, sale a su hora)
              </span>
            )}
            {t.cada.origen === 'pantalla' && puedeCambiar && (
              <button type="button" onClick={() => enviar({ cada_minutos: null }, 'Devuelta al servidor')} title="Que vuelva a mandar el servidor"
                className="rounded-[6px] p-1 text-muted-foreground hover:bg-muted hover:text-foreground"><ArrowCounterClockwise size={12} /></button>
            )}
          </div>

          {t.horas.map((h) => (
            <div key={h.variable} className="inline-flex items-center gap-2">
              <Procedencia o={h.origen} variable={h.variable} />
              <label className="inline-flex items-center gap-1">
                {h.etiqueta}
                <input type="number" min={0} max={23} value={horas[h.variable] ?? ''} disabled={!puedeCambiar || guardando}
                  onChange={(e) => setHoras((x) => ({ ...x, [h.variable]: e.target.value }))} onKeyDown={alPulsar}
                  aria-label={`${t.titulo}: ${h.etiqueta}`}
                  className="h-7 w-16 rounded-[7px] border border-border bg-card px-2 text-[13px] tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40" />
                h
              </label>
              {h.origen === 'pantalla' && puedeCambiar && (
                <button type="button" onClick={() => enviar({ horas: { [h.variable]: null } }, 'Devuelta al servidor')} title="Que vuelva a mandar el servidor"
                  className="rounded-[6px] p-1 text-muted-foreground hover:bg-muted hover:text-foreground"><ArrowCounterClockwise size={12} /></button>
              )}
            </div>
          ))}

          {puedeCambiar && hayCambios && aviso && (
            <p role="alert" className="text-destructive">{aviso}</p>
          )}
          {puedeCambiar && hayCambios && (
            <Button size="sm" disabled={guardando || !!aviso} onClick={guardar}>
              {guardando ? 'Guardando…' : 'Guardar'}
            </Button>
          )}
        </div>
      </div>
    </li>
  );
}

export default function TareasProgramadasPage() {
  const { can } = usePermission();
  const puedeVer = can('tareas_programadas.view');
  const puedeCambiar = can('tareas_programadas.edit');
  const [tareas, setTareas] = useState<TareaProgramada[] | null>(null);
  const [modulos, setModulos] = useState<Modulo[]>([]);
  const [grupos, setGrupos] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busca, setBusca] = useState('');
  const [verAyuda, setVerAyuda] = useState(false);

  const cargar = useCallback(async () => {
    try {
      const r = await tareasProgramadasApi.listar();
      if (!r.success) throw new Error('No se pudo leer');
      setTareas(r.data.tareas);
      setModulos(r.data.modulos || []);
      setGrupos(r.data.grupos || {});
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => { if (puedeVer) cargar(); }, [cargar, puedeVer]);

  const vistas = useMemo(() => {
    // Sin acentos ni mayúsculas: «dia» encuentra «Resumen del día» (QA de CRM-ISEIE#1000).
    const llano = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const q = llano(busca.trim());
    return (tareas || []).filter((t) => !q || llano(t.titulo).includes(q) || t.nombre.includes(q));
  }, [tareas, busca]);

  if (!puedeVer) {
    return <div className="p-8 text-sm text-muted-foreground">Esta pantalla es del super admin («Ver los módulos y las tareas programadas»).</div>;
  }

  const apagadas = (tareas || []).filter((t) => t.apagada.valor).length;
  const fallando = (tareas || []).filter((t) => t.ultima && !t.ultima.ok && !t.apagada.valor).length;

  // Rediseño CRM#1441: de borde a borde, sin tarjetas; los módulos y las tareas, cada uno en su sección.
  return (
    <Pantalla>
      <PageHeader
        title="Módulos y tareas programadas"
        subtitle={tareas
          ? `${modulos.filter((m) => m.encendido).length} de ${modulos.length} módulos encendidos · ${tareas.length} tareas · ${apagadas} apagadas · ${fallando} con la última vuelta fallida`
          : 'Qué está encendido y lo que el CRM hace solo, cada cierto tiempo'}
      />

      <div className="border-b border-border px-4 py-2.5 text-[13px] lg:px-6">
        <button type="button" onClick={() => setVerAyuda(!verAyuda)} aria-expanded={verAyuda}
          className="inline-flex items-center gap-1.5 text-primary hover:underline">
          <Question size={12} weight="bold" /> {verAyuda ? 'Ocultar' : 'Cómo funciona'}
        </button>
        {verAyuda && (
          <ol className="mt-2 max-w-4xl list-inside list-decimal space-y-1.5 text-muted-foreground">
            <li>Arriba, los <strong>módulos</strong>: partes enteras del CRM que se encienden o se apagan (lo que aún está en pruebas, como el cobro automático, y los interruptores como Monitask o las disputas de Stripe). Apagado, un módulo contesta «no encontrado» y sus tareas no corren. Cada cambio pide confirmación.</li>
            <li>Cada fila de abajo es una tarea que el CRM hace solo: leer correos, avisar de prospectos sin tocar, sincronizar Stripe… Dice cuándo dio su última vuelta y si fue bien.</li>
            <li>El interruptor la enciende o la apaga, y «Cada» cambia cada cuántos minutos da la vuelta. Las que mandan avisos a una hora, además, tienen su hora. Vale al momento, sin reiniciar.</li>
            <li>Cada valor dice de dónde sale: <strong>del CRM</strong> (puesto aquí), <strong>fijado en el servidor</strong> (su variable del .env; pasa el ratón para ver cuál) o <strong>de serie</strong>. Lo de aquí manda sobre el servidor; la flecha lo devuelve al servidor.</li>
            <li>Cada cambio queda en el Registro con quién y cuándo.</li>
            <li>Una tarea de un módulo apagado sigue en la lista, con un aviso, y no da la vuelta hasta que se enciende su módulo.</li>
          </ol>
        )}
      </div>

      {error && <p role="alert" className="border-b border-border bg-destructive-soft px-4 py-2 text-[13px] text-destructive-soft-foreground lg:px-6">No se han podido cargar las tareas: {error}</p>}
      {!tareas && !error && <p className="border-b border-border px-4 py-2.5 text-[13px] text-muted-foreground lg:px-6">Cargando…</p>}
      {tareas && tareas.length === 0 && (
        <p className="border-b border-border px-4 py-2.5 text-[13px] text-muted-foreground lg:px-6">Este servidor no tiene tareas programadas (en pruebas automáticas o recién arrancado).</p>
      )}

      {modulos.length > 0 && (
        <ModulosSeccion modulos={modulos} grupos={grupos} puedeCambiar={puedeCambiar}
          onCambio={(m) => { setModulos((xs) => xs.map((x) => (x.clave === m.clave ? m : x))); cargar(); }} />
      )}

      {tareas && tareas.length > 0 && (
        // El título y la búsqueda, junto a la lista que filtra (QA de CRM-ISEIE#1000):
        // arriba del todo parecía que buscaba también en los módulos.
        <Seccion
          titulo="Tareas programadas"
          sinRelleno
          accion={(
            <div className="relative w-40 sm:w-64">
              <MagnifyingGlass size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-tenue" aria-hidden="true" />
              <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar una tarea" aria-label="Buscar una tarea"
                className="h-8 w-full rounded-[7px] border border-border bg-card pl-8 pr-2.5 text-[13px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40" />
            </div>
          )}
        >
          {vistas.length === 0 && (
            <p className="px-4 pb-4 text-[13px] text-muted-foreground lg:px-6">Ninguna tarea con «{busca.trim()}».</p>
          )}
          {vistas.length > 0 && (
            <ul>
              {vistas.map((t) => (
                <Fila key={t.nombre} t={t} puedeCambiar={puedeCambiar}
                  onCambio={(nueva) => setTareas((xs) => (xs || []).map((x) => (x.nombre === nueva.nombre ? nueva : x)))} />
              ))}
            </ul>
          )}
        </Seccion>
      )}
    </Pantalla>
  );
}
