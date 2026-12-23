import { Link } from 'react-router-dom';
import PageHeader from '@/shared/components/ui/PageHeader';
import { Pantalla, Seccion } from '@/shared/components/ui/Seccion';
import { ChatCircleText, WhatsappLogo, EnvelopeSimple, Phone, ArrowsClockwise, Sparkle, PlugsConnected } from '@phosphor-icons/react';

const COMING = [
  {
    icon: WhatsappLogo,
    iconClass: 'bg-emerald-100 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400',
    title: 'WhatsApp Business por proyecto',
    desc: 'Conecta el WhatsApp Business de cada proyecto. Plantillas, detección automática de canal en leads entrantes.',
  },
  {
    icon: EnvelopeSimple,
    iconClass: 'bg-blue-100 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400',
    title: 'Email transaccional (Brevo)',
    desc: 'API key de Brevo por proyecto + dominios autorizados + plantillas de bienvenida y seguimiento.',
  },
  {
    icon: Phone,
    iconClass: 'bg-violet-100 dark:bg-violet-950/40 text-violet-600 dark:text-violet-400',
    title: 'SMS vía Twilio',
    desc: 'Envío de SMS para confirmaciones rápidas y recordatorios de cita.',
  },
  {
    icon: PlugsConnected,
    iconClass: 'bg-amber-100 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400',
    title: 'Reglas de auto-detección',
    desc: 'Mapea automáticamente el canal de origen del lead según UTMs, dominio o headers.',
  },
];

export default function ChannelsConfigPage() {
  // Rediseño CRM#1441: de borde a borde, sin tarjetas; lo que viene en filas con una línea entre columnas.
  return (
    <Pantalla>
      <PageHeader
        title="Canales del proyecto"
        subtitle="Configura los canales de comunicación por proyecto: WhatsApp, Email, SMS"
      />

      <div className="flex items-start gap-3 border-b border-border bg-card px-4 py-4 lg:px-6">
        <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-[7px] bg-primary/10">
          <ChatCircleText size={20} weight="duotone" className="text-primary" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold">Backend pendiente</h2>
            <span className="inline-flex h-[22px] items-center rounded-[6px] bg-warning-soft px-2 text-[12px] font-medium text-warning-soft-foreground">
              En breve
            </span>
          </div>
          <p className="mt-1 max-w-4xl text-sm leading-relaxed text-muted-foreground">
            El endpoint <code className="rounded bg-muted px-1 py-0.5 text-[12px]">/api/project-channels</code> aún no existe.
            Mientras tanto, el panel flotante de la esquina inferior derecha (WhatsApp Web, Webmail) sigue funcionando
            con configuración local en cada navegador.
          </p>
        </div>
      </div>

      <Seccion titulo="Lo que viene" sinRelleno>
        <div className="grid sm:grid-cols-2 sm:[&>*:nth-child(odd)]:border-r [&>*]:border-border/60">
          {COMING.map((c) => {
            const Icon = c.icon;
            return (
              <article
                key={c.title}
                className="flex items-start gap-3 border-t px-4 py-3 lg:px-6"
              >
                <div className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-[7px] ${c.iconClass}`}>
                  <Icon size={16} weight="duotone" />
                </div>
                <div className="min-w-0 flex-1">
                  <h4 className="mb-0.5 text-sm font-medium">{c.title}</h4>
                  <p className="text-[12.5px] leading-relaxed text-muted-foreground">{c.desc}</p>
                </div>
              </article>
            );
          })}
        </div>
      </Seccion>

      <section className="flex items-start gap-3 border-b border-border px-4 py-3 lg:px-6">
        <ArrowsClockwise size={16} weight="regular" className="mt-0.5 flex-shrink-0 text-muted-foreground" />
        <div className="max-w-4xl text-[13px] text-muted-foreground">
          <p className="mb-1 font-medium text-foreground">Mientras llega...</p>
          <p>
            Las plantillas de WhatsApp por proyecto se editan desde la <Link to="/leads" className="text-primary font-medium hover:underline">página de prospectos</Link> &gt; menú &quot;Editar plantillas&quot;.
            Para conectar WhatsApp Web o el correo de cada proyecto puedes usar el panel flotante (icono <Sparkle size={12} weight="bold" className="inline" /> abajo a la derecha).
          </p>
        </div>
      </section>
    </Pantalla>
  );
}
