/*
  El remitente de «Avisar al tutor», por empresa (CRM#1251 / CRM-ISEIE#869).

  Norma del 27/11: todo ajuste desde la pantalla. El buzón del que sale el
  aviso de comisiones —y al que contesta el tutor con su factura— y el nombre
  con el que sale estaban en AVISO_TUTOR_FROM / AVISO_TUTOR_FROM_NAME del
  `.env`. Ahora cada empresa los pone aquí; lo del `.env` queda de respaldo.

  Verlo, quien gestiona colaboraciones; cambiarlo y «Probar», con
  `tutores.ajustes`. Sin él se ve todo y los campos salen desactivados, con el
  permiso que falta dicho.
*/

import { useCallback, useEffect, useState } from 'react';
import { EnvelopeSimple, PaperPlaneTilt, ArrowCounterClockwise, CheckCircle, Warning } from '@phosphor-icons/react';
import BloquePlegable from '@/shared/components/ui/BloquePlegable';
import { Button } from '@/shared/components/ui/button';
import { toast } from '@/shared/hooks/useToast';
import usePermission from '@/shared/hooks/usePermission';
import {
  tutoresApi,
  type RemitenteDelAviso as Remitente, type OrigenDelRemitente, type PruebaDelRemitente,
} from '../api/tutores.api';

/** Lo mismo que valida el servidor (Zod): para avisar antes de mandar. */
export const correoValido = (v: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.trim());

/** De dónde sale cada parte, en una frase. */
export function deDondeSale(origen: OrigenDelRemitente): string {
  return {
    pantalla: 'puesto aquí',
    servidor: 'fijado en el servidor',
    empresa: 'el correo de la empresa',
    marca: 'el de la marca',
  }[origen];
}

const campo = 'w-full h-8 px-2.5 rounded-[7px] border border-border bg-card text-[13px] outline-none focus:ring-2 focus:ring-primary/40 disabled:opacity-60';

function cuando(f: string | null) {
  if (!f) return '';
  const d = new Date(f);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' });
}

function Empresa({ e, puedeCambiar, onCambio }: { e: Remitente; puedeCambiar: boolean; onCambio: (e: Remitente) => void }) {
  const [email, setEmail] = useState(e.en_pantalla?.email || '');
  const [nombre, setNombre] = useState(e.en_pantalla?.nombre || '');
  const [trabajando, setTrabajando] = useState<'guardar' | 'probar' | 'quitar' | null>(null);
  const [prueba, setPrueba] = useState<PruebaDelRemitente | null>(null);
  useEffect(() => {
    setEmail(e.en_pantalla?.email || '');
    setNombre(e.en_pantalla?.nombre || '');
  }, [e.en_pantalla?.email, e.en_pantalla?.nombre]);

  const malCorreo = email.trim() !== '' && !correoValido(email);
  const cambiado = email.trim() !== (e.en_pantalla?.email || '') || nombre.trim() !== (e.en_pantalla?.nombre || '');
  const idEmail = `remitente-email-${e.id}`;
  const idNombre = `remitente-nombre-${e.id}`;

  async function guardar(quitar = false) {
    setTrabajando(quitar ? 'quitar' : 'guardar');
    setPrueba(null);
    try {
      const r = await tutoresApi.guardarRemitenteDelAviso(e.id, quitar
        ? { email: null, nombre: null }
        : { email: email.trim() || null, nombre: nombre.trim() || null });
      if (r.success) {
        onCambio(r.data);
        toast({ title: quitar ? 'Vuelve a lo de antes' : 'Remitente guardado', description: `El próximo aviso de ${e.nombre} sale así.` });
      }
    } catch (err) {
      toast({ title: 'No se ha guardado', description: (err as Error).message, variant: 'destructive' });
    } finally { setTrabajando(null); }
  }

  async function probar() {
    setTrabajando('probar');
    setPrueba(null);
    try {
      const r = await tutoresApi.probarRemitenteDelAviso(e.id, { email: email.trim() || null, nombre: nombre.trim() || null });
      if (r.success) setPrueba(r.data);
    } catch (err) {
      setPrueba({ enviado: false, verificado: null, mensaje: (err as Error).message, desde: null, nombre: '' });
    } finally { setTrabajando(null); }
  }

  const bien = prueba?.enviado && prueba.verificado !== false;

  return (
    <li className="py-3 first:pt-0 last:pb-0 space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <p className="text-[13px] font-semibold">{e.nombre}</p>
        <p className="text-secundario text-muted-foreground min-w-0">
          Sale hoy de{' '}
          <strong className="text-foreground break-all">{e.sale_de.email || 'el remitente de la marca'}</strong>
          {' '}({deDondeSale(e.sale_de.origen_email)}) como{' '}
          <strong className="text-foreground">{e.sale_de.nombre}</strong> ({deDondeSale(e.sale_de.origen_nombre)})
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div className="min-w-0">
          <label htmlFor={idEmail} className="mb-1 block px-1 text-secundario text-muted-foreground">Buzón de facturación</label>
          <input id={idEmail} type="email" inputMode="email" autoComplete="off" value={email}
            onChange={(ev) => setEmail(ev.target.value)} disabled={!puedeCambiar || trabajando !== null}
            placeholder={e.email_empresa || 'facturacion@empresa.com'}
            aria-invalid={malCorreo || undefined} aria-describedby={malCorreo ? `${idEmail}-error` : undefined}
            className={campo} />
          {malCorreo && (
            <p id={`${idEmail}-error`} role="alert" className="mt-1 px-1 text-secundario text-destructive">Ese buzón no es un correo válido</p>
          )}
        </div>
        <div className="min-w-0">
          <label htmlFor={idNombre} className="mb-1 block px-1 text-secundario text-muted-foreground">Nombre del remitente</label>
          <input id={idNombre} type="text" autoComplete="off" maxLength={120} value={nombre}
            onChange={(ev) => setNombre(ev.target.value)} disabled={!puedeCambiar || trabajando !== null}
            placeholder={e.sale_de.origen_nombre === 'pantalla' ? '' : e.sale_de.nombre}
            className={campo} />
        </div>
      </div>

      {puedeCambiar && (
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" onClick={() => guardar(false)} disabled={!cambiado || malCorreo || trabajando !== null}>
            {trabajando === 'guardar' ? 'Guardando…' : 'Guardar'}
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={probar} disabled={malCorreo || trabajando !== null}
            title="Te manda un correo de prueba a ti, con este buzón y este nombre (sin guardarlos)">
            <PaperPlaneTilt size={14} weight="bold" className="mr-1.5" />
            {trabajando === 'probar' ? 'Probando…' : 'Probar'}
          </Button>
          {e.en_pantalla && (
            <Button type="button" size="sm" variant="ghost" onClick={() => guardar(true)} disabled={trabajando !== null}
              title="Quitar lo puesto aquí: vuelve a mandar lo del servidor o el correo de la empresa">
              <ArrowCounterClockwise size={14} weight="bold" className="mr-1.5" />
              Volver a lo de antes
            </Button>
          )}
          {e.cambiado_por && (
            <span className="text-secundario text-muted-foreground">
              Puesto aquí por {e.cambiado_por}{e.cambiado_at ? ` el ${cuando(e.cambiado_at)}` : ''}
            </span>
          )}
        </div>
      )}

      {prueba && (
        <p role="status" className={`flex gap-1.5 rounded-md p-2 text-secundario ${bien
          ? 'bg-success-soft text-success-soft-foreground'
          : 'bg-warning-soft text-warning-soft-foreground'}`}>
          {bien
            ? <CheckCircle size={14} weight="fill" className="shrink-0 mt-0.5" />
            : <Warning size={14} weight="fill" className="shrink-0 mt-0.5" />}
          <span>{prueba.mensaje}</span>
        </p>
      )}
    </li>
  );
}

