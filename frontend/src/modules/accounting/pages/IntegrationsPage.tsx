import { Fragment, useEffect, useState, useCallback, useRef } from 'react';
import client from '@/shared/api/client';
import { useProjectContext } from '@/contexts/ProjectContext';
import PageHeader from '@/shared/components/ui/PageHeader';
import EstadoDeLaSincronizacion from '../components/EstadoDeLaSincronizacion';
import SaludDeLasConexiones from '../components/SaludDeLasConexiones';
import PanelDeConexiones, { type Seccion } from '../components/PanelDeConexiones';
import CategoriasFormacionesMoodle from '../components/CategoriasFormacionesMoodle';
import RolesDeTutoraMoodle from '../components/RolesDeTutoraMoodle';
import usePermission from '@/shared/hooks/usePermission';
import MonitaskCard from '@/modules/monitask/components/MonitaskCard';
import GoogleCredencialCard from '../components/GoogleCredencialCard';
import CertifexCard from '../components/CertifexCard';
import DiplomasDelCampusCard from '../components/DiplomasDelCampusCard';
import ZadarmaCard from '@/modules/zadarma/components/ZadarmaCard';
import RitmoDeLlamadasMoodle from '../components/RitmoDeLlamadasMoodle';
import { toast } from '@/shared/hooks/useToast';
import { bajarHasta } from '@/shared/lib/bajarHasta';
import { apiPublicUrl } from '@/shared/lib/direccionesPublicas';
import { usePluginMoodle } from '@/shared/lib/pluginMoodle';
import { useFuncionEncendida } from '@/shared/lib/funcionesDelServidor';
import { SOLO_EN_PRUEBAS } from '@/shared/lib/enPruebas';
import { useLinksPagoEncendidos } from '@/shared/lib/linksPago';
import { ReglasDeLosLinks, WebhookDeLaCuentaBloque } from '@/modules/links-pago/components/ConfigLinksPago';
import CodigosPromocionales from '@/modules/links-pago/components/CodigosPromocionales';
import { EtiquetaEnPruebas } from '@/shared/components/ui/EnPruebas';
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import { GRUPOS_DE_FUNCIONES_MOODLE, faltasDeFunciones, type FuncionesProbadas } from '../lib/funcionesMoodle';

/** Cuántas funciones pide el CRM al servicio del Moodle (CRM#925): 12. */
const TOTAL_FUNCIONES_MOODLE = GRUPOS_DE_FUNCIONES_MOODLE.reduce((n, g) => n + g.funciones.length, 0);
import {
  CreditCard, EnvelopeSimple, CheckCircle, WarningCircle, Eye, EyeSlash,
  ArrowSquareOut, FloppyDisk, PlugsConnected, Trash, Question, GraduationCap,
  LinkSimple, MinusCircle, Copy,
} from '@phosphor-icons/react';

// ─── Tipos ────────────────────────────────────────────────────────────────
type Provider = 'stripe' | 'brevo' | 'moodle' | 'paypal' | 'stripe_links';
interface Integration {
  id?: number;
  project_id?: number;
  provider: Provider;
  active: boolean;
  has_secret: boolean;
  secret_preview: string | null;
  config_public: Record<string, string>;
  last_test_status: 'success' | 'error' | null;
  last_test_message: string | null;
  last_test_at: string | null;
}

// Nace activa: no hay interruptor en pantalla, asi que guardar una clave
// significa querer usarla. Con active:false la fila quedaba inactiva y el
// sincronizador de Stripe no la veia.
// La direccion real del webhook. La pantalla enseñaba
// /api/integrations/stripe/webhook, que no existe en ningun sitio: la ruta
// buena es /api/stripe-webhook/<projectId>, montada aparte por ser publica.
// Quien copiara la anterior a Stripe la configuro contra la nada.
// Con la base de la compilación (ver shared/lib/direccionesPublicas): en el 360
// salía sin el /crm y daba 404; aquí la base es la raíz, pero la regla es la misma.
function urlWebhook(projectId: number | null | undefined): string {
  return apiPublicUrl(`/stripe-webhook/${projectId ?? ''}`);
}

/**
 * Los eventos que el CRM ATIENDE, sacados de `handleWebhookEvent`.
 *
 * La pantalla pedia marcar `checkout.session.completed`, `invoice.paid` y
 * `payout.paid`, y de esos tres no se procesa NINGUNO: caen en el `default` y
 * se descartan. Quien siguiera el tutorial marcaba tres casillas inutiles y se
 * dejaba sin marcar los `charge.*`, que son los que traen el dinero.
 *
 * Si se anade un `case` alli, hay que anadirlo aqui. No hay forma de compartir
 * la lista —una vive en el servidor y esta en el navegador— asi que queda dicho.
 */
const EVENTOS_DEL_WEBHOOK = [
  'charge.succeeded', 'charge.updated', 'charge.refunded', 'charge.failed',
  'charge.dispute.created', 'charge.dispute.updated', 'charge.dispute.closed',
  'payment_intent.succeeded', 'payment_intent.payment_failed',
  // Los links de pago (CRM#680, fase 3): el pago del link y sus intentos. Un checkout
  // sin la marca del CRM solo se mira si es de un link creado en Stripe (gemela de CRM#1019).
  'checkout.session.completed', 'checkout.session.async_payment_succeeded',
  'checkout.session.async_payment_failed', 'checkout.session.expired',
  // El cobro automático de las cuotas (gemela de CRM 309): Stripe cobra cada cuota con una
  // factura de su calendario; pagada, salda su cuota; fallida, se avisa y se manda su link.
  'invoice.paid', 'invoice.payment_failed',
  // CRM#1103: Stripe deja de cobrar una cuota (suscripción cancelada o impagada,
  // calendario cancelado, factura anulada o incobrable): sigue pendiente, marcada y con aviso.
  'customer.subscription.deleted', 'customer.subscription.updated',
  'subscription_schedule.canceled', 'subscription_schedule.aborted',
  'invoice.voided', 'invoice.marked_uncollectible',
  // Los links creados directamente en Stripe (gemela de CRM#1019): salen en Links de
  // pago como «Creado en Stripe» y su cobro se busca por el correo o el móvil.
  'payment_link.created', 'payment_link.updated',
] as const;

const EMPTY = (provider: Provider): Integration => ({
  provider, active: true, has_secret: false, secret_preview: null,
  config_public: {}, last_test_status: null, last_test_message: null, last_test_at: null,
});

