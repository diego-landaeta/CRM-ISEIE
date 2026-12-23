import { useCallback, useEffect, useState } from 'react';
import { GraduationCap, Check, WarningCircle, ArrowSquareOut } from '@phosphor-icons/react';
import PageHeader from '@/shared/components/ui/PageHeader';
// El recorrido guiado de la pantalla (CRM-ISEIE#619, gemela de CRM#941): señala, paso a paso, cada parte.
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import { Pantalla } from '@/shared/components/ui/Seccion';
import { Button } from '@/shared/components/ui/button';
import { FranjaCifras, CifraFranja } from '@/shared/components/ui/FranjaCifras';
import { Tabla, Th, Td, Fila as FilaTabla } from '@/shared/components/ui/Tabla';
import client from '@/shared/api/client';
import { toast } from '@/shared/hooks/useToast';
import { useProjectContext } from '@/contexts/ProjectContext';
import { formatDate } from '@/shared/lib/format';

/**
 * Las ventas que no dicen de qué formación son (#41).
 *
 * 321 cobradas sin curso del catálogo detrás. La consecuencia no es estética:
 * sin formación no se sabe de quién es la comisión y **ningún profesor cobra**
 * por ellas; en los informes salen bajo «servicio académico», que es el texto
 * que traía el pago.
 *
 * Esta pantalla hace las dos primeras subfases: enseñar la lista con lo que se
 * sepa de cada una, y proponer el cruce de las que se puedan por el nombre.
 *
 * LO QUE NO HACE, Y ES A PROPÓSITO: atarlas sola. La sugerencia se propone y
 * la confirma una persona, de una en una. Atar un cobro a la formación
 * equivocada es peor que dejarlo sin atar — lo segundo se ve en esta lista;
 * lo primero se le paga a quien no era y no sale en ningún aviso. Ese aviso
 * está escrito desde el 14/09 en `scripts/venta-177-sin-formacion.sql`, a
 * cuenta de una tutora que casi cobra lo de otra.
 */

interface Sugerencia { id: number; nombre: string }
interface Fila {
  id: number;
  fecha: string;
  alumno: string | null;
  alumnoEmail: string | null;
  texto: string | null;
  importe: number;
  cobrado: number;
  sugerencia: Sugerencia | null;
}
interface Datos {
  filas: Fila[];
  total: number;
  conSugerencia: number;
  sinTexto: number;
  importe: number;
  /** Lo cobrado de verdad: lo que suma la tarjeta. `importe` es lo vendido. */
  cobrado: number;
}

const eur = (n: number) => n.toLocaleString('es-ES', { style: 'currency', useGrouping: 'always' as unknown as boolean, currency: 'EUR' });

