/* El resumen de los lunes (spec 015 de semaforo-base, enmienda del 2026-12-03). Que la base dé las órdenes
 * correctas lo prueba qa-resumen.sql de semaforo-base contra el Postgres local; acá, que el mail diga lo
 * que tiene que decir, que se deje una sola vez por semana y que no salga de la casilla. Todo inventado. */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'

const CARPETA = import.meta.dirname
const leer = (n: string) => readFileSync(join(CARPETA, n), 'utf8')

type Orden = {
  id_orden: number; compania: string | null; siniestro: string | null; patente: string | null; vehiculo: string | null
  vence: string; dias_para_vencer: number; monto_autorizado: number | null; a_confirmar: boolean
}
type Datos = { hoy: string; dias: number; por_vencer: Orden[]; vencidas: number; arca_hasta: string | null; ordenes_hasta: string | null }

const R = runInNewContext(
  leer('lectores/borrador.js') + '\n' + leer('lectores/resumen.js') + '\n;({ textoDelResumen, mailDelResumen, tocaElResumen })',
  { Buffer },
) as {
  textoDelResumen: (d: Datos) => { asunto: string; cuerpo: string }
  mailDelResumen: (d: Datos, casilla: string, fecha: string) => string
  tocaElResumen: (dia: number, hora: number, hoy: string, hecho: string | null) => boolean
}

const orden = (o: Partial<Orden>): Orden => ({
  id_orden: 1, compania: 'ZZ Seguros', siniestro: '123', patente: 'AA000AA', vehiculo: 'Ford Ka', vence: '2026-12-04',
  dias_para_vencer: 1, monto_autorizado: null, a_confirmar: false, ...o,
})
const datos = (d: Partial<Datos>): Datos => ({
  hoy: '2026-12-03', dias: 60, por_vencer: [], vencidas: 0, arca_hasta: '2026-11-30', ordenes_hasta: '2026-12-02', ...d,
})

describe('lo que dice el mail', () => {
  it('un renglón por orden, con el día, la compañía, el auto y el siniestro', () => {
    const { cuerpo } = R.textoDelResumen(datos({ por_vencer: [orden({})] }))
    expect(cuerpo).toContain('• Vence el 04/12 (mañana) · ZZ Seguros · Ford Ka AA000AA · siniestro 123')
  })

  it('el asunto cuenta las órdenes y avisa si la primera vence en una semana', () => {
    expect(R.textoDelResumen(datos({ por_vencer: [orden({}), orden({ id_orden: 2, dias_para_vencer: 40, vence: '2027-01-12' })] })).asunto)
      .toBe('Órdenes por vencer: 2 sin factura en los próximos 60 días (la primera vence mañana)')
    expect(R.textoDelResumen(datos({ por_vencer: [orden({ dias_para_vencer: 30, vence: '2027-01-02' })] })).asunto)
      .toBe('Órdenes por vencer: 1 sin factura en los próximos 60 días')
  })

  it('sin órdenes por vencer, lo dice (y el mail llega igual: así se sabe que el robot anda)', () => {
    const { asunto, cuerpo } = R.textoDelResumen(datos({}))
    expect(asunto).toBe('Órdenes por vencer: ninguna sin factura en los próximos 60 días')
    expect(cuerpo).toMatch(/^No hay órdenes de trabajo sin factura/)
  })

  it('marca las para confirmar y muestra el monto autorizado si lo hay', () => {
    const { cuerpo } = R.textoDelResumen(datos({ por_vencer: [orden({ a_confirmar: true, monto_autorizado: 1234567.5, patente: null, vehiculo: null })] }))
    expect(cuerpo).toContain('· ZZ Seguros · siniestro 123 · autorizado $1.234.567,50 · PARA CONFIRMAR en la app')
  })

  it('avisa si ARCA está atrasado (más de 35 días) o si el robot no sube órdenes (más de 10)', () => {
    const viejo = R.textoDelResumen(datos({ arca_hasta: '2026-10-02', ordenes_hasta: '2026-11-03' })).cuerpo
    expect(viejo).toContain('las facturas de ARCA en la app llegan sólo hasta el 02/10/2026')
    expect(viejo).toContain('el robot no sube órdenes nuevas desde el 03/11/2026')
    const alDia = R.textoDelResumen(datos({})).cuerpo
    expect(alDia).not.toContain('OJO')
  })

  it('cuenta las vencidas sin factura y deja el link a Órdenes', () => {
    const { cuerpo } = R.textoDelResumen(datos({ vencidas: 164 }))
    expect(cuerpo).toContain('Además hay 164 órdenes ya vencidas sin factura')
    expect(cuerpo).toContain('https://tato22-alt.github.io/taller-el-semaforo-app/#/ordenes')
  })
})

