import { useEffect, useState } from 'react';
import client from '@/shared/api/client';
import { useProjectContext } from '@/contexts/ProjectContext';
import PageHeader from '@/shared/components/ui/PageHeader';
// El recorrido guiado de la pantalla (#941, tanda E).
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import Chip from '@/shared/components/ui/Chip';
import { Pantalla } from '@/shared/components/ui/Seccion';
import { Tabla, Th, Td, Fila as FilaTabla } from '@/shared/components/ui/Tabla';

/**
 * Si cada gestora responde en WhatsApp, y lo que apunta (Diego, 30/10: «medir
 * actividad, si está activa en el WhatsApp respondiendo»).
 *
 * Lo de los chats sale de su número conectado al CRM; sin número, solo cuenta lo
 * que apunta en la ficha (que desde el chat ya puede ser un WhatsApp, una llamada
 * o un correo, y cuenta como contacto).
 */
interface Fila {
  id: number;
  nombre: string;
  chats: number;
  respondidos: number;
  sin_responder: number;
  mediana_min: number | null;
  texto: number;
  voz: number;
  ultimo_mensaje_del_numero: string | null;
  a_whatsapp: number;
  a_llamadas: number;
  a_correos: number;
  a_notas: number;
}

const PERIODOS = [
  { clave: 'hoy', etiqueta: 'Hoy', dias: 0 },
  { clave: '7', etiqueta: '7 días', dias: 6 },
  { clave: '30', etiqueta: '30 días', dias: 29 },
] as const;

const diaIso = (d: Date) => d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' });

function tiempo(min: number | null) {
  if (min == null) return '—';
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  return h < 24 ? `${h} h ${min % 60} min` : `${Math.round(h / 24)} d`;
}

function numero(ultimo: string | null) {
  if (!ultimo) return { texto: 'Sin conectar', aviso: true };
  const dias = (Date.now() - new Date(ultimo).getTime()) / 864e5;
  const cuando = new Date(ultimo).toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit' });
  return dias > 2 ? { texto: `Callado desde el ${cuando}`, aviso: true } : { texto: 'Conectado', aviso: false };
}

export default function ActividadWhatsappPage() {
  const { activeProject, activeIssuerId, activeIssuer } = useProjectContext() as {
    activeProject: { id?: number; nombre?: string } | null;
    activeIssuerId?: number | null;
    activeIssuer?: { nombre?: string } | null;
  };
  const [periodo, setPeriodo] = useState<(typeof PERIODOS)[number]['clave']>('7');
  const [filas, setFilas] = useState<Fila[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const pid = !activeIssuerId && activeProject?.id && Number(activeProject.id) > 0 ? Number(activeProject.id) : null;

  useEffect(() => {
    const dias = PERIODOS.find((p) => p.clave === periodo)?.dias ?? 6;
    const qs = new URLSearchParams({
      ...(activeIssuerId ? { issuerId: String(activeIssuerId) } : pid ? { projectId: String(pid) } : {}),
      from: diaIso(new Date(Date.now() - dias * 864e5)),
      to: diaIso(new Date()),
    });
    let vivo = true;
    setCargando(true);
    setError(null);
    client.get<{ filas: Fila[] }>(`/whatsapp/actividad?${qs}`)
      .then((r) => { if (vivo) setFilas(r.success ? r.data?.filas || [] : []); })
      .catch((e: { message?: string }) => { if (vivo) setError(e?.message || 'No se pudo cargar'); })
      .finally(() => { if (vivo) setCargando(false); });
    return () => { vivo = false; };
  }, [periodo, activeIssuerId, pid]);

  const ambito = activeIssuerId ? activeIssuer?.nombre || 'la empresa' : pid ? activeProject?.nombre : 'todos los campus';

  return (
    // El margen de scroll de lo que señala el recorrido (#941): la barra fija de
    // arriba no le tapa el principio. Rediseño CRM#1441: de borde a borde, sin tarjetas.
    <Pantalla className="max-sm:[&_[data-recorrido]]:scroll-mt-64">
      <PageHeader
        title="Actividad en WhatsApp"
        detalle={ambito}
        subtitle={`Si cada gestora responde y lo que apunta · ${ambito}`}
        actions={<VerRecorrido id="whatsapp-actividad" listo={!cargando} />}
      />

      <div data-recorrido="wa-actividad-periodo" className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2.5 lg:px-6">
        {PERIODOS.map((p) => (
          <Chip
            key={p.clave}
            activo={periodo === p.clave}
            aria-pressed={periodo === p.clave}
            onClick={() => setPeriodo(p.clave)}
          >
            {p.etiqueta}
          </Chip>
        ))}
      </div>

      <div data-recorrido="wa-actividad-tabla" className="border-b border-border bg-card">
        {cargando ? (
          <p className="px-4 py-8 text-center text-[13px] text-muted-foreground lg:px-6">Cargando…</p>
        ) : error ? (
          <p className="border-b border-border bg-destructive-soft px-4 py-2 text-[13px] text-destructive-soft-foreground lg:px-6">{error}</p>
        ) : !filas.length ? (
          <p className="px-4 py-8 text-center text-[13px] text-muted-foreground lg:px-6">Nadie ha tenido actividad en este periodo.</p>
        ) : (
          <Tabla>
            <thead>
              <tr>
                <Th>Gestora</Th>
                <Th>Su número</Th>
                <Th numero title="Chats en los que la persona escribió">Le escribieron</Th>
                <Th numero>Respondió</Th>
                <Th numero title="Chats que acaban en un mensaje de la persona">Sin responder</Th>
                <Th numero title="Mediana entre el primer mensaje y su respuesta">Tarda</Th>
                <Th numero title="Mensajes que mandó: escritos / audios">Mandó</Th>
                <Th numero title="Apuntados en la ficha: WhatsApp · llamadas · correos · notas">Apuntó</Th>
              </tr>
            </thead>
            <tbody>
              {filas.map((f) => {
                const n = numero(f.ultimo_mensaje_del_numero);
                return (
                  <FilaTabla key={f.id}>
                    <Td className="font-medium">{f.nombre}</Td>
                    <Td className={`text-[12.5px] ${n.aviso ? 'text-muted-foreground' : 'text-success'}`}>{n.texto}</Td>
                    <Td numero>{f.chats}</Td>
                    <Td numero>{f.respondidos}</Td>
                    <Td numero className={f.sin_responder ? 'font-semibold text-warning-soft-foreground' : ''}>{f.sin_responder}</Td>
                    <Td numero>{tiempo(f.mediana_min)}</Td>
                    <Td numero>{f.texto} / {f.voz}</Td>
                    <Td numero>{f.a_whatsapp} · {f.a_llamadas} · {f.a_correos} · {f.a_notas}</Td>
                  </FilaTabla>
                );
              })}
            </tbody>
          </Tabla>
        )}
        <p data-recorrido="wa-actividad-nota" className="max-w-4xl px-4 py-3 text-xs text-muted-foreground lg:px-6">
          «Le escribieron», «Respondió», «Sin responder», «Tarda» y «Mandó» salen de su número de WhatsApp conectado al CRM (WhatsApp › Conexión); sin número conectado salen a cero.
          «Apuntó» son los contactos que registró en la ficha: WhatsApp · llamadas · correos · notas.
        </p>
      </div>
    </Pantalla>
  );
}
