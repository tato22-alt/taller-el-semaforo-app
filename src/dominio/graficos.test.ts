import { describe, expect, it } from 'vitest'
import { ESTADOS } from './cobranzas'
import { barrasDeLaDeuda, barrasDeLoFacturado, grupoDe, pesosCortos, porcentaje, type FilaCobranzas } from './graficos'

const fila = (compania: string, o: Partial<FilaCobranzas>): FilaCobranzas => ({
  fila: 'compania', cuit: compania, compania, facturado: '0.00', cobrado: '0.00', anulado: '0.00', deuda: '0.00',
  aReclamar: '0.00', enCurso: '0.00', aprobada: '0.00', pagadaSinImporte: '0.00', pagoNoVisible: '0.00', sinEvidencia: '0.00', ...o,
})

describe('porcentaje', () => {
  it('redondea a un decimal sin pasar por float', () => {
    expect(porcentaje(1n, 3n)).toBe(33.3)
    expect(porcentaje(2n, 2n)).toBe(100)
  })
  it('no divide por cero ni da negativos', () => {
    expect(porcentaje(5n, 0n)).toBe(0)
    expect(porcentaje(-5n, 10n)).toBe(0)
  })
})

describe('grupoDe', () => {
  it('conoce todos los estados que define cobranzas.ts: si se agrega uno, este test avisa', () => {
    for (const e of ESTADOS) expect(grupoDe(e)).not.toBeUndefined()
  })

  it('lo anulado no está en ningún grupo: no es plata', () => {
    expect(grupoDe('anulada')).toBeNull()
    expect(grupoDe('a_reclamar')).toBe('reclamar')
    expect(grupoDe('aprobada')).toBe('esperando')
    expect(grupoDe('pago_no_visible')).toBe('no_se_sabe')
  })
})

describe('barrasDeLaDeuda', () => {
  const filas = [
    fila('Total', { fila: 'total', deuda: '999.00', aReclamar: '999.00' }),
    fila('Chica', { deuda: '100.00', enCurso: '100.00' }),
    fila('Grande', { deuda: '400.00', aReclamar: '300.00', enCurso: '100.00', sinEvidencia: '900.00' }),
    fila('Al día', { cobrado: '500.00', sinEvidencia: '50.00' }),
  ]

  it('deja afuera el total y las que no deben, y ordena de la que más debe a la que menos', () => {
    expect(barrasDeLaDeuda(filas).map((b) => b.fila.compania)).toEqual(['Grande', 'Chica'])
  })

  it('todas en la misma escala, la de la deuda que da la base; lo que no se sabe no entra', () => {
    const [grande, chica] = barrasDeLaDeuda(filas)
    expect(grande?.partes.map((p) => [p.estado, p.ancho])).toEqual([['a_reclamar', 75], ['en_curso', 25]])
    expect(chica?.partes.map((p) => [p.estado, p.ancho])).toEqual([['en_curso', 25]])
  })

  it('una parte en cero no se dibuja', () => {
    expect(barrasDeLaDeuda(filas)[1]?.partes).toHaveLength(1)
  })
})

describe('barrasDeLoFacturado', () => {
  it('cada barra es lo facturado al 100 %, y lo anulado queda sin dibujar', () => {
    const [b] = barrasDeLoFacturado([fila('Una', { facturado: '1000.00', cobrado: '700.00', anulado: '100.00', aReclamar: '200.00' })])
    expect(b?.cobrado).toBe(70)
    expect(b?.partes.map((p) => [p.grupo, p.ancho])).toEqual([['cobrado', 70], ['reclamar', 20]])
  })

  it('las que menos cobraron van primero', () => {
    const barras = barrasDeLoFacturado([
      fila('Paga bien', { facturado: '100.00', cobrado: '90.00' }),
      fila('Paga mal', { facturado: '100.00', cobrado: '10.00' }),
    ])
    expect(barras.map((b) => b.fila.compania)).toEqual(['Paga mal', 'Paga bien'])
  })
})

describe('pesosCortos', () => {
  it('abrevia para las etiquetas del gráfico', () => {
    expect(pesosCortos('6881505.00')).toBe('$6,9 M')
    expect(pesosCortos('451465.00')).toBe('$451 mil')
    expect(pesosCortos('950.00')).toBe('$950')
  })
})