describe('el mail entero', () => {
  it('es de la casilla del taller para la casilla del taller, y nadie más (R1)', () => {
    const mail = R.mailDelResumen(datos({ por_vencer: [orden({})] }), 'taller@example.com', 'Mon, 7 Dec 2026 08:05:00 -0300')
    const encabezados = mail.split('\r\n\r\n')[0]
    expect(encabezados).toMatch(/^From: Robot del taller <taller@example\.com>\r\nTo: taller@example\.com\r\n/)
    expect(encabezados).not.toMatch(/^(Cc|Bcc):/im)
    const cuerpo = Buffer.from((mail.split('\r\n\r\n')[1] ?? '').replace(/\r\n/g, ''), 'base64').toString('utf8')
    expect(cuerpo).toContain('• Vence el 04/12 (mañana)')
  })
})

describe('cuándo toca', () => {
  it('los lunes desde las 8, una vez', () => {
    expect(R.tocaElResumen(1, 8, '2026-12-07', null)).toBe(true)
    expect(R.tocaElResumen(1, 7, '2026-12-07', null)).toBe(false)
    expect(R.tocaElResumen(2, 9, '2026-12-08', null)).toBe(false)
    expect(R.tocaElResumen(1, 9, '2026-12-07', '2026-12-07')).toBe(false)
    expect(R.tocaElResumen(1, 9, '2026-12-14', '2026-12-07')).toBe(true)
  })
})

describe('el robot', () => {
  /** El robot con un Google y una base de mentira. */
  function robotFalso(dia: string, hora: string, hecho: string | null = null) {
    const props = new Map<string, string>([['SUPABASE_URL', 'u'], ['SUPABASE_CLAVE_PUBLICA', 'c'], ['ROBOT_MAIL', 'm'], ['ROBOT_CLAVE', 'k']])
    if (hecho) props.set('RESUMEN_DE_LOS_LUNES', hecho)
    const insertados: { raw: string; labelIds: string[] }[] = []
    const contexto = {
      Buffer, console: { log: () => {} },
      ZONA: 'America/Argentina/Buenos_Aires',
      PropertiesService: { getScriptProperties: () => ({ getProperty: (k: string) => props.get(k) ?? null, setProperty: (k: string, v: string) => props.set(k, v) }) },
      Utilities: {
        formatDate: (_d: Date, _z: string, f: string) => ({ 'yyyy-MM-dd': dia, u: '1', H: hora } as Record<string, string>)[f] ?? 'Mon, 7 Dec 2026 08:05:00 -0300',
        base64EncodeWebSafe: (s: string) => Buffer.from(s).toString('base64url'),
      },
      Gmail: { Users: { getProfile: () => ({ emailAddress: 'taller@example.com' }), Messages: { insert: (m: { raw: string; labelIds: string[] }) => insertados.push(m) } } },
      hayPropiedadesDelRobot: () => true,
      entrarALaBase: () => ({ url: 'u', clave: 'c', token: 't' }),
      llamarALaBase: (_s: unknown, f: string) => (f === 'fn_robot_resumen_semanal' ? datos({ por_vencer: [orden({})] }) : 'error'),
    }
    const g = runInNewContext(
      leer('lectores/borrador.js') + '\n' + leer('lectores/resumen.js') + '\n' + leer('resumen.js') + '\n;({ resumenDeLosLunes })',
      contexto,
    ) as { resumenDeLosLunes: () => string }
    return { ...g, insertados, props }
  }

  it('el lunes a las 8 deja un mail en la bandeja, no leído, y anota la semana', () => {
    const g = robotFalso('2026-12-07', '8')
    expect(g.resumenDeLosLunes()).toBe('Resumen de los lunes: dejado en la bandeja, con 1 órdenes por vencer.')
    expect(g.insertados).toHaveLength(1)
    expect(g.insertados[0]?.labelIds).toEqual(['INBOX', 'UNREAD'])
    expect(g.props.get('RESUMEN_DE_LOS_LUNES')).toBe('2026-12-07')
  })

  it('a la hora siguiente no deja otro', () => {
    const g = robotFalso('2026-12-07', '9', '2026-12-07')
    expect(g.resumenDeLosLunes()).toBe('')
    expect(g.insertados).toHaveLength(0)
  })

  it('el lunes a las 7 todavía no', () => {
    const g = robotFalso('2026-12-07', '7')
    expect(g.resumenDeLosLunes()).toBe('')
    expect(g.insertados).toHaveLength(0)
  })
})
