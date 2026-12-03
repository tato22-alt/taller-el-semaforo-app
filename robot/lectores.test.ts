/* Los lectores de avisos y las reglas del robot. Plan 005, fase 0.
 *
 * Los lectores no tienen export (en Apps Script todos los archivos comparten el ámbito global), así
 * que se cargan como los carga Apps Script: los archivos enteros, juntos, en un contexto aparte.
 *
 * Todos los mails y PDF de acá son INVENTADOS, con la forma de los reales (H3: el repo es
 * público). Importes, números de factura, órdenes, siniestros y certificados no son de nadie; los
 * importes están elegidos para que bruto = neto + retenciones, como en los reales. */

import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import { armar } from './armar.mjs'

const CARPETA = import.meta.dirname
const DIR_LECTORES = join(CARPETA, 'lectores')

type Mail = { remitente: string; asunto: string; cuerpo: string; textoPdf: string; adjuntos: string[]; copia: string }
type Lectores = {
  direccionDe: (from: string) => string
  aImporte: (texto: string) => string | null
  aImporteConPunto: (texto: string) => string | null
  leerAviso: (mail: Mail) => unknown
  leerAsuntoEnvio: (asunto: string) => unknown
}

const fuentes = readdirSync(DIR_LECTORES).filter((n) => n.endsWith('.js')).sort()
const L = runInNewContext(
  fuentes.map((n) => readFileSync(join(DIR_LECTORES, n), 'utf8')).join('\n') +
    '\n;({ direccionDe, aImporte, aImporteConPunto, leerAviso, leerAsuntoEnvio })',
  {},
) as Lectores

type Linea = { factura: { texto: string; puntoVenta: number | null; numero: number } | null; siniestro: string | null; bruto: string | null; neto: string | null }
type Retencion = { certificado: string | null; concepto: string; impuesto: string; importe: string }
type Leido = {
  estado: string; lector: string | null; version: number | null; motivo?: string; tipo?: string
  op?: string | null; fechaPago?: string | null; neto?: string | null
  lineas: Linea[]; retenciones: Retencion[]; control: { resultado: string; detalle: string }
}

/* El resultado sale de otro contexto de vm: se pasa por JSON para compararlo con objetos de acá. */
const leer = (mail: Partial<Mail>) =>
  JSON.parse(JSON.stringify(L.leerAviso({ remitente: '', asunto: '', cuerpo: '', textoPdf: '', adjuntos: [], copia: '', ...mail }))) as Leido

const impuestos = (r: Leido) => r.retenciones.map((x) => [x.impuesto, x.importe, x.certificado])

describe('piezas comunes', () => {
  it('saca la dirección del encabezado From', () => {
    expect(L.direccionDe('Caja <No_Responder@Fedpat.com.ar>')).toBe('no_responder@fedpat.com.ar')
    expect(L.direccionDe('pagos@ejemplo.com')).toBe('pagos@ejemplo.com')
  })

  it('entiende los importes como los escriba cada compañía, y devuelve texto', () => {
    expect(L.aImporte('1,234,567.89')).toBe('1234567.89')
    expect(L.aImporte('1234567.89')).toBe('1234567.89')
    expect(L.aImporte('1.234.567,89')).toBe('1234567.89')
    expect(L.aImporte('123 456,78')).toBe('123456.78')
    expect(L.aImporte('1 234 567,89')).toBe('1234567.89')
    expect(L.aImporte('$123.456,78')).toBe('123456.78')
    expect(L.aImporte('12,34')).toBe('12.34')
    expect(L.aImporte('1.234')).toBe('1234')
    expect(L.aImporte('12.5')).toBe('125') // un solo dígito después: no es decimal
    expect(L.aImporte('abc')).toBeNull()
    expect(L.aImporte('')).toBeNull()
  })

  it('los que siempre escriben punto decimal, aunque sea con un solo decimal', () => {
    expect(L.aImporteConPunto('123456.0')).toBe('123456.00')
    expect(L.aImporteConPunto('1234.45')).toBe('1234.45')
    expect(L.aImporteConPunto('100')).toBe('100.00')
    expect(L.aImporteConPunto('1.234,5')).toBeNull()
  })
})

/* ------------------------------------------------------------------------------------------- */

describe('Federación Patronal (cuerpo del mail)', () => {
  const FEDPAT = 'Caja de Egresos <no_responder@fedpat.com.ar>'
  const ASUNTO = 'Aviso De Depósito De Transferencias'
  const cuerpo = (importe: string, facturas: string, retenciones: string[]) =>
    [
      `      Ponemos en su conocimiento que con fecha 03-02-2026 hemos cursado una transferencia a la CBU 0000**************0000 por un importe de $ ${importe} correspondiente al pago del egreso nro. 1000001 de la/s factura/s: ${facturas} y que ser� efectivizada dentro de las pr�ximas 48 hs.-`,
      '',
      ...(retenciones.length > 0 ? ['      Las retenciones impositivas realizadas son las siguientes:', 'NRO.COMPROBANTE CONCEPTO MONTO RETENIDO', ...retenciones] : []),
      '      El recibo correspondiente a la misma está a su disposición en nuestra pagina WEB.-',
    ].join('\n')

  it('lee fecha, egreso, factura, lo transferido y las retenciones; sin bruto no hay control', () => {
    const r = leer({
      remitente: FEDPAT,
      asunto: ASUNTO,
      cuerpo: cuerpo('1,000,000.50', 'Fac 2-1234', [
        '          100001 Ret. Ganancias 20,000.10',
        '          100002 Ret. IVA 150,000.20',
        '100002 Ing.Brutos BUENOS AIRES 40,000.30',
        '          100003 RG. 1784 10,000.40',
      ]),
    })
    expect(r).toMatchObject({ estado: 'leido', lector: 'fed-patronal', tipo: 'pago', op: '1000001', fechaPago: '2026-02-03', neto: '1000000.50' })
    expect(r.lineas).toEqual([{ factura: { texto: 'Fac 2-1234', puntoVenta: 2, numero: 1234 }, siniestro: null, bruto: null, neto: '1000000.50' }])
    expect(impuestos(r)).toEqual([
      ['ganancias', '20000.10', '100001'],
      ['iva', '150000.20', '100002'],
      ['iibb', '40000.30', '100002'],
      ['suss', '10000.40', '100003'],
    ])
    expect(r.control.resultado).toBe('sin_bruto')
  })

  it('con varias facturas en un egreso, no reparte el importe', () => {
    const r = leer({ remitente: FEDPAT, asunto: ASUNTO, cuerpo: cuerpo('300.00', 'Fac 2-1236, Fac 2-1237 y Fac 2-1238', []) })
    expect(r.lineas.map((l) => [l.factura?.numero, l.neto])).toEqual([[1236, null], [1237, null], [1238, null]])
  })

  it('si cambia la plantilla, no inventa: no_entendido con el motivo (RF-507)', () => {
    const r = leer({ remitente: FEDPAT, asunto: ASUNTO, cuerpo: 'Le informamos que le pagamos. Saludos.' })
    expect(r).toMatchObject({ estado: 'no_entendido', lector: 'fed-patronal' })
    expect(r.motivo).not.toBe('')
  })
})

