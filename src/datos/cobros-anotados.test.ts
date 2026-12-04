/* Cobros anotados: qué se le pide a la base. Que los sume y no deje duplicar ni corregir lo prueba
 * qa-cobro-conciliado.sql de semaforo-base contra el Postgres local. */

import { describe, expect, it } from 'vitest'
import type { ClienteBase } from './cliente-supabase'
import { anotarCobro, deshacerCobro, leerCobrosAnotados } from './cobros-anotados'

function clienteFalso(o: { conSesion?: boolean; filas?: readonly unknown[]; error?: { code: string; message: string } } = {}) {
  const llamadas: string[] = []
  const cadena = (datos: unknown): unknown =>
    Object.assign(Promise.resolve({ data: o.error ? null : datos, error: o.error ?? null }), {
      eq: (c: string, v: unknown) => { llamadas.push(`  where ${c} = ${String(v)}`); return cadena(datos) },
      in: (c: string, v: unknown[]) => { llamadas.push(`  where ${c} in ${v.join(',')}`); return cadena(datos) },
      is: (c: string, v: unknown) => { llamadas.push(`  where ${c} is ${String(v)}`); return cadena(datos) },
    })
  const from = (tabla: string) => ({
    select: (cols: string) => { llamadas.push(`select ${tabla} ${cols}`); return cadena(o.filas ?? []) },
    insert: (fila: unknown) => { llamadas.push(`insert ${tabla} ${JSON.stringify(fila)}`); return cadena(null) },
    update: (fila: Record<string, unknown>) => { llamadas.push(`update ${tabla} ${Object.keys(fila).join(',')}`); return cadena(null) },
  })
  const sesion = (o.conSesion ?? true) ? { session: { user: { email: 'taller@ejemplo.com' } } } : { session: null }
  return { cliente: { auth: { getSession: () => Promise.resolve({ data: sesion, error: null }) }, from } as unknown as ClienteBase, llamadas }
}

describe('cobros anotados, en la base', () => {
  it('lee los vigentes de las facturas pedidas, y deja afuera una fuente que la app no conoce', async () => {
    const fila = { id_cobro: 1, id_comprobante: 7, bruto: '1500.00', fecha_pago: null, fuente: 'portal', nota: 'portal' }
    const { cliente, llamadas } = clienteFalso({ filas: [fila, { ...fila, id_cobro: 2, fuente: 'otra' }] })
    const r = await leerCobrosAnotados([7, 8], cliente)
    expect(llamadas).toEqual(['select cobro_conciliado id_cobro, id_comprobante, bruto, fecha_pago, fuente, nota', '  where id_comprobante in 7,8', '  where deshecho_en is null'])
    expect(r.ok && r.dato.map((c) => [c.idCobro, c.fuente, c.bruto])).toEqual([[1, 'portal', '1500.00']])
  })

  it('sin facturas no pregunta nada', async () => {
    const { cliente, llamadas } = clienteFalso()
    expect(await leerCobrosAnotados([], cliente)).toEqual({ ok: true, dato: [] })
    expect(llamadas).toEqual([])
  })

  it('anotar manda el importe como texto y la nota sin espacios de más; deshacer sólo marca la fecha', async () => {
    const { cliente, llamadas } = clienteFalso()
    await anotarCobro({ idComprobante: 7, bruto: '1250000.50', fechaPago: '2026-11-30', fuente: 'orden_de_pago', nota: ' OP 123 ' }, cliente)
    await deshacerCobro(4, cliente)
    expect(llamadas).toEqual([
      'insert cobro_conciliado {"id_comprobante":7,"bruto":"1250000.50","fecha_pago":"2026-11-30","fuente":"orden_de_pago","nota":"OP 123"}',
      'update cobro_conciliado deshecho_en', '  where id_cobro = 4', '  where deshecho_en is null',
    ])
  })

  it('anotar dos veces lo mismo lo dice en palabras', async () => {
    const { cliente } = clienteFalso({ error: { code: '23505', message: 'duplicate key value violates unique constraint "cobro_conciliado_vigente"' } })
    const r = await anotarCobro({ idComprobante: 7, bruto: '1.00', fechaPago: null, fuente: 'portal', nota: 'x' }, cliente)
    expect(!r.ok && r.fallo.tipo).toBe('regla')
  })

  it('sin sesión no pregunta nada: lo dice', async () => {
    const { cliente, llamadas } = clienteFalso({ conSesion: false })
    expect(await leerCobrosAnotados([7], cliente)).toEqual({ ok: false, fallo: { tipo: 'sin_sesion' } })
    expect(llamadas).toEqual([])
  })
})
