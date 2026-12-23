import { useEffect, useState } from 'react';
import { Phone } from '@phosphor-icons/react';
import usePermission from '@/shared/hooks/usePermission';
import { getEstado } from '../api/zadarma.api';
import { abrirTelefono } from '../lib/telefono';

/** «Teléfono» en la cabecera: escribir un número y llamar. Solo para quien tiene extensión de Zadarma en algún campus. */
export default function BotonTelefono() {
  const { can } = usePermission();
  const permiso = can('zadarma.llamar');
  const [puede, setPuede] = useState(false);
  useEffect(() => {
    if (!permiso) { setPuede(false); return undefined; }
    let vivo = true;
    getEstado().then((l) => { if (vivo) setPuede(l.some((c) => c.extension)); });
    return () => { vivo = false; };
  }, [permiso]);
  if (!puede) return null;
  return (
    <button type="button" onClick={() => abrirTelefono()} aria-label="Teléfono" title="Teléfono: llamar a un número"
      className="flex h-9 w-9 items-center justify-center rounded-md border border-border text-muted-foreground hover:bg-muted hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <Phone size={17} weight="regular" />
    </button>
  );
}