function fmt(d: string | null): string {
  if (!d) return 'Nunca';
  return new Date(d).toLocaleString('es-ES', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export default function IntegrationsPage() {
  const { activeProject } = useProjectContext() as { activeProject: { id?: number | null; nombre?: string } };
  const pid = activeProject?.id;
  /*
    ABRIR EN SU CLAVE DE LINKS (CRM-ISEIE#667, gemela de CRM#992): el aviso «Conectar
    Stripe para cobros automáticos» trae aquí con `?seccion=links-pago`. ISEIE es un
    solo campus: no hay que cambiar de campus, solo bajar a la tarjeta y marcarla.
  */
  const [irALinks] = useState(() => typeof window !== 'undefined'
    && new URLSearchParams(window.location.search).get('seccion') === 'links-pago');
  useEffect(() => {
    if (!irALinks) return undefined;
    return bajarHasta('integracion-links-pago');
  }, [irALinks]);
  // «Moodle › Conexión del campus» (apartado Moodle, Diego 25/11) trae aquí con
  // `?seccion=moodle`: baja hasta la tarjeta Moodle del campus, marcada.
  const [irAMoodle] = useState(() => typeof window !== 'undefined'
    && new URLSearchParams(window.location.search).get('seccion') === 'moodle');
  useEffect(() => {
    if (!irAMoodle || !pid) return undefined;
    return bajarHasta('integracion-moodle');
  }, [irAMoodle, pid]);
  /*
    PANEL DE CONEXIONES (Diego, 04/12; gemela del 360): «Conectar» baja hasta la
    tarjeta de esa conexión y la marca. ISEIE es un solo campus: no hay que cambiar.
  */
  const [marcada, setMarcada] = useState<Seccion | null>(null);
  // Al guardar, probar o quitar el campus en su tarjeta, el panel de arriba se vuelve a leer:
  // si no, seguía diciendo «Con error» de un campus que ya conecta hasta recargar la página.
  const [cambios, setCambios] = useState(0);
  const alCambiar = useCallback(() => setCambios((n) => n + 1), []);
  const irA = (_campusId: number | null, seccion: Seccion) => setMarcada(seccion);
  useEffect(() => {
    if (!marcada || (!['monitask', 'zadarma'].includes(marcada) && !pid)) return undefined;
    return bajarHasta(`integracion-${marcada}`, { espera: 150 });
  }, [marcada, pid]);
  const anillo = (s: Seccion, tambien = false) => `scroll-mt-4 rounded-lg ${marcada === s || tambien ? 'ring-2 ring-primary' : ''}`;
  // La salud de las conexiones de cada campus (CRM#533): superadmin y admin.
  const { can } = usePermission();
  const verSalud = can('integrations.salud');
  // Zadarma (gemela de CRM#137): solo si el servidor lo tiene encendido (ZADARMA_EN_PRODUCCION).
  const zadarma = useFuncionEncendida('zadarma');
  // Links de pago (CRM#680): si el servidor los tiene encendidos (`/auth/me`) y
  // quien mira puede poner la clave o las reglas.
  const linksPago = useLinksPagoEncendidos()
    && (can('links_pago.configurar') || can('integrations.edit'));

  return (
    <div className="space-y-5 pb-8">
      <PageHeader
        title={(
          <span className="flex items-center gap-2">
            Integraciones
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/30 dark:text-amber-400">PRUEBAS</span>
          </span>
        ) as unknown as string}
        subtitle={`Las conexiones de ${activeProject?.nombre || 'este campus'}: qué funciona, qué falta y cómo conectarlo.`}
        /* El recorrido de Stripe y los links (18/11): con un campus elegido, que es
           cuando salen sus tarjetas. */
        actions={pid ? <VerRecorrido id="integraciones-stripe" /> : null}
      />

      {/* Lo primero, el panel de conexiones (04/12): qué funciona y qué falta. */}
      <PanelDeConexiones params={pid ? { projectId: pid } : {}} alElegir={irA} recarga={cambios} />

      {/* Lo técnico, plegado (04/12): primero el panel, que es lo que se usa. */}
      <details className="bg-card border border-border rounded-lg p-4 text-sm group">
        <summary className="cursor-pointer font-semibold flex items-center gap-1.5 text-muted-foreground">
          <Question size={14} weight="bold" /> Cómo funciona esto
        </summary>
        <div className="text-xs text-muted-foreground space-y-1.5 mt-3">
          <p><strong>Guardar:</strong> pegas la clave que te da cada herramienta. Se guarda cifrada y nadie la vuelve a ver entera.</p>
          <p><strong>Probar:</strong> el CRM hace una llamada de prueba. Si contesta bien, la conexión queda «Conectado».</p>
          <ul className="list-disc list-inside pl-2 space-y-0.5">
            <li><strong>Stripe:</strong> cada cinco minutos trae los cobros con tarjeta y los deja listos para unir a su venta.</li>
            <li><strong>Campus (Moodle):</strong> las consultas de los alumnos, «Mi campus» y las notas. Necesita {TOTAL_FUNCIONES_MOODLE} funciones del servicio: «Probar conexión» dice cuáles faltan.</li>
            <li><strong>Google Analytics y Search Console:</strong> con la cuenta de servicio de Google (su archivo) y la propiedad de la web, trae las visitas y las búsquedas. Cada tarjeta lo explica paso a paso.</li>
            <li><strong>Correo de avisos (Brevo):</strong> los correos que manda el CRM, desde la dirección validada.</li>
          </ul>
        </div>
      </details>

      {/* Todos los campus de quien mira: aquí no hay «Todos» en la cabecera. */}
      {verSalud && <SaludDeLasConexiones deTodos />}
      {/* Monitask (#236): de todo el CRM, no de un campus. Sale sola si el servidor
          lo tiene encendido (MONITASK_ACTIVO) y quien mira puede configurarlo. */}
      <div id="integracion-monitask" className={anillo('monitask')}>
        <MonitaskCard />
      </div>
      {/* Certifex (CRM#1206): también de todo el CRM. Sale a quien tiene integrations.certifex. */}
      <div id="integracion-certifex" className={anillo('certifex')}>
        <CertifexCard />
      </div>
      {/* Zadarma (la centralita): por empresa, como Monitask (Diego, 23/12). Aquí hay una sola. */}
      {zadarma && <div id="integracion-zadarma" className={anillo('zadarma')}><ZadarmaCard projectId={pid} /></div>}

      {!pid ? (
        <div className="bg-card border border-border rounded-lg p-8 text-center text-muted-foreground">
          Selecciona un proyecto en el sidebar para configurar sus integraciones.
        </div>
      ) : (
        <div className="space-y-5">
          {/* Cada tarjeta lleva el campus en su `key`: al cambiarlo se monta otra, y una respuesta que
              llega tarde del anterior ya no pisa los datos ni el formulario del elegido. */}
          <div id="integracion-stripe" className={anillo('stripe')}><StripeCard key={`stripe-${pid}`} projectId={pid} /></div>
          {/* PayPal (#766): solo si el servidor tiene encendido PAYPAL_COBROS_ACTIVO. */}
          <div id="integracion-paypal" className={anillo('paypal')}><PaypalSiEstaEncendido key={`paypal-${pid}`} projectId={pid} /></div>
          {/* Links de pago (#407, gemela de CRM#680): la clave de escritura, aparte de la
              de lectura de arriba. Sale si el servidor los tiene encendidos: en
              producción, con LINKS_PAGO_EN_PRODUCCION=1. */}
          {/* `key`: al cambiar de campus la tarjeta empieza de cero; si no,
              enseñaba un momento el descuento del campus anterior. */}
          {linksPago && (
            <div id="integracion-links-pago" data-testid="integracion-links-pago"
              className={anillo('links-pago', irALinks)}>
              <StripeLinksCard key={pid} projectId={pid} />
            </div>
          )}
          <div id="integracion-brevo" className={anillo('brevo')}><BrevoCard key={`brevo-${pid}`} projectId={pid} /></div>
          <div id="integracion-moodle" data-testid="integracion-moodle" className={anillo('moodle', irAMoodle)}>
            <MoodleCard key={`moodle-${pid}`} projectId={pid} alCambiar={alCambiar} />
          </div>
          {/* El ritmo de las llamadas a los Moodle (CRM-ISEIE#868, gemela de CRM#1244): de
              todo el CRM, no de este campus. */}
          <div id="integracion-moodle-ritmo"><RitmoDeLlamadasMoodle /></div>
          {/* Google Analytics 4 y Search Console del campus (CRM-ISEIE#899, gemela de
              CRM#1099): la cuenta de servicio y la propiedad, donde las leen sus módulos. */}
          <div id="integracion-ga4" className={anillo('ga4')}><GoogleCredencialCard key={`ga4-${pid}`} projectId={pid} servicio="ga4" /></div>
          <div id="integracion-gsc" className={anillo('gsc')}><GoogleCredencialCard key={`gsc-${pid}`} projectId={pid} servicio="gsc" /></div>
          {/* La confirmación de datos del diploma de este campus (CRM#1206), sin .env. */}
          <div id="integracion-diplomas" className={anillo('diplomas')}><DiplomasDelCampusCard key={`dip-${pid}`} projectId={pid} /></div>
        </div>
      )}
    </div>
  );
}

// ─── Stripe ───────────────────────────────────────────────────────────────
async function copiarDireccion(url: string) {
  try {
    await navigator.clipboard.writeText(url);
    toast({ title: 'Dirección copiada', description: 'Pégala en Stripe tal cual.' });
  } catch {
    toast({ title: 'No se ha podido copiar', description: url, variant: 'destructive' });
  }
}

function StripeCard({ projectId }: { projectId: number }) {
  const [data, setData] = useState<Integration | null>(null);
  const [loading, setLoading] = useState(true);
  const [showHelp, setShowHelp] = useState(false);
  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [webhookSecret, setWebhookSecret] = useState('');
  // Lo que ya habia guardado, enmascarado. Sirve para distinguir «no lo ha
  // tocado» de «ha escrito uno nuevo»: sin esto se reenviaria el enmascarado
  // como si fuera el secreto de verdad.
  const [webhookPrevio, setWebhookPrevio] = useState('');
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await client.get<Integration>(`/integrations/stripe?projectId=${projectId}`);
      if (res.success) {
        setData(res.data || EMPTY('stripe'));
        const previo = (res.data?.config_public?.webhook_secret_preview as string) || '';
        setWebhookSecret(previo);
        setWebhookPrevio(previo);
      }
    } catch {/* ignore */} finally { setLoading(false); }
  }, [projectId]);
  useEffect(() => { load(); }, [load]);

  async function save() {
    setSaving(true);
    try {
      const body: Record<string, unknown> = {
        projectId, provider: 'stripe',
        // Siempre activa: no hay interruptor en pantalla, guardar una clave es
        // querer usarla. Con el valor anterior la fila se quedaba apagada y el
        // sincronizador de Stripe no la encontraba.
        active: true,
        config_public: {
          ...(data?.config_public || {}),
          webhook_url: urlWebhook(projectId),
        },
      };
      if (apiKey.trim()) body.api_key = apiKey.trim();
      // Solo si ha escrito uno nuevo: si sigue el enmascarado, no se toca.
      if (webhookSecret.trim() && webhookSecret.trim() !== webhookPrevio) {
        body.webhook_secret = webhookSecret.trim();
      }
      const res = await client.put<Integration>('/integrations', body);
      if (res.success) {
        setData(res.data);
        setApiKey('');
        toast({ title: 'Stripe guardado', description: 'Credenciales cifradas en DB.' });
      }
    } catch (e: unknown) {
      const err = e as { data?: { error?: string }; message?: string };
      toast({ title: 'Error', description: err?.data?.error || err?.message, variant: 'destructive' });
    } finally { setSaving(false); }
  }

  async function test() {
    setTesting(true);
    try {
      const res = await client.post<{ ok: boolean; message: string; livemode?: boolean }>(`/integrations/stripe/test?projectId=${projectId}`);
      if (res.success) {
        toast({ title: '✓ Conexión OK', description: res.data?.message });
      } else {
        toast({ title: 'Test falló', description: (res as { error?: string }).error || 'Error desconocido', variant: 'destructive' });
      }
      await load();
    } catch (e: unknown) {
      const err = e as { data?: { error?: string } };
      toast({ title: 'Test falló', description: err?.data?.error || 'Error de red', variant: 'destructive' });
    } finally { setTesting(false); }
  }

  async function clear() {
    if (!confirm('¿Borrar las credenciales de Stripe de este proyecto?')) return;
    try {
      await client.delete(`/integrations/stripe?projectId=${projectId}`);
      toast({ title: 'Stripe eliminado' });
      setData(EMPTY('stripe'));
      setApiKey('');
    } catch (e: unknown) {
      const err = e as { message?: string };
      toast({ title: 'Error', description: err?.message, variant: 'destructive' });
    }
  }

  return (
    <div className="bg-card border border-border rounded-lg overflow-hidden">
      <div className="px-5 py-4 border-b border-border flex items-start gap-3">
        <div className="w-10 h-10 rounded-lg bg-violet-100 dark:bg-violet-950/30 text-violet-700 dark:text-violet-400 flex items-center justify-center flex-shrink-0">
          <CreditCard size={22} weight="duotone" />
        </div>
        <div className="flex-1">
          <h3 className="font-semibold text-base">Stripe</h3>
          <p className="text-xs text-muted-foreground">Los cobros entran <strong>por consulta</strong>: con el access token guardado, el CRM le pregunta a Stripe cada cinco minutos. Stripe no tiene que avisar de nada.</p>
        </div>
        <StatusPill data={data} />
      </div>

      <div className="p-5 space-y-4">
        <button onClick={() => setShowHelp((v) => !v)}
          className="inline-flex items-center gap-1.5 text-xs text-primary hover:underline">
          <Question size={12} weight="bold" /> {showHelp ? 'Ocultar tutorial' : 'Cómo sacar el access token de Stripe'}
        </button>
        {showHelp && (
          <div className="rounded-md border border-border bg-muted/30 p-3 text-xs space-y-3">
            <div>
              <p className="font-semibold mb-1">📋 Resumen — qué hace y qué no</p>
              <ul className="list-disc list-inside space-y-0.5 pl-1 text-muted-foreground">
                <li><strong>Al guardar:</strong> sólo se valida (1 request a <code className="px-1 rounded bg-card">/v1/balance</code>) y se cifra en DB. No baja datos.</li>
                <li><strong>Proyectos IA:</strong> el dashboard hace live fetch de MRR, suscripciones, cobros fallidos.</li>
                <li><strong>Webhook automático de pagos → conversiones:</strong> EN DESARROLLO (necesita endpoint que escuche <code className="px-1 rounded bg-card">checkout.session.completed</code> / <code className="px-1 rounded bg-card">invoice.paid</code>). Por ahora la URL es informativa.</li>
              </ul>
            </div>

            <div>
              <p className="font-semibold mb-1">🔑 Paso 1 — Sacar el access token</p>
              <ol className="list-decimal list-inside space-y-1 pl-1 text-muted-foreground">
                <li>Entra a <a href="https://dashboard.stripe.com/apikeys" target="_blank" rel="noopener noreferrer" className="text-primary inline-flex items-center gap-0.5 hover:underline">dashboard.stripe.com/apikeys <ArrowSquareOut size={10} weight="bold" /></a></li>
                <li><strong>Lo recomendado:</strong> «Create restricted key». Marca <strong>Read</strong> en <em>Charges</em> y en <em>Balance</em>, y deja todo lo demás en <em>None</em>. Sale una <code className="px-1 rounded bg-card">rk_live_…</code>.</li>
                <li><strong>Por qué restringida:</strong> el CRM solo lee. Con la <code className="px-1 rounded bg-card">sk_live_…</code> le das además permiso para cobrar, devolver y transferir, que no usa nunca. <span className="text-red-600 dark:text-red-400 font-semibold">Si se filtra, esa es toda la diferencia.</span></li>
                <li><strong>Para probar:</strong> activa «Modo prueba» arriba a la izquierda y usa la clave de test (<code className="px-1 rounded bg-card">sk_test_…</code>). Ahí no hay dinero de verdad.</li>
                <li>Pégala abajo en <em>Access token</em>, pulsa <strong>Guardar</strong> y luego <strong>Probar conexión</strong>.</li>
              </ol>
            </div>

            <div>
              <p className="font-semibold mb-1">🔔 Paso 2 — Webhook</p>
              <ol className="list-decimal list-inside space-y-1 pl-1 text-muted-foreground">
                <li>En Stripe → <strong>Developers</strong> → <strong>Webhooks</strong> → <strong>"Add endpoint"</strong>.</li>
                <li>URL del endpoint:<br/><code className="px-1 rounded bg-card text-[10px] break-all">{urlWebhook(projectId)}</code>
                  {!projectId && <span className="text-amber-700 dark:text-amber-400"> — elige antes un proyecto: la dirección lleva su número.</span>}</li>
                <li>Eventos a escuchar:{' '}
                  {EVENTOS_DEL_WEBHOOK.map((e, i) => (
                    <span key={e}>{i > 0 && ', '}<code className="px-1 rounded bg-card">{e}</code></span>
                  ))}.</li>
                <li>Copia el <strong>"Signing secret"</strong> (<code className="px-1 rounded bg-card">whsec_…</code>) y pégalo abajo en <em>Webhook Signing Secret</em>.</li>
                <li>Verifica con Stripe CLI antes de poner live: <code className="px-1 rounded bg-card">stripe listen --forward-to {urlWebhook(projectId)}</code></li>
              </ol>
              <p className="mt-1.5 text-[11px]">
                <strong>Sin el secreto configurado el CRM rechaza el webhook</strong>, a propósito: sin
                firma, esa dirección sería un formulario público para inventar cobros. Mientras tanto los
                cobros entran igual por el sondeo, cada 5 minutos.
              </p>
            </div>

            <div>
              <p className="font-semibold mb-1">🔄 Paso 3 — Cómo se cruzan los datos con el CRM</p>
              <ul className="list-disc list-inside space-y-0.5 pl-1 text-muted-foreground">
                <li><strong>Por consulta (lo normal):</strong> cada cinco minutos el CRM pide a Stripe los cargos nuevos con el access token. No hace falta nada más.</li>
                <li><strong>Por webhook (opcional):</strong> Stripe envía el evento → el CRM verifica la firma con el Signing Secret. Solo ahorra la espera.</li>
                <li>Busca el cliente por email en la tabla <code className="px-1 rounded bg-card">leads</code> del proyecto.</li>
                <li>Si existe → crea/actualiza <code className="px-1 rounded bg-card">conversions</code> + <code className="px-1 rounded bg-card">conversion_payments</code>.</li>
                <li>Si no existe → registra el pago como huérfano para que la gestora lo asocie manualmente.</li>
              </ul>
            </div>

            <p className="text-amber-700 dark:text-amber-400 pt-1 border-t border-border/50">
              <strong>⚠ Seguridad:</strong> nunca compartas la <code className="px-1 rounded bg-card">sk_live_…</code> por chat o email. Si se filtra, rotala desde el dashboard de Stripe.
            </p>
          </div>
        )}

        <div data-recorrido="stripe-clave">
          <label className="text-[11px] font-semibold text-muted-foreground mb-1 block">
            Access token {data?.has_secret && <span className="font-normal text-muted-foreground/80 ml-1">(actualmente: <code className="bg-muted px-1 rounded text-[10px]">{data.secret_preview}</code> — deja vacío para no cambiar)</span>}
          </label>
          {/* CLAVE RESTRINGIDA DE SOLO LECTURA, NO LA SECRETA.

              El CRM solo LEE de Stripe: consulta el saldo para probar la
              conexion y lista cargos para el sondeo. Con una `sk_live_` se le
              esta dando ademas permiso para mover dinero --cobrar, devolver,
              transferir-- que no usa nunca. Si esa clave se filtra, la
              diferencia entre las dos es toda la diferencia. */}
          <p className="text-[11px] text-muted-foreground mb-1.5">
            Usa una <strong>clave restringida de solo lectura</strong> (<code className="px-1 rounded bg-muted">rk_…</code>)
            con permiso de lectura en <em>Charges</em> y <em>Balance</em>. El CRM no cobra ni
            devuelve nada: con la clave secreta le estarías dando permisos que no usa.
          </p>
          <div className="relative">
            <input
              type={showKey ? 'text' : 'password'}
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={data?.has_secret ? 'Sin cambios' : 'rk_live_… (recomendado) o sk_test_…'}
              className="w-full h-10 pl-3 pr-10 rounded-md border border-border bg-card text-sm font-mono"
            />
            <button type="button" onClick={() => setShowKey((v) => !v)}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground">
              {showKey ? <EyeSlash size={14} /> : <Eye size={14} />}
            </button>
          </div>
        </div>

        {/* EL WEBHOOK ES OPCIONAL, Y CONVIENE QUE LO PAREZCA.

            Se pedia como si fuera un paso obligatorio del alta, y no lo es:
            los cobros entran por el sondeo con solo el access token. El
            webhook unicamente ahorra la espera de cinco minutos.

            Importa porque se puede conectar SIN webhook --sin secreto de firma--.
            Presentarlo como obligatorio dejaba el alta a
            medias en apariencia, y empujaba a publicar un endpoint que sin
            secreto se rechaza igual. Va plegado. */}
        <details className="rounded-md border border-border bg-muted/20 p-3" data-recorrido="stripe-webhook">
          <summary className="text-[11px] font-semibold cursor-pointer select-none">
            Webhook <span className="font-normal text-muted-foreground">— opcional, solo para no esperar los cinco minutos</span>
          </summary>
          <div className="pt-3">
          <label className="text-[11px] font-semibold text-muted-foreground mb-1 block">
            Secreto de firma del webhook
          </label>
          <input
            value={webhookSecret}
            onChange={(e) => setWebhookSecret(e.target.value)}
            placeholder="whsec_..."
            className="w-full h-10 px-3 rounded-md border border-border bg-card text-sm font-mono"
          />
          <p className="text-[11px] text-muted-foreground mt-1.5">
            Sin este secreto <strong>el webhook se rechaza</strong>: sin el no hay forma de
            saber si un aviso viene de Stripe o de cualquiera que conozca la direccion.
            Mientras falte, los cobros siguen entrando por la sincronizacion, con
            hasta cinco minutos de retraso.
          </p>
          <label className="text-[11px] font-semibold text-muted-foreground mt-3 mb-1 block">
            Direccion que hay que pegar en Stripe
          </label>
          <div className="flex items-stretch gap-2">
            <code className="block flex-1 min-w-0 px-3 py-2 rounded-md border border-border bg-muted/40 text-xs font-mono break-all">
              {urlWebhook(projectId)}
            </code>
            {/* Copiarla tal cual (18/11): a mano se perdía un trozo. */}
            <button type="button" onClick={() => copiarDireccion(urlWebhook(projectId))}
              aria-label="Copiar la dirección del webhook"
              className="inline-flex items-center gap-1 px-3 rounded-md border border-border bg-card text-xs font-semibold hover:bg-muted">
              <Copy size={13} weight="bold" aria-hidden="true" /> Copiar
            </button>
          </div>
          </div>
        </details>

        <TestStatus data={data} />

        {/* Como va el cron. «Probar conexion» dice que la clave sirve AHORA;
            esto dice si los cobros estan entrando de verdad, que es otra
            pregunta y la que importa cuando no hay webhook. */}
        <EstadoDeLaSincronizacion projectId={projectId} />

        <div className="flex flex-wrap gap-2 pt-2 border-t border-border">
          <button onClick={save} disabled={saving}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 disabled:opacity-50">
            <FloppyDisk size={14} weight="bold" /> {saving ? 'Guardando…' : 'Guardar'}
          </button>
          <button onClick={test} disabled={testing || !data?.has_secret}
            title={!data?.has_secret ? 'Guarda primero el access token' : 'Probar conexión con Stripe'}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md border border-border bg-card text-sm font-semibold hover:bg-muted disabled:opacity-50">
            <PlugsConnected size={14} weight="bold" /> {testing ? 'Probando…' : 'Probar conexión'}
          </button>
          {data?.has_secret && (
            <button onClick={clear}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md border border-red-300 dark:border-red-900 bg-card text-sm font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 ml-auto">
              <Trash size={14} weight="bold" /> Eliminar
            </button>
          )}
        </div>
      </div>
      {loading && <div className="px-5 py-3 text-xs text-muted-foreground border-t border-border">Cargando…</div>}
    </div>
  );
}

