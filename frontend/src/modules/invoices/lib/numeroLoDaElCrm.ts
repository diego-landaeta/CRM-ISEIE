/*
  CRM-ISEIE#1062 (gemela CRM#1451, Diego 07/12/2026): el número de factura lo da
  el CRM y el Excel lo copia. Antes el aviso decía lo contrario («comprueba el
  Excel primero; si no coinciden, manda la hoja»), y con dos sitios repartiendo
  números el mismo número acababa en dos cobros.

  Una sola frase para todas las pantallas donde se pone el número a mano.
*/
export const NUMERO_LO_DA_EL_CRM =
  'El número lo da el CRM y en el Excel se apunta tal cual. Puedes dejar el siguiente o rellenar un hueco anterior, sin saltarte ninguno. Una factura emitida no se renumera: se anula (abono) y se emite otra.';
