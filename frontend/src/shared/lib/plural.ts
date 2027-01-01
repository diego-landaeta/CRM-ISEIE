/** «1 error», «6 errores»: el número con su palabra, sin «error(es)». */
export const cuantos = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