// ─── Links de pago (Stripe, escritura) ────────────────────────────────────
// CRM#680, fase 1. La clave que podrá CREAR links de pago, en un hueco aparte de la
// de lectura del sondeo: si esta falla o se borra, los cobros siguen entrando.
// «Probar conexión» solo hace GET de un elemento; no crea nada en Stripe.
const PERMISOS_DE_LA_CLAVE: ReadonlyArray<{ clave: string; nombre: string; nivel: string }> = [
  { clave: 'payment_links', nombre: 'Payment Links', nivel: 'Escritura' },
  { clave: 'products', nombre: 'Products', nivel: 'Escritura' },
  { clave: 'prices', nombre: 'Prices', nivel: 'Escritura' },
  { clave: 'checkout_sessions', nombre: 'Checkout Sessions', nivel: 'Lectura' },
  // Fase 2: para ver y cambiar el webhook de la cuenta desde aquí. No se prueba
  // con «Probar conexión»: si falta, lo dice el bloque del webhook.
  { clave: 'webhook_endpoints', nombre: 'Webhook Endpoints', nivel: 'Escritura' },
];

type Permisos = Record<string, boolean | null>;

function StripeLinksCard({ projectId }: { projectId: number }) {
  const { can } = usePermission();
  const puedeEditar = can('integrations.edit');
  const puedeConfigurar = can('links_pago.configurar');
  const [data, setData] = useState<Integration | null>(null);
  const [loading, setLoading] = useState(true);
  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [permisos, setPermisos] = useState<Permisos | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await client.get<Integration>(`/integrations/stripe_links?projectId=${projectId}`);
      if (res.success) setData(res.data || EMPTY('stripe_links'));
    } catch {/* ignore */} finally { setLoading(false); }
  }, [projectId]);
  useEffect(() => { load(); setPermisos(null); }, [load]);

  async function save() {
    if (!apiKey.trim()) {
      toast({ title: 'Falta la clave', description: 'Pega la clave restringida (rk_…) que creó Diego para los links.', variant: 'destructive' });
      return;
    }
    setSaving(true);
    try {
      const res = await client.put<Integration>('/integrations', {
        projectId, provider: 'stripe_links', active: true, api_key: apiKey.trim(),
      });
      if (res.success) {
        setData(res.data);
        setApiKey('');
        setPermisos(null);
        toast({ title: 'Clave de links guardada', description: 'Queda cifrada. Pulsa «Probar conexión».' });
      }
    } catch (e: unknown) {
      const err = e as { data?: { error?: string }; message?: string };
      toast({ title: 'No se ha podido guardar', description: err?.data?.error || err?.message, variant: 'destructive' });
    } finally { setSaving(false); }
  }

  async function test() {
    setTesting(true);
    try {
      const res = await client.post<{ ok: boolean; message: string; permisos?: Permisos }>(`/integrations/stripe_links/test?projectId=${projectId}`);
      setPermisos(res.data?.permisos || null);
      if (res.success) toast({ title: '✓ Conexión OK', description: res.data?.message });
      else toast({ title: 'La prueba ha fallado', description: res.data?.message || 'Stripe no ha contestado.', variant: 'destructive' });
      await load();
    } catch (e: unknown) {
      const err = e as { data?: { error?: string } };
      toast({ title: 'La prueba ha fallado', description: err?.data?.error || 'Error de red', variant: 'destructive' });
    } finally { setTesting(false); }
  }

  async function clear() {
    if (!confirm('¿Quitar la clave de links de pago de este campus? La de lectura (tarjeta «Stripe») no se toca.')) return;
    try {
      await client.delete(`/integrations/stripe_links?projectId=${projectId}`);
      toast({ title: 'Clave de links quitada' });
      setData(EMPTY('stripe_links')); setApiKey(''); setPermisos(null);
    } catch (e: unknown) {
      const err = e as { message?: string };
      toast({ title: 'No se ha podido quitar', description: err?.message, variant: 'destructive' });
    }
  }

  const modo = data?.config_public?.modo;
  const restringida = String(data?.config_public?.restringida) === 'true';
  // Lo de la última prueba: el servidor lo guarda, así se ve también al volver.
  const vistos: Permisos | null = permisos
    ?? ((data?.config_public as unknown as { permisos?: Permisos | null } | undefined)?.permisos || null);

  return (
    <div className="bg-card border border-border rounded-lg overflow-hidden">
      <div className="px-5 py-4 border-b border-border flex items-start gap-3">
        <div className="w-10 h-10 rounded-lg bg-primary/10 text-primary flex items-center justify-center flex-shrink-0">
          <LinkSimple size={22} weight="duotone" />
        </div>
        <div className="flex-1 min-w-0">
          <h3 className="font-semibold text-base flex flex-wrap items-center gap-2">
            Links de pago
            {SOLO_EN_PRUEBAS && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-warning-soft text-warning-soft-foreground">PRUEBAS</span>
            )}
          </h3>
          <p className="text-xs text-muted-foreground">
            La clave con la que el CRM <strong>creará</strong> links de pago en la cuenta de Stripe de este campus.
            Va aparte de la de lectura de arriba, que no se toca. Con ella se crean los links desde la ficha del prospecto y de la venta.
          </p>
        </div>
        <StatusPill data={data} />
      </div>

      <div className="p-5 space-y-4">
        <div className="rounded-md border border-border bg-muted/30 p-3 text-xs space-y-2">
          <p className="font-semibold">Qué permisos tiene que llevar la clave restringida</p>
          <p className="text-muted-foreground">
            En <a href="https://dashboard.stripe.com/apikeys" target="_blank" rel="noopener noreferrer" className="text-primary inline-flex items-center gap-0.5 hover:underline">dashboard.stripe.com/apikeys <ArrowSquareOut size={10} weight="bold" /></a> →
            «Create restricted key». Primero en <strong>modo test</strong>. Todo lo demás, en <em>None</em>:
          </p>
          <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1">
            {PERMISOS_DE_LA_CLAVE.map((x) => {
              const visto = vistos ? vistos[x.clave] : undefined;
              return (
                <li key={x.clave} className="flex items-center gap-1.5">
                  {visto === true && <CheckCircle size={12} weight="fill" className="text-success flex-shrink-0" aria-hidden="true" />}
                  {visto === false && <WarningCircle size={12} weight="fill" className="text-destructive flex-shrink-0" aria-hidden="true" />}
                  {(visto === undefined || visto === null) && <MinusCircle size={12} className="text-muted-foreground flex-shrink-0" aria-hidden="true" />}
                  <span><strong>{x.nombre}</strong> · {x.nivel}</span>
                  {visto === true && <span className="text-success-soft-foreground">(la lee)</span>}
                  {visto === false && <span className="text-destructive-soft-foreground">(sin permiso)</span>}
                </li>
              );
            })}
          </ul>
          <p className="text-muted-foreground">
            Con cuotas harán falta también <em>Subscriptions</em> y <em>Subscription Schedules</em> con escritura.
            «Probar conexión» solo lee (no crea nada en Stripe), así que dice si cada permiso <strong>lee</strong>;
            la escritura se confirmará con el primer link de prueba.
          </p>
        </div>

        <div data-recorrido="links-clave">
          <label htmlFor={`stripe-links-key-${projectId}`} className="text-[11px] font-semibold text-muted-foreground mb-1 block">
            Clave restringida de escritura
            {data?.has_secret && (
              <span className="font-normal text-muted-foreground/80 ml-1">
                (actualmente: <code className="bg-muted px-1 rounded text-[10px]">{data.secret_preview}</code>
                {modo && <> · {modo === 'live' ? 'LIVE' : 'TEST'}{restringida ? ', restringida' : ', secreta'}</>}
                {' '}— deja vacío para no cambiar)
              </span>
            )}
          </label>
          <div className="relative">
            <input
              id={`stripe-links-key-${projectId}`}
              type={showKey ? 'text' : 'password'}
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              autoComplete="off"
              disabled={!puedeEditar}
              placeholder={data?.has_secret ? 'Sin cambios' : 'rk_test_… (primero en modo test)'}
              className="w-full h-10 pl-3 pr-10 rounded-md border border-border bg-card text-sm font-mono disabled:opacity-60"
            />
            <button type="button" onClick={() => setShowKey((v) => !v)} aria-label={showKey ? 'Ocultar la clave' : 'Ver la clave'}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground">
              {showKey ? <EyeSlash size={14} /> : <Eye size={14} />}
            </button>
          </div>
          {data?.has_secret && modo && !restringida && (
            <p className="text-[11px] text-warning-soft-foreground mt-1.5">
              Es la clave secreta de la cuenta (sk_…), con todos los permisos. Mejor una restringida solo para los links.
            </p>
          )}
        </div>

        {/* Las reglas del campus y el webhook de la cuenta (CRM#680, fase 2): solo quien configura. */}
        {puedeConfigurar && <ReglasDeLosLinks key={`reglas-${projectId}`} projectId={projectId} />}
        {puedeConfigurar && data?.has_secret && <WebhookDeLaCuentaBloque key={`webhook-${projectId}`} projectId={projectId} />}
        {/* Códigos promocionales de campaña (CRM#986): se crean en Stripe con la clave de arriba. */}
        {puedeConfigurar && data?.has_secret && <CodigosPromocionales key={`codigos-${projectId}`} projectId={projectId} />}

        <TestStatus data={data} />

        <div className="flex flex-wrap gap-2 pt-2 border-t border-border">
          <button onClick={save} disabled={saving || !puedeEditar}
            title={!puedeEditar ? 'Hace falta «Configurar integraciones»' : undefined}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 disabled:opacity-50">
            <FloppyDisk size={14} weight="bold" /> {saving ? 'Guardando…' : 'Guardar'}
          </button>
          <button onClick={test} disabled={testing || !data?.has_secret || !puedeEditar}
            title={!data?.has_secret ? 'Guarda primero la clave' : 'Probar la clave con Stripe (solo lee)'}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md border border-border bg-card text-sm font-semibold hover:bg-muted disabled:opacity-50">
            <PlugsConnected size={14} weight="bold" /> {testing ? 'Probando…' : 'Probar conexión'}
          </button>
          {data?.has_secret && puedeEditar && (
            <button onClick={clear}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md border border-destructive/30 bg-card text-sm font-semibold text-destructive hover:bg-destructive-soft ml-auto">
              <Trash size={14} weight="bold" /> Quitar
            </button>
          )}
        </div>
      </div>
      {loading && <div className="px-5 py-3 text-xs text-muted-foreground border-t border-border">Cargando…</div>}
    </div>
  );
}

