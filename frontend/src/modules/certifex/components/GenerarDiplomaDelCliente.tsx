import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { Certificate } from '@phosphor-icons/react';
import usePermission from '@/shared/hooks/usePermission';
import { toast } from '@/shared/hooks/useToast';
import { useProjectContextOpcional } from '@/contexts/ProjectContext';
import { emisionesApi, type CampusCertifex } from '../api/certifex.api';
import { centroDelProyecto } from '../lib/centroDelProyecto';

const DialogoNuevoDiploma = lazy(() => import('../pages/CertifexDiplomasPage').then((m) => ({ default: m.DialogoNuevoDiploma })));

/*
  «Generar diploma» desde la ficha del cliente (Diego, 10/12/2026: «que puedan generarlo
  desde sus clientes, porque ellos no tienen Moodle»). Solo en un campus SIN Moodle, como
  Academia IA: en los que tienen Moodle la solicitud llega del curso. Abre el mismo
  «Nuevo diploma» del panel de Diplomas con el campus, el cliente y, si sus ventas son de
  una sola formación, esa formación ya puestos. Crea la solicitud: queda en Diplomas ›
  Pendientes para aprobarla y emitirla, como siempre. Con el permiso de emitir diplomas.
*/
interface LeadLite { id: number; nombre?: string | null; email?: string | null; telefono?: string | null; project_id?: number | null }
interface VentaLite { producto_contratado_id?: number | null }

export default function GenerarDiplomaDelCliente({ lead, ventas }: { lead: LeadLite | null; ventas: VentaLite[] }) {
  const { can } = usePermission();
  const puede = can('diplomas.emit');
  const proyectoCtx = useProjectContextOpcional() as { projects?: { id: number; nombre?: string; slug?: string }[] } | null;
  const [campus, setCampus] = useState<CampusCertifex[] | null>(null);
  const [abierto, setAbierto] = useState(false);

  useEffect(() => {
    if (!puede || !lead?.project_id) return;
    let vivo = true;
    emisionesApi.centros().then((r) => { if (vivo) setCampus(r.data ?? []); }).catch(() => { if (vivo) setCampus([]); });
    return () => { vivo = false; };
  }, [puede, lead?.project_id]);

  const centro = useMemo(
    () => centroDelProyecto(campus, lead?.project_id ?? null, proyectoCtx?.projects ?? []),
    [campus, lead?.project_id, proyectoCtx?.projects],
  );
  // La formación: si todas sus ventas son de la misma, esa; si no, la elige quien lo crea.
  const productoId = useMemo(() => {
    const ids = [...new Set(ventas.map((v) => v.producto_contratado_id).filter((x): x is number => !!x))];
    return ids.length === 1 ? ids[0] : null;
  }, [ventas]);

  if (!puede || !lead || !centro || centro.moodleUrl) return null;

  return (
    <>
      <button type="button" onClick={() => setAbierto(true)}
        className="w-full inline-flex items-center justify-center gap-2 h-10 rounded-xl border border-primary/30 bg-primary/5 text-sm font-semibold text-primary hover:bg-primary/10">
        <Certificate size={16} weight="duotone" aria-hidden="true" /> Generar diploma
      </button>
      {abierto && (
        <Suspense fallback={null}>
          <DialogoNuevoDiploma
            campus={[centro]}
            inicial={{
              centro: centro.codigo,
              cliente: { id: lead.id, nombre: lead.nombre ?? null, email: lead.email ?? null, telefono: lead.telefono ?? null },
              productoId,
            }}
            alCerrar={() => setAbierto(false)}
            alCrear={(r) => {
              setAbierto(false);
              toast({
                title: r.yaExistia ? 'Ya tenía su solicitud de diploma' : 'Diploma creado',
                description: `${r.curso}: queda en Diplomas › Pendientes para aprobarlo y emitirlo.${r.avisoDni ? ` ${r.avisoDni}` : ''}`,
              });
            }}
          />
        </Suspense>
      )}
    </>
  );
}
