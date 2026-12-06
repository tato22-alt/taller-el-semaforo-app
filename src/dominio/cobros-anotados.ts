/* Cobros anotados a mano: los que una persona vio pagados fuera del mail (el portal de la compañía, el PDF
 * de una orden de pago, un recibo por siniestro). Los suma la base (vw_pago_factura), igual que los avisos
 * que lee el robot. Pedido de tato el 2026-12-04, tabla cobro_conciliado de semaforo-base. */

export const FUENTES = ['portal', 'orden_de_pago', 'recibo', 'aviso_de_pago'] as const
export type Fuente = (typeof FUENTES)[number]

export type CobroAnotado = {
  readonly idCobro: number
  readonly idComprobante: number
  readonly bruto: string
  readonly fechaPago: string | null
  readonly fuente: Fuente
  readonly nota: string
}

export type CobroNuevo = {
  readonly idComprobante: number
  readonly bruto: string
  readonly fechaPago: string | null
  readonly fuente: Fuente
  readonly nota: string
}

export const esFuente = (s: string): s is Fuente => (FUENTES as readonly string[]).includes(s)

export function fuenteEnPalabras(f: Fuente): string {
  switch (f) {
    case 'portal': return 'el portal de la compañía'
    case 'orden_de_pago': return 'la orden de pago'
    case 'recibo': return 'un recibo'
    case 'aviso_de_pago': return 'un aviso de pago'
  }
}

/** Lo que falta para poder anotar el cobro, en palabras; nulo si está todo. El monto ya viene leído con
 *  leerMonto (nulo si no tenía forma de importe); la nota dice dónde se vio, para que otro lo encuentre. */
export function faltaParaElCobro(c: { monto: string | null; nota: string; fechaPago: string; hoy: string }): string | null {
  if (c.monto === null || /^0+\.00$/.test(c.monto)) return 'Escribí cuánto pagaron, por ejemplo 1.250.000,50.'
  if (c.nota.trim() === '') return 'Escribí dónde lo viste (el número de orden de pago, el recibo, la pantalla del portal).'
  if (c.fechaPago !== '' && c.fechaPago > c.hoy) return 'La fecha del pago no puede ser posterior a hoy.'
  return null
}