// ─── Brevo ────────────────────────────────────────────────────────────────
function BrevoCard({ projectId }: { projectId: number }) {
  const [data, setData] = useState<Integration | null>(null);
  const [loading, setLoading] = useState(true);
  const [showHelp, setShowHelp] = useState(false);
  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [fromEmail, setFromEmail] = useState('');
  const [fromName, setFromName] = useState('');
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await client.get<Integration>(`/integrations/brevo?projectId=${projectId}`);
      if (res.success) {
        const d = res.data || EMPTY('brevo');
        setData(d);
        setFromEmail((d.config_public?.from_email as string) || '');
        setFromName((d.config_public?.from_name as string) || '');
      }
    } catch {/* ignore */} finally { setLoading(false); }
  }, [projectId]);
  useEffect(() => { load(); }, [load]);

  async function save() {
    setSaving(true);
    try {
      const body: Record<string, unknown> = {
        projectId, provider: 'brevo',
        // Siempre activa: no hay interruptor en pantalla, guardar una clave es
        // querer usarla. Con el valor anterior la fila se quedaba apagada y el
        // sincronizador de Stripe no la encontraba.
        active: true,
        config_public: {
          from_email: fromEmail.trim() || null,
          from_name: fromName.trim() || null,
        },
      };
      if (apiKey.trim()) body.api_key = apiKey.trim();
      const res = await client.put<Integration>('/integrations', body);
      if (res.success) {
        setData(res.data);
        setApiKey('');
        toast({ title: 'Brevo guardado', description: 'Credenciales cifradas en DB.' });
      }
    } catch (e: unknown) {
      const err = e as { data?: { error?: string }; message?: string };
      toast({ title: 'Error', description: err?.data?.error || err?.message, variant: 'destructive' });
    } finally { setSaving(false); }
  }

  async function test() {
    setTesting(true);
    try {
      const res = await client.post<{ ok: boolean; message: string; email?: string }>(`/integrations/brevo/test?projectId=${projectId}`);
      if (res.success) {
        toast({ title: '✓ Conexión OK', description: res.data?.message });
      } else {
        toast({ title: 'Test falló', description: (res as { error?: string }).error || 'Error desconocido', variant: 'destructive' });
      }
      await load();
    } catch (e: unknown) {
      const err = e as { data?: { error?: string } };
      toast({ title: 'Test falló', description: err?.data?.error || 'Error de red', variant: 'destructive' });
    } finally { setTesting(false); }
  }

  async function clear() {
    if (!confirm('¿Borrar las credenciales de Brevo de este proyecto?')) return;
    try {
      await client.delete(`/integrations/brevo?projectId=${projectId}`);
      toast({ title: 'Brevo eliminado' });
      setData(EMPTY('brevo')); setApiKey(''); setFromEmail(''); setFromName('');
    } catch (e: unknown) {
      const err = e as { message?: string };
      toast({ title: 'Error', description: err?.message, variant: 'destructive' });
    }
  }

  return (
    <div className="bg-card border border-border rounded-lg overflow-hidden">
      <div className="px-5 py-4 border-b border-border flex items-start gap-3">
        <div className="w-10 h-10 rounded-lg bg-emerald-100 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400 flex items-center justify-center flex-shrink-0">
          <EnvelopeSimple size={22} weight="duotone" />
        </div>
        <div className="flex-1">
          <h3 className="font-semibold text-base">Brevo (Sendinblue)</h3>
          <p className="text-xs text-muted-foreground">Enviar correos transaccionales: lead asignado, recordatorios, confirmación de pago.</p>
        </div>
        <StatusPill data={data} />
      </div>

      <div className="p-5 space-y-4">
        <button onClick={() => setShowHelp((v) => !v)}
          className="inline-flex items-center gap-1.5 text-xs text-primary hover:underline">
          <Question size={12} weight="bold" /> {showHelp ? 'Ocultar tutorial' : 'Cómo obtener mi API key de Brevo'}
        </button>
        {showHelp && (
          <div className="rounded-md border border-border bg-muted/30 p-3 text-xs space-y-2">
            <p className="font-semibold">Pasos para obtener tu API key:</p>
            <ol className="list-decimal list-inside space-y-1 pl-1 text-muted-foreground">
              <li>Entra a <a href="https://app.brevo.com/settings/keys/api" target="_blank" rel="noopener noreferrer" className="text-primary inline-flex items-center gap-0.5 hover:underline">app.brevo.com/settings/keys/api <ArrowSquareOut size={10} weight="bold" /></a></li>
              <li>Pulsa <strong>"Generar una nueva clave API"</strong>. Ponle un nombre que reconozcas (ej. "CRM ISEIH").</li>
              <li>Copia la clave generada (empieza por <code className="px-1 rounded bg-card">xkeysib-...</code>) y pégala abajo. <strong>Solo se muestra una vez.</strong></li>
              <li>Rellena <strong>From email</strong> con un correo verificado en tu cuenta Brevo (ej. <code className="px-1 rounded bg-card">noreply@iseih.com</code>). Para verificarlo, ve a Senders → Add domain.</li>
              <li>Rellena <strong>From name</strong> con el nombre que verán los destinatarios (ej. "ISEIH" o "CRM ISEIH").</li>
              <li>Guarda y pulsa <strong>"Probar conexión"</strong>. Si la cuenta responde, la API key es válida.</li>
            </ol>
            <p className="text-amber-700 dark:text-amber-400 pt-1">
              <strong>Importante:</strong> el correo de "From email" debe estar validado en Brevo, sino los envíos rebotarán.
            </p>
          </div>
        )}

        <div>
          <label className="text-[11px] font-semibold text-muted-foreground mb-1 block">
            API Key {data?.has_secret && <span className="font-normal text-muted-foreground/80 ml-1">(actualmente: <code className="bg-muted px-1 rounded text-[10px]">{data.secret_preview}</code> — deja vacío para no cambiar)</span>}
          </label>
          <div className="relative">
            <input
              type={showKey ? 'text' : 'password'}
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={data?.has_secret ? 'Sin cambios' : 'xkeysib-...'}
              className="w-full h-10 pl-3 pr-10 rounded-md border border-border bg-card text-sm font-mono"
            />
            <button type="button" onClick={() => setShowKey((v) => !v)}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground">
              {showKey ? <EyeSlash size={14} /> : <Eye size={14} />}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="text-[11px] font-semibold text-muted-foreground mb-1 block">From email *</label>
            <input type="email" value={fromEmail} onChange={(e) => setFromEmail(e.target.value)}
              placeholder="noreply@iseih.com"
              className="w-full h-10 px-3 rounded-md border border-border bg-card text-sm" />
          </div>
          <div>
            <label className="text-[11px] font-semibold text-muted-foreground mb-1 block">From name</label>
            <input value={fromName} onChange={(e) => setFromName(e.target.value)}
              placeholder="ISEIH"
              className="w-full h-10 px-3 rounded-md border border-border bg-card text-sm" />
          </div>
        </div>

        <TestStatus data={data} />

        <div className="flex flex-wrap gap-2 pt-2 border-t border-border">
          <button onClick={save} disabled={saving}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 disabled:opacity-50">
            <FloppyDisk size={14} weight="bold" /> {saving ? 'Guardando…' : 'Guardar'}
          </button>
          <button onClick={test} disabled={testing || !data?.has_secret}
            title={!data?.has_secret ? 'Guarda primero la API key' : 'Probar conexión con Brevo'}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md border border-border bg-card text-sm font-semibold hover:bg-muted disabled:opacity-50">
            <PlugsConnected size={14} weight="bold" /> {testing ? 'Probando…' : 'Probar conexión'}
          </button>
          {data?.has_secret && (
            <button onClick={clear}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md border border-red-300 dark:border-red-900 bg-card text-sm font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 ml-auto">
              <Trash size={14} weight="bold" /> Eliminar
            </button>
          )}
        </div>
      </div>
      {loading && <div className="px-5 py-3 text-xs text-muted-foreground border-t border-border">Cargando…</div>}
    </div>
  );
}