describe('La Segunda (asunto)', () => {
  const LS = 'enviosautomaticos@lasegunda.com.ar'

  it('saca la factura del asunto; sin texto de PDF, no hay retenciones que leer', () => {
    const r = leer({ remitente: LS, asunto: 'Envío de Retenciones Factura/s Nro. 1234, 1235' })
    expect(r).toMatchObject({ estado: 'leido', lector: 'la-segunda', tipo: 'retencion', neto: null, version: 3 })
    expect(r.lineas.map((l) => l.factura?.numero)).toEqual([1234, 1235])
    expect(r.retenciones).toEqual([])
  })

  /* Un certificado como los reales: el nombre del que sigue va al final, antes de la raya. */
  const certificado = (numero: string, retenido: string, siguiente: string) =>
    [
      '-----------------------------  ', numero + ' ', '15/10/2026 ', 'LA SEGUNDA COOP.LTDA DE SEGUROS GEN 30-00000000-0 ',
      'CALLE FALSA 123 ', '2000 ROSARIO-SFE ', '000-00-0000-0 ', 'TALLER DE PRUEBA S.R.L. ', '30-00000000-1 ',
      'AV SIEMPRE VIVA 742 7165 VILLA GESELL-B A ', '30000000001 ', 'FACTURA 1234 ', '500000.00 ', retenido + ' ',
      'OP. Nº 1234567', ...(siguiente === '' ? [] : [siguiente + '   ']),
    ].join('\r\n')
  const PDF = [
    'RETENCION ING. BRUTOS   \r\nBUENOS AIRES ',
    certificado('00-0000-100001', '14500.00', 'RET. GRAL. PREV. RG.1784'),
    certificado('00-0000-200002', '4130.5', 'RETENCION GANANCIAS'),
    certificado('00-0001-300003', '8264.46', 'RETENCION I.V.A.'),
    certificado('00-0001-400004', '69421.49', ''),
  ].join('\r\n')
  const ASUNTO = 'Envío de Retenciones Factura/s Nro. 1234'

  it('lee del PDF cada retención con su impuesto, su certificado, la OP y la fecha', () => {
    const r = leer({ remitente: LS, asunto: ASUNTO, textoPdf: PDF })
    expect(r).toMatchObject({ estado: 'leido', op: '1234567', fechaPago: '2026-10-15', neto: null })
    expect(r.control.resultado).toBe('sin_bruto')
    expect(impuestos(r)).toEqual([
      ['iibb', '14500.00', '00-0000-100001'],
      ['suss', '4130.50', '00-0000-200002'],
      ['ganancias', '8264.46', '00-0001-300003'],
      ['iva', '69421.49', '00-0001-400004'],
    ])
    expect(r.retenciones[0]?.concepto).toBe('RETENCION ING. BRUTOS BUENOS AIRES')
    expect(r.lineas).toEqual([{ factura: { texto: '1234', puntoVenta: null, numero: 1234 }, siniestro: null, bruto: null, neto: null }])
  })

  it('un certificado repetido (original y copia, o dos PDF) cuenta una vez, y la marca entre PDF no se mete en el nombre', () => {
    const r = leer({ remitente: LS, asunto: ASUNTO, textoPdf: PDF + '\n\n----- siguiente PDF -----\n\nRETENCION I.V.A.\r\n' + certificado('00-0001-400004', '69421.49', '') })
    expect(r.retenciones.map((x) => x.certificado)).toEqual(['00-0000-100001', '00-0000-200002', '00-0001-300003', '00-0001-400004'])
  })

  it('con un PDF que no tiene esa forma, o un certificado sin número, lo dice en vez de adivinar', () => {
    expect(leer({ remitente: LS, asunto: ASUNTO, textoPdf: 'Otro formato de PDF, sin rayas' }).estado).toBe('no_entendido')
    const sinNumero = PDF.replace('00-0000-200002 ', '')
    expect(leer({ remitente: LS, asunto: ASUNTO, textoPdf: sinNumero })).toMatchObject({ estado: 'no_entendido' })
    const dosFacturas = PDF.replace('FACTURA 1234 \r\n500000.00 \r\n14500.00', 'FACTURA 1234 \r\nFACTURA 1235 \r\n500000.00 \r\n14500.00')
    expect(leer({ remitente: LS, asunto: ASUNTO, textoPdf: dosFacturas }).motivo).toMatch(/más de una factura/)
  })

  it('un mail de La Segunda que no es de retenciones no lo agarra este lector', () => {
    expect(leer({ remitente: 'alguien@lasegunda.com.ar', asunto: 'Siniestro 1-234 franquicia' }).estado).toBe('sin_lector')
  })
})

/* ------------------------------------------------------------------------------------------- */

describe('LPS (PDF de la orden de pago)', () => {
  const LPS = 'no-responder@lps.com.ar'
  const ASUNTO = 'Orden de Pago Número: 00100001'
  const pdf = (filas: string[], subtotal: string) =>
    [
      'ORDEN DE PAGO', '', 'Nro. 0010000103/02/2026 T.E. : I.V.A.: E-Mail:', '', 'Señor/es:', '', 'TALLER DE PRUEBA S.R.L.', '',
      'COMPROBANTES CANCELADOS', '', 'Fecha Tipo y Nro.Comprobante Imp.Cancelado Cotiz. Moneda Deducciones', '',
      ...filas,
      `${subtotal} VALORES`, '', '1191 BANCO DE PRUEBA TRANS. CBU $ 80.000,00', '',
      `DETALLE RETENCIONES Tipo DGI % Exención Vto. Exen. Monto Ret. Base Ret. SUBTOTAL ${subtotal} RET.GANANCIAS`, '',
      '2.000,00 RET.I.V.A.', '', '16.800,00 RET.I.BRUTOS', '', '1.000,00 RET.S.U.S.S.', '', '200,00 RET. OSSEG', '',
      '0,00 RET.TASA LOCAL 0,00 TOTAL 80.000,00', '', '\\-------------------------------- ----------', '', '0,00 RET. MEDICOS', '',
      'CONSTANCIA DE RETENCIÓN DE IMPUESTOS A LAS GANANCIAS', 'Fecha : 03/02/2026 C.U.I.T.:', 'Afectado a la OP: 100001',
      'RET.IVA LOC.SERV. 21%', 'FS A/00002/00001234',
    ].join('\n')

  it('una factura: su bruto, lo transferido, las retenciones, y cierra', () => {
    const r = leer({ remitente: LPS, asunto: ASUNTO, textoPdf: pdf(['01/01/2026 FS - A / 00002 /', '', '1234 100.000,00 1,0000 $ TOTAL CPTES.:', ''], '100.000,00') })
    expect(r).toMatchObject({ estado: 'leido', lector: 'lps', op: '100001', fechaPago: '2026-02-03', neto: '80000.00' })
    expect(r.lineas).toEqual([{ factura: { texto: 'FS A 00002-1234', puntoVenta: 2, numero: 1234 }, siniestro: null, bruto: '100000.00', neto: '80000.00' }])
    expect(impuestos(r)).toEqual([['ganancias', '2000.00', null], ['iva', '16800.00', null], ['iibb', '1000.00', null], ['suss', '200.00', null]])
    expect(r.control.resultado).toBe('cierra')
  })

  it('varias facturas: cada una con su bruto, y el neto no se reparte', () => {
    const r = leer({
      remitente: LPS,
      asunto: ASUNTO,
      textoPdf: pdf(['01/01/2026 FS - A / 00002 /', '', '1234 60.000,00 1,0000 $', '02/01/2026 FS - A / 00002 /', '', '1235 40.000,00 1,0000 $ TOTAL CPTES.:', ''], '100.000,00'),
    })
    expect(r.lineas.map((l) => [l.factura?.numero, l.bruto, l.neto])).toEqual([[1234, '60000.00', null], [1235, '40000.00', null]])
    expect(r.control.resultado).toBe('cierra')
  })

  it('si el bruto no es neto + retenciones, no lo da por bueno: no_cierra, con el detalle', () => {
    const r = leer({ remitente: LPS, asunto: ASUNTO, textoPdf: pdf(['01/01/2026 FS - A / 00002 /', '', '1234 100.000,00 1,0000 $', ''], '100.500,00') })
    expect(r.estado).toBe('no_cierra')
    expect(r.control.detalle).toContain('faltan 500.00')
  })

  it('un comprobante que no es factura: no adivina el signo', () => {
    const r = leer({ remitente: LPS, asunto: ASUNTO, textoPdf: pdf(['01/01/2026 NC - A / 00002 /', '', '0012 100.000,00 1,0000 $', ''], '100.000,00') })
    expect(r.estado).toBe('no_entendido')
  })

  it('sin PDF, lo dice', () => {
    expect(leer({ remitente: LPS, asunto: ASUNTO, textoPdf: '' }).estado).toBe('no_entendido')
  })

  it('un número de orden todo en ceros en el asunto no vale: se toma el del PDF', () => {
    const r = leer({ remitente: LPS, asunto: 'Orden de Pago Número: 00000000', textoPdf: pdf(['01/01/2026 FS - A / 00002 /', '', '1234 100.000,00 1,0000 $', ''], '100.000,00') })
    expect(r.op).toBe('100001')
  })
})

describe('LPS, la forma nueva (desde mayo de 2026): primero los nombres, después los importes', () => {
  const LPS = 'no-responder@lps.com.ar'
  const pdf = [
    'LA PERSEVERANCIA SEGUROS ORDEN DE PAGO Nro. 00100002 ORIGINAL', '30/09/2026 T.E. :', 'COMPROBANTES CANCELADOS',
    'Fecha Tipo y Nro.Comprobante Imp.Cancelado Cotiz. Moneda Deducciones',
    '26/08/2026 FS -A / 00002/ 1234 100.000,00 1,0000 $ TOTAL CPTES.: 100.000,00',
    'VALORES Ente Pagador 1191 BANCO DE PRUEBA TRANS. CBU $ 80.200,00',
    'DETALLE RETENCIONES Tipo DGI % Exención Vto. Exen. Monto Ret. Base Ret.',
    'GANANCIAS - 1 94 0,0000 / / 2.000,00 82.000,00 IVA - R 212 0,0000 / / 13.800,00 82.000,00',
    'SUBTOTAL RET.GANANCIAS RET.I.V.A. RET.I.BRUTOS RET.S.U.S.S. RET. OSSEG RET. MEDICOS',
    '100.000,00 2.000,00 13.800,00 3.000,00 1.000,00 0,00 0,00 RET.TASA LOCAL 0,00 TOTAL 80.200,00',
    'CONSTANCIA DE RETENCIÓN Fecha : 30/09/2026 Afectado a la OP: 100002',
  ].join('\n')

  it('lee la factura, las retenciones y lo transferido, y cierra', () => {
    const r = leer({ remitente: LPS, asunto: 'Orden de Pago Número: 00100002', textoPdf: pdf })
    expect(r).toMatchObject({ estado: 'leido', lector: 'lps', version: 2, op: '100002', fechaPago: '2026-09-30', neto: '80200.00' })
    expect(r.lineas).toEqual([{ factura: { texto: 'FS A 00002-1234', puntoVenta: 2, numero: 1234 }, siniestro: null, bruto: '100000.00', neto: '80200.00' }])
    expect(impuestos(r)).toEqual([['ganancias', '2000.00', null], ['iva', '13800.00', null], ['iibb', '3000.00', null], ['suss', '1000.00', null]])
    expect(r.control.resultado).toBe('cierra')
  })
})