export default function RemitenteDelAviso() {
  const { can } = usePermission();
  const puedeCambiar = can('tutores.ajustes');
  const [empresas, setEmpresas] = useState<Remitente[] | null>(null);
  const [fallo, setFallo] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    setFallo(null);
    try {
      const r = await tutoresApi.remitentesDelAviso();
      setEmpresas(r.success ? (r.data || []) : []);
    } catch (err) {
      setFallo((err as Error).message);
      setEmpresas([]);
    }
  }, []);
  useEffect(() => { cargar(); }, [cargar]);

  const cambiar = (nueva: Remitente) =>
    setEmpresas((prev) => (prev || []).map((x) => (x.id === nueva.id ? nueva : x)));

  const resumen = empresas?.length
    ? empresas.map((e) => `${e.nombre}: ${e.sale_de.email || 'remitente de la marca'}`).join(' · ')
    : null;

  return (
    <BloquePlegable clave="comisiones-remitente-aviso" titulo="Remitente del aviso al tutor" resumen={resumen} abiertoPorDefecto={false}>
      <div className="bg-card border border-border rounded-lg p-3 space-y-3">
        <p className="flex gap-2 text-[13px] text-muted-foreground">
          <EnvelopeSimple size={16} weight="bold" className="shrink-0 mt-0.5" />
          <span>
            «Avisar al tutor» le pide que <strong className="text-foreground">conteste con su factura</strong>: sale de este buzón
            y las respuestas llegan a él. Tiene que estar verificado en Brevo; «Probar» te manda un correo a ti y te dice si
            no lo está. Lo que no pongas aquí sale como hasta ahora: lo fijado en el servidor o, si no, el correo de la empresa.
          </span>
        </p>

        {!puedeCambiar && (
          <p className="text-secundario text-muted-foreground">
            Para cambiarlo hace falta el permiso «Ajustes de comisiones» (<code>tutores.ajustes</code>).
          </p>
        )}

        {fallo ? (
          <p role="alert" className="text-[13px] rounded-md bg-destructive-soft text-destructive-soft-foreground p-2">
            No se han podido cargar los remitentes: {fallo}
          </p>
        ) : empresas === null ? (
          <p className="text-[13px] text-muted-foreground">Cargando…</p>
        ) : empresas.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">Ninguno de tus campus tiene empresa asignada.</p>
        ) : (
          <ul className="divide-y divide-border">
            {empresas.map((e) => <Empresa key={e.id} e={e} puedeCambiar={puedeCambiar} onCambio={cambiar} />)}
          </ul>
        )}
      </div>
    </BloquePlegable>
  );
}