// ─── PayPal (#766) ─────────────────────────────────────────────────────────
// Los cobros de la cuenta PayPal Business del campus: el CRM los lee (sondeo
// cada 30 minutos y, si se da de alta, el webhook) y los registra en su venta.
// Solo lectura: con estas credenciales el CRM no cobra ni devuelve nada.
const EVENTOS_PAYPAL = [
  'PAYMENT.CAPTURE.COMPLETED', 'PAYMENT.CAPTURE.PENDING', 'PAYMENT.CAPTURE.DENIED',
  'PAYMENT.CAPTURE.REVERSED', 'PAYMENT.CAPTURE.REFUNDED', 'PAYMENT.SALE.COMPLETED',
] as const;

function urlWebhookPaypal(projectId: number): string {
  return apiPublicUrl(`/paypal-webhook/${projectId}`);
}

function PaypalSiEstaEncendido({ projectId }: { projectId: number }) {
  const [encendido, setEncendido] = useState(false);
  useEffect(() => {
    let vivo = true;
    client.get<{ paypal: boolean }>('/cobros-externos/estado')
      .then((r) => { if (vivo) setEncendido(!!r.data?.paypal); })
      .catch(() => { /* sin permiso o sin módulo: no se enseña */ });
    return () => { vivo = false; };
  }, []);
  return encendido ? <PaypalCard projectId={projectId} /> : null;
}

