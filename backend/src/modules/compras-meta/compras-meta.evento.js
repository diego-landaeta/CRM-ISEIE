import { createHash } from 'node:crypto';
import { normalizePhone } from '../../shared/utils/normalizePhone.js';

/** El evento «Purchase» de la API de conversiones de Meta. Puro: sin base ni red. */

const sha = (v) => createHash('sha256').update(v).digest('hex');

export function datosDeLaPersona({ email, telefono, lead_id: leadId, fbc, fbp, client_ip: ip, user_agent: ua, meta_lead_id: metaLead }) {
  const correo = String(email || '').trim().toLowerCase();
  const tel = normalizePhone(telefono)?.replace(/\D/g, '');
  return {
    ...(correo.includes('@') ? { em: [sha(correo)] } : {}),
    ...(tel ? { ph: [sha(tel)] } : {}),
    external_id: [sha(`crm-${leadId}`)],
    // Estos identifican el clic, no a la persona: Meta los pide tal cual.
    ...(fbc ? { fbc } : {}),
    ...(fbp ? { fbp } : {}),
    ...(ip ? { client_ip_address: ip } : {}),
    ...(ua ? { client_user_agent: ua } : {}),
    ...(/^\d{10,20}$/.test(metaLead || '') ? { lead_id: metaLead } : {}),
  };
}

export function eventoDeCompra(v) {
  return {
    event_name: 'Purchase',
    event_id: v.evento_id,
    // Del cobro solo se sabe el día: a mediodía, para no cambiar de día en ninguna zona.
    event_time: Math.floor(Date.parse(`${v.cobrada_el}T12:00:00Z`) / 1000),
    action_source: 'system_generated',
    user_data: datosDeLaPersona(v),
    custom_data: { value: Number(v.importe), currency: v.moneda, ...(v.producto ? { content_name: v.producto } : {}) },
  };
}
