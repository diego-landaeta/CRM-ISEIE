import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle, Copy, DownloadSimple, Robot, WarningCircle } from '@phosphor-icons/react';
import client from '@/shared/api/client';
import PageHeader from '@/shared/components/ui/PageHeader';
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import Field from '@/shared/components/ui/Field';
import Select from '@/shared/components/ui/Select';
import { EnlaceFuera } from '@/shared/components/ui/PasoAPaso';
import { useProjectContext } from '@/contexts/ProjectContext';
import { toast } from '@/shared/hooks/useToast';
import { conectoresApi, urlParaClaude, type Campus } from '@/modules/connectors/api/connectors.api';
import QuienLoHaPedido from '../components/QuienLoHaPedido';
import { CRON, instrucciones, nombreDelArchivo } from '../lib/instrucciones';

/**
 * Conexión → Lectura de mensajes con IA (Diego, 23/12/2026): conectar el Claude Code que cada
 * mañana lee los chats de WhatsApp de UNA empresa y deja los pendientes en la Cola
 * del día. Los pasos van en el orden en que se hacen y en el que se comprueban.
 */

interface Empresa {
  id: number;
  nombre: string;
  campus: string[];
  conector: { id: number; label: string; con_url: boolean; autorizada: boolean } | null;
  hoy: { chats: number; evaluados: number };
  ultima: string | null;
}
interface Estado { fecha: string; puede_evaluar: boolean; empresas: Empresa[] }

const BOTON = 'inline-flex h-9 items-center gap-2 rounded-md px-4 text-sm font-semibold disabled:opacity-50';
const PRINCIPAL = `${BOTON} bg-primary text-primary-foreground hover:opacity-90`;
const SECUNDARIO = `${BOTON} border border-border hover:bg-muted`;

const cuando = (iso: string | null) => (iso
  ? new Date(iso).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : null);

async function copiar(texto: string, que: string) {
  try { await navigator.clipboard.writeText(texto); toast({ title: que }); }
  catch { toast({ title: 'No se pudo copiar', description: 'Selecciónalo y cópialo a mano.', variant: 'destructive' }); }
}

function Paso({ n, 'data-recorrido': ancla, titulo, hecho, children }: { n: number; 'data-recorrido': string; titulo: string; hecho?: boolean; children: ReactNode }) {
  return (
    <section data-recorrido={ancla} aria-label={`Paso ${n}: ${titulo}`} className="bg-card border border-border rounded-md p-4 space-y-3">
      <h2 className="font-semibold flex items-center gap-2">
        <span className="text-primary">{n}.</span> {titulo}
        {hecho && <CheckCircle size={16} weight="fill" className="text-success" aria-label="Hecho" />}
      </h2>
      {children}
    </section>
  );
}

