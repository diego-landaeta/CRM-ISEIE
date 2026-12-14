import { useEffect, useState } from 'react';
import { Receipt, FileText, Hourglass, Info } from '@phosphor-icons/react';
import { conversionsApi, type DocumentoAlCobrar as Documento } from '../api/conversions.api';

/*
  QUÉ DOCUMENTO SALE AL GUARDAR EL COBRO, ANTES DE GUARDARLO (CRM#1338).

  Soporte del 360 #1 y #9, ISEIE #6: en las ventas a cuotas las gestoras no
  sabían si al registrar un cobro les iba a salir una factura, una proforma o
  nada, ni por qué. Esta línea lo dice antes de pulsar «Confirmar cobro»:
  «Al guardar sale la factura 2026/0124 por 307,50 €», «va con la proforma…»
  o «no sale factura todavía, porque…», y qué hacer.

  Lo decide el servidor con el mismo camino que sigue el cobro de verdad, sin
  tocar nada (GET /conversions/:id/documento-al-cobrar). Se vuelve a preguntar
  al cambiar el importe o la fecha, con un pequeño respiro para no preguntar en
  cada tecla. Si no contesta, no se enseña nada: el cobro se puede guardar igual.
*/

const TONO: Record<Documento['documento'], string> = {
  factura: 'border-success/30 bg-success-soft text-success-soft-foreground',
  proforma: 'border-info/30 bg-info-soft text-info-soft-foreground',
  ninguno: 'border-warning/30 bg-warning-soft text-warning-soft-foreground',
};

function Icono({ d }: { d: Documento }) {
  if (d.documento === 'factura') return <Receipt size={16} weight="duotone" className="mt-0.5 shrink-0" />;
  if (d.documento === 'proforma') return <FileText size={16} weight="duotone" className="mt-0.5 shrink-0" />;
  if (d.cuando === 'mas_tarde') return <Hourglass size={16} weight="duotone" className="mt-0.5 shrink-0" />;
  return <Info size={16} weight="duotone" className="mt-0.5 shrink-0" />;
}

/** Cuánto se espera tras la última tecla antes de preguntar. Un objeto para que las pruebas lo bajen. */
export const espera = { ms: 350 };

export default function DocumentoAlCobrar({ conversionId, importe, fecha }: {
  conversionId: number;
  importe: number;
  fecha?: string;
}) {
  const [doc, setDoc] = useState<Documento | null>(null);
  const [mirando, setMirando] = useState(false);

  useEffect(() => {
    if (!conversionId || !Number.isFinite(importe) || importe <= 0) { setDoc(null); return undefined; }
    let vivo = true;
    setMirando(true);
    const t = setTimeout(async () => {
      try {
        const r = await conversionsApi.documentoAlCobrar(conversionId, importe, fecha || undefined);
        if (vivo) setDoc(r?.success ? r.data : null);
      } catch {
        if (vivo) setDoc(null);
      } finally {
        if (vivo) setMirando(false);
      }
    }, espera.ms);
    return () => { vivo = false; clearTimeout(t); };
  }, [conversionId, importe, fecha]);

  if (!doc) {
    return mirando
      ? <p className="text-[11px] text-muted-foreground" data-testid="documento-al-cobrar-mirando">Mirando qué documento saldrá…</p>
      : null;
  }
  return (
    <div role="note" data-testid="documento-al-cobrar" data-documento={doc.documento}
      className={`rounded-md border px-3 py-2 text-left ${TONO[doc.documento]}`}>
      <p className="text-sm font-semibold flex items-start gap-1.5"><Icono d={doc} /> <span>{doc.titulo}</span></p>
      {doc.porque && <p className="mt-0.5 text-[12px] leading-snug">{doc.porque}</p>}
      {doc.que_hacer && <p className="mt-1 text-[12px] leading-snug font-medium">{doc.que_hacer}</p>}
      {doc.hueco_antes && (
        <p data-testid="documento-al-cobrar-hueco"
          className="mt-1.5 rounded border border-warning/30 bg-warning-soft px-2 py-1 text-[12px] leading-snug font-medium text-warning-soft-foreground">
          ⚠ {doc.hueco_antes.texto}
        </p>
      )}
    </div>
  );
}