describe('Cooperación (PDF de la orden de pago)', () => {
  const COOP = 'seguros@cooperacionseguros.com.ar'
  const pdf = (filas: string[], total: string, retencion: string, neto: string) => [
    'COMPROBANTE DE RETENCION Nº: Impuesto a las Ganancias - R.G. (AFIP) 830 AGENTE DE RETENCION: Compañía de prueba',
    `DATOS DEL SUJETO RETENIDO: TALLER DE PRUEBA S.R.L. C.U.I.T. : 30000000001 123456 / 2026 COMPROBANTE QUE ORIGINA LA RETENCION`,
    '----- siguiente PDF -----',
    'ORDEN DE PAGO Fecha Emision: 00100003 17/09/2026 TALLER DE PRUEBA S.R.L.',
    'Tipo y Nº Compr. Fecha Emision Fecha Vto. Importe Forma Pago Banco Cheque/Transf Importe Fecha Vto.',
    ...filas,
    `Total ${total} RET.GCIAS. ${retencion} TRF BANCO DE PRUEBA 0000100003 17/09/2026 ${neto} Total ${total} Autorizo Firma`,
  ].join('\n')

  it('una factura: su bruto, la retención con su certificado, lo transferido y la fecha', () => {
    const r = leer({ remitente: COOP, asunto: 'Orden de Pago Nro 100003',
      textoPdf: pdf(['FACT.A 0002-00001234 17/08/2026 17/09/2026 100.000,00 Sin: 33 Liq: 44'], '100.000,00', '1.500,00', '98.500,00') })
    expect(r).toMatchObject({ estado: 'leido', lector: 'cooperacion', op: '100003', fechaPago: '2026-09-17', neto: '98500.00' })
    expect(r.lineas).toEqual([{ factura: { texto: 'FACTA 0002-00001234', puntoVenta: 2, numero: 1234 }, siniestro: null, bruto: '100000.00', neto: '98500.00' }])
    expect(impuestos(r)).toEqual([['ganancias', '1500.00', '123456/2026']])
    expect(r.control.resultado).toBe('cierra')
  })

  it('dos facturas: cada una con su bruto, y el total controla contra lo transferido', () => {
    const r = leer({ remitente: COOP, asunto: 'Orden de Pago Nro 100004', textoPdf: pdf([
      'FACT.A 0002-00001234 05/06/2025 14/07/2025 60.000,00 Sin: 1 Liq: 2', 'FACT.A 0002-00001235 05/06/2025 14/07/2025 40.000,00 Sin: 3 Liq: 4',
    ], '100.000,00', '1.000,00', '99.000,00') })
    expect(r.lineas.map((l) => [l.factura?.numero, l.bruto, l.neto])).toEqual([[1234, '60000.00', null], [1235, '40000.00', null]])
    expect(r.control.resultado).toBe('cierra')
  })

  it('un comprobante que no es factura: no adivina el signo', () => {
    const r = leer({ remitente: COOP, asunto: 'Orden de Pago Nro 100005',
      textoPdf: pdf(['N.CRED.A 0002-00000012 05/06/2025 14/07/2025 10.000,00'], '10.000,00', '0,00', '10.000,00') })
    expect(r.estado).toBe('no_entendido')
  })
})

describe('Provincia (PDF de la orden de pago y sus certificados)', () => {
  const PROV = 'pagos@pseguros.com.ar'
  const ASUNTO = 'Ordenes de pagos y certificados de retencion'
  const cabecera = 'PROVINCIA DE PRUEBA SA Orden de Pago Informacion del Pago 13-OCT-2026 Número de Orden 3700001 Número de Factura Categoría Transacción Fecha Transacción Divisa Divisa PES PES'
  const certificados = [
    'Importe Total Pagado: XXX',
    'Original Certificado de Retencion Ingresos Brutos Buenos Aires Numero de Certificado 600001 IIBB_BSAS Importe Retenido 2,900.00',
    'Original retencion SUSS RG 1784 Numero de Certificado 100001 Importe Retenido 800.00',
    'Original RETENCION IVA RG 4569 Numero de Certificado 300001 Importe Retenido 13,900.00',
    'Original Certificado de Retencion Ganancias RG. 830 Numero de Certificado 500001 Importe Retenido 1,600.00',
  ].join('\n')

  it('una factura (la forma de 2026): su bruto, las cuatro retenciones con su certificado, y cierra', () => {
    const r = leer({ remitente: PROV, asunto: ASUNTO, textoPdf: [
      cabecera, '( ) ( ) 00002-00001234 FC A 26-SEP-2026 Desc.: SINRECTOR OP:04-0000001-0000001:FIN 100,000.00 100,000.00',
      'GCIAS_SERVICIOS IB_BSAS_PG_SERV IVA_RG_4569_80 SUSS_RG 1784 (1,600.00) (2,900.00) (13,900.00) (800.00) (1,600.00) (2,900.00) (13,900.00) (800.00)',
      'Pago 80,800.00 80,800.00', certificados.replace('XXX', '80,800.00 80,800.00'),
    ].join('\n') })
    expect(r).toMatchObject({ estado: 'leido', lector: 'provincia', op: '3700001', fechaPago: '2026-10-13', neto: '80800.00' })
    expect(r.lineas).toEqual([{ factura: { texto: 'FC A 00002-00001234', puntoVenta: 2, numero: 1234 }, siniestro: null, bruto: '100000.00', neto: '80800.00' }])
    expect(impuestos(r)).toEqual([['ganancias', '1600.00', '500001'], ['iibb', '2900.00', '600001'], ['iva', '13900.00', '300001'], ['suss', '800.00', '100001']])
    expect(r.control.resultado).toBe('cierra')
  })

  it('dos facturas (la forma de 2025, con E adelante): cada una con su bruto, y las retenciones del mismo impuesto juntas', () => {
    const r = leer({ remitente: PROV, asunto: ASUNTO, textoPdf: [
      cabecera, 'E0002-00001234 FC A 02-DIC-2025 ( ) 40,000.00 ( ) 40,000.00 Desc.: SINRECTOR OP:04-0000002-0000002:FIN',
      'GCIAS_SERVICIOS IB_BSAS_PG_SERV IVA_RG_4569_80 SUSS_RG 1784 Pago (600.00) (1,100.00) (5,600.00) (300.00) 32,400.00 (600.00) (1,100.00) (5,600.00) (300.00) 32,400.00',
      'E0002-00001235 FC A 02-DIC-2025 60,000.00 60,000.00 Desc.: SINRECTOR OP:04-0000003-0000003:FIN',
      'GCIAS_SERVICIOS IB_BSAS_PG_SERV IVA_RG_4569_80 SUSS_RG 1784 Pago (1,000.00) (1,800.00) (8,300.00) (500.00) 48,400.00 (1,000.00) (1,800.00) (8,300.00) (500.00) 48,400.00',
      certificados.replace('XXX', '80,800.00 80,800.00'),
    ].join('\n') })
    expect(r.lineas.map((l) => [l.factura?.numero, l.bruto, l.neto])).toEqual([[1234, '40000.00', null], [1235, '60000.00', null]])
    expect(impuestos(r)).toEqual([['ganancias', '1600.00', '500001'], ['iibb', '2900.00', '600001'], ['iva', '13900.00', '300001'], ['suss', '800.00', '100001']])
    expect(r.control.resultado).toBe('cierra')
  })

  it('un pago chico, sin retenciones: el bruto es lo pagado', () => {
    const r = leer({ remitente: PROV, asunto: ASUNTO, textoPdf: [
      cabecera, '( ) ( ) E0002-00001236 FC A 30-ENE-2025 Desc.: SINRECTOR OP:04-0000004-0000004:FIN 608.00 608.00 Pago 608.00 608.00',
      'Importe Total Pagado: 608.00 608.00',
    ].join('\n') })
    expect(r).toMatchObject({ estado: 'leido', neto: '608.00', retenciones: [] })
    expect(r.control.resultado).toBe('cierra')
  })

  it('sin la tabla de facturas, lo dice', () => {
    expect(leer({ remitente: PROV, asunto: ASUNTO, textoPdf: 'Un PDF que no es una orden de pago' }).estado).toBe('no_entendido')
  })
})

