import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/shared/components/ui/button';
import usePermission from '@/shared/hooks/usePermission';
import { toast } from '@/shared/hooks/useToast';
import { formatDate } from '@/shared/lib/format';
import { comprasMetaApi, type AjustesNuevos, type ComprasMeta, type EstadoEnvio } from '../api/comprasMeta.api';

const ESTADO: Record<EstadoEnvio, string> = {
  enviando: 'Pendiente', aceptada: 'Aceptada', error: 'Rechazada', sin_confirmar: 'Sin respuesta de Meta', fuera_de_plazo: 'Fuera de plazo',
};
const CAMPO = 'mt-1 h-9 w-full rounded-md border border-border bg-card px-2 text-sm text-foreground';
const dinero = (n: number, moneda: string) => `${n.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${moneda}`;
const deError = (err: unknown) => (err as { data?: { error?: string } })?.data?.error || 'No se ha podido hablar con el CRM.';

/** Meta Ads › Configuración: las compras cobradas del campus, a su píxel. Conexión, interruptor y qué ha salido. */
export default function ComprasMetaPanel({ projectId }: { projectId: number }) {
  const { can } = usePermission();
  const puede = can('compras_meta.gestionar');
  const [d, setD] = useState<ComprasMeta | null>(null);
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [pixel, setPixel] = useState('');
  const [token, setToken] = useState('');
  const [privacidad, setPrivacidad] = useState(false);
  const [codigo, setCodigo] = useState('');

  const cargar = useCallback(() => {
    if (!puede) return;
    setError('');
    comprasMetaApi.ver(projectId).then((r) => { setD(r); setPixel(r.pixelId); }).catch((err) => setError(deError(err)));
  }, [puede, projectId]);
  useEffect(() => { cargar(); }, [cargar]);
  if (!puede) return null;

  async function hacer(titulo: string, fn: () => Promise<void>) {
    setOcupado(true);
    try { await fn(); } catch (err) {
      toast({ title: titulo, description: deError(err), variant: 'destructive' });
    } finally { setOcupado(false); }
  }
  const guardar = (nuevos: AjustesNuevos) => hacer('No se ha guardado', async () => {
    const r = await comprasMetaApi.guardar(projectId, nuevos);
    setD(r); setPixel(r.pixelId); setToken('');
    toast({ title: 'Guardado' });
  });
  const conectar = (e: FormEvent) => {
    e.preventDefault();
    guardar({ pixel_id: pixel.trim(), ...(token.trim() ? { token: token.trim() } : {}) });
  };
  const probar = (e: FormEvent) => {
    e.preventDefault();
    hacer('No se ha enviado', async () => {
      const r = await comprasMetaApi.probar(projectId, codigo.trim());
      toast(r.estado === 'aceptada'
        ? { title: 'Meta ha recibido la compra de prueba', description: 'Mírala en «Probar eventos». No cuenta en los anuncios.' }
        : { title: ESTADO[r.estado], description: r.detalle || undefined, variant: 'destructive' });
    });
  };
  const reenviar = () => hacer('No se ha reenviado', async () => {
    const r = await comprasMetaApi.reenviar(projectId);
    setD(r);
    toast({ title: `Aceptadas ${r.reenviadas.aceptadas} · fallidas ${r.reenviadas.fallidas}` });
  });

  const conectado = Boolean(d?.pixelId && d?.token);
  const fallidas = (d?.cuentas.error || 0) + (d?.cuentas.sin_confirmar || 0);

  return (
    <section aria-label="Enviar las compras a Meta" className="mt-5 space-y-4 border-t border-border pt-5">
      <div>
        <h3 className="text-sm font-semibold">Enviar las compras a Meta</h3>
        <p className="mt-0.5 max-w-2xl text-xs text-muted-foreground">
          Cuando una venta queda cobrada entera, al día siguiente se manda a Meta para que los anuncios busquen gente que compra.
          El correo y el teléfono salen cifrados. No sale nada de antes de encenderlo.
        </p>
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error} <button type="button" onClick={cargar} className="underline">Reintentar</button></p>}
      {d && (
        <>
          <form onSubmit={conectar} className="flex max-w-3xl flex-wrap items-end gap-3">
            <label className="w-full text-xs text-muted-foreground sm:w-52">ID del píxel
              <input value={pixel} onChange={(e) => setPixel(e.target.value)} inputMode="numeric" className={CAMPO} />
            </label>
            <label className="min-w-0 grow text-xs text-muted-foreground">Token {d.token ? `(guardado: ${d.token})` : ''}
              <input type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)}
                placeholder={d.token ? 'Escribe otro para cambiarlo' : ''} className={CAMPO} />
            </label>
            <Button type="submit" variant="outline" size="sm" className="h-9" disabled={ocupado || !pixel.trim() || (pixel.trim() === d.pixelId && !token.trim())}>Guardar</Button>
          </form>

          {conectado && (
            <form onSubmit={probar} className="flex flex-wrap items-end gap-3">
              <label className="text-xs text-muted-foreground">Código de «Probar eventos» de Meta
                <input value={codigo} onChange={(e) => setCodigo(e.target.value)} className={CAMPO} />
              </label>
              <Button type="submit" variant="outline" size="sm" className="h-9" disabled={ocupado || codigo.trim().length < 4}>Enviar una compra de prueba</Button>
            </form>
          )}

          <div className="space-y-2">
            {!d.privacidad && (
              <label className="flex max-w-2xl items-start gap-2 text-sm">
                <input type="checkbox" className="mt-1" checked={privacidad} onChange={(e) => setPrivacidad(e.target.checked)} />
                La política de privacidad y los formularios de este campus dicen que se comparten datos cifrados con Meta para medir la publicidad.
              </label>
            )}
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={d.activo} disabled={ocupado || (!d.activo && (!conectado || !(d.privacidad || privacidad)))}
                onChange={(e) => guardar({ activo: e.target.checked, ...(privacidad && !d.privacidad ? { privacidad_confirmada: true } : {}) })} />
              {d.activo ? `Encendido · cobros desde el ${formatDate(d.desde)}` : 'Apagado en este campus'}
            </label>
          </div>

          {d.envios.length > 0 && (
            <div>
              <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                <span>{Object.entries(d.cuentas).map(([k, n]) => `${ESTADO[k as EstadoEnvio]}: ${n}`).join(' · ')}</span>
                {fallidas > 0 && d.activo && <Button type="button" variant="outline" size="sm" disabled={ocupado} onClick={reenviar}>Reenviar las fallidas</Button>}
              </div>
              <ul className="mt-2 divide-y divide-border/60">
                {d.envios.map((e) => (
                  <li key={e.id} className="py-2 text-xs [overflow-wrap:anywhere]">
                    <span className="tabular-nums text-muted-foreground">{formatDate(e.cobrada_el)}</span>
                    {' · '}{e.lead_id ? <Link to={`/clients/${e.lead_id}`} className="text-primary hover:underline">{e.alumno || 'Ver la ficha'}</Link> : 'Venta borrada'}
                    {' · '}<span className="tabular-nums">{dinero(e.importe, e.moneda)}</span>
                    {' · '}<strong className="font-semibold">{ESTADO[e.estado]}</strong>
                    {(e.detalle || e.deshecha) && (
                      <span className="block text-muted-foreground">
                        {[e.detalle, e.deshecha && 'Después se devolvió o se anuló: Meta no deja restarla'].filter(Boolean).join(' · ')}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </section>
  );
}
