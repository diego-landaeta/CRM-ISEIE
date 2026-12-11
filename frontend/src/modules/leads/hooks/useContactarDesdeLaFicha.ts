import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { abrirChatCrm } from '@/shared/lib/abrirChatCrm';
import { telefonoParaWhatsapp } from '@/shared/lib/telefono';
import { toast } from '@/shared/hooks/useToast';
import type { Lead } from '@/shared/types';

/**
 * «Llamar» y «WhatsApp» de la ficha: abren la conversación y la dejan apuntada en su
 * historial. Viven aquí y no en un botón concreto porque salen en la cabecera.
 */
export function useContactarDesdeLaFicha(
  lead: Pick<Lead, 'id' | 'telefono'>,
  { onLlamada, onWhatsapp }: {
    onLlamada?: (nota: string) => Promise<unknown> | unknown;
    onWhatsapp?: (nota: string) => Promise<unknown> | unknown;
  },
) {
  const navigate = useNavigate();
  const [llamando, setLlamando] = useState(false);
  const [abriendoWa, setAbriendoWa] = useState(false);

  /**
   * Abre la conversación DENTRO del CRM, no wa.me en otra pestaña. El registro no
   * puede tragarse su error en silencio: si falla, se abre el chat igual, pero se dice.
   */
  async function abrirWhatsapp() {
    setAbriendoWa(true);
    try {
      const destino = await abrirChatCrm({ leadId: lead.id, telefono: lead.telefono });
      if (!destino) {
        toast({
          title: 'No se ha podido abrir el chat',
          description: 'Comprueba en WhatsApp · Conexion que tu numero sigue enlazado.',
          variant: 'destructive',
        });
        return;
      }
      try {
        await onWhatsapp?.('Contacto por WhatsApp (desde la ficha)');
      } catch {
        toast({
          title: 'El contacto no ha quedado registrado',
          description: 'El chat se abre igual, pero apuntalo a mano.',
          variant: 'destructive',
        });
      }
      navigate(destino);
    } finally { setAbriendoWa(false); }
  }

  /**
   * Marca y apunta. El registro va PRIMERO: al revés, `tel:` cambia de aplicación y en
   * un móvil eso puede congelar la pestaña antes de que salga la petición. Que no quede
   * apuntado no impide llamar.
   */
  async function llamar() {
    setLlamando(true);
    try {
      await onLlamada?.('Llamada desde el móvil (marcada desde la ficha)');
    } catch {
      toast({ title: 'No se pudo apuntar la llamada', description: 'Se marca igual.' });
    } finally {
      setLlamando(false);
      window.location.href = `tel:${String(lead.telefono).replace(/[^0-9+]/g, '')}`;
    }
  }

  return {
    llamar, abrirWhatsapp, llamando, abriendoWa,
    puedeLlamar: Boolean(lead.telefono),
    // Con el criterio del servidor: sin número utilizable no se ofrece.
    puedeWhatsapp: Boolean(telefonoParaWhatsapp(lead.telefono)),
  };
}
