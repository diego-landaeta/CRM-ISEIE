import { useEffect, useState } from 'react';
import { Phone } from '@phosphor-icons/react';
import usePermission from '@/shared/hooks/usePermission';
import { getEstado } from '../api/zadarma.api';
import { abrirTelefono } from '../lib/telefono';

interface Props {
  /** En el menú lateral va ancho y con su nombre: el icono de la cabecera no se encontraba (Diego, 23/12). */
  enMenu?: boolean;
  plegado?: boolean;
  /** En el móvil, cierra el menú al abrir el teléfono. */
  onAbrir?: () => void;
}

/** «Teléfono», en la cabecera y en el menú: escribir un número y llamar. Solo para quien tiene extensión de Zadarma en algún campus. */
export default function BotonTelefono({ enMenu = false, plegado = false, onAbrir }: Props) {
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
  if (enMenu) {
    return (
      <button type="button" onClick={() => { abrirTelefono(); onAbrir?.(); }} aria-label="Llamar por teléfono" title="Llamar a un número"
        className={`mb-4 flex h-9 w-full flex-shrink-0 items-center gap-2 rounded-lg border border-primary/40 bg-primary/10 text-sm font-medium text-foreground transition-colors hover:bg-primary/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring ${plegado ? 'justify-center' : 'px-3'}`}>
        <Phone size={16} weight="fill" className="flex-shrink-0 text-primary" />
        {!plegado && <span className="truncate">Teléfono</span>}
      </button>
    );
  }
  return (
    <button type="button" onClick={() => abrirTelefono()} data-recorrido="telefono-boton" aria-label="Teléfono" title="Teléfono: llamar a un número"
      className="flex h-9 w-9 items-center justify-center rounded-md border border-border text-muted-foreground hover:bg-muted hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <Phone size={17} weight="regular" />
    </button>
  );
}