describe('Río Uruguay (PDF de la orden de pago)', () => {
  const RUS = 'retenciones.rus@riouruguay.com.ar'
  const ASUNTO = 'Detalle de pago y retenciones RUS'
  // El texto sale desordenado, como el real: el total del primer certificado aparece antes que su título.
  const pdf = (aPagar: string) =>
    [
      '1000.00 Total retenido', '', 'MIL CON 00/100 Son Pesos Argentinos', '',
      'ORDEN Agente de Retención CUIT 30000000000 Ingresos Brutos N° Fecha', '', 'DE 03/02/2026 PAGO 2000001 Nro de Certificado:', '', '0000000011 1 /', '',
      "3 CONSTANCIA DE RETENCIÓN: 'RETENCIÓN INGRESOS BRUTOS BUENOS AIRES PROVEEDORES (SERVICIOS)' Sujeto Pasible de Retención TALLER DE PRUEBA SRL", '',
      'Detalle de Retenciones N° Documento Tipo Documento Fecha Importe Importe Doc', '', '2000001 FACTURA A 03/02/2026 100000.0 Estado', '',
      'Orden Pago Nro. S', '', 'RIO URUGUAY COOP. DE SEGUROS LTDA.', '', 'Productor', '', '4:99999999 1111111', '',
      'BOLSA NRO. 1 Siniestro', '', 'Póliza', '', 'Fecha Siniestro Socio Apellido y Nombre / Razón Social', '', '4:1234567 01/01/2026', '', 'PEREZ JUAN', '',
      `Beneficiario TALLER DE PRUEBA SRL Total a Pagar: ${aPagar} En concepto de:`, '', 'Factura: 1234 Dirección (CP): CALLE FALSA 123', '',
      'Fecha Emisión Fecha Pago', '', 'Localidad de Pago', '', 'Forma de Envío', '', '01/01/2026', '', '03/02/2026', '',
      'ORDEN Agente de Retención', '', 'DE PAGO 2000001 Fecha 03/02/2026 CUIT 30000000000 Ingresos Brutos N° Nro de Certificado:', '', '0000000022 2 /', '',
      "3 CONSTANCIA DE RETENCIÓN: 'RETENCIÓN IVA LOCACIÓN OBRA Y SERVICIOS RG 2854' Sujeto Pasible de Retención TALLER DE PRUEBA SRL", '',
      'IVA Retención IVA Locación Obra 0000000022 y Servicios RG', '', '2854', '', 'Total retenido 16800.00 Son Pesos Argentinos', '',
      'Agente de Retención CUIT 30000000000 Ingresos Brutos N° ORDEN DE PAGO 2000001', '', 'Fecha 03/02/2026 Nro de Certificado:', '', '0000000033 3 /', '',
      "3 CONSTANCIA DE RETENCIÓN: 'RETENCIÓN GANANCIAS LOCACIÓN OBRA Y SERVICIOS RG 830 (94)' Sujeto Pasible de Retención TALLER DE PRUEBA SRL", '',
      'Total retenido 2200.0 Son Pesos Argentinos',
    ].join('\n')

  it('lee la orden y los tres certificados, y cierra', () => {
    const r = leer({ remitente: RUS, asunto: ASUNTO, textoPdf: pdf('$80.000,00') })
    expect(r).toMatchObject({ estado: 'leido', lector: 'rio-uruguay', op: '2000001', fechaPago: '2026-02-03', neto: '80000.00' })
    expect(r.lineas).toEqual([{ factura: { texto: 'A 1234', puntoVenta: null, numero: 1234 }, siniestro: '4:1234567', bruto: '100000.00', neto: '80000.00' }])
    expect(impuestos(r)).toEqual([['iibb', '1000.00', '0000000011'], ['iva', '16800.00', '0000000022'], ['ganancias', '2200.00', '0000000033']])
    expect(r.control.resultado).toBe('cierra')
  })

  it('si se leyó mal un total, el control lo detecta', () => {
    expect(leer({ remitente: RUS, asunto: ASUNTO, textoPdf: pdf('$79.000,00') }).estado).toBe('no_cierra')
  })

  it('dos órdenes en un PDF: todavía no, y lo dice', () => {
    const r = leer({ remitente: RUS, asunto: ASUNTO, textoPdf: pdf('$80.000,00') + '\nTotal a Pagar: $1.000,00' })
    expect(r.estado).toBe('no_entendido')
    expect(r.motivo).toContain('2 órdenes')
  })
})

describe('Nación (PDF de la orden de pago)', () => {
  const NACION = 'Nacion-Seguros@nacion-seguros.com.ar'
  const ASUNTO = 'Nacion Seguros - Aviso de pago-Cuit: 00000000000 -OP: 1000001'
  const fila = (n: string, bruto: string, gcias: string, iibb: string, iva: string, neto: string) =>
    `Factura A 0002-0000${n} 01000000/1 01/02/2026 ${bruto} Retención Impto a las Gcias-LOCAC-NAC Cert: 0000-2026-00${n}1 - ${gcias} Retención Ingresos Brutos-REPAR-BSAS Cert: 0000-0000${n}2 - ${iibb} Retención IVA-GRAL-NAC Cert: 0000-2026-00${n}3 - ${iva} ${neto}`
  const pdf = (filas: string[], neto: string) =>
    [
      'Nación Seguros S.A Calle 1 Capital Federal 30000000000', '', 'Hoja : 1 Orden de Pago Nro. :', '', '1000001', '',
      'Datos del Pago acred inte disponible 03/02/2026', '',
      `Banco : Banco de Prueba Medio de Pago : Giro - EFT Nro. : 0000000001 Importe Moneda Pago : ${neto} Peso Argentino Importe Moneda Base : ${neto} Peso Argentino`, '',
      `Tipo Nro. Nro. Comp. Fecha Vto. Importe Descuentos Importe Comprobante Comprobante Pago Bruto Neto ${filas.join(' ')}`, '',
      `Total ARS ${neto} 1.00 ${neto}`, '',
      'CERTIFICADO DE RETENCION Retención del Impuesto a las Ganancias', 'Factura A 0002-00001234 01/01/2026 Locaciones de Obras y Servicios - R.G. 830',
    ].join('\n')

  it('una factura: bruto, las tres retenciones con su certificado, neto, y cierra', () => {
    const r = leer({ remitente: NACION, asunto: ASUNTO, textoPdf: pdf([fila('1234', '10,000.00', '200.00', '200.00', '1,600.00', '8,000.00')], '8,000.00') })
    expect(r).toMatchObject({ estado: 'leido', lector: 'nacion', op: '1000001', fechaPago: '2026-02-03', neto: '8000.00' })
    expect(r.lineas).toEqual([{ factura: { texto: 'Factura A 0002-00001234', puntoVenta: 2, numero: 1234 }, siniestro: null, bruto: '10000.00', neto: '8000.00' }])
    expect(impuestos(r)).toEqual([['ganancias', '200.00', '0000-2026-0012341'], ['iibb', '200.00', '0000-000012342'], ['iva', '1600.00', '0000-2026-0012343']])
    expect(r.control.resultado).toBe('cierra')
  })

  it('dos facturas en la orden: cada una con su bruto y su neto', () => {
    const r = leer({
      remitente: NACION,
      asunto: ASUNTO,
      textoPdf: pdf([fila('1234', '10,000.00', '200.00', '200.00', '1,600.00', '8,000.00'), fila('1235', '5,000.00', '100.00', '100.00', '800.00', '4,000.00')], '12,000.00'),
    })
    expect(r.lineas.map((l) => [l.factura?.numero, l.bruto, l.neto])).toEqual([[1234, '10000.00', '8000.00'], [1235, '5000.00', '4000.00']])
    expect(r.retenciones).toHaveLength(6)
    expect(r.control.resultado).toBe('cierra')
  })

  it('el acuse "Ingreso de Factura" no pasa por el lector de pagos (R3)', () => {
    const r = leer({ remitente: NACION, asunto: 'Nación Seguros - Ingreso de Factura N° 0002-00001234', cuerpo: 'su factura N? 0002-00001234 ha sido ingresada bajo el Nro de Tr?mite 00000001.' })
    expect(r).toMatchObject({ estado: 'acuse', tipo: 'acuse', factura: { puntoVenta: 2, numero: 1234 }, referencia: 'trámite 00000001' })
  })
})

