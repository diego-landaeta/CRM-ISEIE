import { apiPublicUrl } from '@/shared/lib/direccionesPublicas';
import { useEffect, useState, useCallback } from 'react';
import { WhatsappLogo, FloppyDisk, Copy, ArrowSquareOut, CheckCircle } from '@phosphor-icons/react';
import { useProjectContext } from '@/contexts/ProjectContext';
import PageHeader from '@/shared/components/ui/PageHeader';
import NoSeHaPodidoLeer from '@/shared/components/ui/NoSeHaPodidoLeer';
import { Button } from '@/shared/components/ui/button';
import Pestanas from '@/shared/components/ui/Pestanas';
import { Pantalla, Seccion } from '@/shared/components/ui/Seccion';
import { Tabla, Th, Td, Fila } from '@/shared/components/ui/Tabla';
import { widgetApi } from '../api/widget.api';
import type { WidgetConfig, CandidateUser } from '../api/widget.api';
import { toast } from '@/shared/hooks/useToast';
import { construirSnippet, IDIOMAS_WIDGET, type IdiomaWidget } from '../lib/snippet';
import { POR_DEFECTO_WIDGET } from '../lib/porDefecto';
import PulsacionesDelBoton from '../components/PulsacionesDelBoton';
// El recorrido guiado de la pantalla (#619, tanda H).
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import { NOMBRE_ROL } from '@/shared/lib/rolesAsignables';

type OtroIdioma = Exclude<IdiomaWidget, 'es'>;

