import { useEffect, useState } from 'react';
import client from '@/shared/api/client';
import { FranjaCifras, CifraFranja } from '@/shared/components/ui/FranjaCifras';

// Las cifras de venta del periodo. Vienen de /sales/resumen, que ya recorta a
// la gestora que pregunta: si entra una gestora ve lo suyo, no lo del equipo.

// «1.800 €» (pasada 2): con el punto de los miles también a cuatro cifras.
const eur = (n) => new Intl.NumberFormat('es-ES', {
  style: 'currency', currency: 'EUR', maximumFractionDigits: 0, useGrouping: 'always',
}).format(Number(n) || 0);

const num = (n) => new Intl.NumberFormat('es-ES').format(Number(n) || 0);

// Pasada 2: la cifra es la de la franja (CifraFranja), como en Hoy y en Por cobrar:
// sin tarjeta, sin icono y sin rótulo en mayúsculas.
function Cifra({ etiqueta, valor, pie }) {
  return <CifraFranja titulo={etiqueta} cifra={valor} detalle={pie || undefined} />;
}

export default function ResumenVentas({ projectId, from, to, responsableId = null, paisEntrada = null, compartidas = null }) {
  const [d, setD] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [fallo, setFallo] = useState(false);

  useEffect(() => {
    if (!projectId) return undefined;
    let vivo = true;
    setCargando(true);
    setFallo(false);
    const p = new URLSearchParams({ projectId: String(projectId) });
    if (from) p.set('from', from);
    if (to) p.set('to', to);
    if (responsableId) p.set('responsableId', String(responsableId));
    if (paisEntrada) p.set('paisEntrada', paisEntrada);
    if (compartidas) p.set('compartidas', compartidas);
    client.get(`/ventas/resumen?${p}`)
      .then((r) => {
        if (!vivo) return;
        setD(r.success ? r.data : null);
        setFallo(!r.success || !r.data);
      })
      .catch(() => { if (vivo) { setD(null); setFallo(true); } })
      .finally(() => { if (vivo) setCargando(false); });
    return () => { vivo = false; };
  }, [projectId, from, to, responsableId, paisEntrada, compartidas]);

  // Tras un error (o sin respuesta) no se queda en «cargando» para siempre: lo
  // dice. Antes, a la gestora el 403 de /ventas/resumen dejaba las cinco
  // tarjetas en gris sin fin (gemela de diego-landaeta/CRM#1272).
  if (!cargando && (fallo || !d)) {
    return (
      <div className="border-b border-border px-4 py-3 text-sm text-muted-foreground lg:px-6">
        No se ha podido cargar el resumen de ventas de este periodo.
      </div>
    );
  }

  if (cargando || !d) {
    return (
      <div role="status" aria-busy="true" className="grid grid-cols-2 border-b border-border motion-safe:animate-pulse lg:flex">
        <span className="sr-only">Cargando…</span>
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="min-w-0 flex-1 space-y-2 px-4 py-3.5 lg:px-6">
            <div className="h-3 w-24 rounded-md bg-muted" />
            <div className="h-5 w-20 rounded-md bg-muted" />
          </div>
        ))}
      </div>
    );
  }

  const cuotas = d.cuotas || {};
  // #901: ya están sumadas arriba (antes iban aparte, #225) para que Ventas
  // y Reportes den la misma cifra con los mismos filtros. Se deja el detalle
  // de cuántas son proformas sin cobrar todavía, como nota aparte.


  const sinCobro = d.sin_cobro && d.sin_cobro.ventas > 0 ? d.sin_cobro : null;
  return (
    <div>
    <FranjaCifras etiqueta="Resumen de las ventas del periodo">
      <Cifra etiqueta="Ventas" valor={num(d.ventas)}
        pie={`${num(d.clientes)} ${d.clientes === 1 ? 'cliente' : 'clientes'}`} />
      <Cifra etiqueta="Vendido" valor={eur(d.importe)}
        pie={`ticket medio ${eur(d.ticket_medio)}`} />
      {/* Cobrado DE ESAS VENTAS, aunque el pago entrara despues del periodo.
          La tarta de abajo cuenta otra cosa: el dinero que entro EN el periodo,
          venga de una venta de ahora o de una de hace meses. */}
      <Cifra etiqueta="Cobrado de esas ventas" valor={eur(d.cobrado)}
        pie={`${num(d.liquidadas)} ${d.liquidadas === 1 ? 'venta saldada' : 'ventas saldadas'}`} />
      <Cifra etiqueta="Pendiente" valor={eur(d.pendiente)}
        pie={`${num(d.con_saldo)} con saldo`} />
      <Cifra etiqueta="Cuotas" valor={`${num(cuotas.cobradas)} / ${num(cuotas.total)}`}
        pie={cuotas.vencidas ? `${num(cuotas.vencidas)} ${cuotas.vencidas === 1 ? 'vencida' : 'vencidas'}` : `${num(cuotas.pendientes)} por cobrar`} />
    </FranjaCifras>
       {sinCobro && (
      <p className="border-b border-border px-4 py-2.5 text-xs text-muted-foreground lg:px-6">
        De esas,{' '}
        <strong className="text-foreground tabular-nums">{num(sinCobro.ventas)}</strong>{' '}
        {sinCobro.ventas === 1 ? 'venta sigue sin ningún cobro' : 'ventas siguen sin ningún cobro'}
        {' · '}<strong className="text-foreground tabular-nums">{eur(sinCobro.importe)}</strong> (proformas)
        {sinCobro.con_proforma < sinCobro.ventas
          ? ` — ${num(sinCobro.ventas - sinCobro.con_proforma)} aún sin proforma emitida`
          : ''}.
      </p>
    )}

    </div>
  );
}