describe('San Cristóbal (PDF del recibo, impreso dos veces)', () => {
  const SC = 'pagossc@sancristobal.com.ar'
  const ASUNTO = 'AVISO DE PAGO 03/02/2026 -REF: 5000000001'
  const recibo = (extra: string) =>
    `BANCO DE PRUEBA 01032-00000/6/00000001/5000000001 O.Pago: 1020260203 Moneda: Pesos Beneficiario: TALLER DE PRUEBA S.R.L. ${extra}
Certificado Stro. Cheque Cargo Bco. y Nro. Importe Neto 05-01-12345678 5012345678 BANCO DE PRUEBA (00000001) 80 000,00`
  const pdf = (extra = '') =>
    [
      recibo(extra), '', 'El que suscribe declara recibir de SAN CRISTOBAL SMSG el importe neto.', '', recibo(extra), '',
      'RUBRO I: Agente de Retención-Percepción Número Constancia San Cristobal SM Seg.Gral 0000000001 - 6 - 11111', '',
      'Monto Imponible Alícuota Impte Ret./Perc. Acreditación de 80 000,00 4,00 1 000,00 Pago: 03/02/2026', '',
      'Total Retenido-Percibido 1 000,00', '', 'Total Retenido-Percibido 1 000,00', '',
      'A.F.I.P. SI.CO.RE. - Sistema de Control de Retenciones Certificado Nro.: 0000 - 2026 - 00001 Fecha: 03/02/2026', '',
      'Datos de la Retención Practicada Concepto: Ganancias Regimen: 094 Cmpte. que origina Retención: Recibo Nro. Monto Cmpte. que origina Retención: \\*\\*80 000,00 Monto de la Retención: \\*\\*2 000,00', '',
      'A.F.I.P. SI.CO.RE. - Sistema de Control de Retenciones Certificado Nro.: 0000 - 2026 - 00001 Fecha: 03/02/2026', '',
      'Datos de la Retención Practicada Concepto: Ganancias Regimen: 094 Cmpte. que origina Retención: Recibo Nro. Monto de la Retención: \\*\\*2 000,00', '',
      'A.F.I.P. SI.CO.RE. - Sistema de Control de Retenciones', '', 'Certificado Nro.: 0000 - 2026 - 00002', '', 'Certificado Nro.: 0000 - 2026 - 00002 Fecha: 03/02/2026', '',
      'Fecha: 03/02/2026', '', 'Datos de la Retención Practicada Concepto: IVA', '', 'Concepto: IVA Regimen: 212', '', 'Regimen: 212 Cmpte. que origina Retención: Recibo Nro.', '',
      'Monto Cmpte. que origina Retención: \\*\\*20 000,00 Monto de la Retención: \\*\\*16 000,00', '', 'Monto de la Retención: \\*\\*16 000,00', '',
      'A.F.I.P. Comprobante de Retención Certificado Nro.: 0000 - 2026 - 00003 Fecha: 03/02/2026', '',
      'Datos de la Retención Practicada Concepto: Cont. Patron. RI Empl. Regimen: 755 Cmpte. que origina Retención: Recibo Nro. Monto de la Retención: \\*\\*1 000,00',
    ].join('\n')

  it('lee siniestro, neto y las cuatro retenciones, sin contar dos veces lo impreso dos veces', () => {
    const r = leer({ remitente: SC, asunto: ASUNTO, textoPdf: pdf() })
    expect(r).toMatchObject({ estado: 'leido', lector: 'san-cristobal', op: '1020260203', fechaPago: '2026-02-03', neto: '80000.00' })
    expect(r.lineas).toEqual([{ factura: null, siniestro: '5012345678', bruto: null, neto: '80000.00' }])
    expect(impuestos(r)).toEqual([
      ['ganancias', '2000.00', '0000-2026-00001'],
      ['iva', '16000.00', '0000-2026-00002'],
      ['suss', '1000.00', '0000-2026-00003'],
      ['iibb', '1000.00', '0000000001-6-11111'],
    ])
    // El recibo no dice el bruto, pero las bases de Ganancias e IVA de los certificados sí lo dan, y
    // alcanzan para controlar. Atribuir la línea a una factura sigue siendo de una persona.
    expect(r.control).toEqual({ resultado: 'cierra', detalle: '' })
  })

  it('el otro formato, "Recibo de Pago" a proveedor: factura y bruto, y cierra', () => {
    const recibo = [
      'BANCO DE PRUEBA/00000001/5000000002', 'Recibo de Pago Nº O.P: 1020260203 I.Brutos: 000-000000-0', 'Lugar y Fecha: CASA CENTRAL, 3 de FEBRERO de 2026',
      'Detalle de Facturas', 'Detalle de Facturas Tipo/Conc. Nro.Cmpte Importe', 'Tipo/Conc. Nro.Cmpte Importe Total 80 000,00', 'Total 80 000,00',
      'Retenciones Varias: IVA: 16 000,00 DGI: 2 000,00 DGR: 0,00 MUN: 0,00 SSS: 0,00 OTR: 2 000,00', 'Importe Bruto 100 000,00',
      'Detalle de Facturas Tipo/Conc. Nro.Cmpte Importe Factura 00002A00001234 100 000,00',
      'Detalle de Facturas Tipo/Conc. Nro.Cmpte Importe Factura 00002A00001234 100 000,00',
      'A.F.I.P. SI.CO.RE. - Sistema de Control de Retenciones Certificado Nro.: 0000 - 2026 - 00001 Fecha: 03/02/2026',
      'Datos de la Retención Practicada Concepto: Ganancias Regimen: 094 Monto de la Retención: \\*\\*2 000,00',
      'A.F.I.P. SI.CO.RE. - Sistema de Control de Retenciones Certificado Nro.: 0000 - 2026 - 00002 Fecha: 03/02/2026',
      'Datos de la Retención Practicada Concepto: IVA Regimen: 212 Monto de la Retención: \\*\\*16 000,00',
      'A.F.I.P. Comprobante de Retención Certificado Nro.: 0000 - 2026 - 00003 Fecha: 03/02/2026',
      'Datos de la Retención Practicada Concepto: Cont. Patron. RI Empl. Regimen: 755 Monto de la Retención: \\*\\*2 000,00',
    ].join('\n\n')
    const r = leer({ remitente: SC, asunto: ASUNTO, textoPdf: recibo })
    expect(r).toMatchObject({ estado: 'leido', op: '1020260203', fechaPago: '2026-02-03', neto: '80000.00' })
    expect(r.lineas).toEqual([{ factura: { texto: 'Factura 00002A00001234', puntoVenta: 2, numero: 1234 }, siniestro: null, bruto: '100000.00', neto: '80000.00' }])
    expect(impuestos(r)).toEqual([['ganancias', '2000.00', '0000-2026-00001'], ['iva', '16000.00', '0000-2026-00002'], ['suss', '2000.00', '0000-2026-00003']])
    expect(r.control.resultado).toBe('cierra')
  })

  it('dos recibos en el mismo PDF: una línea por recibo, y el control con el total', () => {
    const otro = 'Certificado Stro. Cheque Cargo Bco. y Nro. Importe Neto 05-01-12345679 5012345679 BANCO DE PRUEBA (00000001) 10 000,00'
    const doble = pdf().replace('El que suscribe', `${otro}\n\nEl que suscribe`)
    const r = leer({ remitente: SC, asunto: ASUNTO, textoPdf: doble })
    expect(r.lineas.map((l) => [l.siniestro, l.neto])).toEqual([['5012345678', '80000.00'], ['5012345679', '10000.00']])
    expect(r.neto).toBeNull()
    // Las bases dicen 100.000 y lo transferido más lo retenido da 110.000: no cierra, y se ve.
    expect(r.estado).toBe('no_cierra')
  })

  it('cuando el recibo trae la factura, la línea la nombra', () => {
    const r = leer({ remitente: SC, asunto: ASUNTO, textoPdf: pdf('Factura 00002A00001234') })
    expect(r.lineas[0]?.factura).toEqual({ texto: 'Factura 00002A00001234', puntoVenta: 2, numero: 1234 })
  })
})