function PaypalCard({ projectId }: { projectId: number }) {
  const [data, setData] = useState<Integration | null>(null);
  const [loading, setLoading] = useState(true);
  const [showHelp, setShowHelp] = useState(false);
  const [clientId, setClientId] = useState('');
  const [secret, setSecret] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [modo, setModo] = useState<'live' | 'sandbox'>('live');
  const [webhookId, setWebhookId] = useState('');
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await client.get<Integration>(`/integrations/paypal?projectId=${projectId}`);
      if (res.success) {
        const d = res.data || EMPTY('paypal');
        setData(d);
        setClientId((d.config_public?.client_id as string) || '');
        setModo(d.config_public?.modo === 'sandbox' ? 'sandbox' : 'live');
        setWebhookId((d.config_public?.webhook_id as string) || '');
      }
    } catch {/* ignore */} finally { setLoading(false); }
  }, [projectId]);
  useEffect(() => { load(); }, [load]);

  async function save() {
    setSaving(true);
    try {
      const body: Record<string, unknown> = {
        projectId, provider: 'paypal', active: true,
        config_public: { client_id: clientId.trim(), modo, webhook_id: webhookId.trim() || null },
      };
      if (secret.trim()) body.api_key = secret.trim();
      const res = await client.put<Integration>('/integrations', body);
      if (res.success) {
        setData(res.data || null);
        setSecret('');
        toast({ title: 'PayPal guardado', description: 'El secreto queda cifrado en la base.' });
      }
    } catch (e: unknown) {
      const err = e as { data?: { error?: string }; message?: string };
      toast({ title: 'Error', description: err?.data?.error || err?.message, variant: 'destructive' });
    } finally { setSaving(false); }
  }

  async function test() {
    setTesting(true);
    try {
      const res = await client.post<{ ok: boolean; message: string }>(`/integrations/paypal/test?projectId=${projectId}`);
      if (res.success) toast({ title: '✓ Conexión OK', description: res.data?.message });
      else toast({ title: 'Test falló', description: res.data?.message || 'Error desconocido', variant: 'destructive' });
      await load();
    } catch (e: unknown) {
      const err = e as { data?: { error?: string } };
      toast({ title: 'Test falló', description: err?.data?.error || 'Error de red', variant: 'destructive' });
    } finally { setTesting(false); }
  }

  async function clear() {
    if (!confirm('¿Borrar las credenciales de PayPal de este campus? Los cobros ya registrados se quedan.')) return;
    try {
      await client.delete(`/integrations/paypal?projectId=${projectId}`);
      toast({ title: 'PayPal eliminado' });
      setData(EMPTY('paypal')); setSecret(''); setClientId(''); setWebhookId('');
    } catch (e: unknown) {
      const err = e as { message?: string };
      toast({ title: 'Error', description: err?.message, variant: 'destructive' });
    }
  }

  return (
    <div className="bg-card border border-border rounded-lg overflow-hidden">
      <div className="px-5 py-4 border-b border-border flex items-start gap-3">
        <div className="w-10 h-10 rounded-lg bg-info-soft text-info-soft-foreground flex items-center justify-center flex-shrink-0">
          <CreditCard size={22} weight="duotone" />
        </div>
        <div className="flex-1">
          <h3 className="font-semibold text-base flex items-center gap-2">PayPal</h3>
          <p className="text-xs text-muted-foreground">Los cobros de la cuenta PayPal Business de este campus entran solos en su venta (por el correo del cliente o la referencia «venta-N»).</p>
        </div>
        <StatusPill data={data} />
      </div>

      <div className="p-5 space-y-4">
        <button onClick={() => setShowHelp((v) => !v)}
          className="inline-flex items-center gap-1.5 text-xs text-primary hover:underline">
          <Question size={12} weight="bold" /> {showHelp ? 'Ocultar tutorial' : 'Cómo sacar las credenciales de PayPal'}
        </button>
        {showHelp && (
          <div className="rounded-md border border-border bg-muted/30 p-3 text-xs space-y-2">
            <ol className="list-decimal list-inside space-y-1 pl-1 text-muted-foreground">
              <li>Entra con la cuenta <strong>Business</strong> del campus en <a href="https://developer.paypal.com/dashboard/applications/live" target="_blank" rel="noopener noreferrer" className="text-primary inline-flex items-center gap-0.5 hover:underline">developer.paypal.com <ArrowSquareOut size={10} weight="bold" /></a> → <strong>Apps &amp; Credentials</strong>, en modo <strong>Live</strong>.</li>
              <li>Crea una aplicación REST (por ejemplo «CRM»). Copia su <strong>Client ID</strong> y su <strong>Secret</strong>.</li>
              <li>En la aplicación, activa <strong>Transaction search</strong> (la lectura de movimientos). Sin eso, el sondeo no ve nada.</li>
              <li>Opcional, para no esperar al sondeo: en la misma aplicación, <strong>Add webhook</strong> con la dirección de abajo y los eventos de la lista. Copia el <strong>Webhook ID</strong> que te da y pégalo aquí.</li>
              <li>Guarda y pulsa <strong>Probar conexión</strong>.</li>
            </ol>
            <div>
              <p className="font-semibold">Dirección del webhook</p>
              <code className="block mt-1 px-2 py-1 rounded bg-card break-all">{urlWebhookPaypal(projectId)}</code>
            </div>
            <div>
              <p className="font-semibold">Eventos</p>
              <p className="text-muted-foreground">{EVENTOS_PAYPAL.join(', ')}</p>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="text-[11px] font-semibold text-muted-foreground mb-1 block">Client ID *</label>
            <input value={clientId} onChange={(e) => setClientId(e.target.value)}
              className="w-full h-10 px-3 rounded-md border border-border bg-card text-sm font-mono" />
          </div>
          <div>
            <label className="text-[11px] font-semibold text-muted-foreground mb-1 block">Modo</label>
            <select value={modo} onChange={(e) => setModo(e.target.value === 'sandbox' ? 'sandbox' : 'live')}
              className="w-full h-10 px-3 rounded-md border border-border bg-card text-sm">
              <option value="live">Live (cobros de verdad)</option>
              <option value="sandbox">Sandbox (pruebas de PayPal)</option>
            </select>
          </div>
        </div>
        <div>
          <label className="text-[11px] font-semibold text-muted-foreground mb-1 block">
            Secret {data?.has_secret && <span className="font-normal text-muted-foreground/80 ml-1">(actualmente: <code className="bg-muted px-1 rounded text-[10px]">{data.secret_preview}</code> — deja vacío para no cambiar)</span>}
          </label>
          <div className="relative">
            <input type={showKey ? 'text' : 'password'} value={secret} onChange={(e) => setSecret(e.target.value)}
              placeholder={data?.has_secret ? 'Sin cambios' : 'El Secret de la aplicación REST'}
              className="w-full h-10 pl-3 pr-10 rounded-md border border-border bg-card text-sm font-mono" />
            <button type="button" onClick={() => setShowKey((v) => !v)}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground">
              {showKey ? <EyeSlash size={14} /> : <Eye size={14} />}
            </button>
          </div>
        </div>
        <div>
          <label className="text-[11px] font-semibold text-muted-foreground mb-1 block">Webhook ID (opcional)</label>
          <input value={webhookId} onChange={(e) => setWebhookId(e.target.value)} placeholder="Sin webhook: solo el sondeo"
            className="w-full h-10 px-3 rounded-md border border-border bg-card text-sm font-mono" />
        </div>

        <TestStatus data={data} />

        <div className="flex flex-wrap gap-2 pt-2 border-t border-border">
          <button onClick={save} disabled={saving || !clientId.trim() || (!data?.has_secret && !secret.trim())}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 disabled:opacity-50">
            <FloppyDisk size={14} weight="bold" /> {saving ? 'Guardando…' : 'Guardar'}
          </button>
          <button onClick={test} disabled={testing || !data?.has_secret}
            title={!data?.has_secret ? 'Guarda primero las credenciales' : 'Probar conexión con PayPal'}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md border border-border bg-card text-sm font-semibold hover:bg-muted disabled:opacity-50">
            <PlugsConnected size={14} weight="bold" /> {testing ? 'Probando…' : 'Probar conexión'}
          </button>
          {data?.has_secret && (
            <button onClick={clear}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md border border-destructive/30 bg-card text-sm font-semibold text-destructive hover:bg-destructive-soft ml-auto">
              <Trash size={14} weight="bold" /> Eliminar
            </button>
          )}
        </div>
      </div>
      {loading && <div className="px-5 py-3 text-xs text-muted-foreground border-t border-border">Cargando…</div>}
    </div>
  );
}

// ─── Campus (Moodle) ───────────────────────────────────────────────────────
// Consultas de alumnos (#187): el campus del proyecto. La dirección va en
// config_public.url y el token, cifrado, como las demás claves. Con él, el CRM
// comprueba que el correo de cada tutor es usuario del campus.
function MoodleCard({ projectId, alCambiar }: { projectId: number; alCambiar: () => void }) {
  // El plugin del CRM: en /staging y en local, o si el servidor lo tiene aprobado (#517).
  // El estado del plugin solo lo da el servidor a quien gestiona las consultas: a quien solo mira
  // las integraciones no se le pide (daba 403) ni se le manda a un botón que no tiene.
  const { can } = usePermission();
  const pluginEncendido = usePluginMoodle();
  const pluginMoodle = pluginEncendido && can('consultas.gestionar');
  const [data, setData] = useState<Integration | null>(null);
  const [loading, setLoading] = useState(true);
  const [showHelp, setShowHelp] = useState(false);
  const [token, setToken] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [url, setUrl] = useState('');
  // #188: leer las consultas de los alumnos de este campus.
  const [consultas, setConsultas] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  // CRM#925: lo que dijo la última prueba de las 12 funciones (lo guarda el servidor).
  const funcionesProbadas = data?.config_public?.funciones as unknown as FuncionesProbadas | null | undefined;
  const consultasGuardadas = String(data?.config_public?.consultas) === 'true';
  const faltas = data?.last_test_status === 'success' ? faltasDeFunciones(funcionesProbadas, consultasGuardadas) : [];
  // CRM#1253: el campus rechaza el token (lo apunta el servidor tras dos fallos seguidos).
  const rechazo = tokenRechazadoDe(data);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await client.get<Integration>(`/integrations/moodle?projectId=${projectId}`);
      if (res.success) {
        const d = res.data || EMPTY('moodle');
        setData(d);
        setUrl((d.config_public?.url as string) || '');
        setConsultas(String(d.config_public?.consultas) === 'true');
      }
    } catch {/* ignore */} finally { setLoading(false); }
  }, [projectId]);
  useEffect(() => { load(); }, [load]);
  const alConectar = useCallback(() => { load(); alCambiar(); }, [load, alCambiar]);

  async function save() {
    if (!url.trim()) {
      toast({ title: 'Falta la dirección del campus', description: 'Escríbela en «Dirección del campus» (por ejemplo, https://iseie.com/campus).', variant: 'destructive' });
      return;
    }
    if (!data?.has_secret && !token.trim()) {
      toast({ title: 'Falta el token', description: 'Pega en «Token del campus» el token del servicio web del Moodle.', variant: 'destructive' });
      return;
    }
    setSaving(true);
    try {
      const body: Record<string, unknown> = {
        projectId, provider: 'moodle', active: true,
        config_public: { url: url.trim(), consultas },
      };
      if (token.trim()) body.api_key = token.trim();
      const res = await client.put<Integration>('/integrations', body);
      if (res.success) {
        setData(res.data);
        setUrl((res.data?.config_public?.url as string) || url.trim());
        setToken('');
        alCambiar();
        toast({ title: 'Campus guardado', description: 'El token queda cifrado. Pulsa «Probar conexión».' });
      }
    } catch (e: unknown) {
      const err = e as { data?: { error?: string }; message?: string };
      toast({ title: 'No se ha podido guardar', description: err?.data?.error || err?.message, variant: 'destructive' });
    } finally { setSaving(false); }
  }

  async function test() {
    setTesting(true);
    try {
      const res = await client.post<{ ok: boolean; message: string; aviso?: boolean }>(`/integrations/moodle/test?projectId=${projectId}`);
      if (res.success && res.data?.aviso) {
        // CRM#925: el token vale, pero al servicio le faltan funciones (la lista, en la tarjeta).
        toast({ title: 'Conecta, pero faltan funciones', description: res.data?.message });
      } else if (res.success) {
        toast({ title: '✓ Conexión OK', description: res.data?.message });
      } else {
        toast({ title: 'La prueba ha fallado', description: res.data?.message || (res as { error?: string }).error || 'El campus no ha contestado.', variant: 'destructive' });
      }
      await load();
      alCambiar();
    } catch (e: unknown) {
      const err = e as { data?: { error?: string } };
      toast({ title: 'La prueba ha fallado', description: err?.data?.error || 'Error de red', variant: 'destructive' });
    } finally { setTesting(false); }
  }

  async function clear() {
    if (!confirm('¿Quitar el campus (Moodle) de este proyecto? Se dejará de comprobar a sus tutores.')) return;
    try {
      await client.delete(`/integrations/moodle?projectId=${projectId}`);
      toast({ title: 'Campus quitado' });
      setData(EMPTY('moodle')); setToken(''); setUrl('');
      alCambiar();
    } catch (e: unknown) {
      const err = e as { message?: string };
      toast({ title: 'No se ha podido quitar', description: err?.message, variant: 'destructive' });
    }
  }

  return (
    <div className="bg-card border border-border rounded-lg overflow-hidden">
      <div className="px-5 py-4 border-b border-border flex items-start gap-3">
        <div className="w-10 h-10 rounded-lg bg-blue-100 dark:bg-blue-950/30 text-blue-700 dark:text-blue-400 flex items-center justify-center flex-shrink-0">
          <GraduationCap size={22} weight="duotone" />
        </div>
        <div className="flex-1">
          <h3 className="font-semibold text-base">Campus (Moodle)</h3>
          <p className="text-xs text-muted-foreground">Consultas de alumnos: comprobar que cada tutor es usuario del campus de este proyecto.</p>
        </div>
        <StatusPill data={data} aviso={faltas.length > 0} sinConexion={!!rechazo} />
      </div>

      <div className="p-5 space-y-4">
        {rechazo && <TokenRechazado rechazo={rechazo} conPlugin={pluginMoodle} verTutorial={() => setShowHelp(true)} />}
        {/* Lo fácil primero: con el plugin, instalar y pegar un código (#406). En producción,
            solo con PLUGIN_MOODLE_EN_PRODUCCION=1 en el servidor (`shared/lib/pluginMoodle`). */}
        {pluginMoodle && (
          <>
            <PluginDelCrm projectId={projectId} alConectar={alConectar} />
            <p className="text-xs font-semibold text-muted-foreground">O, sin el plugin, a mano:</p>
          </>
        )}
        <button onClick={() => setShowHelp((v) => !v)}
          className="inline-flex items-center gap-1.5 text-xs text-primary hover:underline">
          <Question size={12} weight="bold" /> {showHelp ? 'Ocultar tutorial' : 'Cómo obtener el token del campus'}
        </button>
        {showHelp && (
          <div className="rounded-md border border-border bg-muted/30 p-3 text-xs space-y-2">
            <p className="font-semibold">En el Moodle del campus, con un usuario administrador:</p>
            <ol className="list-decimal list-inside space-y-1 pl-1 text-muted-foreground">
              <li><strong>Administración del sitio → Servidor → Servicios web</strong>: que estén habilitados los servicios web y el protocolo <strong>REST</strong>.</li>
              <li><strong>Servicios externos → Agregar</strong>: un servicio para el CRM, habilitado.</li>
              <li>
                En ese servicio, <strong>Funciones → Agregar</strong> estas {TOTAL_FUNCIONES_MOODLE}. Todas solo leen:
                <ul className="mt-1 mb-1 space-y-1.5 pl-4" data-testid="moodle-funciones-tutorial">
                  {GRUPOS_DE_FUNCIONES_MOODLE.map((g) => (
                    <li key={g.clave}>
                      <span className="font-semibold text-foreground">{g.titulo}</span> — {g.para}:
                      <span className="flex flex-wrap gap-1 mt-0.5">
                        {g.funciones.map((f) => <code key={f} className="px-1 rounded bg-card break-all">{f}</code>)}
                      </span>
                    </li>
                  ))}
                </ul>
              </li>
              <li>En el mismo servicio, <strong>Editar → Mostrar más…</strong> y marca <strong>«Puede descargar archivos»</strong>: sin ella, las entregas de los alumnos no se abren en «Mi campus».</li>
              <li><strong>Administrar tokens → Crear token</strong> para ese servicio y cópialo.</li>
              <li>Pega abajo la dirección del campus y el token, guarda y pulsa <strong>«Probar conexión»</strong>.</li>
            </ol>
          </div>
        )}

        <div>
          <label htmlFor={`moodle-url-${projectId}`} className="text-[11px] font-semibold text-muted-foreground mb-1 block">Dirección del campus *</label>
          <input id={`moodle-url-${projectId}`} value={url} onChange={(e) => setUrl(e.target.value)} autoComplete="off"
            placeholder="https://iseie.com/campus"
            className="w-full h-10 px-3 rounded-md border border-border bg-card text-sm" />
        </div>

        <div>
          <label htmlFor={`moodle-token-${projectId}`} className="text-[11px] font-semibold text-muted-foreground mb-1 block">
            Token del campus * {data?.has_secret && <span className="font-normal text-muted-foreground/80 ml-1">(actualmente: <code className="bg-muted px-1 rounded text-[10px]">{data.secret_preview}</code> — deja vacío para no cambiar)</span>}
          </label>
          <div className="relative">
            <input
              id={`moodle-token-${projectId}`}
              type={showKey ? 'text' : 'password'}
              value={token}
              onChange={(e) => setToken(e.target.value)}
              autoComplete="off"
              placeholder={data?.has_secret ? 'Sin cambios' : 'El token del servicio web'}
              className="w-full h-10 pl-3 pr-10 rounded-md border border-border bg-card text-sm font-mono"
            />
            <button type="button" onClick={() => setShowKey((v) => !v)} aria-label={showKey ? 'Ocultar el token' : 'Ver el token'}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground">
              {showKey ? <EyeSlash size={14} /> : <Eye size={14} />}
            </button>
          </div>
        </div>

        <div className="rounded-md border border-border p-3 space-y-1">
          <label className="flex items-center gap-2 text-sm font-semibold">
            <input type="checkbox" checked={consultas} onChange={(e) => setConsultas(e.target.checked)} />
            Leer las consultas de este campus
          </label>
          <p className="text-xs text-muted-foreground">
            Cada 5 minutos el CRM lee los mensajes que los alumnos escriben a sus tutores en el campus y los pone en «Consultas».
            Solo lo escrito desde que se marca (no el historial). El token tiene que poder leer los mensajes de todos
            (usuario administrador) y su servicio, tener <code>core_message_get_conversations</code> y <code>core_message_get_conversation_messages</code>,
            y para «Alumnos sin mensajes», <code>core_enrol_get_users_courses</code> y <code>core_enrol_get_enrolled_users</code>.
            «Probar conexión» dice cuáles faltan, de estas y de las demás.
          </p>
          {consultas && data?.config_public?.consultas_desde && (
            <p className="text-xs text-muted-foreground">Leyendo desde el {fmt(String(data.config_public.consultas_desde))}.</p>
          )}
        </div>

        {/* CRM#1113, fase 2: la categoría de cada tipo para «Crear en Moodle» en Formaciones. */}
        {data?.has_secret && <CategoriasFormacionesMoodle projectId={projectId} />}
        {/* CRM-ISEIE#1001 (gemela de CRM#1393): qué roles del curso cuentan como tutora en este campus (manda sobre el .env). */}
        {data?.has_secret && <RolesDeTutoraMoodle projectId={projectId} />}

        <TestStatus data={data} aviso={faltas.length > 0} />
        {funcionesProbadas?.grupos && (
          <FuncionesDelServicio funciones={funcionesProbadas} consultas={consultasGuardadas} />
        )}

        <div className="flex flex-wrap gap-2 pt-2 border-t border-border">
          <button onClick={save} disabled={saving}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 disabled:opacity-50">
            <FloppyDisk size={14} weight="bold" /> {saving ? 'Guardando…' : 'Guardar'}
          </button>
          <button onClick={test} disabled={testing || !data?.has_secret}
            title={!data?.has_secret ? 'Guarda primero el token' : 'Probar la conexión con el campus'}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md border border-border bg-card text-sm font-semibold hover:bg-muted disabled:opacity-50">
            <PlugsConnected size={14} weight="bold" /> {testing ? 'Probando…' : 'Probar conexión'}
          </button>
          {data?.has_secret && (
            <button onClick={clear}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md border border-red-300 dark:border-red-900 bg-card text-sm font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 ml-auto">
              <Trash size={14} weight="bold" /> Quitar
            </button>
          )}
        </div>
      </div>
      {loading && <div className="px-5 py-3 text-xs text-muted-foreground border-t border-border">Cargando…</div>}
    </div>
  );
}

