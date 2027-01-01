import { useEffect, useState } from 'react';
import { Pulse, CheckCircle, WarningCircle, XCircle, ArrowClockwise } from '@phosphor-icons/react';
import client from '@/shared/api/client';
// Los dos bloques nuevos. Se AÑADEN a lo que esta pantalla ya tenia
// —Componentes e Incidencias—; no lo sustituyen.
import PiezasDelSistema from '@/modules/status/components/PiezasDelSistema';
import CorreosEnviados from '@/modules/status/components/CorreosEnviados';
import usePermission from '@/shared/hooks/usePermission';
import PageHeader from '@/shared/components/ui/PageHeader';
// El recorrido guiado de la pantalla (#619, tanda K; gemela de CRM#941).
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import { Pantalla, Seccion } from '@/shared/components/ui/Seccion';

const STATUS_META = {
  operational: { label: 'Operativo',    tone: 'green',  Icon: CheckCircle },
  degraded:    { label: 'Degradado',    tone: 'amber',  Icon: WarningCircle },
  partial:     { label: 'Parcial',      tone: 'amber',  Icon: WarningCircle },
  major:       { label: 'Caído',        tone: 'rose',   Icon: XCircle },
  maintenance: { label: 'Mantenimiento', tone: 'sky',   Icon: ArrowClockwise },
};

// Lo que guarda el servidor, dicho en castellano (salía «warning · investigating»).
const SEVERIDAD = { info: 'Informativa', warning: 'Media', critical: 'Crítica' };
const ESTADO_INCIDENCIA = { investigating: 'Investigando', identified: 'Causa localizada', monitoring: 'En observación', resolved: 'Resuelta' };

const TONE_CLASS = {
  green: 'text-[hsl(var(--iseie-green))] bg-[hsl(var(--iseie-green))]/10 ring-[hsl(var(--iseie-green))]/20',
  amber: 'text-warning-soft-foreground bg-warning-soft ring-warning/30',
  rose:  'text-destructive-soft-foreground bg-destructive-soft ring-destructive/30',
  sky:   'text-info-soft-foreground bg-info-soft ring-info/30',
};

export default function StatusPage() {
  // Las piezas y los correos piden `status.view` (#631, gemela de CRM#643): sin
  // él el servidor da 403, así que ni se piden ni se pintan. Componentes e
  // incidencias son públicos y se quedan para todos.
  const { can } = usePermission();
  const veEstado = can('status.view');
  const [components, setComponents] = useState([]);
  const [incidents, setIncidents] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        // GET /status trae los componentes (con su comprobación en vivo) y SOLO las
        // incidencias activas. Antes se pedía `/status/components`, que no existe
        // (404 → sin componentes → «Hay incidencias activas» con todo bien), y
        // `/status/incidents?status=active`, que ignora el filtro y da el historial.
        const estado = await client.get('/status').then((r) => r?.data || {}).catch(() => ({}));
        if (!cancelled) {
          setComponents(Array.isArray(estado.components) ? estado.components : []);
          setIncidents(Array.isArray(estado.active_incidents) ? estado.active_incidents : []);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => { cancelled = true; };
  }, []);

  // Todo bien = ninguna incidencia activa y ningún componente fuera de «Operativo».
  // Sin componentes registrados no es una incidencia.
  const allOperational = !loading && incidents.length === 0 && components.every((c) => c.status === 'operational');

  // Rediseño CRM#1441: de borde a borde, sin tarjetas; el resumen en una franja y
  // los componentes y las incidencias, cada uno en su sección.
  return (
    <Pantalla className="max-sm:[&_[data-recorrido]]:scroll-mt-64">
      <PageHeader title="Estado del sistema" subtitle="Monitoreo en tiempo real de los servicios del CRM."
        actions={<VerRecorrido id="status" />} />

      {/* Banner resumen */}
      <div data-recorrido="status-resumen" className={`flex items-center gap-3 border-b border-border px-4 py-4 lg:px-6 ${allOperational ? 'bg-success-soft' : 'bg-card'}`}>
        <div className={`flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full ring-1 ${allOperational ? TONE_CLASS.green : 'bg-muted text-muted-foreground ring-border'}`}>
          {allOperational ? <CheckCircle size={18} weight="fill" /> : <Pulse size={18} weight="duotone" />}
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold">
            {allOperational ? 'Todos los sistemas operativos' : loading ? 'Cargando estado...' : 'Hay incidencias activas'}
          </div>
          <div className="mt-0.5 text-xs text-muted-foreground">
            Actualizado {new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}
          </div>
        </div>
      </div>

      {/* Componentes */}
      <Seccion titulo="Componentes" sinRelleno data-recorrido="status-componentes">
        {loading && (
          <div className="px-4 py-6 text-center text-sm text-muted-foreground lg:px-6">Cargando componentes...</div>
        )}
        {!loading && components.length === 0 && (
          <div className="px-4 py-6 text-center text-sm text-muted-foreground lg:px-6">
            Sin componentes registrados. Configura los componentes en la base de datos para verlos aquí.
          </div>
        )}
        {components.map((c) => {
          const meta = STATUS_META[c.status] || STATUS_META.operational;
          const Icon = meta.Icon;
          return (
            <div key={c.id} className="flex items-center gap-3 border-t border-border/60 px-4 py-3 lg:px-6">
              <div className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full ${TONE_CLASS[meta.tone]}`}>
                <Icon size={16} weight="fill" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium">{c.name}</div>
                <div className="text-xs text-tenue">/{c.slug}</div>
              </div>
              <span className={`inline-flex h-[22px] items-center rounded-[6px] px-2 text-xs font-medium ring-1 ${TONE_CLASS[meta.tone]}`}>
                {meta.label}
              </span>
            </div>
          );
        })}
      </Seccion>

      {/* Incidencias activas */}
      {incidents.length > 0 && (
        <Seccion titulo="Incidencias activas" sinRelleno data-recorrido="status-incidencias">
          {incidents.map((i) => (
            <div key={i.id} className="border-t border-border/60 bg-warning-soft/40 px-4 py-3 lg:px-6">
              <div className="mb-1 text-sm font-semibold">{i.title}</div>
              {i.description && <p className="text-xs leading-relaxed text-muted-foreground">{i.description}</p>}
              <div className="mt-2 text-xs text-tenue">
                Severidad: {SEVERIDAD[i.severity] || i.severity} · Estado: {ESTADO_INCIDENCIA[i.status] || i.status}
              </div>
            </div>
          ))}
        </Seccion>
      )}
      {veEstado && <div data-recorrido="status-piezas"><PiezasDelSistema /></div>}

      {veEstado && <div data-recorrido="status-correos"><CorreosEnviados /></div>}
    </Pantalla>
  );
}
