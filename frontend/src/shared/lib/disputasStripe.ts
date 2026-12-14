/*
  Cómo se llaman en castellano los motivos y los estados de una disputa de Stripe.
  Los usan la pantalla de Disputas (#396) y el panel de la baja del alumno
  (CRM-ISEIE#1066), para que digan lo mismo en los dos sitios.
*/
export const MOTIVOS_DISPUTA: Record<string, string> = {
  fraudulent: 'Fraude (no reconoce haberlo autorizado)',
  duplicate: 'Cargo duplicado',
  product_not_received: 'Producto no recibido',
  product_unacceptable: 'Producto no aceptable',
  subscription_canceled: 'Suscripción cancelada',
  unrecognized: 'No reconoce el cargo',
  credit_not_processed: 'Reembolso no procesado',
  general: 'General',
  incorrect_account_details: 'Datos de cuenta incorrectos',
  insufficient_funds: 'Fondos insuficientes',
  bank_cannot_process: 'El banco no puede procesarlo',
  debit_not_authorized: 'Débito no autorizado',
  customer_initiated: 'Iniciada por el cliente',
};
export const ESTADOS_DISPUTA: Record<string, { texto: string; tono: string }> = {
  needs_response: { texto: 'Necesita respuesta', tono: 'bg-destructive-soft text-destructive-soft-foreground' },
  warning_needs_response: { texto: 'Consulta: necesita respuesta', tono: 'bg-destructive-soft text-destructive-soft-foreground' },
  under_review: { texto: 'En revisión', tono: 'bg-info-soft text-info-soft-foreground' },
  warning_under_review: { texto: 'Consulta en revisión', tono: 'bg-info-soft text-info-soft-foreground' },
  warning_closed: { texto: 'Consulta cerrada', tono: 'bg-muted text-muted-foreground' },
  won: { texto: 'Ganada', tono: 'bg-success-soft text-success-soft-foreground' },
  lost: { texto: 'Perdida', tono: 'bg-muted text-muted-foreground' },
  prevented: { texto: 'Evitada', tono: 'bg-muted text-muted-foreground' },
  charge_refunded: { texto: 'Reembolsada', tono: 'bg-muted text-muted-foreground' },
};