export default function WhatsappWidgetPage() {
  const { activeProject, activeIssuerId, activeIssuer } = useProjectContext() as {
    activeProject: { id?: number; nombre?: string } | null;
    activeIssuerId?: number | null;
    activeIssuer?: { nombre?: string } | null;
  };
  // Con una empresa o «Todos» arriba no hay un campus que configurar: se ven las
  // cifras sumadas (Diego, 30/10: «sigue sin tener la vista de empresa»).
  const pid = !activeIssuerId && activeProject?.id && Number(activeProject.id) > 0 ? Number(activeProject.id) : undefined;
  const [config, setConfig] = useState<WidgetConfig | null>(null);
  const [users, setUsers] = useState<CandidateUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  // Idiomas (12/10): la pestaña de textos que se edita y el idioma del código para la web.
  const [idiomaTab, setIdiomaTab] = useState<IdiomaWidget>('es');
  const [idiomaCodigo, setIdiomaCodigo] = useState<IdiomaWidget | ''>('');

  const [fallo, setFallo] = useState(false);
  const load = useCallback(async () => {
    if (!pid) return;
    setLoading(true);
    setFallo(false);
    try {
      const r = await widgetApi.getConfig(pid);
      if (r.success && r.data) {
        setConfig(r.data.config);
        setUsers(r.data.candidates);
      }
    } catch { setFallo(true);
    } finally { setLoading(false); }
  }, [pid]);
  useEffect(() => { load(); }, [load]);

  async function saveConfig() {
    if (!config || !pid) return;
    setSaving(true);
    try {
      const r = await widgetApi.updateConfig({
        projectId: pid,
        enabled: config.enabled,
        welcome_text: config.welcome_text,
        message_template: config.message_template,
        excluded_user_ids: config.excluded_user_ids,
        show_bubble: config.show_bubble,
        bubble_delay_ms: config.bubble_delay_ms,
        traducciones: config.traducciones || {},
      });
      if (r.success) toast({ title: '✓ Widget actualizado' });
    } catch (e: any) {
      toast({ title: 'Error', description: e?.data?.error || e?.message, variant: 'destructive' });
    } finally { setSaving(false); }
  }

  async function updateUser(u: CandidateUser, patch: Partial<CandidateUser>) {
    try {
      await widgetApi.updateUserPhone(u.id, {
        whatsapp_phone: patch.whatsapp_phone,
        whatsapp_display_name: patch.whatsapp_display_name,
        whatsapp_widget_active: patch.whatsapp_widget_active,
      });
      setUsers(users.map(x => x.id === u.id ? { ...x, ...patch } : x));
    } catch (e: any) {
      toast({ title: 'Error', description: e?.data?.error || e?.message, variant: 'destructive' });
    }
  }

  // Rediseño CRM#1441: de borde a borde, sin tarjetas. Cada bloque en su sección y
  // los avisos como franjas.
  const titulo = (<span className="flex items-center gap-2"><WhatsappLogo size={22} weight="fill" className="text-success" /> Widget WhatsApp</span>) as unknown as string;
  const campo = 'h-8 w-full rounded-[7px] border border-border bg-card px-2.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40';
  const etiqueta = 'text-xs font-medium text-muted-foreground';

  if (!pid) {
    return (
      /* El margen de scroll de lo que señala el recorrido (#619, tanda H): que la
         barra fija de arriba no tape el principio de lo señalado. */
      <Pantalla className="max-sm:[&_[data-recorrido]]:scroll-mt-64">
        <PageHeader
          title={titulo}
          subtitle={activeIssuerId ? `Los campus de ${activeIssuer?.nombre || 'la empresa'}, sumados.` : 'Todos los campus, sumados.'}
          actions={<VerRecorrido id="widget-web" />}
        />
        <div data-recorrido="widget-pulsaciones">
          <PulsacionesDelBoton
            ambito={{ issuerId: activeIssuerId ? Number(activeIssuerId) : null }}
            titulo={activeIssuerId ? activeIssuer?.nombre || 'la empresa' : 'todos los campus'}
          />
        </div>
        <p className="border-b border-border px-4 py-2.5 text-xs text-muted-foreground lg:px-6">
          El botón (gestoras, textos y el código para la web) se configura en cada campus: elígelo en la cabecera.
        </p>
      </Pantalla>
    );
  }
  if (fallo && !loading) return <NoSeHaPodidoLeer que="los ajustes del botón de WhatsApp" onReintentar={load} />;
  if (loading || !config) return <div className="p-8 text-muted-foreground">Cargando…</div>;

  const dataUrl = apiPublicUrl(`/w/data/${pid}.json`);
  // El código para la web, con el idioma elegido (vacío = el de cada página). Ver lib/snippet.ts.
  const embedCode = construirSnippet({ dataUrl, idioma: idiomaCodigo });
  const activeInWidget = users.filter(u => u.in_project && u.whatsapp_widget_active && u.whatsapp_phone && !config.excluded_user_ids.includes(u.id));

  function copyEmbed() {
    navigator.clipboard.writeText(embedCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    /* El margen de scroll de lo que señala el recorrido (#619, tanda H). */
    <Pantalla className="max-sm:[&_[data-recorrido]]:scroll-mt-64">
      <PageHeader
        title={titulo}
        subtitle={`Botón flotante rotativo para ${activeProject?.nombre}. Pegá el snippet en tu sitio web.`}
        actions={<VerRecorrido id="widget-web" listo={!loading} />}
      />

      <div className="bg-warning-soft border border-warning/30 rounded-md p-3 flex items-start gap-2 text-xs">
        <div>
          <strong className="text-warning-soft-foreground">Los cambios se reflejan en ~1 minuto</strong>
          <p className="text-xs text-warning-soft-foreground mt-0.5">
            Si activas/desactivas una gestora o cambias el mensaje, los visitantes verán el cambio en menos de 1 minuto. El widget carga de forma asíncrona (impacto SEO cero).
          </p>
        </div>
      </div>

      {/* Cuántos pulsan y cuántos pasan a la conversación (29/10). */}
      <div data-recorrido="widget-pulsaciones">
        <PulsacionesDelBoton ambito={{ projectId: pid }} />
      </div>

      {/* Embed snippet */}
      <Seccion
        data-recorrido="widget-codigo"
        titulo="Código para tu sitio web"
        accion={
          <span className="inline-flex h-[22px] items-center rounded-[6px] bg-success-soft px-2 text-xs font-medium text-success-soft-foreground">
            {activeInWidget.length} gestoras activas
          </span>
        }
      >
        <div className="max-w-4xl space-y-3 pt-1">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <label htmlFor="idioma-codigo" className={etiqueta}>Idioma del botón</label>
            <select id="idioma-codigo" value={idiomaCodigo} onChange={(e) => setIdiomaCodigo(e.target.value as IdiomaWidget | '')}
              className="h-8 rounded-[7px] border border-border bg-card px-2 text-sm">
              <option value="">Automático (el de cada página)</option>
              {IDIOMAS_WIDGET.map((i) => <option key={i.codigo} value={i.codigo}>Siempre en {i.nombre}</option>)}
            </select>
            <span className="text-xs text-muted-foreground">
              {idiomaCodigo ? 'Para webs de un solo idioma.' : 'Una web con varios idiomas usa el mismo código: cada página sale en el suyo.'}
            </span>
          </div>
          <p className="text-xs text-muted-foreground">
            Copia este código y pégalo antes del <code className="px-1 bg-muted rounded text-xs">&lt;/body&gt;</code> de tu landing
            (en WordPress: Elementor → Configuración del sitio → Código personalizado → "End of body").
          </p>
          <div className="flex gap-2 items-stretch">
            <textarea readOnly value={embedCode} onClick={(e) => (e.target as HTMLTextAreaElement).select()}
              className="flex-1 h-32 px-3 py-2 rounded-[7px] border border-border bg-muted/50 text-xs font-mono resize-none" />
            <Button variant="outline" onClick={copyEmbed} className="self-start">
              {copied ? <><CheckCircle size={14} weight="bold" className="text-success" /> Copiado</> : <><Copy size={14} weight="bold" /> Copiar</>}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            El botón es HTML inline → aparece <strong>siempre</strong>, fijo abajo-derecha, sin que WP Rocket/LiteSpeed lo bloqueen.
            La rotación de gestoras se actualiza desde el CRM automáticamente.
            Si en Configuración › Asignación de leads está encendida para este campus, el botón lleva a la gestora activa a la que le toca;
            si no hay ninguna activa, sigue al azar. Pulsar no asigna nada: cuenta cuando la persona escribe o cuando se registra el lead.
          </p>
          <a href={dataUrl} target="_blank" rel="noopener noreferrer" className="text-xs text-primary hover:underline inline-flex items-center gap-1">
            Ver datos del widget <ArrowSquareOut size={12} />
          </a>
        </div>
      </Seccion>

      {/* Config */}
      <Seccion data-recorrido="widget-configuracion" titulo="Configuración del widget">
        <div className="max-w-4xl space-y-4 pt-1">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={config.enabled} onChange={e => setConfig({ ...config, enabled: e.target.checked })} />
            Widget activo (mostrar el botón en el sitio)
          </label>

          {/* Los textos, por idioma (12/10). El español es el de siempre; en los demás, vacío = el de por defecto. */}
          <div>
            <Pestanas<IdiomaWidget>
              etiqueta="Idioma de los textos"
              activa={idiomaTab}
              onCambiar={setIdiomaTab}
              pestanas={IDIOMAS_WIDGET.map((i) => {
                const escrito = i.codigo !== 'es' && !!(config.traducciones?.[i.codigo as OtroIdioma]?.welcome || config.traducciones?.[i.codigo as OtroIdioma]?.template);
                return { clave: i.codigo as IdiomaWidget, texto: `${i.nombre}${i.codigo === 'es' ? ' (base)' : escrito ? ' ✓' : ''}` };
              })}
            />
            {idiomaTab !== 'es' && (
              <p className="mt-1.5 text-xs text-muted-foreground">
                Lo ven las páginas de la web en {IDIOMAS_WIDGET.find((i) => i.codigo === idiomaTab)?.nombre}. Si lo dejas vacío, sale el texto por defecto (el que ves en gris).
              </p>
            )}
          </div>

        {(() => {
          const esBase = idiomaTab === 'es';
          const otro = idiomaTab as OtroIdioma;
          const trad = esBase ? {} : (config.traducciones?.[otro] || {});
          const defecto = esBase ? null : POR_DEFECTO_WIDGET[otro];
          const welcome = esBase ? config.welcome_text : (trad.welcome || '');
          const template = esBase ? config.message_template : (trad.template || '');
          const poner = (campo: 'welcome' | 'template', valor: string) => {
            if (esBase) {
              setConfig({ ...config, ...(campo === 'welcome' ? { welcome_text: valor } : { message_template: valor }) });
              return;
            }
            const actual = config.traducciones || {};
            setConfig({ ...config, traducciones: { ...actual, [otro]: { ...(actual[otro] || {}), [campo]: valor } } });
          };
          const firstActive = users.find(u => u.in_project && u.whatsapp_widget_active && u.whatsapp_phone && !config.excluded_user_ids.includes(u.id));
          const nombreG = firstActive ? (firstActive.whatsapp_display_name || firstActive.nombre) : '(gestora)';
          const preview = (template || defecto?.template || '')
            .replace(/\{\{nombre\}\}/g, nombreG)
            .replace(/\{\{project\}\}/g, config.project_nombre || '(proyecto)')
            .replace(/\{\{url\}\}/g, 'https://tu-landing.com/curso-xyz');
          return (
            <>
              <div>
                <label className="text-xs font-semibold text-muted-foreground">Texto de la burbuja</label>
                <input value={welcome} onChange={e => poner('welcome', e.target.value)}
                  placeholder={defecto?.welcome || '¿Hablamos?'} maxLength={500}
                  className="w-full h-9 px-3 mt-1 rounded-md border border-border bg-background text-sm" />
              </div>

                <div>
                  <label className={etiqueta}>Plantilla del mensaje</label>
                  <div className="mt-1 mb-2 rounded-[7px] bg-info-soft px-3 py-2 text-xs">
                    <strong className="text-info-soft-foreground">Variables disponibles:</strong>
                    <div className="flex flex-wrap gap-2 mt-1">
                      <code className="bg-muted px-1.5 py-0.5 rounded">{'{{nombre}}'}</code>
                      <span className="text-muted-foreground">→ nombre de la gestora que sale en la rotación</span>
                    </div>
                    <div className="flex flex-wrap gap-2 mt-1">
                      <code className="bg-muted px-1.5 py-0.5 rounded">{'{{project}}'}</code>
                      <span className="text-muted-foreground">→ nombre del proyecto ({config.project_nombre})</span>
                    </div>
                    <div className="flex flex-wrap gap-2 mt-1">
                      <code className="bg-muted px-1.5 py-0.5 rounded">{'{{url}}'}</code>
                      <span className="text-muted-foreground">→ URL de la página donde está embebido el widget</span>
                    </div>
                  </div>
                  <input value={template} onChange={e => poner('template', e.target.value)}
                    placeholder={defecto?.template || 'Hola {{nombre}} de {{project}}. Quiero información sobre: {{url}}'} maxLength={1000}
                    className={`${campo} font-mono`} />
                  <div className="mt-2 rounded-[7px] border border-border bg-muted/30 px-3 py-2 text-xs">
                    <div className="text-muted-foreground">Vista previa · {IDIOMAS_WIDGET.find((i) => i.codigo === idiomaTab)?.nombre}</div>
                    <div className="mt-1"><b className="text-success">{nombreG}</b> {welcome || defecto?.welcome}</div>
                    <div className="mt-0.5 italic text-success">«{preview}»</div>
                  </div>
                </div>
              </>
            );
          })()}

          <div className="grid grid-cols-2 gap-3">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={config.show_bubble} onChange={e => setConfig({ ...config, show_bubble: e.target.checked })} />
              Mostrar burbuja con nombre
            </label>
            <div>
              <label className={etiqueta}>Aparece a los (ms)</label>
              <input type="number" min="0" value={config.bubble_delay_ms}
                onChange={e => setConfig({ ...config, bubble_delay_ms: Number(e.target.value) })}
                className={`${campo} mt-1`} />
            </div>
          </div>

          <Button onClick={saveConfig} disabled={saving}>
            <FloppyDisk size={14} weight="bold" /> {saving ? 'Guardando…' : 'Guardar configuración'}
          </Button>
        </div>
      </Seccion>

      {/* Gestoras */}
      <Seccion
        data-recorrido="widget-gestoras"
        titulo={`Gestoras de ${config.project_nombre}`}
        detalle="Solo aparecen las gestoras y los admin de este proyecto. Activa/desactiva la rotación con los checkboxes."
        sinRelleno
      >
        {users.length === 0 ? (
          <div className="px-4 py-8 text-center text-sm text-muted-foreground lg:px-6">
            Este proyecto no tiene usuarios asignados todavía.
          </div>
        ) : (
          /* En el móvil la tabla es más ancha que la tarjeta: se desliza, no se corta (#619, tanda H). */
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 border-b">
                <tr>
                  <th className="px-3 py-2 text-left text-xs text-muted-foreground">Gestora (interno)</th>
                  <th className="px-3 py-2 text-left text-xs text-muted-foreground">WhatsApp (sin +)</th>
                  <th className="px-3 py-2 text-left text-xs text-muted-foreground">Nombre visible en el botón</th>
                  <th className="px-3 py-2 text-center text-xs text-muted-foreground">En widget (todos proyectos)</th>
                  <th className="px-3 py-2 text-center text-xs text-muted-foreground">Excluir solo aquí</th>
                </tr>
              </thead>
              <tbody>
                {users.map(u => {
                  const excluded = config.excluded_user_ids.includes(u.id);
                  const inRotation = u.whatsapp_widget_active && !excluded && !!u.whatsapp_phone;
                  return (
                    <tr key={u.id} className={`border-b last:border-0 hover:bg-muted/30 ${inRotation ? 'bg-success-soft' : ''}`}>
                      <td className="px-3 py-2">
                        <div className="font-medium flex items-center gap-1.5">
                          {u.nombre}
                          {inRotation && <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded bg-success-soft text-success-soft-foreground">EN WIDGET</span>}
                        </div>
                        <div className="text-xs text-muted-foreground">{NOMBRE_ROL[u.role] || u.role}</div>
                      </td>
                      <td className="px-3 py-2">
                        <input value={u.whatsapp_phone || ''}
                          onChange={e => setUsers(users.map(x => x.id === u.id ? { ...x, whatsapp_phone: e.target.value } : x))}
                          onBlur={e => updateUser(u, { whatsapp_phone: e.target.value || null })}
                          placeholder="34612345678"
                          className="h-8 px-2 rounded border border-border bg-background text-xs font-mono w-36" />
                      </td>
                      <td className="px-3 py-2">
                        <input value={u.whatsapp_display_name || ''}
                          onChange={e => setUsers(users.map(x => x.id === u.id ? { ...x, whatsapp_display_name: e.target.value } : x))}
                          onBlur={e => updateUser(u, { whatsapp_display_name: e.target.value || null })}
                          placeholder="Ej: Diana"
                          className="h-8 px-2 rounded border border-warning/30 bg-warning-soft text-xs w-32 font-medium" />
                      </td>
                      <td className="px-3 py-2 text-center">
                        <input type="checkbox" checked={u.whatsapp_widget_active}
                          onChange={e => updateUser(u, { whatsapp_widget_active: e.target.checked })} />
                      </td>
                      <td className="px-3 py-2 text-center">
                        <input type="checkbox" checked={excluded}
                          onChange={e => {
                            const next = e.target.checked
                              ? [...config.excluded_user_ids, u.id]
                              : config.excluded_user_ids.filter(id => id !== u.id);
                            setConfig({ ...config, excluded_user_ids: next });
                          }} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Seccion>

      <div className="border-b border-border bg-info-soft px-4 py-3 text-xs text-muted-foreground lg:px-6">
        <strong>Cómo funciona:</strong>
        <ul className="list-disc list-inside mt-1 space-y-0.5">
          <li>Solo aparecen los usuarios asignados a <strong>{config.project_nombre}</strong>. Si falta alguien, asignalo desde Configuración del proyecto.</li>
          <li><strong>"En widget"</strong> es global del usuario — si lo activás también la incluye en widgets de otros proyectos donde participe.</li>
          <li><strong>"Excluir solo aquí"</strong> la quita SOLO de este widget (sin tocar otros proyectos).</li>
          <li>Cada proyecto = su propio URL/widget independiente.</li>
        </ul>
      </div>
    </Pantalla>
  );
}
