/** La vista previa de una clave guardada, con el relleno corto: «sk_t......9fQ2» y no cien puntos seguidos. */
export const claveCorta = (v?: string | null) => (v || '').replace(/([.•*·…])\1{6,}/g, (_, c: string) => c.repeat(6));
