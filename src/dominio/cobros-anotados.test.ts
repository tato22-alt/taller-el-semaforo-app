import { describe, expect, it } from 'vitest'
import { esFuente, faltaParaElCobro, fuenteEnPalabras } from './cobros-anotados'
import { leerMonto } from './particulares'

describe('cobros anotados', () => {
  const hoy = '2026-12-04'
  it('pide el importe, dónde se vio, y una fecha que no sea futura', () => {
    const monto = (texto: string) => leerMonto(texto)
    expect(faltaParaElCobro({ monto: monto(''), nota: 'OP 1', fechaPago: '', hoy })).toMatch(/cuánto pagaron/)
    expect(faltaParaElCobro({ monto: monto('0'), nota: 'OP 1', fechaPago: '', hoy })).toMatch(/cuánto pagaron/)
    expect(faltaParaElCobro({ monto: monto('1.250.000,50'), nota: '  ', fechaPago: '', hoy })).toMatch(/dónde lo viste/)
    expect(faltaParaElCobro({ monto: monto('1.250.000,50'), nota: 'OP 1', fechaPago: '2026-12-05', hoy })).toMatch(/posterior a hoy/)
    expect(faltaParaElCobro({ monto: monto('1.250.000,50'), nota: 'OP 1', fechaPago: '', hoy })).toBeNull()
    expect(faltaParaElCobro({ monto: monto('1250000'), nota: 'OP 1', fechaPago: hoy, hoy })).toBeNull()
  })
  it('nombra cada fuente y reconoce sólo las suyas', () => {
    expect(fuenteEnPalabras('orden_de_pago')).toBe('la orden de pago')
    expect(esFuente('portal')).toBe(true)
    expect(esFuente('mail')).toBe(false)
  })
})
