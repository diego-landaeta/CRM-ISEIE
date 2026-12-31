import * as React from 'react';
import { useState, useEffect, useRef } from 'react';
import { Warning, CheckCircle, Info } from '@phosphor-icons/react';
import PageHeader from '@/shared/components/ui/PageHeader';
// El recorrido guiado de la pantalla (#619, tanda M).
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import { Pantalla } from '@/shared/components/ui/Seccion';
import { Badge } from '@/shared/components/ui/badge';
import { Button } from '@/shared/components/ui/button';
import { MARCA } from '@/shared/config/marca';
import { ETIQUETA_VERSION } from '@/shared/config/version';
import { inputClass } from '@/shared/lib/ui';

/* ─── Los apartados, por su id ────────────────────────────── */
const ETIQUETA: Record<string, string> = {
  introduccion: 'Introducción',
  dashboard: 'Dashboard',
  prospectos: 'Prospectos',
  clientes: 'Clientes',
  productos: 'Productos',
  matriculas: 'Solicitud de admisión',
  campanas: 'Campañas',
  seo: 'Tráfico orgánico',
  ia: 'IA y Reportes',
  contabilidad: 'Contabilidad',
  facturacion: 'Facturación',
  documentos: 'Certificados',
  configuracion: 'Configuración',
  integraciones: 'Integraciones (Make)',
  disponibilidad: 'Disponibilidad',
  atajos: 'Atajos',
};

/* ─── Piezas del manual ───────────────────────────────────── */
// Una sola columna de lectura: cada apartado es un título, su línea gris y el
// texto. Sin cajas ni un icono por título; el color, solo en avisos y píldoras.
function SectionHeader({ id, label, description }: {
  id: string;
  label: string;
  description?: string;
}) {
  return (
    <header id={id} className="mb-4 mt-10 scroll-mt-28 border-t border-border pt-8 first:mt-0 first:border-t-0 first:pt-0 lg:scroll-mt-20">
      <h2 className="text-lg font-semibold text-foreground">{label}</h2>
      {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
    </header>
  );
}

function SubHeader({ id, children }: { id?: string; children: React.ReactNode }) {
  return (
    <h3 id={id} className="mb-2 mt-7 scroll-mt-28 text-base font-semibold text-foreground lg:scroll-mt-20">
      {children}
    </h3>
  );
}

function P({ children }: { children: React.ReactNode }) {
  return <p className="mb-3 text-sm leading-6 text-foreground/80">{children}</p>;
}

function FeatureGrid({ children }: { children: React.ReactNode }) {
  return <dl className="my-3 grid grid-cols-1 gap-x-8 sm:grid-cols-2">{children}</dl>;
}

function FeatureCard({ title, children }: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="border-t border-border py-3">
      <dt className="text-sm font-medium text-foreground">{title}</dt>
      <dd className="mt-0.5 text-sm leading-relaxed text-muted-foreground">{children}</dd>
    </div>
  );
}

/** Filas «esto → esto otro»: en el móvil, una debajo de otra. `recorrido`: el ancla del recorrido guiado. */
function Filas({ children, recorrido }: { children: React.ReactNode; recorrido?: string }) {
  return <dl data-recorrido={recorrido} className="my-3 divide-y divide-border border-y border-border">{children}</dl>;
}
function FilaTexto({ titulo, children }: { titulo: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="grid gap-x-6 gap-y-0.5 py-2.5 sm:grid-cols-[13rem_minmax(0,1fr)]">
      <dt className="min-w-0 break-words text-sm font-medium text-foreground">{titulo}</dt>
      <dd className="min-w-0 break-words text-sm leading-relaxed text-muted-foreground">{children}</dd>
    </div>
  );
}

/** Un atajo: las teclas y lo que hacen. `entre` es lo que va entre tecla y tecla. */
function FilaAtajo({ keys, entre, desc }: { keys: string[]; entre: string; desc: string }) {
  return (
    <div className="flex items-baseline gap-4 py-2.5">
      <dt className="flex w-28 flex-none items-center gap-1">
        {keys.map((k, j) => (
          <span key={k}>
            <Kbd>{k}</Kbd>
            {j < keys.length - 1 && <span className="mx-0.5 text-xs text-muted-foreground">{entre}</span>}
          </span>
        ))}
      </dt>
      <dd className="min-w-0 text-sm text-muted-foreground">{desc}</dd>
    </div>
  );
}

function Codigo({ children }: { children: React.ReactNode }) {
  return <pre className="my-3 overflow-x-auto rounded-md bg-muted p-3 text-xs leading-relaxed text-foreground">{children}</pre>;
}

