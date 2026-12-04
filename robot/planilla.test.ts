/* La planilla de la plata (enmienda 2027 de la spec 013 de semaforo-base). Que la base suba una fila una
 * sola vez, la corrija durante la semana y no devuelva lo deshecho lo prueba qa-013b-2027.sql de
 * semaforo-base contra el Postgres local; acá, que cada fila se lea bien o diga por qué no. Todo inventado. */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'

const CARPETA = import.meta.dirname
const leer = (n: string) => readFileSync(join(CARPETA, n), 'utf8')

type Lectura = { ok: true; datos: Record<string, unknown> } | { ok: false; motivo: string }
const P = runInNewContext(
  leer('lectores/planilla.js') + '\n' + leer('lectores/borrador.js') + '\n' + leer('lectores/resumen.js') +
    '\n;({ deudaParaLaBase, pagoParaLaBase, proximoCodigo, filaVacia, etiquetaDeDeuda, respuestaEnLaPlanilla, fechaDeLaPlanilla, montoDeLaPlanilla, textoDelResumen, COL_DEUDA })',
  { Buffer },
) as {
  deudaParaLaBase: (fila: unknown[], codigo: string, hoy: string) => Lectura
  pagoParaLaBase: (fila: unknown[], codigo: string, hoy: string) => Lectura
  proximoCodigo: (codigos: unknown[], letra: 'D' | 'P', ultimo: number) => number
  filaVacia: (fila: unknown[], delRobot: number[]) => boolean
  etiquetaDeDeuda: (codigo: string, fila: unknown[]) => string
  respuestaEnLaPlanilla: (r: unknown) => string
  fechaDeLaPlanilla: (v: unknown, hoy: string) => string | null
  montoDeLaPlanilla: (v: unknown) => string | null
  textoDelResumen: (d: Record<string, unknown>) => { asunto: string; cuerpo: string }
}

const HOY = '2026-12-04'
/** Código, fecha, quién debe, teléfono, patente, N.º presupuesto, qué se le hizo, moneda, monto, en la app, etiqueta, huella. */
const deuda = (c: Partial<Record<'fecha' | 'deudor' | 'telefono' | 'patente' | 'presupuesto' | 'concepto' | 'moneda' | 'monto', unknown>> = {}) => [
  'D-1', c.fecha ?? '15/11/2026', c.deudor ?? 'ZZQA Fulano', c.telefono ?? '', c.patente ?? 'aa 000 aa', c.presupuesto ?? '',
  c.concepto ?? 'paragolpe', c.moneda ?? 'Dólares', c.monto ?? 800, '', '', '',
]
const motivo = (l: Lectura) => (l.ok ? '' : l.motivo)

describe('una deuda de la planilla', () => {
  it('se manda a la base con la forma que entiende', () => {
    const l = P.deudaParaLaBase(deuda(), 'D-1', HOY)
    expect(l.ok).toBe(true)
    if (!l.ok) return
    expect(l.datos).toMatchObject({
      p_codigo: 'D-1', p_fecha: '2026-11-15', p_deudor: 'ZZQA Fulano', p_telefono: null, p_patente: 'AA000AA',
      p_presupuesto: null, p_concepto: 'paragolpe', p_moneda: 'USD', p_monto: '800.00',
    })
  })

  it('lee los montos como se escriben acá, y los números de Sheets', () => {
    expect(P.montoDeLaPlanilla('150.000')).toBe('150000.00')
    expect(P.montoDeLaPlanilla('$ 1.500,5')).toBe('1500.50')
    expect(P.montoDeLaPlanilla('U$S 2712')).toBe('2712.00')
    expect(P.montoDeLaPlanilla(2100000)).toBe('2100000.00')
    expect(P.montoDeLaPlanilla(0)).toBeNull()
    expect(P.montoDeLaPlanilla('240000-150000')).toBeNull()
    expect(P.montoDeLaPlanilla('debe $350,000')).toBeNull()
  })

  it('lee las fechas de Sheets y las escritas a mano; vacía es hoy', () => {
    expect(P.fechaDeLaPlanilla(new Date(2026, 10, 15), HOY)).toBe('2026-11-15')
    expect(P.fechaDeLaPlanilla('5/1/27', HOY)).toBe('2027-01-05')
    expect(P.fechaDeLaPlanilla('', HOY)).toBe(HOY)
    expect(P.fechaDeLaPlanilla('31/02/2026', HOY)).toBeNull()
  })

  it('no adivina: sin deudor, monto, moneda o auto, dice qué falta', () => {
    expect(motivo(P.deudaParaLaBase(deuda({ deudor: ' ' }), 'D-1', HOY))).toMatch(/quién debe/)
    expect(motivo(P.deudaParaLaBase(deuda({ monto: '1011 Dolares' }), 'D-1', HOY))).toMatch(/monto/)
    expect(motivo(P.deudaParaLaBase(deuda({ moneda: '' }), 'D-1', HOY))).toMatch(/moneda/)
    expect(motivo(P.deudaParaLaBase(deuda({ patente: '', concepto: '' }), 'D-1', HOY))).toMatch(/de qué auto/)
    expect(motivo(P.deudaParaLaBase(deuda({ presupuesto: '123' }), 'D-1', HOY))).toMatch(/16000/)
    expect(motivo(P.deudaParaLaBase(deuda({ fecha: '10/12/2026' }), 'D-1', HOY))).toMatch(/más adelante/)
  })

  it('con el N.º de presupuesto alcanza para saber de qué auto es', () => {
    const l = P.deudaParaLaBase(deuda({ patente: '', concepto: '', presupuesto: '16.042', moneda: 'Pesos', monto: '90.000' }), 'D-1', HOY)
    expect(l.ok && l.datos).toMatchObject({ p_presupuesto: 16042, p_moneda: 'ARS', p_monto: '90000.00' })
  })

  it('la huella cambia si cambia lo que dice la fila, no si cambia el código', () => {
    const a = P.deudaParaLaBase(deuda(), 'D-1', HOY)
    const b = P.deudaParaLaBase(deuda(), 'D-2', HOY)
    const c = P.deudaParaLaBase(deuda({ monto: 900 }), 'D-1', HOY)
    expect(a.ok && b.ok && a.datos.p_huella === b.datos.p_huella).toBe(true)
    expect(a.ok && c.ok && a.datos.p_huella !== c.datos.p_huella).toBe(true)
  })
})