// ─── Plugin del CRM en el Moodle (#679) ───────────────────────────────────
interface EstadoPlugin {
  configurado: boolean;
  activo: boolean;
  ultimo_aviso_at: string | null;
  clave_desde: string | null;
  ruta: string;
  /** El repaso de cada 15 minutos (plugin 1.8.0). */
  sincronizado_at?: string | null;
  sincronizacion_error?: string | null;
  version_plugin?: string | null;
  /** El Moodle se ha quedado con una actualización pendiente (Campus-Moodle#24, plugin 1.12.0). */
  actualizacion_pendiente?: {
    version_disco?: string;
    version_bd?: string;
    pendientes?: string;
    desde?: string;
    explicacion?: string;
  } | null;
}

/**
 * Conectar el campus con el plugin `local_crm`, como Certifex: se instala el plugin
 * en el Moodle y se pega UN código. El plugin crea su token y se presenta al CRM, que
 * guarda la conexión (dirección, token, «Leer las consultas») y le da su clave. Aquí
 * se genera el código y se ve si el campus está avisando.
 */
function PluginDelCrm({ projectId, alConectar }: { projectId: number; alConectar: () => void }) {
  const [estado, setEstado] = useState<EstadoPlugin | null>(null);
  const [codigo, setCodigo] = useState<{ codigo: string; expira_at: string } | null>(null);
  const [trabajando, setTrabajando] = useState(false);
  // La ruta pide `consultas.gestionar`: sin él (una project manager que solo ve
  // Integraciones) no se pregunta, en vez de recibir un 403 en cada visita.
  const { can } = usePermission();
  const gestiona = can('consultas.gestionar');

  const cargar = useCallback(async () => {
    if (!gestiona) return;
    try {
      const res = await client.get<EstadoPlugin>(`/consultas/campus/${projectId}/plugin`);
      if (res.success) setEstado(res.data);
    } catch {/* sin permiso: no se enseña */}
  }, [projectId, gestiona]);
  useEffect(() => { setCodigo(null); cargar(); }, [cargar]);

  // Mientras hay un código a la vista, se mira cada 5 s si el campus ya se ha conectado.
  useEffect(() => {
    if (!codigo) return undefined;
    const t = setInterval(async () => {
      const res = await client.get<EstadoPlugin>(`/consultas/campus/${projectId}/plugin`).catch(() => null);
      if (res?.success && res.data.activo && res.data.clave_desde && (!estado?.clave_desde || res.data.clave_desde !== estado.clave_desde)) {
        setEstado(res.data); setCodigo(null);
        toast({ title: 'Campus conectado', description: 'El plugin ya está avisando al CRM.' });
        alConectar();
      }
    }, 5000);
    return () => clearInterval(t);
  }, [codigo, projectId, estado?.clave_desde, alConectar]);

  async function generar() {
    setTrabajando(true);
    try {
      const res = await client.post<{ codigo: string; expira_at: string }>(`/consultas/campus/${projectId}/plugin/codigo`);
      if (res.success) setCodigo(res.data);
    } catch (e: unknown) {
      const err = e as { data?: { error?: string }; message?: string };
      toast({ title: 'No se ha podido generar el código', description: err?.data?.error || err?.message, variant: 'destructive' });
    } finally { setTrabajando(false); }
  }

  async function apagar() {
    if (!confirm('El CRM dejará de aceptar los avisos de este campus y las respuestas volverán a necesitar el token de cada tutora. ¿Seguir?')) return;
    setTrabajando(true);
    try {
      const res = await client.delete<EstadoPlugin>(`/consultas/campus/${projectId}/plugin`);
      if (res.success) { setEstado(res.data); setCodigo(null); }
    } finally { setTrabajando(false); }
  }

  if (!estado) return null;
  const conectado = estado.activo;
  const pendiente = estado.actualizacion_pendiente || null;
  return (
    <div className="space-y-3 rounded-lg border border-border p-4" data-testid="plugin-del-crm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">Plugin del CRM <EtiquetaEnPruebas /></p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Los mensajes del campus llegan al momento y las tutoras contestan desde el CRM.
          </p>
        </div>
        {conectado ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-success-soft px-2 py-1 text-[11px] font-bold text-success-soft-foreground">
            <CheckCircle size={12} weight="fill" aria-hidden />
            {estado.ultimo_aviso_at ? `Conectado · último aviso ${fmt(estado.ultimo_aviso_at)}` : 'Conectado · sin mensajes todavía'}
          </span>
        ) : (
          <span className="rounded-full bg-muted px-2 py-1 text-[11px] font-bold text-muted-foreground">Sin conectar</span>
        )}
      </div>
      {conectado && pendiente && (
        // Campus-Moodle#24: el Moodle espera a que un administrador complete una actualización.
        <div role="alert" data-testid="actualizacion-pendiente"
          className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive-soft p-3 text-destructive-soft-foreground">
          <WarningCircle size={16} weight="fill" className="mt-0.5 shrink-0 text-destructive" aria-hidden />
          <div className="min-w-0 text-xs">
            <p className="font-semibold">
              Actualización pendiente en el Moodle{pendiente.desde ? ` · desde ${fmt(pendiente.desde)}` : ''}
            </p>
            <p className="mt-1 break-words">{pendiente.explicacion}</p>
          </div>
        </div>
      )}
      {conectado && (estado.sincronizado_at || estado.sincronizacion_error) && (
        <p className={`mt-2 text-xs ${estado.sincronizacion_error ? 'text-destructive' : 'text-muted-foreground'}`}>
          {estado.sincronizacion_error
            ? <>{estado.sincronizacion_error}{estado.sincronizado_at ? ` · último repaso bueno ${fmt(estado.sincronizado_at)}` : ''}</>
            : <>{pendiente ? 'Repasado' : 'Al día · repasado'} {fmt(estado.sincronizado_at!)}{estado.version_plugin ? ` · plugin ${estado.version_plugin}` : ''}</>}
        </p>
      )}

      {codigo ? (
        <div className="space-y-2 rounded-md bg-muted/60 p-3">
          <ol className="list-decimal space-y-1 pl-4 text-xs text-foreground">
            <li>Instala el plugin <code>local_crm</code> en el Moodle (Extensiones › Instalar complementos, con el ZIP).</li>
            <li>En el Moodle: <strong>Extensiones › Extensiones locales › Conectar con el CRM</strong>.</li>
            <li>Pega este código y pulsa <strong>Conectar</strong>. Nada más.</li>
          </ol>
          <div className="flex items-start gap-2">
            <code className="min-w-0 flex-1 break-all rounded border border-border bg-card px-2 py-1.5 text-[11px] leading-5" data-testid="codigo-de-conexion">{codigo.codigo}</code>
            <button type="button"
              onClick={() => navigator.clipboard?.writeText(codigo.codigo).then(() => toast({ title: 'Código copiado' }), () => {})}
              className="inline-flex h-8 shrink-0 items-center rounded-md bg-primary px-3 text-xs font-semibold text-primary-foreground hover:bg-primary/90">
              Copiar
            </button>
          </div>
          <p className="text-[11px] text-muted-foreground">
            Sirve una vez y caduca el {fmt(codigo.expira_at)}. Esta pantalla avisa sola cuando el campus se conecte.
          </p>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={generar} disabled={trabajando}
            className="inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-3 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50">
            <PlugsConnected size={14} weight="bold" aria-hidden /> {conectado ? 'Volver a conectar' : 'Conectar campus'}
          </button>
          {conectado && (
            <button type="button" onClick={apagar} disabled={trabajando}
              className="inline-flex h-9 items-center rounded-md border border-destructive/30 bg-card px-3 text-sm font-semibold text-destructive hover:bg-destructive-soft disabled:opacity-50">
              Desconectar
            </button>
          )}
        </div>
      )}
    </div>
  );
}