describe('Sancor (PDF "Orden de Pago General")', () => {
  const SANCOR = 'InfoProveedores@sancorseguros.com'
  const ASUNTO = 'Comprobante de pago'
  const orden = (total: string) =>
    [
      'Número: 4100000001', '',
      'EN CONCEPTO DE PAGO POR: Importe Importe en Pesos Factura A N°: 0002-00001234 de 01.02.2026 Us: XXXX N°Stro:2000000001 60.000,00 Factura A N°: 0002-00001235 de 02.02.2026 Us: XXXX N°Stro:2000000002 40.000,00 Ret. IIBB Buenos Aires (Pcia.) 3.000,00- Ganancias 2 2.000,00- IVA 1 14.000,00- Seguridad Social Regimen General 1.000,00-', '',
      `IMPORTE TOTAL: ${total} Son pesos OCHENTA MIL`, '', 'COMPROBANTE DE PAGO', '', 'Lugar: Ciudad Fecha: 03.02.2026',
    ].join('\n')
  const constancia =
    'CONSTANCIA Sancor INFORMATIVA DE RETENCION DE IVA Fecha: 03/02/2026 N° documento 0002A00001234 2500000000 01.02.2026 Factura TOTAL 12.000,00 9.600,00 ARS'

  it('lee las dos facturas con su siniestro y su bruto, las retenciones y el total, y cierra', () => {
    const r = leer({ remitente: SANCOR, asunto: ASUNTO, textoPdf: `${orden('80.000,00')}\n\n${constancia}` })
    expect(r).toMatchObject({ estado: 'leido', lector: 'sancor', op: '4100000001', fechaPago: '2026-02-03', neto: '80000.00' })
    expect(r.lineas).toEqual([
      { factura: { texto: 'Factura A 0002-00001234', puntoVenta: 2, numero: 1234 }, siniestro: '2000000001', bruto: '60000.00', neto: null },
      { factura: { texto: 'Factura A 0002-00001235', puntoVenta: 2, numero: 1235 }, siniestro: '2000000002', bruto: '40000.00', neto: null },
    ])
    // Las de la constancia aparte no se suman: ya están en la orden.
    expect(impuestos(r)).toEqual([['iibb', '3000.00', null], ['ganancias', '2000.00', null], ['iva', '14000.00', null], ['suss', '1000.00', null]])
    expect(r.control.resultado).toBe('cierra')
  })

  it('si no cierra, lo dice', () => {
    expect(leer({ remitente: SANCOR, asunto: ASUNTO, textoPdf: orden('81.000,00') }).estado).toBe('no_cierra')
  })

  it('el punto de venta con 5 dígitos, mezclado con 4 en la misma orden, no se saltea', () => {
    const mixta = orden('80.000,00').replace('Factura A N°: 0002-00001235', 'Factura A N°: 00002-00001235')
    const r = leer({ remitente: SANCOR, asunto: ASUNTO, textoPdf: mixta })
    expect(r.lineas.map((l) => [l.factura?.puntoVenta, l.factura?.numero])).toEqual([[2, 1234], [2, 1235]])
    expect(r.control.resultado).toBe('cierra')
  })

  it('una nota de crédito dentro de la orden ("Nota de crédito", en minúscula): no adivina, lo dice', () => {
    const conNc = orden('80.000,00').replace(' Ret. IIBB', ' Nota de crédito A N°: 00002-00000077 de 01.03.2026 Us: XXXX N°Stro:2000000001 Ret. IIBB')
    expect(leer({ remitente: SANCOR, asunto: ASUNTO, textoPdf: conNc }).estado).toBe('no_entendido')
  })

  it('un descuento que no es una retención conocida no se cuenta como retención', () => {
    const raro = orden('80.000,00').replace(' Ret. IIBB', ' Algo raro 1.000,00- Ret. IIBB')
    expect(leer({ remitente: SANCOR, asunto: ASUNTO, textoPdf: raro }).estado).toBe('no_entendido')
  })

  it('un mail con sólo constancias, sin la orden: todavía no se lee, y lo dice', () => {
    expect(leer({ remitente: SANCOR, asunto: ASUNTO, textoPdf: constancia }).estado).toBe('no_entendido')
  })
})

describe('Galicia / SURA (cuerpo del mail)', () => {
  const GALICIA = 'ar-sap@galiciaseguros.com.ar'
  const cuerpo = (detalle: string) =>
    ['Se acredita dentro de las 48Hs en su cuenta: $ 125.000,00', '', detalle, '', 'Beneficiario: TALLER DE PRUEBA S.R.L .', '', 'Generación automática del 08 Junio de 2026'].join('\n')

  it('lee el importe, la OP del asunto y las facturas', () => {
    const r = leer({
      remitente: GALICIA,
      asunto: 'Seguros Galicia – Información de Pago OP 170000001',
      cuerpo: cuerpo('Correspondientes a las facturas detalladas a continuación:\n\n00002A00001234 del 05/06/2026\n\n00002A00001235 del 06/06/2026'),
    })
    expect(r).toMatchObject({ estado: 'leido', lector: 'galicia', op: '170000001', fechaPago: '2026-06-08', neto: '125000.00' })
    expect(r.lineas.map((l) => [l.factura?.numero, l.neto])).toEqual([[1234, null], [1235, null]])
  })

  it('SURA usa el mismo formato', () => {
    const r = leer({ remitente: GALICIA, asunto: 'SURA – Información de Pago OP 1700000002 AR10 2025', cuerpo: cuerpo('Correspondientes a las facturas detalladas a continuación:\n00002A00001234 del 05/06/2025') })
    expect(r.lineas).toEqual([{ factura: { texto: '00002A00001234', puntoVenta: 2, numero: 1234 }, siniestro: null, bruto: null, neto: '125000.00' }])
  })

  it('si sólo nombra la orden de pago, se anota el pago sin líneas: las facturas están en el PDF', () => {
    const r = leer({ remitente: GALICIA, asunto: 'SURA – Información de Pago OP 1700000003 AR10 2025', cuerpo: cuerpo('Correspondientes a la siguiente Orden de Pago: 1700000003') })
    expect(r).toMatchObject({ estado: 'leido', op: '1700000003', neto: '125000.00', lineas: [] })
  })

  it('el número de orden sale del cuerpo: el asunto de "Seguros Galicia" lo corta', () => {
    const r = leer({ remitente: GALICIA, asunto: 'Seguros Galicia – Información de Pago OP 170000004', cuerpo: cuerpo('Correspondientes a la siguiente Orden de Pago: 1700000045') })
    expect(r.op).toBe('1700000045')
  })
})

describe('Triunfo (PDF de la orden de pago y del certificado)', () => {
  const TRIUNFO = 'triunfonet_erp@triunfoseguros.com'
  const ASUNTO = 'Notificación de Pago'
  // Como sale el texto real: el certificado primero, después la orden, con renglones partidos y la
  // factura del cuadro de abajo cortada (sus dos últimas cifras pegadas a la denuncia).
  const pdf = (o: { transferido?: string; facturas?: string[]; cuadro?: string } = {}) => [
    'TRIUNFO COOPERATIVA DE SEGUROS Calle Falsa 123 ', 'M5500AAX Mendoza ', 'Página: 1 ', 'Fecha: 30.10.2026 ',
    'TALLER DE PRUEBA S.R.L CALLE 123 ', 'Nº de certificado: ', '0001-00000123 ', 'GCIAS: Responsable Inscripto ',
    'A-0002-00003285 7100000001 2026 20.10.2026  ',
    '999 Gcias.: locaciones de obras, s 100.000,00 2.420,00   100.000,00 2.420,00 ARS',
    'Este certificado es para el pago interno número 7100000001, pagado el 30.10.2026, y se incluirá en la declaración mensual 10 de 2026. ',
    'Firma', '', '----- siguiente PDF -----', '',
    'TALLER DE PRUEBA S.R.L ', 'TRIUNFO COOPERATIVA DE SEGUROS LTD Calle Falsa 123 ', 'Orden de Pago ', 'Número ', 'Fecha Documento ',
    '0001-00012345 ', '30.10.2026 ', 'N doc.int. ', 'Fecha contabilización ', '7100000001 ', '30.10.2026 ', '',
    ...(o.facturas ?? ['7100000001 ', '0002A00003285Factura siniestros ', '20.10.2026 121.000,00 1,0000 ARS 121.000,00  Total Comprobantes: 121.000,00  ']),
    'Descripción ', '\tBanco ', '\tImporte', '',
    `RET. IMP. A LAS GCIAS. 7100000002 30.10.2026 ARS2.420,00  TRANSF/DEBITO BANCO `,
    `PRUEBA CBU:****1234530.10.2026 ARS${o.transferido ?? '118.580,00'}  Total Conceptos: 121.000,00  `,
    ' Doc/Ref ', '\tDenuncia ', '\tSiniestro ', '',
    o.cuadro ?? '7100000001/0002A000032 ', '85123456789 900000001 PEREZ JUAN ', '.................................   ', 'Firma',
  ].join('\r\n')

  it('lee la orden, la factura con su siniestro y la retención con su certificado, y cierra', () => {
    const r = leer({ remitente: TRIUNFO, asunto: ASUNTO, textoPdf: pdf() })
    expect(r).toMatchObject({ estado: 'leido', lector: 'triunfo', op: '0001-00012345', fechaPago: '2026-10-30', neto: '118580.00' })
    expect(r.lineas).toEqual([{ factura: { texto: 'A 0002-00003285', puntoVenta: 2, numero: 3285 }, siniestro: '900000001', bruto: '121000.00', neto: '118580.00' }])
    expect(impuestos(r)).toEqual([['ganancias', '2420.00', '0001-00000123']])
    expect(r.control.resultado).toBe('cierra')
  })

  it('si lo transferido no es el bruto menos lo retenido, no cierra', () => {
    expect(leer({ remitente: TRIUNFO, asunto: ASUNTO, textoPdf: pdf({ transferido: '118.000,00' }) }).estado).toBe('no_cierra')
  })

  it('una orden sin "Factura siniestros" la mira una persona', () => {
    const r = leer({ remitente: TRIUNFO, asunto: ASUNTO, textoPdf: pdf({ facturas: ['7100000001 ', '0002A00000012Nota de crédito ', '20.10.2026 1.000,00 1,0000 ARS 1.000,00  '] }) })
    expect(r).toMatchObject({ estado: 'no_entendido', lector: 'triunfo' })
    expect(r.motivo).toMatch(/Factura siniestros/)
  })
})