describe('un pago de la planilla', () => {
  it('se elige la deuda de la lista: vale el código', () => {
    const l = P.pagoParaLaBase(['P-1', '20/11/2026', 'D-12 · ZZQA Fulano · AA000AA', '300', '', ''], 'P-1', HOY)
    expect(l.ok && l.datos).toMatchObject({ p_codigo: 'P-1', p_deuda: 'D-12', p_fecha: '2026-11-20', p_monto: '300.00' })
  })
  it('sin deuda o sin monto, dice qué falta', () => {
    expect(motivo(P.pagoParaLaBase(['', '', 'Fulano', '300', '', ''], 'P-1', HOY))).toMatch(/de qué deuda/)
    expect(motivo(P.pagoParaLaBase(['', '', 'D-1 · Fulano', 'mucho', '', ''], 'P-1', HOY))).toMatch(/monto/)
  })
})

describe('los códigos', () => {
  it('el próximo es uno más que el más alto que se dio alguna vez, aunque se haya borrado la fila', () => {
    expect(P.proximoCodigo(['D-1', 'D-7', '', 'x'], 'D', 0)).toBe(8)
    expect(P.proximoCodigo(['D-1'], 'D', 9)).toBe(10)
    expect(P.proximoCodigo([], 'P', 0)).toBe(1)
  })
  it('una fila con sólo lo que escribe el robot está vacía', () => {
    expect(P.filaVacia(['D-3', '', '', '', '', '', '', '', '', '✓ En la app', 'D-3', 'x'], [0, 9, 10, 11])).toBe(true)
    expect(P.filaVacia(deuda(), [0, 9, 10, 11])).toBe(false)
  })
  it('la lista de Pagos dice código, quién y qué auto', () => {
    expect(P.etiquetaDeDeuda('D-3', deuda())).toBe('D-3 · ZZQA Fulano · aa 000 aa')
  })
})

describe('lo que se escribe al lado de la fila', () => {
  it('dice en palabras lo que contestó la base', () => {
    expect(P.respuestaEnLaPlanilla('subida')).toBe('✓ En la app')
    expect(P.respuestaEnLaPlanilla('fija')).toMatch(/pasó una semana/)
    expect(P.respuestaEnLaPlanilla('deshecha_en_la_app')).toMatch(/no se vuelve a subir/)
    expect(P.respuestaEnLaPlanilla('error HTTP 401: x')).toMatch(/próxima corrida/)
  })
})

describe('el resumen de los lunes', () => {
  const datos = { hoy: '2026-12-07', dias: 60, por_vencer: [], vencidas: 0, arca_hasta: '2026-11-30', ordenes_hasta: '2026-12-06' }
  it('suma quién debe hace más de 30 días, en su moneda', () => {
    const { cuerpo } = P.textoDelResumen({ ...datos, deudas: [
      { deudor: 'ZZQA Fulano', moneda: 'USD', saldo: '500.00', dias: 45, patente: 'AA000AA', vehiculo: 'Ford Ka', detalle: null },
      { deudor: 'ZZQA Mengano', moneda: 'ARS', saldo: 350000, dias: 31, patente: null, vehiculo: null, detalle: 'Gol gris' },
    ] })
    expect(cuerpo).toContain('Particulares que deben hace más de 30 días (2)')
    expect(cuerpo).toContain('• ZZQA Fulano: US$ 500 · Ford Ka AA000AA · hace 45 días')
    expect(cuerpo).toContain('• ZZQA Mengano: $350.000 · Gol gris · hace 31 días')
  })
  it('sin deudas viejas, no dice nada de deudas', () => {
    expect(P.textoDelResumen({ ...datos, deudas: [] }).cuerpo).not.toContain('Particulares')
    expect(P.textoDelResumen(datos).cuerpo).not.toContain('Particulares')
  })
})