export default function VentasSinFormacionPage() {
  const { activeProject } = useProjectContext() as { activeProject: { id?: number | null; nombre?: string } | null };
  const pid = activeProject?.id;
  const [datos, setDatos] = useState<Datos | null>(null);
  const [cargando, setCargando] = useState(true);
  // El servidor no ha respondido: no es lo mismo que «todas tienen su formación».
  const [fallo, setFallo] = useState(false);
  const [atando, setAtando] = useState<number | null>(null);

  const cargar = useCallback(async () => {
    if (!pid) return;
    setCargando(true);
    setFallo(false);
    try {
      const r = await client.get<Datos>(`/ventas/sin-formacion?projectId=${pid}`);
      setDatos(r?.success ? r.data : null);
    } catch { setDatos(null); setFallo(true); } finally { setCargando(false); }
  }, [pid]);
  useEffect(() => { cargar(); }, [cargar]);

  /** Atar UNA venta a la formación propuesta. De una en una, y confirmando. */
  async function atar(f: Fila) {
    if (!f.sugerencia) return;
    if (!confirm(
      `Esta venta pasará a ser de «${f.sugerencia.nombre}».\n\n`
      + `Con eso, su comisión irá al profesor de esa formación. Comprueba que es la correcta: `
      + `atarla a la equivocada se le paga a quien no era.\n\n¿Seguir?`)) return;
    setAtando(f.id);
    try {
      const r = await client.patch(`/conversions/${f.id}`, { producto_contratado_id: f.sugerencia.id });
      if (r?.success) {
        toast({ title: 'Atada', description: `#${f.id} → ${f.sugerencia.nombre}` });
        await cargar();
      }
    } catch (e: unknown) {
      const err = e as { data?: { error?: string }; message?: string };
      toast({ title: 'No se pudo atar', description: err?.data?.error || err?.message, variant: 'destructive' });
    } finally { setAtando(null); }
  }

  if (!pid) return <div className="p-8 text-muted-foreground">Selecciona un proyecto.</div>;

  const sinSugerencia = (datos?.total || 0) - (datos?.conSugerencia || 0);

  return (
    /* Rediseño #1441: de borde a borde, sin tarjetas. Cifras en franja, el aviso como
       franja y la lista con Tabla. `Pantalla` pone el margen de scroll de lo que señala
       el recorrido (#941); en el móvil, más. */
    <Pantalla className="max-sm:[&_[data-recorrido]]:scroll-mt-64">
      <PageHeader
        title="Ventas sin formación"
        subtitle={`Cobradas, pero sin curso del catálogo detrás — ${activeProject?.nombre || ''}`}
        actions={<VerRecorrido id="ventas-sin-formacion" listo={!cargando} />}
      />

      {cargando ? (
        <div className="h-24 animate-pulse border-b border-border bg-muted/40" />
      ) : fallo ? (
        <div className="border-b border-border bg-card px-4 py-8 text-center lg:px-6">
          <WarningCircle size={24} className="mx-auto mb-2 text-muted-foreground" weight="duotone" aria-hidden="true" />
          <p className="text-sm font-semibold">No se han podido cargar las ventas sin formación</p>
          <p className="mt-1 text-[12.5px] text-muted-foreground">No es que no haya: el servidor no ha respondido. Vuelve a intentarlo.</p>
          <Button variant="outline" onClick={() => cargar()} className="mt-3">Reintentar</Button>
        </div>
      ) : !datos || datos.total === 0 ? (
        <div className="border-b border-border bg-card px-4 py-8 text-center lg:px-6">
          <GraduationCap size={24} className="mx-auto mb-2 text-success" weight="duotone" aria-hidden="true" />
          <p className="text-sm font-semibold">Todas las ventas cobradas tienen su formación</p>
          <p className="mt-1 text-[12.5px] text-muted-foreground">No hay nada que cruzar en este proyecto.</p>
        </div>
      ) : (
        <>
          <div data-recorrido="sinformacion-tarjetas">
          <FranjaCifras etiqueta="Las ventas sin formación">
            <CifraFranja titulo="Sin formación" cifra={datos.total} detalle={`${eur(datos.cobrado)} cobrados`} />
            <CifraFranja titulo="Se pueden cruzar" cifra={<span className="text-success">{datos.conSugerencia}</span>}
              detalle="el nombre coincide con un curso" />
            <CifraFranja titulo="A mano" cifra={<span className="text-warning">{sinSugerencia}</span>}
              detalle={datos.sinTexto > 0 ? `${datos.sinTexto} sin ningún texto` : 'sin candidato único'} />
          </FranjaCifras>
          </div>

          {/* Por qué esto importa, en una línea: sin esto la lista parece
              una tarea administrativa y es dinero que alguien no cobra. */}
          <div data-recorrido="sinformacion-aviso" className="border-b border-border bg-warning-soft px-4 py-2.5 text-[13px] text-warning-soft-foreground lg:px-6">
            Mientras una venta no diga de qué formación es, <strong>su profesor no cobra comisión</strong> por
            ella y en los informes sale como «servicio académico». Las sugerencias se confirman una a una: atar
            un cobro a la formación equivocada se le paga a quien no era.
          </div>

          <div data-recorrido="sinformacion-lista" className="border-b border-border bg-card">
            <Tabla>
              <thead>
                <tr>
                  <Th>Fecha</Th>
                  <Th>Alumno</Th>
                  <Th>Lo que dice la venta</Th>
                  <Th numero>Cobrado</Th>
                  <Th>Formación propuesta</Th>
                  <Th className="w-24"><span className="sr-only">Acción</span></Th>
                </tr>
              </thead>
              <tbody>
                {datos.filas.map((f) => (
                  <FilaTabla key={f.id}>
                    <Td>{formatDate(f.fecha)}</Td>
                    <Td className="py-1.5">
                      <p className="font-medium">{f.alumno || '—'}</p>
                      <p className="text-[12px] text-tenue">{f.alumnoEmail || ''}</p>
                    </Td>
                    <Td className="whitespace-normal text-[13px]">
                      {f.texto || <span className="text-warning">— no dice nada —</span>}
                    </Td>
                    <Td numero>{eur(f.cobrado)}</Td>
                    <Td className="whitespace-normal text-[13px]">
                      {f.sugerencia
                        ? <span className="text-success">{f.sugerencia.nombre}</span>
                        : <span className="text-muted-foreground">sin candidato único</span>}
                    </Td>
                    <Td className="pr-5 text-right">
                      {f.sugerencia ? (
                        <Button
                          variant="outline" size="sm"
                          onClick={() => atar(f)} disabled={atando === f.id}
                          className="border-success/40 text-success hover:bg-success-soft hover:text-success"
                        >
                          <Check size={12} weight="bold" aria-hidden="true" /> {atando === f.id ? '…' : 'Atar'}
                        </Button>
                      ) : (
                        <Button asChild variant="outline" size="sm">
                          <a
                            href={`${(import.meta.env.BASE_URL || "/").replace(/\/$/, "")}/ventas/${f.id}`} target="_blank" rel="noopener noreferrer"
                            title="Abrir la venta para ponerle la formación a mano"
                          >
                            <ArrowSquareOut size={12} aria-hidden="true" /> Abrir
                          </a>
                        </Button>
                      )}
                    </Td>
                  </FilaTabla>
                ))}
              </tbody>
            </Tabla>
          </div>

          {sinSugerencia > 0 && (
            <p data-recorrido="sinformacion-a-mano" className="flex items-start gap-1.5 px-4 py-3 text-[12.5px] text-muted-foreground lg:px-6">
              <WarningCircle size={13} className="mt-0.5 flex-shrink-0" aria-hidden="true" />
              Las {sinSugerencia} de «sin candidato único» son las que hay que mirar con Diego: o no dicen
              nada, o su texto encaja con más de un curso del catálogo y no se puede adivinar cuál.
            </p>
          )}
        </>
      )}
    </Pantalla>
  );
}
