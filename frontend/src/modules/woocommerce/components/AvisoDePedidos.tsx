import { useState } from 'react';
import { Bell, Copy, Check, ArrowsClockwise, Key } from '@phosphor-icons/react';
import client from '@/shared/api/client';
import { apiPublicUrl } from '@/shared/lib/direccionesPublicas';
import { toast } from '@/shared/hooks/useToast';
import { useConfirm } from '@/shared/components/ui/useConfirm';
import PasoAPaso, { Ruta } from '@/shared/components/ui/PasoAPaso';

/**
 * El aviso de pedidos de WooCommerce (CRM-ISEIE#844, Parte 4), sobre los
 * endpoints que ya existían (configurar/sincronizar/secretoDelAviso,
 * wc.pedidos.controller.js): la URL para pegar en WooCommerce › Webhooks,
 * el secreto (Generar/Rotar) y el interruptor de sincronización.
 */

interface Props {
  projectId: number;
  syncOrders: boolean;
  webhookSecretGuardado: boolean;
  ultimaSincronizacion: string | null;
  onReload: () => void;
}

function fecha(d: string | null | undefined): string {
  if (!d) return 'Nunca';
  return new Date(d).toLocaleString('es-ES', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export default function AvisoDePedidos({ projectId, syncOrders, webhookSecretGuardado, ultimaSincronizacion, onReload }: Props) {
  const confirm = useConfirm();
  const [guardandoToggle, setGuardandoToggle] = useState(false);
  const [generando, setGenerando] = useState(false);
  const [sincronizando, setSincronizando] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const [secretoNuevo, setSecretoNuevo] = useState<string | null>(null);

  // La dirección completa con la base del entorno, como los webhooks de Stripe
  // y PayPal: nunca formada a mano con el origen (prueba direccionesPublicas).
  const url = apiPublicUrl(`/woocommerce/webhook/${projectId}`);

  async function copiar() {
    try { await navigator.clipboard.writeText(url); setCopiado(true); setTimeout(() => setCopiado(false), 2000); } catch { /* se puede seleccionar a mano */ }
  }

  async function alternarSync(valor: boolean) {
    setGuardandoToggle(true);
    try {
      await client.put(`/woocommerce/orders-config?projectId=${projectId}`, { sync_orders: valor });
      toast({ title: valor ? 'Sincronización de pedidos encendida' : 'Sincronización de pedidos apagada' });
      onReload();
    } catch (err: any) {
      toast({ title: 'Error', description: err?.data?.error || err?.message, variant: 'destructive' });
    } finally { setGuardandoToggle(false); }
  }

  async function generarSecreto() {
    if (webhookSecretGuardado) {
      const ok = await confirm({
        title: 'Rotar el secreto del aviso',
        message: 'El secreto que ya pegaste en WooCommerce dejará de valer. Copia el nuevo y pégalo en WooCommerce › Webhooks antes de que vuelvan a entrar avisos.',
        confirmLabel: 'Rotar', cancelLabel: 'Cancelar', tone: 'warning',
      });
      if (!ok) return;
    }
    setGenerando(true);
    try {
      const res = await client.post(`/woocommerce/webhook-secret?projectId=${projectId}`);
      if (res.success) {
        const data = res.data as { secreto: string };
        setSecretoNuevo(data.secreto);
        toast({ title: 'Secreto generado', description: 'Cópialo ahora: no se vuelve a enseñar.' });
      }
      onReload();
    } catch (err: any) {
      toast({ title: 'Error', description: err?.data?.error || err?.message, variant: 'destructive' });
    } finally { setGenerando(false); }
  }

  async function copiarSecreto() {
    if (!secretoNuevo) return;
    try { await navigator.clipboard.writeText(secretoNuevo); toast({ title: 'Secreto copiado' }); } catch { /* se puede seleccionar a mano */ }
  }

  async function sincronizarAhora() {
    setSincronizando(true);
    try {
      const res = await client.post(`/woocommerce/sync/orders?projectId=${projectId}`);
      if (res.success) {
        const d = res.data as { total: number; nuevos: number; actualizados: number };
        toast({ title: 'Pedidos sincronizados', description: `${d.total} traídos · ${d.nuevos} nuevos · ${d.actualizados} actualizados` });
      }
      onReload();
    } catch (err: any) {
      toast({ title: 'No se pudo sincronizar', description: err?.data?.error || err?.message, variant: 'destructive' });
    } finally { setSincronizando(false); }
  }

  return (
    <div className="bg-card border border-border rounded-2xl p-5 space-y-3">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <h3 className="font-bold flex items-center gap-1.5"><Bell size={16} weight="bold" aria-hidden="true" /> Aviso de pedidos</h3>
        <label className="flex items-center gap-2 text-xs cursor-pointer">
          <input type="checkbox" checked={syncOrders} disabled={guardandoToggle} onChange={(e) => alternarSync(e.target.checked)} />
          <strong>Sincronizar pedidos</strong>
        </label>
      </div>

      <PasoAPaso
        id="woocommerce-pedidos"
        etiqueta="Cómo conectar el aviso, paso a paso"
        que={<>WooCommerce avisa al CRM cada vez que entra o cambia un pedido, en vez de que el CRM tenga que preguntar todo el rato. Así los pedidos de la tienda se ven en el CRM casi al momento.</>}
        pasos={[
          <>Pulsa <Ruta>Generar secreto</Ruta> más abajo y copia el secreto que sale: solo se enseña esa vez.</>,
          <>En el WordPress de la tienda: <Ruta>WooCommerce › Ajustes › Avanzado › Webhooks › Añadir webhook</Ruta>.</>,
          <>Nombre «CRM», <Ruta>Estado</Ruta> activo, <Ruta>Tema</Ruta> «Pedido creado» (repite el webhook para «Pedido actualizado» si quieres que también avise al cambiar de estado).</>,
          <>En <Ruta>URL de entrega</Ruta>, pega la dirección de aquí abajo. En <Ruta>Secreto</Ruta>, pega el que copiaste. <Ruta>Versión de API</Ruta>: la más reciente.</>,
          <>Pulsa <Ruta>Guardar webhook</Ruta> y marca <Ruta>Sincronizar pedidos</Ruta> aquí arriba.</>,
        ]}
        alGuardar={<>El secreto se guarda en el CRM; WooCommerce lo manda firmado en cada aviso para que el CRM compruebe que es él quien escribe. Si lo rotas, el que pegaste en WooCommerce deja de valer hasta que pegues el nuevo.</>}
        comprobar={<>Haz un pedido de prueba en la tienda y mira que aparezca en Pedidos. Si no llega nada, pulsa <Ruta>Sincronizar ahora</Ruta> para traerlos a mano mientras revisas el webhook en WooCommerce.</>}
      />

      <div className="rounded-md border border-border bg-muted/30 p-3 space-y-1.5">
        <p className="text-xs font-semibold">Dirección del aviso (URL de entrega)</p>
        <div className="flex items-center gap-2 min-w-0">
          <code className="flex-1 min-w-0 truncate text-[11px] bg-card border border-border rounded px-2 py-1.5 select-all">{url}</code>
          <button type="button" onClick={copiar} aria-label="Copiar la dirección"
            className="shrink-0 h-8 w-8 inline-flex items-center justify-center rounded-md border border-border hover:bg-muted
                       focus:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {copiado ? <Check size={14} weight="bold" /> : <Copy size={14} />}
          </button>
        </div>
      </div>

      {secretoNuevo && (
        <div className="rounded-md border border-amber-300 bg-amber-50 dark:bg-amber-950/20 p-3 space-y-1.5">
          <p className="text-xs font-semibold text-amber-900 dark:text-amber-300">Secreto — cópialo ahora, no se vuelve a enseñar</p>
          <div className="flex items-center gap-2 min-w-0">
            <code className="flex-1 min-w-0 truncate text-[11px] bg-card border border-border rounded px-2 py-1.5 select-all">{secretoNuevo}</code>
            <button type="button" onClick={copiarSecreto}
              className="shrink-0 h-8 px-2 inline-flex items-center gap-1 rounded-md border border-border hover:bg-muted text-xs font-semibold">
              <Copy size={12} /> Copiar
            </button>
          </div>
        </div>
      )}

      <p className="text-[11px] text-muted-foreground">Última sincronización de pedidos: <strong>{fecha(ultimaSincronizacion)}</strong></p>

      <div className="flex flex-wrap gap-2 pt-2 border-t border-border">
        <button type="button" onClick={generarSecreto} disabled={generando}
          className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md border border-border bg-card text-xs font-bold hover:bg-muted disabled:opacity-50">
          <Key size={14} weight="bold" /> {generando ? 'Generando…' : webhookSecretGuardado ? 'Rotar secreto' : 'Generar secreto'}
        </button>
        <button type="button" onClick={sincronizarAhora} disabled={sincronizando}
          className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md border border-border bg-card text-xs font-bold hover:bg-muted disabled:opacity-50">
          <ArrowsClockwise size={14} weight="bold" /> {sincronizando ? 'Sincronizando…' : 'Sincronizar ahora'}
        </button>
      </div>
    </div>
  );
}
