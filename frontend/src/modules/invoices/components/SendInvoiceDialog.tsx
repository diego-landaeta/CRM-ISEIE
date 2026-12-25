import { useId, useState } from 'react';
import { invoicesApi } from '../api/invoices.api';
import type { Invoice } from '../api/invoices.api';
import { toast } from '@/shared/hooks/useToast';
import Dialogo from '@/shared/components/ui/Dialogo';
import Field from '@/shared/components/ui/Field';
import { inputClass } from '@/shared/lib/ui';

interface Props {
  invoice: Invoice;
  onClose: () => void;
  onSent: () => void;
}

// Modal de confirmacion para enviar factura por email.
// Se muestra al registrar el primer pago si la factura existe y no fue enviada.
export default function SendInvoiceDialog({ invoice, onClose, onSent }: Props) {
  const id = useId();
  const [email, setEmail] = useState(invoice.cliente_email || '');
  const [sending, setSending] = useState(false);

  async function send() {
    if (!email.trim()) {
      toast({ title: 'Sin email', description: 'El cliente no tiene email guardado. Añade uno arriba.', variant: 'destructive' });
      return;
    }
    setSending(true);
    try {
      const res = await invoicesApi.send(invoice.id, email.trim());
      if (res.success) {
        toast({ title: '✓ Factura enviada', description: `${invoice.codigo} → ${email.trim()}` });
        onSent();
      } else {
        toast({ title: 'Error', description: (res as { error?: string }).error || 'No se pudo enviar', variant: 'destructive' });
      }
    } catch (e: unknown) {
      const err = e as { data?: { error?: string }; message?: string };
      toast({ title: 'Error', description: err?.data?.error || err?.message, variant: 'destructive' });
    } finally { setSending(false); }
  }

  return (
    <Dialogo open onClose={onClose} bloqueado={sending} titulo="¿Enviar factura por email?"
      ayuda={`${invoice.codigo} · ${invoice.cliente_nombre}`} cancelar="No por ahora"
      accion={{ texto: sending ? 'Enviando…' : 'Enviar', onClick: send, disabled: sending }}>
      <Field label="Enviar a este email" htmlFor={`${id}-email`}>
        <input id={`${id}-email`} type="email" data-autofocus value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} />
        {!invoice.cliente_email && (
          <p className="mt-1 text-xs text-warning-soft-foreground">La factura no tenía email guardado. Verifica antes de enviar.</p>
        )}
      </Field>
      <p className="text-sm text-muted-foreground">
        La factura se adjunta como PDF. El estado pasará a <strong className="font-medium text-foreground">enviada</strong>.
      </p>
    </Dialogo>
  );
}
