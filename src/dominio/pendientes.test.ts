import { describe, expect, it } from 'vitest'
import { ordenesSinFactura, type Orden } from './ordenes'
import type { Deuda } from './particulares'
import {
  hojaDeDeudas, hojaDeFacturas, hojaDeOrdenes, hojaDePresupuestos, hojasDePendientes, nombreDelExcel,
  type Celda, type FacturaPendiente, type PresupuestoSinRespuesta,
} from './pendientes'

const factura = (o: Partial<FacturaPendiente>): FacturaPendiente => ({
  compania: 'Compañía Uno', factura: `0002-${String(o.numero ?? 100).padStart(8, '0')}`, numero: 100, fecha: '2026-07-01', saldo: '1000.00',
  dias: 100, estado: 'En plazo', prioridad: 5, queHacer: 'Esperar.', vence: '2026-08-01', diasVencida: null, siniestros: null, ...o,
})
const deuda = (o: Partial<Deuda>): Deuda => ({
  idDeuda: 1, deudor: 'Juan', telefono: null, detalle: null, numeroPresupuesto: null, patente: 'AB123CD', vehiculo: null,
  monto: '80000.00', pagado: '0.00', saldo: '80000.00', fecha: '2026-11-01', dias: 47, pagos: 0, ultimoPago: null,
  sePuedeDeshacer: false, moneda: 'ARS', codigoPlanilla: null, ...o,
})
const orden = (o: Partial<Orden>): Orden => ({
  id: 1, compania: 'Compañía inventada', siniestro: 'ZZ-1', patente: null, fechaEmision: '2026-01-01',
  vence: '2027-01-01', diasParaVencer: 100, montoAutorizado: null, perito: null, vehiculo: null, observaciones: null, anulada: false, anuladaPorMail: false, facturada: false, facturas: null, facturaPorMail: false,
  facturaPorEvidencia: null, pago: null, aConfirmar: false, descartada: false, cerrada: false, cerradaMotivo: null, mail: null,
  ...o,
})
const presupuesto = (o: Partial<PresupuestoSinRespuesta>): PresupuestoSinRespuesta => ({
  idTrabajo: 1, numero: 16001, fecha: '2026-12-10', dias: 8, cliente: 'Ana', telefono: '2255', patente: 'AA111AA', vehiculo: 'Gol',
  origen: 'particular', total: '250000.00', ...o,
})

const columna = (filas: readonly (readonly Celda[])[], i: number): unknown[] => filas.map((f) => {
  const c = f[i]
  return c === null || c === undefined ? null : Object.values(c)[0]
})

describe('el Excel de pendientes', () => {
  it('trae las cuatro hojas, en el orden de la spec', () => {
    const hojas = hojasDePendientes({ facturas: [], deudas: [], ordenes: [], presupuestos: [] })
    expect(hojas.map((h) => h.nombre)).toEqual(['Compañías que deben', 'Particulares que deben', 'Órdenes sin factura', 'Presupuestos sin respuesta'])
    expect(nombreDelExcel('2026-12-18')).toBe('pendientes-2026-12-18.xlsx')
  })

  it('las facturas: primero lo que hay que reclamar, y la más vieja primero', () => {
    const h = hojaDeFacturas([
      factura({ numero: 1 }),
      factura({ numero: 2, estado: 'A reclamar', prioridad: 0, compania: 'Zeta', fecha: '2026-05-01' }),
      factura({ numero: 3, estado: 'A reclamar', prioridad: 0, compania: 'Alfa', fecha: '2026-06-01' }),
      factura({ numero: 4, estado: 'A reclamar', prioridad: 0, compania: 'Alfa', fecha: '2026-04-01' }),
    ])
    expect(columna(h.filas, 1)).toEqual(['0002-00000004', '0002-00000003', '0002-00000002', '0002-00000001'])
    expect(h.filas[0]?.[4]).toEqual({ importe: '1000.00' })
    expect(h.filas[0]?.[5]).toEqual({ texto: 'A reclamar' })
  })

  it('las deudas: si hay alguna en dólares, van en sus propias columnas, nunca con los pesos', () => {
    const soloPesos = hojaDeDeudas([deuda({})])
    expect(soloPesos.columnas.map((c) => c.titulo)).not.toContain('Falta US$')
    const h = hojaDeDeudas([deuda({ idDeuda: 1 }), deuda({ idDeuda: 2, moneda: 'USD', monto: '500.00', saldo: '500.00' })])
    const titulos = h.columnas.map((c) => c.titulo)
    expect(columna(h.filas, titulos.indexOf('Falta'))).toEqual(['80000.00', null])
    expect(columna(h.filas, titulos.indexOf('Falta US$'))).toEqual([null, '500.00'])
  })

  it('sin el permiso de ver la plata, la hoja de particulares lo dice y no lleva ningún monto', () => {
    const h = hojaDeDeudas('sin_permiso')
    expect(h.filas).toEqual([[{ texto: 'No tenés permiso para ver la plata.' }]])
  })

  it('las órdenes: las que todavía se pueden facturar, la que vence antes primero', () => {
    const o = ordenesSinFactura([
      orden({ id: 1, diasParaVencer: 200 }),
      orden({ id: 2, diasParaVencer: 10 }),
      orden({ id: 3, diasParaVencer: -10 }),
      orden({ id: 4, diasParaVencer: -90 }),
      orden({ id: 5, facturada: true }),
      orden({ id: 6, aConfirmar: true }),
      orden({ id: 7, anulada: true }),
      orden({ id: 8, cerrada: true }),
    ])
    expect(o.map((x) => x.id)).toEqual([3, 2, 1])
    const h = hojaDeOrdenes([orden({ id: 1, diasParaVencer: 50, montoAutorizado: '500000.00' }), orden({ id: 2, diasParaVencer: 5 })])
    expect(columna(h.filas, 6)).toEqual([5, 50])
    expect(h.filas[1]?.[7]).toEqual({ importe: '500000.00' })
  })

  it('los presupuestos: el más viejo primero, y "Seguro" para los de siniestro', () => {
    const h = hojaDePresupuestos([presupuesto({ numero: 1, dias: 3 }), presupuesto({ numero: 2, dias: 20, origen: 'siniestro' })])
    expect(columna(h.filas, 0)).toEqual([2, 1])
    expect(columna(h.filas, 7)).toEqual(['Seguro', 'Particular'])
  })

  it('antes de la migración, la hoja de presupuestos avisa en vez de quedar vacía', () => {
    expect(hojaDePresupuestos('todavia_no').filas).toEqual([[{ texto: 'Se activa con la próxima actualización de la base.' }]])
  })
})
