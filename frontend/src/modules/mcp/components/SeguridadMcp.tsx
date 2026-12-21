import { useCallback, useEffect, useMemo, useState } from 'react';
import { ShieldCheck, CaretDown, CaretRight, ArrowCounterClockwise } from '@phosphor-icons/react';
import { toast } from '@/shared/hooks/useToast';
import { mcpApi, type McpAjuste, type McpGrupoAjustes, type McpSeguridad } from '../api/mcp.api';

/**
 * Conexión → MCP → Seguridad (#891, gemela de CRM#1277).
 *
 * Lo que antes solo se ponía en el `.env` del servidor (MCP_CODIGO_*,
 * MCP_TOKEN_*, MCP_ALERTA*, MCP_AVISO_EMAIL, MCP_MAX_FILAS, MCP_MOODLE_*).
 * La pantalla manda; si aquí no hay nada, vale lo del servidor, y si tampoco,
 * el valor de siempre. Cada ajuste dice de dónde sale y se puede «devolver al
 * servidor». Solo con `mcp.seguridad` (de serie, el super admin).
 */

type Valor = number | boolean | string;

const ORIGEN: Record<McpAjuste['origen'], string> = {
  pantalla: 'del CRM',
  servidor: 'del servidor',
  defecto: 'de serie',
};

const cuando = (iso?: string | null) => (iso ? new Date(iso).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');

function aTexto(v: Valor | null | undefined): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'boolean') return v ? 'Sí' : 'No';
  return String(v);
}