describe('La Caja (aviso de cobranzas.com)', () => {
  it('el mail de acceso al portal no es un pago', () => {
    expect(leer({ remitente: 'no-reply@cobranzas.com', asunto: 'Acceso a Caja de Ahorro y Seguro S.A.', cuerpo: 'Para ingresar…' }).estado).toBe('sin_lector')
  })

  it('anota que hubo un pago, con su liquidación y su fecha; el detalle está en el portal', () => {
    const r = leer({
      remitente: 'no-reply@cobranzas.com',
      asunto: 'Novedad de Caja de Ahorro y Seguro S.A.',
      cuerpo: '| | ## Pago |\n| | Usted tiene una novedad en un pago de Caja de Ahorro y Seguro S.A.. |\n| Número de Liquidación | 100000000000001 |\n| Fecha de Disponibilidad | 24/08/2026 |',
    })
    expect(r).toMatchObject({ estado: 'leido', lector: 'la-caja', op: '100000000000001', fechaPago: '2026-08-24', neto: null, lineas: [] })
  })
})

describe('acuses: dicen algo de una factura, pero no son un pago (R3)', () => {
  it('Mercantil: factura aprobada, con monto, siniestro y fecha estimada de pago', () => {
    const r = leer({
      remitente: 'no-responder@mail.lamercantil.flowable-managed.com',
      asunto: 'Tu Factura A0002-00001234 ha sido aprobada',
      cuerpo: 'Te informamos que tu factura A0002-00001234, de monto $ 100.000,00 , correspondiente al siniestro Nro. 500000000001, fue aprobada y la fecha estimada de pago es 2026-10-14.',
    })
    expect(r).toMatchObject({ estado: 'acuse', tipo: 'aprobacion', factura: { puntoVenta: 2, numero: 1234 }, siniestro: '500000000001', monto: '100000.00', fechaPrometida: '2026-10-14' })
  })

  it('Allianz: la fecha con barras, y el asunto "Factura: N"', () => {
    const r = leer({ remitente: 'proveedoresmdp@allianz.com.ar', asunto: 'RE: Siniestro: C000-111 Factura: 1234', cuerpo: 'La fecha de pago es el 20/11/2025.' })
    expect(r).toMatchObject({ estado: 'acuse', tipo: 'fecha_prometida', factura: { numero: 1234 }, fechaPrometida: '2025-11-20' })
  })

  it('Allianz: un reenvío interno no es una respuesta; una respuesta sin fecha la mira una persona', () => {
    expect(leer({ remitente: 'proveedoresmdp@allianz.com.ar', asunto: 'RV: FACTURA N°1234 SINIESTRO N°1', cuerpo: 'Te paso un caso.' }).estado).toBe('sin_lector')
    expect(leer({ remitente: 'proveedoresmdp@allianz.com.ar', asunto: 'RE: factura n°1234 siniestro n°1', cuerpo: 'Adjuntaste la orden de trabajo incorrecta.' }).estado).toBe('no_entendido')
  })

  it('Allianz: la fecha de pago, en respuesta al mail de la factura; y la respuesta automática', () => {
    const r = leer({ remitente: 'proveedoresmdp@allianz.com.ar', asunto: 'RE: factura n°1234 siniestro n°c0001', cuerpo: 'Les informamos que la fecha de pago es el 20-08-2026.' })
    expect(r).toMatchObject({ estado: 'acuse', tipo: 'fecha_prometida', factura: { numero: 1234 }, fechaPrometida: '2026-08-20' })
    expect(leer({ remitente: 'proveedoresmdp@allianz.com.ar', asunto: 'Respuesta Automatica' })).toMatchObject({ estado: 'acuse', tipo: 'autorespuesta', factura: null })
  })

  it('Zurich por Grant: "recibimos tu factura" es un acuse; otro mail de esa casilla, no', () => {
    expect(leer({ remitente: 'facturacion.zurich@grant.com.ar', asunto: 'Re: factura n°1234 siniestro n°9-1', cuerpo: 'Recibimos tu factura Hola! Te confirmamos que recibimos tu factura para su proceso de pago.' }))
      .toMatchObject({ estado: 'acuse', tipo: 'acuse', factura: { numero: 1234 } })
    expect(leer({ remitente: 'facturacion.zurich@grant.com.ar', asunto: 'Re: factura n°1234 siniestro n°9-1', cuerpo: 'Siniestro habilitado en la plataforma.' }).estado).toBe('sin_lector')
  })
})

/* ------------------------------------------------------------------------------------------- */

describe('el reparto entre lectores', () => {
  it('un remitente sin lector queda guardado como sin_lector, con el motivo', () => {
    expect(leer({ remitente: 'Pagos <pagos@otra-compania.example>', asunto: 'AVISO DE PAGO' })).toEqual({
      estado: 'sin_lector', lector: null, version: null, motivo: 'Todavía no hay lector para pagos@otra-compania.example con ese asunto.',
    })
  })

  it('un dominio que sólo termina parecido no se confunde', () => {
    expect(leer({ remitente: 'x@nofedpat.com.ar', asunto: 'Aviso De Depósito De Transferencias' }).estado).toBe('sin_lector')
  })
})

describe('asunto de las facturas enviadas', () => {
  const asunto = (a: string) => JSON.parse(JSON.stringify(L.leerAsuntoEnvio(a))) as unknown

  it('el asunto estándar, y siniestros escritos de cualquier forma', () => {
    expect(asunto('factura n°1234 siniestro n°9999999999')).toEqual({ tipo: 'envio', factura: 1234, siniestro: '9999999999', ordenCompra: null })
    expect(asunto('factura n°1234 siniestro n°12345/678')).toMatchObject({ siniestro: '12345/678' })
    expect(asunto('factura n°1234 siniestro n°c1234-5678')).toMatchObject({ siniestro: 'c1234-5678' })
    expect(asunto('factura n°1234 siniestro n° 99887766')).toMatchObject({ siniestro: '99887766' })
  })

  it('los asuntos escritos a mano que se vieron en 2025 y 2026', () => {
    expect(asunto('Factura : 1235 Siniestro:9999-1234567')).toMatchObject({ tipo: 'envio', factura: 1235, siniestro: '9999-1234567' })
    expect(asunto('Factura:1236 Siniestro: 9999-7654321')).toMatchObject({ factura: 1236, siniestro: '9999-7654321' })
    expect(asunto('FACTURA N°1237 SINIESTRO N° 9000000001')).toMatchObject({ factura: 1237, siniestro: '9000000001' })
    expect(asunto('factura °1238 siniestro n°9000000002')).toMatchObject({ factura: 1238, siniestro: '9000000002' })
    expect(asunto('Siniestro 99/02/000001/00 Factura 1239')).toMatchObject({ factura: 1239, siniestro: '99/02/000001/00' })
    expect(asunto('factura de crédito electrónica n°045 siniestro n°90000003-1')).toMatchObject({ factura: 45, siniestro: '90000003-1' })
    expect(asunto('factura n°1240 siniestro  n°c0000000001')).toMatchObject({ siniestro: 'c0000000001' })
    expect(L.leerAsuntoEnvio('Factura: Siniestro')).toBeNull()
  })

  it('con orden de compra en vez de siniestro', () => {
    expect(asunto('factura n°123 orden de compra n°45678')).toEqual({ tipo: 'envio', factura: 123, siniestro: null, ordenCompra: '45678' })
  })

  it('una respuesta o un reenvío no es un envío nuevo', () => {
    for (const a of ['Re: factura n°1234 siniestro n°1', 'Fwd: factura n°1234 siniestro n°1', 'RE:[123] factura n°1234 siniestro n°1', '[123] Re: factura n°1234 siniestro n°1']) {
      expect(asunto(a), a).toMatchObject({ tipo: 'respuesta' })
    }
  })

  it('un asunto sin número de factura no es un envío', () => {
    expect(L.leerAsuntoEnvio('Estado de cuenta 2025')).toBeNull()
  })
})

