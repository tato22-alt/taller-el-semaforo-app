/* Los pendientes: qué se le pide a la base. Con un cliente falso: qué presupuestos están sin respuesta lo
 * prueba qa-018.sql de semaforo-base contra el Postgres local. */

import { describe, expect, it } from 'vitest'
import type { ClienteBase } from './cliente-supabase'
import { leerDeudasConSaldo } from './particulares'
import { leerPresupuestosSinRespuesta } from './pendientes'

function clienteFalso(o: { vePlata?: boolean; conSesion?: boolean; filas?: readonly unknown[]; error?: { code: string; message: string } } = {}) {
  const llamadas: string[] = []
  const cadena = (datos: unknown): unknown =>
    Object.assign(Promise.resolve({ data: o.error ? null : datos, error: o.error ?? null }), {
      gt: (c: string, v: unknown) => { llamadas.push(`  where ${c} > ${String(v)}`); return cadena(datos) },
      order: (c: string) => { llamadas.push(`  order ${c}`); return cadena(datos) },
    })
  const from = (tabla: string) => ({
    select: (cols: string) => { llamadas.push(`select ${tabla} ${cols.split(',').length} columnas`); return cadena(o.filas ?? []) },
  })
  const usuario = { email: 'taller@ejemplo.com', app_metadata: { ve_plata: o.vePlata ?? true } }
  const sesion = (o.conSesion ?? true) ? { session: { user: usuario } } : { session: null }
  return { cliente: { auth: { getSession: () => Promise.resolve({ data: sesion, error: null }) }, from } as unknown as ClienteBase, llamadas }
}

const fila = {
  id_trabajo: 7, numero_presupuesto: 16001, fecha_presupuesto: '2026-12-10', dias: 8, cliente: 'Ana', telefono: '2255',
  patente: 'AA111AA', vehiculo: 'Gol', origen: 'siniestro', monto_total: '250000.00',
}

describe('los presupuestos sin respuesta, en la base', () => {
  it('los lee de la vista, con el total como texto', async () => {
    const { cliente, llamadas } = clienteFalso({ filas: [fila, { ...fila, id_trabajo: 8, origen: 'otro' }] })
    const r = await leerPresupuestosSinRespuesta(cliente)
    expect(llamadas[0]).toBe('select vw_presupuestos_sin_respuesta 10 columnas')
    expect(r.ok && r.dato !== 'todavia_no' && r.dato.map((p) => [p.numero, p.origen, p.total])).toEqual([[16001, 'siniestro', '250000.00'], [16001, null, '250000.00']])
  })

  it('antes de la migración no es un error: es que todavía no está', async () => {
    const { cliente } = clienteFalso({ error: { code: 'PGRST205', message: "Could not find the table 'public.vw_presupuestos_sin_respuesta'" } })
    expect(await leerPresupuestosSinRespuesta(cliente)).toEqual({ ok: true, dato: 'todavia_no' })
  })

  it('sin sesión no pregunta nada: lo dice', async () => {
    const { cliente, llamadas } = clienteFalso({ conSesion: false })
    expect(await leerPresupuestosSinRespuesta(cliente)).toEqual({ ok: false, fallo: { tipo: 'sin_sesion' } })
    expect(llamadas).toEqual([])
  })
})

describe('las deudas para el Excel', () => {
  it('pide sólo las que tienen saldo', async () => {
    const { cliente, llamadas } = clienteFalso()
    await leerDeudasConSaldo(cliente)
    expect(llamadas).toContain('  where saldo > 0')
  })

  it('sin el permiso de ver la plata no pregunta: lo dice, para no confundir "no hay" con "no ves"', async () => {
    const { cliente, llamadas } = clienteFalso({ vePlata: false })
    expect(await leerDeudasConSaldo(cliente)).toEqual({ ok: true, dato: 'sin_permiso' })
    expect(llamadas).toEqual([])
  })
})
