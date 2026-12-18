import { describe, expect, it } from 'vitest'
import { armarExcel, crc32, diaDeExcel, escapar, letraDeColumna, nombreDeHoja, zip } from './excel'

/** Lee un zip sin comprimir de vuelta: nombre → texto. Sirve para mirar qué quedó adentro. */
function leerZip(bytes: Uint8Array): Map<string, string> {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const fin = bytes.length - 22
  expect(v.getUint32(fin, true)).toBe(0x06054b50)
  const n = v.getUint16(fin + 10, true)
  let p = v.getUint32(fin + 16, true)
  const salida = new Map<string, string>()
  const dec = new TextDecoder()
  for (let i = 0; i < n; i++) {
    expect(v.getUint32(p, true)).toBe(0x02014b50)
    const tam = v.getUint32(p + 20, true)
    const largoNombre = v.getUint16(p + 28, true)
    const local = v.getUint32(p + 42, true)
    const nombre = dec.decode(bytes.subarray(p + 46, p + 46 + largoNombre))
    const inicio = local + 30 + v.getUint16(local + 26, true)
    const datos = bytes.subarray(inicio, inicio + tam)
    expect(crc32(datos)).toBe(v.getUint32(p + 16, true))
    salida.set(nombre, dec.decode(datos))
    p += 46 + largoNombre
  }
  return salida
}

describe('el zip', () => {
  it('calcula el CRC-32 como lo pide el formato', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926)
    expect(crc32(new Uint8Array())).toBe(0)
  })

  it('guarda cada archivo tal cual, con nombres en UTF-8, y se lee de vuelta', () => {
    const enc = new TextEncoder()
    const z = leerZip(zip([{ nombre: 'a.txt', datos: enc.encode('hola') }, { nombre: 'compañía.xml', datos: enc.encode('<ñ/>') }]))
    expect([...z.entries()]).toEqual([['a.txt', 'hola'], ['compañía.xml', '<ñ/>']])
  })

  it('el mismo contenido da siempre los mismos bytes', () => {
    const datos = [{ nombre: 'x', datos: new Uint8Array([1, 2, 3]) }]
    expect(zip(datos)).toEqual(zip(datos))
  })
})

describe('las celdas', () => {
  it('nombra las columnas como Excel', () => {
    expect([0, 1, 25, 26, 27, 51, 52, 701, 702].map(letraDeColumna)).toEqual(['A', 'B', 'Z', 'AA', 'AB', 'AZ', 'BA', 'ZZ', 'AAA'])
  })

  it('convierte una fecha de calendario en el día de Excel, sin huso horario', () => {
    expect(diaDeExcel('1900-03-01')).toBe(61)
    expect(diaDeExcel('2026-12-18')).toBe(46374)
    expect(diaDeExcel('2026-02-30')).toBeNull()
    expect(diaDeExcel('18/12/2026')).toBeNull()
  })

  it('escapa lo que el XML no acepta y saca los caracteres de control', () => {
    expect(escapar(`A&B <"c"> 'd'\u0001\tok`)).toBe('A&amp;B &lt;&quot;c&quot;&gt; &apos;d&apos;\tok')
  })

  it('arregla el nombre de una hoja para que Excel lo acepte', () => {
    expect(nombreDeHoja('Compañías / que deben: [todas]')).toBe('Compañías   que deben   todas')
    expect(nombreDeHoja('x'.repeat(40))).toHaveLength(31)
    expect(nombreDeHoja('  ')).toBe('Hoja')
  })
})

describe('el libro', () => {
  const libro = leerZip(armarExcel([
    {
      nombre: 'Primera',
      columnas: [{ titulo: 'Quién', ancho: 20 }, { titulo: 'Debe', ancho: 12 }, { titulo: 'Desde', ancho: 11 }, { titulo: 'Días', ancho: 6 }],
      filas: [
        [{ texto: 'Pérez & hijos' }, { importe: '15000.50' }, { fecha: '2026-12-18' }, { entero: 7 }],
        [{ texto: 'Raro' }, { importe: 'no es plata' }, null, { entero: 0 }],
      ],
    },
    { nombre: 'Segunda', columnas: [{ titulo: 'Aviso', ancho: 60 }], filas: [] },
  ]))

  it('trae los archivos que pide Excel, una hoja por cada una', () => {
    expect([...libro.keys()]).toEqual([
      '[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml',
      'xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml',
    ])
    expect(libro.get('xl/workbook.xml')).toContain('<sheet name="Primera" sheetId="1" r:id="rId1"/><sheet name="Segunda" sheetId="2" r:id="rId2"/>')
    expect(libro.get('[Content_Types].xml')).toContain('/xl/worksheets/sheet2.xml')
    expect(libro.get('xl/_rels/workbook.xml.rels')).toContain('Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles"')
  })

  it('el importe va como número sin pasar por float, la fecha como fecha, y lo raro como texto', () => {
    const hoja = libro.get('xl/worksheets/sheet1.xml') ?? ''
    expect(hoja).toContain('<c r="A2" t="inlineStr"><is><t xml:space="preserve">Pérez &amp; hijos</t></is></c>')
    expect(hoja).toContain('<c r="B2" s="3"><v>15000.50</v></c>')
    expect(hoja).toContain('<c r="C2" s="2"><v>46374</v></c>')
    expect(hoja).toContain('<c r="D2"><v>7</v></c>')
    expect(hoja).toContain('<c r="B3" t="inlineStr"><is><t xml:space="preserve">no es plata</t></is></c>')
    expect(hoja).not.toContain('r="C3"')
  })

  it('la primera fila son los títulos, en negrita, fija y con filtro', () => {
    const hoja = libro.get('xl/worksheets/sheet1.xml') ?? ''
    expect(hoja).toContain('<c r="A1" t="inlineStr" s="1"><is><t xml:space="preserve">Quién</t></is></c>')
    expect(hoja).toContain('state="frozen"')
    expect(hoja).toContain('<autoFilter ref="A1:D3"/>')
    expect(hoja).toContain('<col min="1" max="1" width="20" customWidth="1"/>')
  })

  it('un libro sin hojas no existe', () => {
    expect(() => armarExcel([])).toThrow()
  })
})