function Campo({ ajuste, valor, onCambio, onQuitar }: {
  ajuste: McpAjuste; valor: Valor; onCambio: (v: Valor) => void; onQuitar: () => void;
}) {
  const id = `mcp-ajuste-${ajuste.clave}`;
  const pie = ajuste.origen === 'pantalla'
    ? `Puesto en el CRM${ajuste.cambiadoPor ? ` por ${ajuste.cambiadoPor}` : ''}${ajuste.cambiadoAt ? ` el ${cuando(ajuste.cambiadoAt)}` : ''}. Sin él: ${ajuste.servidor !== null ? `${aTexto(ajuste.servidor)} (del servidor)` : `${aTexto(ajuste.defecto)} (de serie)`}.`
    : ajuste.origen === 'servidor'
      ? `Sale del servidor (${ajuste.clave} en el .env). Si lo cambias aquí, manda el CRM.`
      : `El de siempre. Si lo cambias aquí, manda el CRM.`;

  return (
    <div className="py-3 border-t border-border/60 first:border-t-0">
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={id} className="text-sm font-medium flex-1 min-w-[220px]">{ajuste.etiqueta}</label>
        <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-semibold ${ajuste.origen === 'pantalla'
          ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground'}`}
        >{ORIGEN[ajuste.origen]}</span>
        {ajuste.tipo === 'siNo' ? (
          <input id={id} type="checkbox" checked={valor === true} onChange={(e) => onCambio(e.target.checked)} className="h-4 w-4" />
        ) : ajuste.tipo === 'entero' ? (
          <input id={id} type="number" inputMode="numeric" value={String(valor)}
            min={ajuste.cero ? 0 : ajuste.min ?? undefined} max={ajuste.max ?? undefined}
            onChange={(e) => onCambio(e.target.value === '' ? '' : Number(e.target.value))}
            className="h-8 w-28 px-2 rounded-md border border-border bg-background text-sm tabular-nums" />
        ) : (
          <input id={id} type="text" value={String(valor)} onChange={(e) => onCambio(e.target.value)}
            placeholder={ajuste.tipo === 'franja' ? '0-6' : 'correo@empresa.com, otro@empresa.com'}
            className="h-8 w-full sm:w-80 px-2 rounded-md border border-border bg-background text-sm" />
        )}
        {ajuste.origen === 'pantalla' && (
          <button type="button" onClick={onQuitar} title="Quitarlo del CRM: vuelve a mandar el servidor"
            className="inline-flex items-center gap-1 h-8 px-2 rounded-md border border-border text-xs hover:bg-muted">
            <ArrowCounterClockwise size={12} /> Devolver al servidor
          </button>
        )}
      </div>
      <p className="text-[11px] text-muted-foreground mt-1">{pie}</p>
    </div>
  );
}

function Grupo({ grupo, borrador, onCambio, onQuitar }: {
  grupo: McpGrupoAjustes; borrador: Record<string, Valor>;
  onCambio: (clave: string, v: Valor) => void; onQuitar: (clave: string) => void;
}) {
  return (
    <section className="rounded-md border border-border p-3">
      <h4 className="text-sm font-semibold">{grupo.titulo}</h4>
      <p className="text-xs text-muted-foreground mt-0.5 mb-1">{grupo.ayuda}</p>
      {grupo.ajustes.map((a) => (
        <Campo key={a.clave} ajuste={a} valor={borrador[a.clave] ?? a.valor}
          onCambio={(v) => onCambio(a.clave, v)} onQuitar={() => onQuitar(a.clave)} />
      ))}
    </section>
  );
}

export default function SeguridadMcp({ onCambio }: { onCambio?: () => void }) {
  const [datos, setDatos] = useState<McpSeguridad | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [borrador, setBorrador] = useState<Record<string, Valor>>({});
  const [abierta, setAbierta] = useState(false);
  const [verPasos, setVerPasos] = useState(false);
  const [guardando, setGuardando] = useState(false);

  const cargar = useCallback(async () => {
    try {
      const r = await mcpApi.seguridad();
      if (!r.success) throw new Error(r.error || 'No se pudo leer');
      setDatos(r.data as McpSeguridad);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => { cargar(); }, [cargar]);

  const ajustes = useMemo(() => new Map((datos?.grupos || []).flatMap((g) => g.ajustes).map((a) => [a.clave, a])), [datos]);
  const cambiados = Object.keys(borrador).filter((k) => ajustes.get(k) && borrador[k] !== ajustes.get(k)!.valor);
  const enElCrm = [...ajustes.values()].filter((a) => a.origen === 'pantalla').length;

  async function enviar(cambios: Record<string, Valor | null>, que: string) {
    setGuardando(true);
    try {
      const r = await mcpApi.guardarSeguridad(cambios);
      if (!r.success) throw new Error(r.error || 'No se pudo guardar');
      setDatos(r.data as McpSeguridad);
      setBorrador({});
      toast({ title: que });
      onCambio?.();
    } catch (e) {
      toast({ title: 'No se pudo guardar', description: (e as Error).message, variant: 'destructive' });
    } finally { setGuardando(false); }
  }

  function guardar() {
    const cambios: Record<string, Valor> = {};
    for (const k of cambiados) cambios[k] = borrador[k];
    enviar(cambios, 'Seguridad del MCP guardada');
  }

  function quitar(clave: string) {
    const a = ajustes.get(clave);
    if (!a || !window.confirm(`¿Quitar «${a.etiqueta}» del CRM? Volverá a valer ${a.servidor !== null ? `lo del servidor (${aTexto(a.servidor)})` : `el de serie (${aTexto(a.defecto)})`}.`)) return;
    enviar({ [clave]: null }, 'Devuelto al servidor');
  }

  return (
    <div className="bg-card border border-border rounded-lg">
      <button type="button" onClick={() => setAbierta(!abierta)} aria-expanded={abierta}
        className="w-full flex items-center gap-3 p-4 text-left">
        <ShieldCheck size={20} weight="duotone" className="text-primary flex-shrink-0" />
        <div className="flex-1">
          <p className="font-semibold text-sm">Seguridad</p>
          <p className="text-xs text-muted-foreground">
            Código al conectar, caducidad de las URLs, alertas, máximo de filas y Moodle, para todo el CRM.
            {datos ? ` ${enElCrm ? `${enElCrm} puestos en el CRM; el resto, del servidor o de serie.` : 'Todo sale del servidor o de serie.'}` : ''}
          </p>
        </div>
        {abierta ? <CaretDown size={14} /> : <CaretRight size={14} />}
      </button>

      {abierta && (
        <div className="px-4 pb-4 space-y-3">
          <div className="rounded-md bg-muted/40 border border-border p-3 text-xs">
            <button type="button" onClick={() => setVerPasos(!verPasos)} aria-expanded={verPasos}
              className="font-semibold inline-flex items-center gap-1">
              {verPasos ? <CaretDown size={12} /> : <CaretRight size={12} />} Cómo funciona
            </button>
            {verPasos && (
              <ol className="list-decimal list-inside space-y-1.5 pl-1 mt-2 text-muted-foreground">
                <li>Cada ajuste dice de dónde sale: <strong>del CRM</strong> (puesto aquí), <strong>del servidor</strong> (su variable en el <code>.env</code>) o <strong>de serie</strong>.</li>
                <li>Lo que pongas aquí manda sobre el servidor. Cambia el valor y pulsa <strong>Guardar</strong>: vale al momento, sin reiniciar.</li>
                <li>«Devolver al servidor» lo quita del CRM y vuelve a valer lo del <code>.env</code>, o el de serie si allí no hay nada.</li>
                <li>En los que lo dicen, <strong>0 apaga</strong> eso (por ejemplo, URLs que no caducan).</li>
                <li>Cada cambio queda en el <strong>Registro</strong>: quién y qué ajustes, sin los valores.</li>
                <li>El apagado de emergencia desde el servidor (<code>MCP_DISABLED</code>) no está aquí a propósito: si alguien lo puso en el servidor, solo se quita allí.</li>
              </ol>
            )}
          </div>

          {error && <p role="alert" className="text-sm text-destructive">No se ha podido cargar la seguridad del MCP: {error}</p>}
          {!datos && !error && <p className="text-sm text-muted-foreground">Cargando…</p>}

          {datos?.grupos.map((g) => (
            <Grupo key={g.clave} grupo={g} borrador={borrador}
              onCambio={(clave, v) => setBorrador((b) => ({ ...b, [clave]: v }))} onQuitar={quitar} />
          ))}

          {datos && (
            <div className="flex items-center gap-2 justify-end">
              {cambiados.length > 0 && (
                <button type="button" onClick={() => setBorrador({})} disabled={guardando}
                  className="h-9 px-3 rounded-md border border-border text-sm hover:bg-muted">Descartar</button>
              )}
              <button type="button" onClick={guardar} disabled={guardando || cambiados.length === 0}
                className="h-9 px-4 rounded-md bg-primary text-primary-foreground text-sm font-semibold disabled:opacity-50">
                {guardando ? 'Guardando…' : cambiados.length ? `Guardar (${cambiados.length})` : 'Guardar'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