// ─── El campus rechaza el token (CRM#1253) ────────────────────────────────
/** Lo que apunta el servidor en `config_public.token_rechazado`. Nunca lleva el token. */
interface RechazoDelToken {
  desde?: string;
  fallos?: number;
  ultimo_at?: string;
  proximo_at?: string | null;
  codigo?: string;
}

/** Con dos fallos seguidos el servidor lo da por cierto (y avisa en la campana). Uno solo, no. */
const FALLOS_PARA_DARLO_POR_CIERTO = 2;

function tokenRechazadoDe(data: Integration | null): RechazoDelToken | null {
  const r = data?.config_public?.token_rechazado as unknown as RechazoDelToken | undefined;
  return r && typeof r === 'object' && (r.fallos ?? 0) >= FALLOS_PARA_DARLO_POR_CIERTO ? r : null;
}

/** Lo que contestó Moodle, en cristiano (nada de claves internas). */
function queDijoMoodle(codigo?: string): string {
  if (codigo === 'tokenexpired') return 'El token ha caducado.';
  if (codigo === 'invalidlogin') return 'Moodle rechazó el acceso del servicio del CRM.';
  return 'El token no es válido: se ha revocado, ha caducado o se cambió en el campus.';
}

/**
 * Cuándo vuelve a probar. Pasada la espera ya no hay fecha que dar: lo hace la próxima tarea
 * que lea el campus (antes decía «no antes de 03 dic» el 04/12, revisión de Novedades).
 */
export function proximoIntento(proximoAt?: string | null, ahora: Date = new Date()): string {
  if (!proximoAt) return 'Cuando se renueve el token';
  if (new Date(proximoAt) <= ahora) return 'En la próxima lectura del campus';
  return `No antes de ${fmt(proximoAt)}`;
}

/**
 * «Sin conexión: el token no vale». Desde cuándo, el último error, cuándo vuelve a probar y cómo renovarlo: lo mismo que
 * hace falta para conectar un campus (el plugin con su código, o el token a mano), no otro flujo.
 * El aviso de la campana lleva aquí (`?campus=N&seccion=moodle`) y se retira solo al volver a valer.
 */
function TokenRechazado({ rechazo, conPlugin, verTutorial }: { rechazo: RechazoDelToken; conPlugin: boolean; verTutorial: () => void }) {
  const datos: Array<[string, string]> = [
    ['Desde', rechazo.desde ? fmt(rechazo.desde) : 'Hace un tiempo'],
    ['Último error', queDijoMoodle(rechazo.codigo)],
    ['Último intento', rechazo.ultimo_at ? fmt(rechazo.ultimo_at) : '—'],
    ['Próximo intento', proximoIntento(rechazo.proximo_at)],
  ];
  return (
    <div role="alert" data-testid="token-rechazado"
      className="rounded-md border border-destructive/30 bg-destructive-soft p-3 text-destructive-soft-foreground">
      <div className="flex items-start gap-2">
        <WarningCircle size={16} weight="fill" className="mt-0.5 shrink-0 text-destructive" aria-hidden />
        <div className="min-w-0 text-xs space-y-2">
          <p className="font-semibold">Sin conexión: el token no vale</p>
          <p className="break-words">
            El CRM no puede entrar al Moodle de este campus, así que <strong>no lee sus consultas ni su campus</strong>. Espera cada vez más entre intentos para no llenar el registro de Moodle.
          </p>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
            {datos.map(([k, v]) => (
              <Fragment key={k}>
                <dt className="font-semibold">{k}</dt>
                <dd className="min-w-0 break-words">{v}</dd>
              </Fragment>
            ))}
          </dl>
          <p className="font-semibold">Qué hacer: renovar el token</p>
          <ol className="list-decimal pl-4 space-y-1">
            {conPlugin && (
              <li>Con el plugin del CRM: pulsa <strong>«Volver a conectar»</strong> en «Plugin del CRM» (más abajo) y pega el código en el Moodle (Extensiones › Extensiones locales › Conectar con el CRM).</li>
            )}
            <li>
              {conPlugin ? 'O a mano: en' : 'En'} el Moodle, <strong>Administración del sitio › Servidor › Servicios web › Administrar tokens</strong>, crea un token para el servicio del CRM{' '}
              (<button type="button" onClick={verTutorial} className="underline">ver el tutorial</button>).
            </li>
            <li>Pégalo en <strong>«Token del campus»</strong>, pulsa <strong>«Guardar»</strong> y después <strong>«Probar conexión»</strong>.</li>
          </ol>
          <p>Cuando el token vuelva a valer, este aviso y el de la campana se retiran solos.</p>
        </div>
      </div>
    </div>
  );
}

// ─── UI helpers ───────────────────────────────────────────────────────────
// `aviso` (CRM#925, solo Moodle): la prueba fue bien, pero al servicio del token le
// faltan funciones. No es verde: «Mi campus» o las notas saldrían vacías.
function StatusPill({ data, aviso = false, sinConexion = false }: { data: Integration | null; aviso?: boolean; sinConexion?: boolean }) {
  if (!data?.has_secret) return (
    <span className="text-[10px] font-bold px-2 py-1 rounded-full bg-muted text-muted-foreground">
      Sin configurar
    </span>
  );
  // CRM#1253: lo último que sabemos es que el campus no acepta el token, pase lo que pase con la última prueba.
  if (sinConexion) return (
    <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-1 rounded-full bg-destructive-soft text-destructive-soft-foreground whitespace-nowrap">
      <WarningCircle size={10} weight="fill" /> Sin conexión: el token no vale
    </span>
  );
  if (data.last_test_status === 'success' && aviso) return (
    <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-1 rounded-full bg-warning-soft text-warning-soft-foreground whitespace-nowrap">
      <WarningCircle size={10} weight="fill" /> Faltan funciones
    </span>
  );
  if (data.last_test_status === 'success') return (
    <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-1 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-400">
      <CheckCircle size={10} weight="fill" /> Conectado
    </span>
  );
  if (data.last_test_status === 'error') return (
    <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-1 rounded-full bg-red-100 text-red-800 dark:bg-red-950/30 dark:text-red-400">
      <WarningCircle size={10} weight="fill" /> Error
    </span>
  );
  return (
    <span className="text-[10px] font-bold px-2 py-1 rounded-full bg-blue-100 text-blue-800 dark:bg-blue-950/30 dark:text-blue-400">
      Guardado · sin probar
    </span>
  );
}

function TestStatus({ data, aviso = false }: { data: Integration | null; aviso?: boolean }) {
  if (!data?.last_test_at) return null;
  const ok = data.last_test_status === 'success';
  const color = ok && aviso ? 'bg-warning-soft text-warning-soft-foreground'
    : ok ? 'bg-emerald-50 dark:bg-emerald-950/20 text-emerald-800 dark:text-emerald-400' : 'bg-red-50 dark:bg-red-950/20 text-red-800 dark:text-red-400';
  return (
    <div className={`text-xs p-2 rounded-md ${color}`}>
      <div className="flex items-center gap-1.5">
        {ok && !aviso ? <CheckCircle size={12} weight="fill" /> : <WarningCircle size={12} weight="fill" />}
        <strong>Último test:</strong> <span>{fmt(data.last_test_at)}</span>
      </div>
      <p className="mt-0.5 ml-5 break-words">{data.last_test_message || '(sin mensaje)'}</p>
    </div>
  );
}

/**
 * Las 12 funciones del servicio del token, por grupo, como las encontró la última
 * prueba (CRM#925). Lo que falta, con su nombre: es lo que hay que añadir en el Moodle.
 */
function FuncionesDelServicio({ funciones, consultas }: { funciones: FuncionesProbadas; consultas: boolean }) {
  const grupos = funciones.grupos || [];
  return (
    <div className="rounded-md border border-border p-3 space-y-2 text-xs" data-testid="moodle-funciones">
      <p className="font-semibold">Funciones del servicio del token</p>
      <ul className="space-y-1.5">
        {grupos.map((g) => {
          const noCuenta = g.clave === 'consultas' && !consultas;
          const completo = g.faltan.length === 0;
          return (
            <li key={g.clave} className="flex items-start gap-1.5" data-grupo={g.clave}>
              {completo
                ? <CheckCircle size={14} weight="fill" className="text-success flex-shrink-0 mt-px" />
                : noCuenta
                  ? <MinusCircle size={14} weight="fill" className="text-muted-foreground flex-shrink-0 mt-px" />
                  : <WarningCircle size={14} weight="fill" className="text-warning flex-shrink-0 mt-px" />}
              <div className="min-w-0">
                <span className="font-semibold">{g.titulo}</span>{' '}
                <span className="text-muted-foreground">
                  {completo ? `${g.total} de ${g.total}` : `faltan ${g.faltan.length} de ${g.total}`}
                  {!completo && noCuenta && ' (no hacen falta con «Leer las consultas» apagado)'}
                </span>
                {!completo && (
                  <span className="flex flex-wrap gap-1 mt-0.5">
                    {g.faltan.map((f) => <code key={f} className="px-1 rounded bg-muted break-all">{f}</code>)}
                  </span>
                )}
              </div>
            </li>
          );
        })}
        {funciones.descargas !== null && funciones.descargas !== undefined && (
          <li className="flex items-start gap-1.5" data-grupo="descargas">
            {funciones.descargas
              ? <CheckCircle size={14} weight="fill" className="text-success flex-shrink-0 mt-px" />
              : <WarningCircle size={14} weight="fill" className="text-warning flex-shrink-0 mt-px" />}
            <span>
              <span className="font-semibold">Puede descargar archivos</span>{' '}
              <span className="text-muted-foreground">
                {funciones.descargas ? 'marcado' : 'sin marcar: las entregas no se abren en «Mi campus»'}
              </span>
            </span>
          </li>
        )}
      </ul>
    </div>
  );
}
