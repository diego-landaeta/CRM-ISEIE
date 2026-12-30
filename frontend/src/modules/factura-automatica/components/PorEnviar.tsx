import { useState } from 'react';
import { Link } from 'react-router-dom';
import { FilePdf } from '@phosphor-icons/react';
import Dialogo, { PieDialogo } from '@/shared/components/ui/Dialogo';
import Field from '@/shared/components/ui/Field';
import usePermission from '@/shared/hooks/usePermission';
import { inputClass } from '@/shared/lib/ui';
import { toast } from '@/shared/hooks/useToast';
import { formatDateNumeric } from '@/shared/lib/format';
import { invoicesApi } from '@/modules/invoices/api/invoices.api';
import type { FacturaSola } from '../api/facturaAutomatica.api';
import { Button, buttonVariants } from '@/shared/components/ui/button';

/*
  «POR ENVIAR» (Diego, 25/11; ISEIE con FACTURA_ENVIO_REVISION_ADMIN).

  La factura automática sale con su número y los datos que cargó la gestora,
  pero no se le manda al alumno: queda aquí. Administración la verifica (datos,
  importe, PDF y correo) y la envía. Cambiar los datos de la factura es la
  pantalla de Facturas de siempre; aquí solo se comprueba y se manda.
*/

const euros = (n: number | string) => `${Number(n || 0).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;

interface Props {
  facturas: FacturaSola[];
  rutaVenta: (id: number) => string;
  onEnviada: () => void;
}

export default function PorEnviar({ facturas, rutaVenta, onEnviada }: Props) {
  const { can } = usePermission();
  const puedeEnviar = can('facturas.envio_auto') && can('facturas.enviar');
  const [abierta, setAbierta] = useState<FacturaSola | null>(null);
  const [email, setEmail] = useState('');
  const [enviando, setEnviando] = useState(false);

  const abrir = (f: FacturaSola) => { setAbierta(f); setEmail(f.envio_email || ''); };

  // «Enviar por WhatsApp»: se descarga el PDF para mandarlo y queda marcada.
  async function porWhatsapp() {
    if (!abierta) return;
    setEnviando(true);
    try {
      await invoicesApi.downloadPdf(abierta.id, `${String(abierta.codigo).replace('/', '-')}.pdf`);
      await invoicesApi.enviadaPorWhatsapp(abierta.id);
      toast({ title: `✓ Factura ${abierta.codigo} marcada como enviada por WhatsApp`, description: 'El PDF está en Descargas: mándaselo por WhatsApp.' });
      setAbierta(null);
      onEnviada();
    } catch (err) {
      toast({ title: 'No se pudo', description: (err as Error)?.message, variant: 'destructive' });
    } finally { setEnviando(false); }
  }

  async function enviar() {
    if (!abierta) return;
    const correo = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)) {
      toast({ title: 'Ese correo no es válido', description: 'Revisa el correo al que va la factura.', variant: 'destructive' });
      return;
    }
    setEnviando(true);
    try {
      await invoicesApi.send(abierta.id, correo);
      toast({ title: `✓ Factura ${abierta.codigo} enviada`, description: `A ${correo}.` });
      setAbierta(null);
      onEnviada();
    } catch (err) {
      toast({ title: 'No se pudo enviar', description: (err as Error)?.message, variant: 'destructive' });
    } finally { setEnviando(false); }
  }

  return (
    <section className="bg-card border border-border rounded-lg overflow-hidden" data-recorrido="fa-por-enviar">
      <h2 className="px-4 py-2.5 border-b border-border font-semibold text-sm flex items-center gap-2">
        Por enviar
        <span className="text-xs font-normal text-muted-foreground">· {facturas.length}</span>
      </h2>
      <p className="px-4 pt-2 text-xs text-muted-foreground">
        Facturas que salieron solas con los datos de la gestora y esperan a administración: verifica y envía.
      </p>
      {facturas.length === 0 ? (
        <p className="px-4 py-3 text-sm text-muted-foreground">No hay ninguna por enviar.</p>
      ) : (
        <ul className="divide-y divide-border/60">
          {facturas.map((f) => (
            <li key={f.id} className="px-4 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              <span className="font-mono text-xs font-semibold">{f.codigo}</span>
              <span className="text-xs text-muted-foreground">{formatDateNumeric(f.fecha)} · {f.campus}</span>
              {f.conversion_id
                ? <Link to={rutaVenta(f.conversion_id)} className="hover:underline">{f.cliente_nombre || '—'}</Link>
                : <span>{f.cliente_nombre || '—'}</span>}
              <span className="tabular-nums font-semibold">{euros(f.total)}</span>
              {puedeEnviar && (
                <button type="button" onClick={() => abrir(f)}
                  className={buttonVariants({ className: 'ml-auto' })}>
                  Verificar y enviar
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {abierta && (
        <Dialogo open onClose={() => setAbierta(null)} bloqueado={enviando} capa="z-[70]" ancho="lg"
          titulo={`Verificar y enviar · ${abierta.codigo}`}
          pie={(
            <PieDialogo>
              <Button type="button" variant="outline" onClick={() => setAbierta(null)} disabled={enviando}>Cancelar</Button>
              <Button type="button" variant="outline" disabled={enviando} onClick={porWhatsapp}>Enviar por WhatsApp</Button>
              <Button type="button" disabled={enviando} onClick={enviar}>{enviando ? 'Enviando…' : 'Enviar por correo desde el CRM'}</Button>
            </PieDialogo>
          )}>
          <dl className="grid grid-cols-[auto,1fr] gap-x-3 gap-y-1 text-sm">
            <dt className="text-muted-foreground">Cliente</dt><dd>{abierta.cliente_nombre || '—'}</dd>
            <dt className="text-muted-foreground">Documento</dt><dd>{abierta.cliente_nif || <span className="text-warning-soft-foreground">Sin documento</span>}</dd>
            <dt className="text-muted-foreground">Total</dt><dd className="tabular-nums font-semibold">{euros(abierta.total)}</dd>
            <dt className="text-muted-foreground">Fecha</dt><dd>{formatDateNumeric(abierta.fecha)} · {abierta.campus}</dd>
          </dl>
          <button type="button" onClick={() => invoicesApi.openPdf(abierta.id).catch((e: unknown) => toast({ title: 'No se pudo abrir el PDF', description: (e as Error)?.message, variant: 'destructive' }))}
            className={buttonVariants({ variant: 'outline' })}>
            <FilePdf size={14} aria-hidden="true" /> Ver el PDF
          </button>
          <Field label="Correo (si se envía por correo)" htmlFor="por-enviar-email">
            <input id="por-enviar-email" type="email" autoComplete="off" className={inputClass}
              value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <p className="text-xs text-muted-foreground">
            Si algún dato está mal, corrígelo antes en la factura (Facturas) o en la venta.
          </p>
          <p className="text-xs text-muted-foreground">
            Por WhatsApp: se descarga el PDF para que se lo mandes y la factura queda marcada como «Enviada por WhatsApp».
          </p>
        </Dialogo>
      )}
    </section>
  );
}