type Step = string | { title: string; desc: string };
function Steps({ items }: { items: Step[] }) {
  return (
    <ol className="my-4">
      {items.map((item, i) => {
        const last = i === items.length - 1;
        return (
          <li key={i} className="relative flex items-start gap-3 pb-4 last:pb-0">
            {!last && <span aria-hidden="true" className="absolute bottom-0 left-3 top-6 w-px bg-border" />}
            <span className="relative grid h-6 w-6 flex-none place-items-center rounded-full bg-muted text-xs font-medium tabular-nums text-foreground">
              {i + 1}
            </span>
            <div className="min-w-0 flex-1 pt-0.5">
              {typeof item === 'string'
                ? <p className="text-sm text-foreground/80">{item}</p>
                : (
                  <>
                    <p className="text-sm font-medium text-foreground">{item.title}</p>
                    <p className="mt-0.5 break-words text-sm leading-relaxed text-muted-foreground">{item.desc}</p>
                  </>
                )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

const AVISOS = {
  info: { icon: Info,        clase: 'bg-info-soft text-info-soft-foreground' },
  tip:  { icon: CheckCircle, clase: 'bg-success-soft text-success-soft-foreground' },
  warn: { icon: Warning,     clase: 'bg-warning-soft text-warning-soft-foreground' },
};
function Callout({ type = 'info', children }: { type?: keyof typeof AVISOS; children: React.ReactNode }) {
  const { icon: Icon, clase } = AVISOS[type];
  return (
    <aside className={`my-4 flex gap-2.5 rounded-md px-3 py-2.5 ${clase}`}>
      <Icon size={16} className="mt-0.5 flex-none" aria-hidden="true" />
      <p className="min-w-0 text-sm leading-relaxed">{children}</p>
    </aside>
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="mx-0.5 inline-flex min-w-6 items-center justify-center rounded border border-border bg-muted px-1.5 py-0.5 font-sans text-xs font-medium text-foreground">
      {children}
    </kbd>
  );
}

// El índice, en cuatro grupos, y el nombre de cada apartado.
const NAV_GROUPS: { label: string; ids: string[] }[] = [
  { label: 'Empezar',    ids: ['introduccion', 'dashboard', 'atajos'] },
  { label: 'Operación',  ids: ['prospectos', 'clientes', 'productos', 'matriculas'] },
  { label: 'Análisis',   ids: ['campanas', 'seo', 'ia'] },
  { label: 'Sistema',    ids: ['contabilidad', 'facturacion', 'documentos', 'configuracion', 'integraciones', 'disponibilidad'] },
];

/* ─── Main component ──────────────────────────────────────── */
export default function ManualPage() {
  const [activeId, setActiveId] = useState('introduccion');
  const contentRef = useRef(null);

  function scrollTo(id) {
    const el = document.getElementById(id);
    if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); setActiveId(id); }
  }

  useEffect(() => {
    const obs = new IntersectionObserver(
      entries => {
        const vis = entries.filter(e => e.isIntersecting && ETIQUETA[e.target.id]);
        if (vis.length > 0) setActiveId(vis[0].target.id);
      },
      { rootMargin: '-8% 0px -72% 0px', threshold: 0 }
    );
    const hs = contentRef.current?.querySelectorAll('[id]') || [];
    hs.forEach(h => obs.observe(h));
    return () => obs.disconnect();
  }, []);

  return (
    <Pantalla className="max-sm:[&_[data-recorrido]]:scroll-mt-64">
      <PageHeader
        title="Manual del CRM"
        subtitle={`Guía completa de ${MARCA}: módulos, flujos y atajos`}
        detalle={ETIQUETA_VERSION || null}
        actions={<VerRecorrido id="manual" />}
      />

      <div className="lg:grid lg:grid-cols-[232px_minmax(0,1fr)]">
        {/* ── Índice: columna en el PC, desplegable en el móvil ── */}
        <div className="sticky top-14 z-10 border-b border-border bg-background px-4 py-2 lg:hidden" data-recorrido="manual-indice">
          <label htmlFor="manual-indice" className="sr-only">Ir a un apartado del manual</label>
          <select
            id="manual-indice"
            value={activeId}
            onChange={(e) => scrollTo(e.target.value)}
            className={inputClass}
          >
            {NAV_GROUPS.map((group) => (
              <optgroup key={group.label} label={group.label}>
                {group.ids.map((id) => <option key={id} value={id}>{ETIQUETA[id]}</option>)}
              </optgroup>
            ))}
          </select>
        </div>
        <aside className="hidden border-r border-border lg:block" data-recorrido="manual-indice">
          <nav aria-label="Índice del manual" className="sticky top-14 max-h-[calc(100vh-3.5rem)] space-y-4 overflow-y-auto px-3 py-4">
            {NAV_GROUPS.map((group) => (
              <div key={group.label}>
                <p className="mb-1 px-3 text-xs text-tenue">{group.label}</p>
                {group.ids.map((id) => {
                  const active = activeId === id;
                  return (
                    <button
                      type="button"
                      key={id}
                      onClick={() => scrollTo(id)}
                      aria-current={active ? 'true' : undefined}
                      className={`block w-full truncate rounded-md px-3 py-1.5 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                        active
                          ? 'bg-muted font-medium text-foreground'
                          : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground'
                      }`}
                    >
                      {ETIQUETA[id]}
                    </button>
                  );
                })}
              </div>
            ))}
          </nav>
        </aside>

        {/* ── Lectura ── */}
        <div ref={contentRef} className="min-w-0 max-w-[760px] px-4 py-6 lg:px-10">
          <div className="mb-8" data-recorrido="manual-accesos">
            <p className="text-sm text-muted-foreground">Lo que más se busca</p>
            <div className="mt-1 flex flex-wrap gap-x-5 text-sm">
              {[
                { id: 'prospectos',   label: 'Empezar con prospectos' },
                { id: 'documentos',   label: 'Emitir factura' },
                { id: 'configuracion',label: 'Crear un usuario' },
                { id: 'atajos',       label: 'Atajos de teclado' },
              ].map((q) => (
                <button
                  type="button"
                  key={q.id}
                  onClick={() => scrollTo(q.id)}
                  className="min-h-9 font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {q.label}
                </button>
              ))}
            </div>
          </div>

          <div>
        {/* ── INTRODUCCIÓN ── */}
        <SectionHeader id="introduccion" label="Introducción"
          description={`¿Qué es ${MARCA} y cómo está organizado?`} />
        <P>
          {MARCA} es un CRM interno multi-proyecto para gestionar el ciclo completo de ventas:
          captación de prospectos, conversión, cobro y análisis de campañas. Cada usuario pertenece
          a uno o más proyectos que se seleccionan en el desplegable del menú lateral.
        </P>

        <SubHeader id="roles">Roles de acceso</SubHeader>
        <Filas recorrido="manual-roles">
          {[
            { role: 'Superadmin', desc: 'Acceso total al sistema. Crea y desactiva usuarios, ve todos los proyectos y toda la configuración.' },
            { role: 'Admin', desc: 'Acceso operativo completo dentro de sus proyectos. Puede crear usuarios pero no gestionarlos globalmente.' },
            { role: 'Gestor', desc: 'Gestiona únicamente los leads asignados a él.' },
          ].map(r => <FilaTexto key={r.role} titulo={r.role}>{r.desc}</FilaTexto>)}
        </Filas>
        <Callout type="tip">
          Si no ves alguna sección en el menú, tu rol no tiene acceso o el módulo está desactivado para ese proyecto.
          Un Admin puede habilitarlo en Configuración → Proyecto → Módulos.
        </Callout>

        {/* ── DASHBOARD ── */}
        <SectionHeader id="dashboard" label="Dashboard"
          description="Vista general del proyecto: KPIs, tareas del día y pipeline" />
        <P>La pantalla principal con una visión de 360° del estado del proyecto en tiempo real.</P>

        <SubHeader>KPIs principales</SubHeader>
        <FeatureGrid>
          <FeatureCard title="Total prospectos">
            Suma de todos los leads del proyecto activos e inactivos.
          </FeatureCard>
          <FeatureCard title="Nuevos">
            Prospectos en estado «Nuevo» o «Por contactar» pendientes de gestión.
          </FeatureCard>
          <FeatureCard title="Convertidos">
            Prospectos que han llegado a estado «Convertido» con compra registrada.
          </FeatureCard>
          <FeatureCard title="Tasa de conversión">
            Porcentaje de convertidos sobre el total de prospectos del proyecto.
          </FeatureCard>
        </FeatureGrid>

        <SubHeader>Panel «Tu día de hoy»</SubHeader>
        <P>Resumen de tareas urgentes que aparece en la parte superior del dashboard:</P>
        <Filas>
          {[
            { label: 'Pendientes', desc: 'Recordatorios vencidos hoy' },
            { label: 'Nuevos hoy', desc: 'Prospectos llegados hoy y esta semana' },
            { label: 'Inactivos', desc: 'Sin actividad reciente, necesitan contacto' },
            { label: 'Cobros vencidos', desc: 'Pagos atrasados en cuentas por cobrar' },
            { label: 'Ingresos hoy', desc: 'Importe cobrado en el día actual' },
          ].map(item => <FilaTexto key={item.label} titulo={item.label}>{item.desc}</FilaTexto>)}
        </Filas>
        <Callout type="warn">
          Los recordatorios vencidos aparecen marcados en rojo. Resuélvelos antes de que se acumulen —
          haz clic en cualquiera para ir directamente a la ficha del prospecto.
        </Callout>

        {/* ── PROSPECTOS ── */}
        <SectionHeader id="prospectos" label="Prospectos"
          description="El núcleo del CRM — gestión completa del funnel de ventas" />

        <SubHeader>Lista y filtros</SubHeader>
        <FeatureGrid>
          <FeatureCard title="Búsqueda">
            Filtra por nombre, email o teléfono en tiempo real.
          </FeatureCard>
          <FeatureCard title="Estado">
            Nuevo · Por contactar · Contactado · En seguimiento · Convertido · No interesado
          </FeatureCard>
          <FeatureCard title="Canal de origen">
            Meta Ads · Google Ads · TikTok Ads · Orgánico · ChatGPT IA · Referido · Directo
          </FeatureCard>
          <FeatureCard title="Responsable">
            Filtra por gestor asignado (solo Admin/Superadmin).
          </FeatureCard>
        </FeatureGrid>

        <SubHeader>Vista pipeline</SubHeader>
        <P>
          Accesible desde el botón «Pipeline» en la cabecera. Muestra columnas Kanban por estado.
          Arrastra las tarjetas para cambiar el estado — los cambios se guardan al instante.
        </P>

        <SubHeader>Ficha del prospecto</SubHeader>
        <P>Haz clic en cualquier prospecto para abrir su ficha completa con 6 paneles:</P>
        <FeatureGrid>
          {[
            { title: 'Datos personales', desc: 'Nombre, email, teléfono, origen, estado y responsable. Editables con el botón «Editar»' },
            { title: 'UTMs y campaña', desc: 'Parámetros de seguimiento del tráfico (utm_source, utm_medium, utm_campaign…)' },
            { title: 'Timeline', desc: 'Historial cronológico de llamadas, emails, WhatsApp y notas del equipo' },
            { title: 'Recordatorios', desc: 'Seguimientos programados con fecha y nota. Aparecen en el Dashboard del día' },
            { title: 'Conversiones', desc: 'Productos comprados, importes, pagos parciales y estado de cobro' },
            { title: 'Dossier', desc: 'Enlace temporal del PDF del producto para enviárselo al prospecto (15 min)' },
          ].map(item => <FeatureCard key={item.title} title={item.title}>{item.desc}</FeatureCard>)}
        </FeatureGrid>

        <SubHeader>Registrar una conversión</SubHeader>
        <Steps items={[
          { title: 'Cambia el estado a «Convertido»', desc: 'O usa el botón «+ Conversión» en la sección de conversiones de la ficha' },
          { title: 'Rellena el formulario', desc: 'Producto del catálogo, importe total, método de pago y fecha de venta' },
          { title: 'Registra pagos parciales', desc: 'Desde la conversión creada, usa «+ Pago» para ir añadiendo cobros. El sistema calcula el pendiente automáticamente' },
        ]} />

        <SubHeader>Acciones masivas</SubHeader>
        <ul className="my-3 list-disc space-y-1 pl-5 text-sm text-foreground/80">
          <li>Cambiar estado</li>
          <li>Asignar gestor</li>
          <li>Exportar CSV</li>
          <li>Eliminar</li>
        </ul>
        <Callout type="info">
          Selecciona prospectos con los checkboxes de la tabla. Aparece la barra de acciones en la parte inferior.
        </Callout>

        <SubHeader>Crear audiencia para Meta</SubHeader>
        <P>
          En <strong>Prospectos → Crear audiencia</strong> exporta segmentos en formato CSV compatible
          con Meta Custom Audiences. Los emails se hashean con SHA-256 antes de exportar (requisito de Meta).
          Usa los presets (No convertidos, Convertidos, Solo pagado, Orgánico) o crea un filtro personalizado.
        </P>

        {/* ── CLIENTES ── */}
        <SectionHeader id="clientes" label="Clientes"
          description="Listado operativo de clientes, programas, cuotas y pagos registrados" />
        <P>
          Muestra todos los contactos que tienen al menos un programa contratado, aunque el estado
          actual del prospecto sea distinto de «Convertido».
        </P>
        <FeatureGrid>
          <FeatureCard title="Lista de clientes">
            Nombre, datos de contacto, programa y gestora responsable, con filtros para encontrarlos rápidamente.
          </FeatureCard>
          <FeatureCard title="Cuotas y pagos">
            Cantidad de cuotas, pagadas, pendientes, pagos reales registrados y próximo vencimiento, sin mostrar importes.
          </FeatureCard>
        </FeatureGrid>
        <Callout type="tip">
          Haz clic en una fila para abrir la ficha completa. La lista también puede filtrarse por
          gestora, programa y estado del plan de cuotas.
        </Callout>

        {/* ── PRODUCTOS ── */}
        <SectionHeader id="productos" label="Productos"
          description="Catálogo del proyecto con dossiers PDF versionados" />
        <P>Cada proyecto tiene su propio catálogo de productos con precios, categorías y materiales de venta.</P>
        <FeatureGrid>
          <FeatureCard title="Catálogo">
            Crea, edita o archiva productos. Asigna categorías y subcategorías para organizarlos.
          </FeatureCard>
          <FeatureCard title="Precio por defecto">
            El precio del producto se autocompletará al registrar una conversión.
          </FeatureCard>
        </FeatureGrid>

        <SubHeader>Dossiers PDF</SubHeader>
        <Steps items={[
          { title: 'Sube el PDF desde la ficha del producto', desc: 'Drag & drop o clic. Se guarda en almacenamiento privado.' },
          { title: 'El sistema guarda versiones', desc: 'Subir un nuevo PDF no elimina el anterior — el historial queda intacto.' },
          { title: 'Genera un enlace temporal desde la ficha del prospecto', desc: 'Válido 15 minutos. Cópialo y envíalo por WhatsApp o email.' },
        ]} />
        <Callout type="warn">
          Los enlaces de dossier caducan a los 15 minutos por seguridad. No los guardes en plantillas reutilizables —
          genera uno nuevo cada vez que necesites enviárselo a alguien.
        </Callout>

        {/* ── MATRÍCULAS ── */}
        <SectionHeader id="matriculas" label="Solicitud de admisión"
          description="Solicitudes de admisión para proyectos educativos" />
        <P>
          Módulo específico para gestionar el proceso de admisión de alumnos, desde la solicitud inicial hasta la validación.
        </P>
        <div className="flex flex-wrap gap-2 my-3">
          {[
            { label: 'Solicitud admisión', variant: 'secondary' as const },
            { label: 'Datos validados', variant: 'secondary' as const },
            { label: 'Pendiente', variant: 'aviso' as const },
            { label: 'Validada', variant: 'exito' as const },
            { label: 'Rechazada', variant: 'destructive' as const },
          ].map(s => <Badge key={s.label} variant={s.variant}>{s.label}</Badge>)}
        </div>

        <SubHeader>Webhooks de admisión</SubHeader>
        <P>
          Las solicitudes de admisión llegan automáticamente desde formularios externos.
          En la pestaña «Webhooks de admisión» genera tokens, obtén el endpoint y configura tu formulario.
        </P>

        {/* ── CAMPAÑAS ── */}
        <SectionHeader id="campanas" label="Campañas publicitarias"
          description="Meta Ads + Google Ads sincronizados con datos reales del CRM" />
        <Callout type="info">
          Los datos se sincronizan automáticamente cada noche. Las APIs de Meta y Google tienen una
          latencia de 24-48h para datos consolidados — es normal ver datos del día anterior.
        </Callout>
        <FeatureGrid>
          <FeatureCard title="Vista consolidada">
            Gasto + clicks + prospectos CRM + CPA real unificados para Meta y Google en el período seleccionado.
          </FeatureCard>
          <FeatureCard title="CPA real">
            Coste por adquisición calculado con prospectos del CRM atribuidos por utm_campaign,
            no con conversiones de Meta/Google.
          </FeatureCard>
          <FeatureCard title="Meta Ads">
            KPIs por campaña: inversión, clicks, CPC, prospectos CRM y CPA real.
          </FeatureCard>
          <FeatureCard title="Google Ads">
            Igual que Meta, más tabla de keywords con clicks, impresiones, CTR y posición media.
          </FeatureCard>
        </FeatureGrid>

        {/* ── SEO ── */}
        <SectionHeader id="seo" label="Tráfico orgánico (SEO)"
          description="Google Search Console integrado directamente en el CRM" />
        <FeatureGrid>
          <FeatureCard title="Clicks e impresiones">
            Visitas orgánicas reales desde Google y veces que el sitio apareció en resultados.
          </FeatureCard>
          <FeatureCard title="CTR y posición media">
            Porcentaje de clics sobre impresiones y posición media global en los resultados.
          </FeatureCard>
          <FeatureCard title="Top 20 keywords">
            Las palabras clave con más clicks con su CTR y posición individual.
          </FeatureCard>
          <FeatureCard title="Gráfica consolidada">
            Evolución mensual de tráfico orgánico vs pagado vs prospectos CRM (12 meses).
          </FeatureCard>
        </FeatureGrid>
        <Callout type="warn">
          Los datos de GSC tienen un retraso de 2-3 días. La fecha de última actualización
          se muestra en el banner superior de la página.
        </Callout>

        {/* ── IA ── */}
        <SectionHeader id="ia" label="IA y Reportes"
          description="Dashboard Stripe para proyectos SaaS + reportes automáticos con Claude" />

        <SubHeader>Dashboard IA</SubHeader>
        <FeatureGrid>
          <FeatureCard title="MRR">
            Ingresos mensuales recurrentes con evolución de los últimos 12 meses.
          </FeatureCard>
          <FeatureCard title="Suscripciones">
            Usuarios con plan activo y churn rate mensual (tasa de cancelación).
          </FeatureCard>
        </FeatureGrid>

        <SubHeader>Reportes CRM (datos)</SubHeader>
        <P>
          La página <strong>Reportes</strong> muestra los datos del CRM en el período seleccionado:
          KPIs (total prospectos, tasa conversión, ventas cobradas, por cobrar), pipeline por estado,
          ingresos mensuales, distribución por canal, rendimiento por gestor y top productos.
          Botón <strong>CSV</strong> exporta un archivo con todas las secciones; botón <strong>PDF</strong>
          genera un informe formateado (header con branding, KPIs, tablas) listo para imprimir o enviar.
        </P>

        <SubHeader>Reportes descargables (Excel/CSV, por rango de fechas)</SubHeader>
        <P>
          En la tarjeta <strong>«Reportes descargables»</strong> eliges un <strong>rango de fechas</strong>
          (Desde / Hasta) y bajas cada reporte en <strong>Excel o CSV</strong>. Desde <strong>Prospectos</strong>
          el botón <strong>Reportes</strong> te lleva directo a esta sección. Reportes disponibles:
        </P>
        <Filas>
          {[
            ['Resumen mensual', 'Por mes: prospectos entrados, convertidos, tasa, ventas y cobrado.'],
            ['Prospectos', 'Por fecha de entrada, con el valor estimado del producto de interés.'],
            ['Ventas (cobros)', 'Por fecha de PAGO: cada cuota donde cae, con mes de origen, país y pendiente de cobro.'],
            ['General (todos los contactos)', 'Prospectos y convertidos juntos: estimado en prospectos, importe real en clientes.'],
            ['General + Facturación', 'Lo mismo más lo facturado (nº de facturas e importe facturado).'],
          ].map(([t, d]) => <FilaTexto key={t} titulo={t}>{d}</FilaTexto>)}
        </Filas>
        <P>
          Clave: el reporte de <strong>Ventas es por fecha de pago</strong>, así una cuota de un alumno
          antiguo aparece en el mes en que pagó (con su «mes de origen»), sin contar como conversión nueva.
          Las fechas se exportan como texto <code>dd/mm/aaaa</code> para que Excel no las reinterprete.
        </P>

        <SubHeader>Reportes IA</SubHeader>
        <P>
          Genera informes mensuales de rendimiento con inteligencia artificial (Claude de Anthropic).
          El reporte analiza todos los datos del proyecto y produce un informe completo en markdown:
        </P>
        <ul className="my-3 list-disc space-y-1 pl-5 text-sm text-foreground/80">
          {['Resumen ejecutivo del mes', 'Análisis de prospectos por canal y estado',
            'Rendimiento campañas vs tráfico orgánico', 'Conversiones y facturación del período',
            'Recomendaciones de mejora', 'Exportación a PDF con un clic (markdown → PDF cliente-side)',
          ].map(item => <li key={item}>{item}</li>)}
        </ul>

        {/* ── CONTABILIDAD ── */}
        <SectionHeader id="contabilidad" label="Contabilidad"
          description="Control financiero completo del proyecto" />
        <FeatureGrid>
          {[
            { title: 'Ingresos', desc: 'Lista de conversiones con estado de cobro (facturado / cobrado / pendiente).' },
            { title: 'Egresos', desc: 'Gastos del proyecto con categorías, pagos parciales y filtros por fecha.' },
            { title: 'Cuentas por cobrar', desc: 'Conversiones con importe pendiente. Las vencidas se destacan en rojo.' },
            { title: 'Cuentas por pagar', desc: 'Egresos pendientes de pago con fecha de vencimiento y alertas.' },
            { title: 'Comisiones', desc: 'Cálculo automático de comisiones por ventas para cada gestor.' },
            { title: 'Nóminas', desc: 'Generación de períodos: salario fijo + horas extra + comisiones.' },
          ].map(item => <FeatureCard key={item.title} title={item.title}>{item.desc}</FeatureCard>)}
        </FeatureGrid>
        <Callout type="tip">
          Los registros de «Cuentas por cobrar» se crean automáticamente al registrar una conversión.
          No necesitas duplicar el trabajo — solo registra la conversión desde la ficha del prospecto.
        </Callout>

        {/* ── FACTURACIÓN ── */}
        <SectionHeader id="facturacion" label="Facturación"
          description="Facturas fiscales con multi-emisor, editor visual (Canva) y numeración por empresa" />
        <P>
          La facturación vive en <b>Finanzas → Facturación</b>. Emite facturas y rectificativas (de abono),
          con datos fiscales del cliente, IVA/descuentos, y un diseño de PDF totalmente personalizable.
          Los certificados/diplomas están aparte, en <b>Catálogo → Certificados</b>.
        </P>

        <SubHeader>Empresas emisoras (multi-emisor)</SubHeader>
        <P>
          En <b>Configuración de facturación</b> das de alta las empresas desde las que facturás
          (razón social, NIF, dirección, IBAN, logo por URL o subido al servidor). Solo las
          administradoras las gestionan. Al emitir, eliges con cuál empresa se factura.
        </P>

        <SubHeader>Numeración por empresa</SubHeader>
        <Steps items={[
          { title: 'Cada empresa lleva su propia serie', desc: 'En el alta de la empresa definís su Serie (ej: A, FAC, 2026). El correlativo es independiente por empresa — nunca se mezclan dos NIF.' },
          { title: 'Migrar desde un sistema anterior', desc: 'Pon el «Nº desde el que arranca» (el último que emitiste). Por ejemplo, serie A y número 200 → la próxima factura será 2026/0201.' },
          { title: 'Los abonos tienen su serie', desc: 'Las rectificativas usan la serie R+serie de la empresa (ej: serie A → abonos RA), con su propio correlativo e importe negativo.' },
          { title: 'La plantilla NO afecta la numeración', desc: 'Podés cambiar de diseño/plantilla sin romper el correlativo: la numeración depende solo de la empresa emisora, no del diseño.' },
        ]} />

        <SubHeader>Emitir una factura</SubHeader>
        <Steps items={[
          { title: 'Nueva factura', desc: 'Botón «Nueva factura». Elige la empresa emisora y el tipo (persona física / empresa / contado).' },
          { title: 'Buscar cliente', desc: 'Busca por nombre o email: trae DNI/NIF, dirección, ciudad, CP, país, email y teléfono del prospecto. Lo que falte lo completas; los obligatorios se marcan en rojo.' },
          { title: 'Conceptos, IVA y pago', desc: 'Añadí líneas (descripción, cantidad, precio), definí IVA (21%, incluido o exento) y el método/pie de pago.' },
          { title: 'Generar', desc: 'Se emite con el correlativo de la empresa y se abre el PDF con tu diseño.' },
        ]} />

        <SubHeader>Editor visual de facturas (Canva)</SubHeader>
        <P>
          Desde Configuración → <b>Diseñador de facturas</b> armás el PDF arrastrando bloques en una hoja A4:
          logo, datos emisor, datos cliente, Nº/fecha, tabla de ítems, totales/IVA, pie y texto libre.
          Cada bloque se mueve, redimensiona y se le ajusta fuente, alineación, color. Los <b>encabezados de
          la tabla</b> (Descripción, Cant., Precio, Total) son editables — por ejemplo, escribí «Precio unitario».
        </P>

        <SubHeader>Plantillas condicionales por país</SubHeader>
        <Steps items={[
          { title: 'Varias plantillas', desc: 'Podés crear varias (Estándar España, Cliente extranjero, Minimalista) y guardarlas por empresa emisora.' },
          { title: 'Condición por cliente', desc: 'Cada plantilla se marca para «Todos», «Clientes de España» o «Clientes extranjeros».' },
          { title: 'Selección automática', desc: 'Al emitir, el sistema elige la plantilla que corresponde según el país del cliente (España vs extranjero). Si no hay match, usa la de «Todos» o la marcada por defecto (★).' },
        ]} />
        <Callout type="tip">
          Para clientes extranjeros conviene una plantilla con la leyenda de operación exenta / inversión del
          sujeto pasivo. La numeración sigue siendo la de la empresa emisora — cambiar de plantilla no
          altera el correlativo.
        </Callout>

        <SubHeader>Regímenes fiscales y coletillas</SubHeader>
        <P>
          La <b>coletilla</b> es la frase legal que se imprime en la factura para justificar por qué no lleva el
          21% de IVA (o por qué aplica un régimen especial). En España, si emites sin IVA, la ley obliga a citar
          el artículo correspondiente. El CRM ya trae los textos borrador cargados y <b>editables</b>.
        </P>
        <Steps items={[
          { title: 'Dónde se editan', desc: 'Configuración de facturación → "Regímenes fiscales y coletillas". Cada régimen (España 21%, España exento, Canarias, UE B2B, UE B2C, fuera UE) tiene su % de IVA y su coletilla editable. Solo admin/superadmin.' },
          { title: 'Validar con la asesoría', desc: 'Los textos vienen como borrador (art. 20.Uno.9º LIVA para formación exenta, inversión del sujeto pasivo para UE B2B, etc.). Validalos con tu asesor y ajustá el texto en el panel — no hace falta tocar código.' },
          { title: 'Al facturar', desc: 'En "Nueva factura", en la tarjeta "IVA / Régimen fiscal", eliges el régimen. La factura aplica automáticamente el IVA correspondiente y estampa su coletilla legal en el PDF.' },
        ]} />
        <Callout type="warn">
          Los textos por defecto son un <b>borrador</b>. El tratamiento fiscal exacto de cada producto (exento vs
          21%) y el régimen B2C en la UE deben confirmarse con la asesoría antes de usarlos en producción.
        </Callout>

        {/* ── CERTIFICADOS (ex Documentos) ── */}
        <SectionHeader id="documentos" label="Certificados"
          description="Certificados y diplomas en PDF. Las facturas ahora se emiten en Finanzas → Facturación." />
        <P>
          Genera facturas y certificados en PDF directamente desde el CRM, sin depender de Canva o
          herramientas externas. Cada documento se numera secuencialmente por proyecto y queda
          archivado con auditoría fiscal completa.
        </P>

        <SubHeader>Crear factura</SubHeader>
        <Steps items={[
          { title: 'Datos del cliente', desc: 'Busca por nombre/email para autocompletar desde tu base de prospectos. DNI/NIF y fecha son obligatorios.' },
          { title: 'Líneas de la factura', desc: 'Añade cuantas líneas necesites con descripción, cantidad y precio. Puedes elegir productos del catálogo para autocompletar precios.' },
          { title: 'IVA exento o aplicable', desc: 'Por defecto, exento (Art. 20.1.9° LIVA — servicios educativos). Desactiva el toggle para introducir un % de IVA aplicable.' },
          { title: 'Vista previa o generar', desc: 'Vista previa renderiza la factura sin numerarla. Generar la emite, descarga el PDF y avanza el contador.' },
        ]} />

        <SubHeader>Facturas con muchas líneas (multi-página)</SubHeader>
        <P>
          Hasta 22 líneas, la factura cabe en una sola página con el layout pixel-perfect del Canva.
          A partir de 23 líneas, el sistema cambia automáticamente a layout multi-página: la cabecera de
          la tabla (DESCRIPCIÓN · CANTIDAD · PRECIO · TOTAL) se repite en cada página, el footer rosa-palo
          con LOPD aparece en cada página, y el sello + totales quedan fijados en una página final dedicada.
        </P>

        <SubHeader>Crear certificado de finalización</SubHeader>
        <Steps items={[
          { title: 'Datos del alumno', desc: 'Nombre completo, DNI/NIE y email (opcional para envío automático).' },
          { title: 'Datos del curso', desc: 'Nombre del diplomado, horas totales, fecha inicio, fecha fin y fecha de expedición. Las fechas se introducen en formato natural ("7 de mayo de 2026") con calendario integrado.' },
          { title: 'Plan de estudios', desc: 'Lista de módulos del curso (página 2 del certificado). Añade los que apliquen.' },
          { title: 'Generar', desc: 'Se descarga un PDF con dos páginas A4 horizontales — diploma + plan de estudios. La línea de firma del alumno queda vacía para firma manual.' },
        ]} />

        <Callout type="tip">
          Los datos fijos del emisor (ISEIE Innovation School S.L.: razón social, NIF, dirección) y del certificado
          (Director, Responsable de Formación, modalidad, ciudad) se guardan como predeterminados.
          Solo necesitas cambiarlos si emites para otra entidad.
        </Callout>

        <SubHeader>Numeración automática</SubHeader>
        <P>
          Cada proyecto tiene contadores independientes para facturas (FAC-2026-0001) y certificados
          (CERT-2026-0001). El siguiente número aparece en el formulario antes de generar — puedes
          editarlo manualmente si necesitas saltar o retroceder (la numeración continúa desde el valor
          que pongas).
        </P>

        <SubHeader>Configuración avanzada</SubHeader>
        <P>
          En <strong>Configuración → Numeración docs</strong> (solo SA/Admin) tienes el panel de
          administración cross-proyecto:
        </P>
        <FeatureGrid>
          <FeatureCard title="Editar contadores">
            Cambia el próximo número de cualquier proyecto. Útil al migrar desde otro sistema o
            recuperar numeración.
          </FeatureCard>
          <FeatureCard title="Email automático">
            Toggle por proyecto. Si está activo, al generar una factura/certificado se envía
            automáticamente al cliente/alumno con el PDF adjunto vía Brevo.
          </FeatureCard>
          <FeatureCard title="Histograma 12 meses">
            Gráfica de documentos emitidos en los últimos 12 meses por tipo (facturas vs certificados).
          </FeatureCard>
          <FeatureCard title="Audit log fiscal">
            Cada generación, descarga, regeneración, eliminación y envío queda registrado con usuario, IP
            y user-agent (requisito Hacienda).
          </FeatureCard>
        </FeatureGrid>

        <Callout type="warn">
          Una vez generado el PDF, el documento queda guardado y la numeración avanza. Si necesitas
          regenerar el PDF (ej. cambio en la plantilla), usa <strong>Regenerar</strong> desde la lista —
          mantiene el mismo número. La eliminación es irreversible y rompe la secuencia legal.
        </Callout>

        {/* ── CONFIGURACIÓN ── */}
        <SectionHeader id="configuracion" label="Configuración"
          description="Gestión de usuarios, proyectos, módulos, API keys y webhooks" />
        <Callout type="info">Solo accesible para roles Admin y Superadmin.</Callout>

        <SubHeader>Crear un nuevo usuario</SubHeader>
        <Steps items={[
          { title: 'Rellena nombre, email y rol', desc: 'Elige Admin o Gestor. El Superadmin no se puede crear desde el panel.' },
          { title: 'Asigna proyectos', desc: 'El usuario solo verá los proyectos que le asignes.' },
          { title: 'El usuario recibe el email de bienvenida', desc: 'Brevo envía automáticamente un enlace para que establezca su contraseña. El enlace caduca en 48h.' },
        ]} />

        <SubHeader>Configuración del proyecto</SubHeader>
        <FeatureGrid>
          <FeatureCard title="Identidad">
            Nombre, emoji o logo del proyecto. El logo se muestra en el selector del sidebar.
          </FeatureCard>
          <FeatureCard title="Color de marca">
            Hex personalizado por proyecto (ej. #3b82f6). Se aplica al sidebar, botones y acentos al
            activar el proyecto. Vacío = color por defecto del CRM.
          </FeatureCard>
          <FeatureCard title="Módulos activos">
            Activa o desactiva Leads, Solicitud de admisión, Contabilidad, Documentos, etc. Solo aparecen en el menú
            los módulos habilitados.
          </FeatureCard>
          <FeatureCard title="API keys">
            Credenciales de Meta Ads, Google Ads, Stripe, GSC, Brevo encriptadas con AES-256. Validación
            real al pulsar «Probar» (Google Ads valida el refresh_token contra OAuth2 de Google).
          </FeatureCard>
          <FeatureCard title="Campos personalizados">
            Añade campos extra a la ficha del prospecto (texto, número, fecha, lista, sí/no). Agrúpalos por sección.
          </FeatureCard>
          <FeatureCard title="Email automático docs">
            Toggle desde «Configuración → Numeración docs» que activa el envío automático de facturas y
            certificados al cliente al generarse.
          </FeatureCard>
        </FeatureGrid>

        <SubHeader>Webhook de leads</SubHeader>
        <Filas>
          <FilaTexto titulo="Endpoint"><code className="break-all">POST /api/leads/webhook</code></FilaTexto>
          <FilaTexto titulo="Autenticación"><code className="break-all">Header: X-API-Key: &lt;clave_del_proyecto&gt;</code></FilaTexto>
          <FilaTexto titulo="Campos"><code>nombre, email, telefono, canal, utm_source, utm_medium, utm_campaign</code></FilaTexto>
        </Filas>
        <Callout type="tip">
          El lead se asigna por round-robin automático al gestor con menos carga del proyecto.
          La respuesta del webhook es menor de 500ms — el email de notificación al gestor se envía de forma asíncrona.
        </Callout>

        {/* ── INTEGRACIONES (MAKE) ── */}
        <SectionHeader id="integraciones" label="Integraciones (Make)"
          description="Cómo conectar tu escenario de Make para que mande leads al CRM con todos los datos, incluido a quién asignárselo" />

        <Callout type="info">
          Esta sección asume que ya tienes un escenario en Make que recibe emails / formularios, filtra spam y mapea los campos.
          Aquí solo añadiremos el paso final: <strong>POST al CRM</strong> con los datos limpios.
        </Callout>

        <SubHeader>1. Obtener el API key del proyecto</SubHeader>
        <Steps items={[
          { title: 'Abre Configuración → Webhooks', desc: 'Acceso desde el sidebar (sólo Admin/Superadmin).' },
          { title: 'Copia URL y API key', desc: 'Verás la URL del webhook y el API key. Copia ambos — los pegarás en Make. Si necesitas regenerar la key, hay un botón "Regenerar" (invalida la anterior).' },
        ]} />

        <SubHeader>2. Añadir el módulo HTTP en Make</SubHeader>
        <Steps items={[
          { title: 'Abre tu escenario en Make', desc: 'Al final del flujo (después del Router que filtra spam y mapea los campos JSON).' },
          { title: 'Añade un módulo «HTTP → Make a request»', desc: 'En la rama "no es spam". Es el módulo del icono naranja.' },
          { title: 'URL', desc: 'Pega la URL del webhook que copiaste. Tiene esta forma: https://crm.iseih.com/api/leads/webhooks/{slug-del-proyecto}' },
          { title: 'Method', desc: 'POST' },
          { title: 'Headers (añade 2)', desc: 'Authorization: Bearer TU_API_KEY  ·  Content-Type: application/json' },
          { title: 'Body type', desc: 'Raw' },
          { title: 'Content type', desc: 'JSON (application/json)' },
          { title: 'Parse response', desc: 'Yes — así Make podrá ramificar según el lead_id devuelto.' },
        ]} />

        <SubHeader>3. Pegar el JSON del body</SubHeader>
        <p className="mb-3 text-sm leading-6 text-foreground/80">
          En «Request content» pega este JSON y reemplaza los <code className="px-1 rounded bg-muted">{`{{...}}`}</code> por los placeholders de tu escenario.
          El módulo que mapea los campos suele estar 1 o 2 antes del HTTP — Make te lo deja arrastrar.
        </p>
        <Codigo>
{`{
  "nombre": "{{2.nombre}}",
  "email": "{{2.email}}",
  "telefono": "{{2.telefono}}",
  "producto_interes": "{{2.programa_interes}}",
  "canal": "directo",
  "responsable_email": "{{2.gestor_asignado_email}}",
  "notas": "{{2.mensaje_original}}",
  "idempotency_key": "{{1.headers.\`message-id\`}}",
  "custom_fields": {
    "spam_score": "{{2.spam_score}}",
    "scenario": "Psiko Contestacion Auto"
  }
}`}
        </Codigo>

        <SubHeader>4. Cómo decidir el gestor desde Make</SubHeader>
        <p className="mb-3 text-sm leading-6 text-foreground/80">
          El campo <code className="px-1 rounded bg-muted">responsable_email</code> es <strong>opcional</strong>.
          Si lo mandas, el CRM asigna directo a ese gestor (saltando round-robin). Si lo omites, aplica round-robin respetando disponibilidad. Tres formas de hacerlo:
        </p>
        <FeatureGrid>
          <FeatureCard title="Lo decide tu GPT mapeador">
            En el prompt del módulo "json con campos mapeados" añade reglas como:
            <em> "si el programa contiene 'TEPT' → responsable_email='dayana@iseih.com'; si es 'Neuromodulación' → 'ana@iseih.com'"</em>. El GPT devuelve el campo y Make lo pasa al HTTP.
          </FeatureCard>
          <FeatureCard title="Router de Make">
            Crea ramas según el contenido (idioma, programa, país, hora). Cada rama setea su propio <code>responsable_email</code> antes del HTTP.
          </FeatureCard>
          <FeatureCard title="No lo asignas">
            Omites el campo. El CRM aplica round-robin entre gestores activos y disponibles del proyecto.
          </FeatureCard>
        </FeatureGrid>

        <SubHeader>5. Campos que acepta el webhook</SubHeader>
        <Filas>
          {[
            { name: 'nombre',              req: 'sí', desc: 'Nombre del lead.' },
            { name: 'email',               req: '*',  desc: 'Email del lead. Opcional si hay teléfono.' },
            { name: 'telefono',            req: '*',  desc: 'Teléfono. Opcional si hay email. Hace falta al menos uno de los dos.' },
            { name: 'producto_interes',    req: 'no', desc: 'Nombre del producto. Se busca en el catálogo del proyecto.' },
            { name: 'producto_interes_id', req: 'no', desc: 'Id del producto si lo conoces (más fiable que por nombre).' },
            { name: 'canal',               req: 'no', desc: 'meta_ads · google_ads · tiktok_ads · whatsapp · meta_whatsapp · organico · chatgpt_ia · referido · directo. Si no viene, se detecta por UTMs.' },
            { name: 'responsable_email',   req: 'no', desc: 'Email del gestor a quien asignar. Saltea round-robin.' },
            { name: 'responsable_id',      req: 'no', desc: 'Id del gestor (alternativa al email; si vienen los dos, prioriza id).' },
            { name: 'idempotency_key',     req: 'no', desc: 'Clave única para que los reintentos de Make no dupliquen. Muy recomendado.' },
            { name: 'custom_fields',       req: 'no', desc: 'Objeto JSON con cualquier dato extra (spam_score, scenario, fuente…).' },
            { name: 'notas',               req: 'no', desc: 'Texto libre, máx 2000 caracteres.' },
            { name: 'landing_url',         req: 'no', desc: 'URL de la página de origen.' },
            { name: 'utm_source / utm_medium / utm_campaign / utm_content / utm_term', req: 'no', desc: 'Tracking de campaña.' },
          ].map((row) => (
            <FilaTexto
              key={row.name}
              titulo={(
                <>
                  <code>{row.name}</code>
                  {row.req === 'sí' && <Badge variant="secondary" className="ml-2">Obligatorio</Badge>}
                  {row.req === '*' && <span className="ml-1 text-muted-foreground">*</span>}
                </>
              )}
            >
              {row.desc}
            </FilaTexto>
          ))}
        </Filas>
        <Callout type="warn">
          <strong>email o teléfono</strong> (marcados con <code>*</code>): debes mandar al menos uno. Si Make filtra emails que no tienen ni email ni teléfono, no llegarán al CRM.
        </Callout>

        <SubHeader>6. Idempotency: evitar duplicados en reintentos</SubHeader>
        <p className="mb-3 text-sm leading-6 text-foreground/80">
          Make puede reintentar un módulo si falla la red. Si en cada reintento crea un nuevo lead, terminarás con duplicados.
          Solución: manda un <code className="px-1 rounded bg-muted">idempotency_key</code> único por evento.
          Si dentro de 24h el CRM recibe la misma key, devuelve el lead que ya creó en lugar de duplicarlo.
        </p>
        <Callout type="tip">
          Buen valor para la key: el <code>message-id</code> del email original, o <code>{`{{project}}-{{email}}-{{fecha_dia}}`}</code>. Cualquier string único basta.
        </Callout>

        <SubHeader>7. Respuesta del webhook</SubHeader>
        <Codigo>
{`{
  "success": true,
  "data": {
    "lead_id": 1234,
    "responsable_id": 12,
    "assignment_source": "webhook",   // o "round_robin"
    "duplicado": false,
    "reincidente": false,
    "canal": "whatsapp"
  }
}`}
        </Codigo>
        <p className="mb-3 text-sm leading-6 text-foreground/80">
          Si fue un reintento idempotente, la respuesta incluirá <code>idempotent_replay: true</code> y el mismo <code>lead_id</code> que la primera vez.
        </p>

        <SubHeader>8. Probar antes de ir a producción</SubHeader>
        <Steps items={[
          { title: 'Pulsa «Run once» en Make', desc: 'Con un email de prueba que sepas que pasa el filtro de spam.' },
          { title: 'Verifica el HTTP en el panel de Make', desc: 'Debe devolver código 201 y el cuerpo con lead_id.' },
          { title: 'Ve a Prospectos en el CRM', desc: 'El lead debe aparecer en la lista, con el gestor asignado correcto (revisa la columna «Gestor»).' },
          { title: 'Si algo sale 400/401', desc: 'Mira el mensaje de error en el panel de Make. Causas típicas: API key mal, slug del proyecto mal escrito, falta email y teléfono, o un campo con valor inválido (canal fuera del enum).' },
        ]} />

        <Callout type="warn">
          Si activas el escenario con «Immediately as data arrives» y tu Make procesa cientos de emails al día, considera añadir un <strong>Sleep de 1s</strong> antes del HTTP para no saturar la API. El webhook tolera ráfagas, pero es mejor ir suave.
        </Callout>

        {/* ── DISPONIBILIDAD ── */}
        <SectionHeader id="disponibilidad" label="Disponibilidad de gestores"
          description="Saltar gestores que no están trabajando hoy o que están de vacaciones — sin tocar el round-robin" />

        <Callout type="info">
          Cuando un gestor no está disponible, el round-robin lo <strong>salta</strong> al asignar nuevos leads.
          El reparto sigue funcionando con el resto del equipo. Cuando vuelve, recibe normalmente.
        </Callout>

        <SubHeader>Dónde se gestiona</SubHeader>
        <Steps items={[
          { title: 'Ve a Configuración → tab «Disponibilidad»', desc: 'Lista todos los gestores del CRM con su estado actual.' },
          { title: 'Toggle Disponible / No disponible', desc: 'Botón verde/rojo a la derecha de cada gestor. Al marcar como No disponible, el sistema pide un motivo opcional ("enfermo", "formación", etc.) que queda registrado.' },
          { title: 'Botón «Bloques»', desc: 'Despliega un panel para programar ausencias futuras (vacaciones, baja, formación). Indica fecha inicio, fecha fin y motivo. El sistema lo aplica automáticamente cuando llega el día y lo desactiva cuando termina.' },
        ]} />

        <SubHeader>Qué se considera "no disponible"</SubHeader>
        <FeatureGrid>
          <FeatureCard title="Toggle manual">
            Botón rojo "No disponible" activado. Útil para ausencias del momento (enfermo hoy, urgencia familiar).
          </FeatureCard>
          <FeatureCard title="Bloque activo">
            Hay un bloque programado donde <strong>hoy</strong> está entre la fecha de inicio y la de fin. Útil para vacaciones planificadas.
          </FeatureCard>
        </FeatureGrid>

        <Callout type="warn">
          <strong>Excepción</strong>: si Make manda <code>responsable_email</code> en el webhook, el CRM asigna a ese gestor aunque esté no disponible.
          Se asume que Make sabe lo que hace y a veces se quiere meter en su cola un lead específico aunque esté de baja.
        </Callout>

        <SubHeader>Casos de uso típicos</SubHeader>
        <Filas>
          {[
            { case: 'Hoy no vienes a trabajar', sol: 'Toggle rojo "No disponible" + motivo "ausencia". Lo desactivas mañana.' },
            { case: 'Vacaciones del 1 al 15 de agosto', sol: 'Bloque: 2026-08-01 → 2026-08-15. Motivo: "Vacaciones". Se activa solo el 1 de agosto.' },
            { case: 'Formación 2 días al mes', sol: 'Un bloque por cada día/rango. Puedes tener varios bloques futuros.' },
            { case: 'Gestor de baja médica indefinida', sol: 'Toggle rojo "No disponible" con motivo "Baja médica". No tiene fecha de vuelta, lo reactivas cuando sea.' },
          ].map((row) => <FilaTexto key={row.case} titulo={row.case}>{row.sol}</FilaTexto>)}
        </Filas>

        <Callout type="tip">
          Los leads que se reciben mientras un gestor está no disponible <strong>no se le encolan</strong> — se reparten entre el resto. Al volver, no le llega un "atraso", recibe los nuevos al ritmo normal del round-robin.
        </Callout>

        {/* ── ATAJOS ── */}
        <SectionHeader id="atajos" label="Atajos de teclado"
          description="Navega el CRM sin levantar las manos del teclado" />
        <SubHeader>Generales</SubHeader>
        <Filas recorrido="manual-atajos">
          {[
            { keys: ['Ctrl', 'K'], desc: 'Abre la paleta de búsqueda rápida — navega a cualquier sección o busca un prospecto, cliente o producto' },
            { keys: ['Ctrl', 'B'], desc: 'Contrae o expande la barra lateral — modo compacto solo iconos vs. modo expandido' },
            { keys: ['?'], desc: 'Abre el modal de ayuda con todos los atajos de teclado disponibles' },
            { keys: ['Esc'], desc: 'Cierra la paleta de búsqueda o cualquier modal abierto' },
          ].map((row) => <FilaAtajo key={row.desc} entre="+" {...row} />)}
        </Filas>

        <SubHeader>Navegación rápida (pulsa G luego la tecla)</SubHeader>
        <Filas>
          {[
            { keys: ['G', 'D'], desc: 'Ir a Dashboard' },
            { keys: ['G', 'L'], desc: 'Ir a Prospectos' },
            { keys: ['G', 'C'], desc: 'Ir a Clientes' },
            { keys: ['G', 'P'], desc: 'Ir a Productos' },
            { keys: ['G', 'R'], desc: 'Ir a Reportes' },
            { keys: ['G', 'A'], desc: 'Ir a Contabilidad' },
            { keys: ['G', 'S'], desc: 'Ir a Configuración' },
          ].map((row) => <FilaAtajo key={row.desc} entre="luego" {...row} />)}
        </Filas>

        <SubHeader>Acciones contextuales</SubHeader>
        <Filas>
          {[
            { keys: ['N'], desc: 'Crear nuevo según la página actual (prospecto en /leads, producto en /products, etc.)' },
            { keys: ['↑', '↓'], desc: 'Navega por los resultados de la paleta de búsqueda' },
            { keys: ['↵'], desc: 'Selecciona el resultado resaltado y navega a esa sección o prospecto' },
          ].map((row) => <FilaAtajo key={row.desc} entre="o" {...row} />)}
        </Filas>

        <Callout type="tip">
          Los atajos <strong>sin modificadores</strong> (<Kbd>?</Kbd>, <Kbd>G</Kbd>, <Kbd>N</Kbd>) se desactivan
          automáticamente cuando estás escribiendo en un campo de texto, así que escribir "necesario" no dispara "n".
          Si te quedas atrapado en un input, pulsa <Kbd>Esc</Kbd> para volver a usar los atajos.
        </Callout>

          </div>

          <footer data-recorrido="manual-fin" className="mt-12 flex flex-wrap items-center justify-between gap-4 border-t border-border pt-6">
            <div className="min-w-0">
              <p className="text-sm font-medium">¿Falta algo o detectaste un error?</p>
              <p className="mt-0.5 text-sm text-muted-foreground">Comunícalo al equipo de desarrollo.</p>
            </div>
            <Button variant="outline" size="sm" onClick={() => scrollTo('introduccion')}>Volver al inicio</Button>
          </footer>
        </div>
      </div>
    </Pantalla>
  );
}