describe('el robot', () => {
  const codigo = [...fuentes.map((n) => join('lectores', n)), 'calendario.js', 'mandar.js', 'resumen.js', 'barrido.js', 'robot.gs'].map((n) => ({ nombre: n, texto: readFileSync(join(CARPETA, n), 'utf8') }))

  it('no guarda enlaces que inician sesión en un portal sin clave (R2)', () => {
    const { sinEnlacesDeSesion } = runInNewContext(readFileSync(join(DIR_LECTORES, 'claves.js'), 'utf8') + '\n;({ sinEnlacesDeSesion })', {}) as {
      sinEnlacesDeSesion: (t: string) => string
    }
    const limpio = sinEnlacesDeSesion('Ingresar[](https://www.portal.example/api/v1/session/fromToken/?utm_source=x&token=eyJhbGciOi.abc.def) | y https://www.ejemplo.com/ayuda queda')
    expect(limpio).not.toContain('eyJhbGciOi')
    expect(limpio).toContain('[enlace de acceso quitado por el robot]')
    expect(limpio).toContain('https://www.ejemplo.com/ayuda')
  })

  it('no guarda claves que una compañía mandó por mail (R2)', () => {
    const { sinClaves } = runInNewContext(readFileSync(join(DIR_LECTORES, 'claves.js'), 'utf8') + '\n;({ sinClaves })', {}) as { sinClaves: (t: string) => string }
    const limpio = sinClaves('Usuario taller@ejemplo.com Contraseña Qw7[>9=k2 y Clave: abc123 y password=zz9')
    expect(limpio).not.toMatch(/Qw7|abc123|zz9/)
    expect(limpio).toContain('Usuario taller@ejemplo.com')
  })

  it('guarda el id de Drive de cada PDF, en el mismo orden que los nombres (M13)', () => {
    // Un aviso inventado con dos PDF del mismo nombre: sin el id, no se podrían distinguir.
    const creados: string[] = []
    const filas: Record<string, unknown[][]> = {}
    const hoja = (nombre: string) => ({
      getLastRow: () => 1,
      getRange: () => ({ setValues: (f: unknown[][]) => { filas[nombre] = [...(filas[nombre] ?? []), ...f] } }),
    })
    const parteTexto = { mimeType: 'text/plain', filename: '', headers: [], body: { data: 'Aviso de pago inventado' } }
    const pdf = { mimeType: 'application/octet-stream', filename: 'aviso.pdf', headers: [], body: { data: 'pdf' } }
    const contexto = {
      Gmail: { Users: { Messages: { get: () => ({
        internalDate: '0',
        payload: { headers: [{ name: 'From', value: 'pagos@compania.example' }, { name: 'Subject', value: 'Aviso de pago' }], parts: [parteTexto, pdf, pdf] },
      }) } } },
      Utilities: {
        newBlob: () => ({ getDataAsString: () => 'Aviso de pago inventado' }),
        base64DecodeWebSafe: (d: string) => d,
        formatDate: () => '2026-01-02 10:00',
      },
      Drive: { Files: {
        create: (meta: { name: string; mimeType?: string }) => {
          if (meta.mimeType === 'application/vnd.google-apps.document') return { id: 'ocr-temporal' }
          creados.push(meta.name)
          return { id: `drive-${creados.length}` }
        },
        remove: () => undefined,
      } },
      UrlFetchApp: { fetch: () => ({ getResponseCode: () => 200, getContentText: () => 'texto del PDF' }) },
      ScriptApp: { getOAuthToken: () => 'x' },
      PropertiesService: { getScriptProperties: () => ({ getProperty: () => 'carpeta', setProperty: () => undefined }) },
    }
    const { guardarAviso } = runInNewContext(readFileSync(join(CARPETA, 'robot.gs'), 'utf8') + '\n;({ guardarAviso })', contexto) as {
      guardarAviso: (id: string, hojas: Record<string, ReturnType<typeof hoja>>) => void
    }
    guardarAviso('msg-1', { avisos: hoja('avisos'), lineas: hoja('lineas'), retenciones: hoja('retenciones'), acuses: hoja('acuses') })

    const fila = filas.avisos?.[0] ?? []
    expect(creados).toEqual(['2026-01-02 aviso.pdf', '2026-01-02 aviso.pdf'])
    expect(fila).toHaveLength(13)
    expect(fila[5]).toBe('aviso.pdf\naviso.pdf')
    expect(fila[12]).toBe('drive-1\ndrive-2')
  })

  it('la pestaña remitentes: la primera vez se llena, una casilla nueva se suma sola, y una borrada no vuelve', () => {
    const filas: unknown[][] = [['remitente', 'compañía'], ['no_responder@fedpat.com.ar', 'Federación Patronal']]
    const props = new Map<string, string>()
    const hoja = {
      getDataRange: () => ({ getValues: () => filas }),
      getLastRow: () => filas.length,
      getRange: () => ({ setValues: (nuevas: unknown[][]) => { filas.push(...nuevas) } }),
    }
    const { sumarRemitentesNuevos, REMITENTES_INICIALES } = runInNewContext(
      readFileSync(join(CARPETA, 'robot.gs'), 'utf8') + '\n;({ sumarRemitentesNuevos, REMITENTES_INICIALES })',
      { PropertiesService: { getScriptProperties: () => ({ getProperty: (k: string) => props.get(k) ?? null, setProperty: (k: string, v: string) => props.set(k, v) }) } },
    ) as { sumarRemitentesNuevos: (h: typeof hoja) => void; REMITENTES_INICIALES: [string, string][] }

    sumarRemitentesNuevos(hoja)
    const casillas = () => filas.slice(1).map((f) => String(f[0]))
    expect(casillas()).toHaveLength(REMITENTES_INICIALES.length)
    expect(casillas().filter((c) => c === 'no_responder@fedpat.com.ar')).toHaveLength(1)
    expect(casillas()).toContain('triunfonet_erp@triunfoseguros.com')

    filas.splice(1, 1)
    sumarRemitentesNuevos(hoja)
    expect(casillas()).not.toContain('no_responder@fedpat.com.ar')
    expect(casillas()).toHaveLength(REMITENTES_INICIALES.length - 1)
  })

  it('robot.gs, el archivo que se pega, está al día con sus fuentes (node robot/armar.mjs)', () => {
    expect(readFileSync(join(CARPETA, 'robot.gs'), 'utf8')).toBe(armar())
  })

  it('pide sólo los permisos de la lista: de Gmail, leer y crear borradores (R1)', () => {
    // Calendar, desde la spec 015: el calendario del taller. Escribir en el propio calendario no es
    // mandarle nada a nadie; invitar sí, y eso lo prueba calendario.test.ts.
    // gmail.compose, desde la spec 016: crear el borrador de la factura. Google no tiene un permiso que
    // deje crear borradores sin dejar mandar: que el robot no manda lo garantiza el test de abajo.
    // gmail.insert, desde la enmienda del 2026-12-03 de la spec 015: dejar el resumen de los lunes en la
    // bandeja del taller. Agrega un mail al buzón propio; no deja mandar.
    const manifiesto = JSON.parse(readFileSync(join(CARPETA, 'appsscript.json'), 'utf8')) as { oauthScopes: string[] }
    expect([...manifiesto.oauthScopes].sort()).toEqual([
      'https://www.googleapis.com/auth/calendar',
      'https://www.googleapis.com/auth/drive.file',
      'https://www.googleapis.com/auth/gmail.compose',
      'https://www.googleapis.com/auth/gmail.insert',
      'https://www.googleapis.com/auth/gmail.readonly',
      'https://www.googleapis.com/auth/script.external_request',
      'https://www.googleapis.com/auth/spreadsheets.currentonly',
    ])
  })

  it('ningún archivo llama a algo que mande, borre o modifique un mail (R1, RF-501)', () => {
    // GmailApp y MailApp quedan afuera enteros: piden el permiso total de Gmail. De los borradores, sólo
    // crearlos y mirar si siguen (spec 016): mandarlos, cambiarlos o borrarlos, no.
    const prohibido = /\b(GmailApp|MailApp)\b|sendEmail|createDraft|\.(send|trash|untrash|modify|batchModify|batchDelete|import|insert)\s*\(|Gmail\.Users\.(Labels|Settings)|Drafts\.(?!create\b|get\b)|Messages\.(remove|delete)/
    // La única excepción (RF-1510): resumen.js deja el resumen de los lunes en la bandeja del taller con
    // una sola llamada a Messages.insert, sin destinatario. En ningún otro archivo, y una sola vez.
    const elResumen = /Gmail\.Users\.Messages\.insert\(/g
    for (const { nombre, texto } of codigo) {
      const sinComentarios = texto.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
      const permitidos = nombre === 'resumen.js' || nombre === 'robot.gs' ? 1 : 0
      expect((sinComentarios.match(elResumen) ?? []).length, nombre).toBe(permitidos)
      expect(sinComentarios.replace(elResumen, ''), nombre).not.toMatch(prohibido)
    }
  })

  /* Desde que el robot sube las órdenes a la base, el código nombra "password" y "apikey": son los
   * campos que pide Supabase para entrar. Lo que no puede aparecer es un VALOR: las claves salen de
   * las propiedades del script, nunca de una cadena escrita acá. */
  it('no hay credenciales en el código (R2)', () => {
    for (const { nombre, texto } of codigo) {
      expect(texto, nombre).not.toMatch(/service_role|anon_key|eyJ[\w-]{10,}|sb_(secret|publishable)_/i)
      expect(texto, nombre).not.toMatch(/(password|apikey|contrase(?:ñ|ni)a|clave)['"]?\s*[:=]\s*['"`]/i)
      expect(texto, nombre).not.toMatch(/setProperty\(\s*['"`]\w+['"`]\s*,\s*['"`]/)
      expect(texto, nombre).not.toMatch(/Bearer [\w.-]{8,}/)
    }
  })
})