export default function LecturaMensajesPage() {
  const { projects } = useProjectContext() as { projects: Campus[] };
  const [estado, setEstado] = useState<Estado | null>(null);
  const [fallo, setFallo] = useState<string | null>(null);
  const [empresaId, setEmpresaId] = useState('');
  // La URL recién creada: el servidor no la guarda, así que solo vive aquí.
  const [url, setUrl] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const cargar = useCallback(async () => {
    try {
      const r = await client.get('/connectors/lectura-mensajes') as unknown as { data: Estado };
      setEstado(r.data);
      setFallo(null);
      if (r.data.empresas.length === 1) setEmpresaId(String(r.data.empresas[0].id));
    } catch (e) { setFallo((e as Error).message); }
  }, []);
  useEffect(() => { cargar(); }, [cargar]);

  const empresa = estado?.empresas.find((e) => String(e.id) === empresaId) ?? null;
  const md = empresa ? instrucciones({ empresa: empresa.nombre, campus: empresa.campus }) : '';

  async function sacarUrl() {
    if (!empresa) return;
    setOcupado(true);
    try {
      let token: string | undefined;
      if (empresa.conector) {
        const r = await conectoresApi.mcpUrl(empresa.conector.id) as unknown as { data: { token: string } };
        token = r.data?.token;
      } else {
        const campus = (projects || []).find((p) => Number(p.sociedad_emisora_id) === empresa.id);
        if (!campus) throw new Error('No tienes ningún campus de esta empresa.');
        const r = await conectoresApi.crear({
          project_id: campus.id, alcance: 'empresa', issuer_id: empresa.id, type: 'mcp',
          label: `Lectura de mensajes con IA · ${empresa.nombre}`.slice(0, 150), destination: 'product',
        }) as unknown as { data: { mcp?: { token: string } } };
        token = r.data?.mcp?.token;
      }
      if (!token) throw new Error('El CRM no devolvió la URL.');
      setUrl(urlParaClaude(token));
      await cargar();
    } catch (e) {
      toast({ title: 'No se pudo crear la URL', description: (e as Error).message, variant: 'destructive' });
    } finally { setOcupado(false); }
  }

  function descargar() {
    if (!empresa) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([md], { type: 'text/markdown;charset=utf-8' }));
    a.download = nombreDelArchivo(empresa.nombre);
    a.click();
    URL.revokeObjectURL(a.href);
  }

  return (
    <div className="space-y-4 [&_[data-recorrido]]:scroll-mt-40 max-sm:[&_[data-recorrido]]:scroll-mt-64">
      <PageHeader title="Lectura de mensajes con IA" subtitle="Cada mañana, Claude lee los chats de WhatsApp de una empresa y deja los pendientes en la Cola del día."
        actions={<VerRecorrido id="lectura-mensajes" listo={!!estado} />} />

      {fallo && <p role="alert" className="text-sm text-destructive">No se pudo cargar: {fallo}</p>}
      {estado && !estado.puede_evaluar && (
        <p className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning/10 p-3 text-sm">
          <WarningCircle size={18} className="mt-0.5 shrink-0" />
          <span>Tu usuario no tiene el permiso <b>«Evaluar los chats de WhatsApp con IA»</b>. Actívalo en tu ficha de usuario; sin él, Claude no puede leer los chats ni guardar los pendientes.</span>
        </p>
      )}

      <Paso n={1} data-recorrido="lectura-paso-1" titulo="Elige la empresa" hecho={Boolean(empresa)}>
        <Field label="Empresa" required hint="Una sola. Este Claude no podrá leer los chats de ninguna otra.">
          <Select value={empresaId} onChange={(v: string) => { setEmpresaId(v); setUrl(null); }} ariaLabel="Empresa"
            options={[{ value: '', label: estado ? 'Elige una empresa' : 'Cargando…' },
              ...(estado?.empresas ?? []).map((e) => ({ value: String(e.id), label: e.nombre }))]} />
        </Field>
        {empresa && <p className="text-sm text-muted-foreground">Leerá los chats de: {empresa.campus.join(', ')}.</p>}
      </Paso>

      {empresa && (
        <>
          <Paso n={2} data-recorrido="lectura-paso-2" titulo="Conecta Claude con esta empresa" hecho={empresa.conector?.autorizada}>
            {url ? (
              <div className="space-y-2">
                <pre className="rounded-md bg-muted p-3 text-xs whitespace-pre-wrap break-all">{url}</pre>
                <button type="button" className={SECUNDARIO} onClick={() => copiar(url, 'URL copiada')}><Copy size={16} /> Copiar la URL</button>
                <p className="text-xs text-muted-foreground">Es una llave y solo se ve ahora. No la compartas.</p>
              </div>
            ) : (
              <div className="space-y-2">
                <button type="button" className={empresa.conector?.con_url ? SECUNDARIO : PRINCIPAL} onClick={sacarUrl} disabled={ocupado}>
                  <Robot size={16} /> {empresa.conector?.con_url ? 'Crear otra URL' : 'Crear la URL'}
                </button>
                {empresa.conector?.con_url && <p className="text-xs text-muted-foreground">Ya tienes una. Si creas otra, la anterior deja de valer.</p>}
              </div>
            )}
            <ol className="list-decimal pl-5 text-sm text-muted-foreground space-y-1">
              <li>En <EnlaceFuera href="https://claude.ai/settings/connectors">Claude › Ajustes › Conectores</EnlaceFuera>, pulsa <b>Agregar conector personalizado</b> y pega la URL.</li>
              <li>Vuelve aquí y autoriza la conexión en <Link to="/conexion/mcp" className="text-primary hover:underline">Conexión › MCP</Link>.</li>
            </ol>
          </Paso>

          <Paso n={3} data-recorrido="lectura-paso-3" titulo="Descarga las instrucciones">
            <p className="text-sm text-muted-foreground">El archivo dice a Claude qué leer, qué guardar y qué no puede hacer. Está hecho para {empresa.nombre}.</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={PRINCIPAL} onClick={descargar}><DownloadSimple size={16} weight="bold" /> Descargar el .md</button>
              <button type="button" className={SECUNDARIO} onClick={() => copiar(md, 'Instrucciones copiadas')}><Copy size={16} /> Copiar</button>
            </div>
            <details className="text-sm">
              <summary className="cursor-pointer text-primary">Ver el archivo</summary>
              <pre className="mt-2 max-h-96 overflow-auto rounded-md bg-muted p-3 text-xs whitespace-pre-wrap">{md}</pre>
            </details>
          </Paso>

          <Paso n={4} data-recorrido="lectura-paso-4" titulo="Programa la tarea en Claude Code">
            <ol className="list-decimal pl-5 text-sm text-muted-foreground space-y-1">
              <li>En <EnlaceFuera href="https://claude.ai/code/routines">Claude Code › Tareas programadas</EnlaceFuera>, crea una tarea nueva.</li>
              <li>Pega las instrucciones y deja marcado solo el conector de {empresa.nombre}.</li>
              <li>Horario: todos los días a las <b>7:30 de Madrid</b>. El CRM hace la lista a las 7:00.</li>
            </ol>
            <div className="flex flex-wrap items-center gap-2">
              <code className="rounded-md bg-muted px-3 py-2 text-xs">{CRON}</code>
              <button type="button" className={SECUNDARIO} onClick={() => copiar(CRON, 'Horario copiado')}><Copy size={16} /> Copiar el horario</button>
            </div>
            <p className="text-xs text-muted-foreground">Funciona con el ordenador apagado.</p>
          </Paso>

          <Paso n={5} data-recorrido="lectura-paso-5" titulo="Comprueba que funciona" hecho={empresa.hoy.chats > 0 && empresa.hoy.evaluados === empresa.hoy.chats}>
            <p className="text-sm">
              {empresa.hoy.chats === 0 ? 'Hoy no hay chats pendientes en esta empresa.'
                : <><b>{empresa.hoy.evaluados} de {empresa.hoy.chats}</b> chats de hoy tienen ya su pendiente escrito por la IA.</>}
            </p>
            <p className="text-sm text-muted-foreground">
              {empresa.ultima ? `Última vez que Claude guardó algo: ${cuando(empresa.ultima)}.` : 'Claude todavía no ha guardado nada en esta empresa.'}
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={SECUNDARIO} onClick={cargar}>Volver a comprobar</button>
              <Link to="/leads/cola?seguimiento=1" className={SECUNDARIO}>Ver mi Cola del día</Link>
            </div>
          </Paso>

          <QuienLoHaPedido empresaId={empresa.id} nombre={empresa.nombre} recargar={estado} />
        </>
      )}
    </div>
  );
}
