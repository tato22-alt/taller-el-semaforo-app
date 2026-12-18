/* Un archivo de Excel (.xlsx) con varias hojas, armado a mano (spec 018 de semaforo-base).
 *
 * Un .xlsx es un zip con unos pocos archivos XML. Escribirlo acá son estas líneas y sus tests; una
 * librería de Excel pesa entre 400 KB y 1 MB y hay que mantenerla al día. El zip va sin comprimir
 * ("stored"): es válido, Excel, Google Sheets y el celular lo abren, y no hace falta un compresor.
 *
 * Los importes llegan como texto ("15000.00", como los manda la base) y van al archivo como números de
 * Excel sin pasar por float: el texto se copia tal cual, después de comprobar que es un número. Las
 * fechas de calendario ("2026-12-18") van como fecha de Excel, que se puede ordenar y filtrar. */

/** Una celda. null deja la celda vacía. */
export type Celda =
  | { readonly texto: string }
  | { readonly importe: string }
  | { readonly fecha: string }
  | { readonly entero: number }
  | null

export type Hoja = {
  /** Hasta 31 letras, sin []:*?/\ (lo pide Excel). */
  readonly nombre: string
  /** Los títulos de la primera fila, con el ancho de cada columna en caracteres. */
  readonly columnas: readonly { readonly titulo: string; readonly ancho: number }[]
  readonly filas: readonly (readonly Celda[])[]
}

/** El tipo con que el navegador baja el archivo. */
export const TIPO_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

/** El libro entero, listo para bajar. */
export function armarExcel(hojas: readonly Hoja[]): Uint8Array<ArrayBuffer> {
  if (hojas.length === 0) throw new Error('Un libro de Excel necesita al menos una hoja.')
  const nombres = hojas.map((h) => nombreDeHoja(h.nombre))
  const archivos: [string, string][] = [
    ['[Content_Types].xml', tiposDeContenido(hojas.length)],
    ['_rels/.rels', RELS],
    ['xl/workbook.xml', libro(nombres)],
    ['xl/_rels/workbook.xml.rels', relsDelLibro(hojas.length)],
    ['xl/styles.xml', ESTILOS],
    ...hojas.map((h, i): [string, string] => [`xl/worksheets/sheet${i + 1}.xml`, hoja(h)]),
  ]
  const codificador = new TextEncoder()
  return zip(archivos.map(([nombre, contenido]) => ({ nombre, datos: codificador.encode(contenido) })))
}

/* ── Las celdas ──────────────────────────────────────────────────────────────────────────────── */

/** Los estilos, por su lugar en cellXfs (abajo, en ESTILOS). */
const ESTILO = { titulo: 1, fecha: 2, importe: 3 } as const

/** "A", "B", … "Z", "AA", … */
export function letraDeColumna(indice: number): string {
  let n = indice + 1
  let letras = ''
  while (n > 0) {
    const resto = (n - 1) % 26
    letras = String.fromCharCode(65 + resto) + letras
    n = Math.floor((n - 1) / 26)
  }
  return letras
}

/** "2026-12-18" → el número de día de Excel (días desde el 30/12/1899). null si no es una fecha. Con
 *  Date.UTC no entra el huso horario: es aritmética de días, no un instante. */
export function diaDeExcel(fecha: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fecha)
  if (m === null) return null
  const [anio, mes, dia] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const ms = Date.UTC(anio, mes - 1, dia)
  const d = new Date(ms)
  if (d.getUTCFullYear() !== anio || d.getUTCMonth() !== mes - 1 || d.getUTCDate() !== dia) return null
  return ms / 86_400_000 + 25_569
}

const NUMERO = /^-?\d+(\.\d+)?$/

function celda(c: Celda, ref: string): string {
  if (c === null) return ''
  if ('texto' in c) return texto(c.texto, ref, 0)
  if ('entero' in c) return Number.isSafeInteger(c.entero) ? `<c r="${ref}"><v>${c.entero}</v></c>` : ''
  if ('importe' in c) {
    const importe = c.importe.trim()
    // Lo que no es un número no se inventa: va como texto, para que se vea qué llegó.
    return NUMERO.test(importe) ? `<c r="${ref}" s="${ESTILO.importe}"><v>${importe}</v></c>` : texto(c.importe, ref, 0)
  }
  const dia = diaDeExcel(c.fecha)
  return dia === null ? texto(c.fecha, ref, 0) : `<c r="${ref}" s="${ESTILO.fecha}"><v>${dia}</v></c>`
}

function texto(t: string, ref: string, estilo: number): string {
  if (t === '') return ''
  const s = estilo === 0 ? '' : ` s="${estilo}"`
  return `<c r="${ref}" t="inlineStr"${s}><is><t xml:space="preserve">${escapar(t)}</t></is></c>`
}

/** Lo que el XML no acepta: los cinco caracteres especiales, y los de control (salvo tab y saltos). */
export function escapar(t: string): string {
  return t
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

/** El nombre de una hoja como lo acepta Excel. */
export function nombreDeHoja(nombre: string): string {
  const limpio = nombre.replace(/[[\]:*?/\\]/g, ' ').trim().slice(0, 31).trim()
  return limpio === '' ? 'Hoja' : limpio
}

/* ── Los archivos del libro ──────────────────────────────────────────────────────────────────── */

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'

function hoja(h: Hoja): string {
  const columnas = h.columnas.length
  const titulos = `<row r="1">${h.columnas.map((c, i) => texto(c.titulo, `${letraDeColumna(i)}1`, ESTILO.titulo)).join('')}</row>`
  const filas = h.filas.map((fila, f) => {
    const r = f + 2
    return `<row r="${r}">${fila.slice(0, Math.max(columnas, fila.length)).map((c, i) => celda(c, `${letraDeColumna(i)}${r}`)).join('')}</row>`
  })
  const anchos = h.columnas.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${Math.max(4, Math.min(80, c.ancho))}" customWidth="1"/>`).join('')
  const ultima = `${letraDeColumna(Math.max(0, columnas - 1))}${h.filas.length + 1}`
  return XML +
    `<worksheet xmlns="${NS}" xmlns:r="${NS_R}">` +
    // La primera fila queda fija al bajar, y con el filtro de Excel.
    '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
    (anchos === '' ? '' : `<cols>${anchos}</cols>`) +
    `<sheetData>${titulos}${filas.join('')}</sheetData>` +
    (columnas > 0 ? `<autoFilter ref="A1:${ultima}"/>` : '') +
    '</worksheet>'
}

function libro(nombres: readonly string[]): string {
  const hojas = nombres.map((n, i) => `<sheet name="${escapar(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')
  return XML + `<workbook xmlns="${NS}" xmlns:r="${NS_R}"><sheets>${hojas}</sheets></workbook>`
}

function relsDelLibro(n: number): string {
  const hojas = Array.from({ length: n }, (_, i) =>
    `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')
  return XML + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    `${hojas}<Relationship Id="rId${n + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>`
}

function tiposDeContenido(n: number): string {
  const hojas = Array.from({ length: n }, (_, i) =>
    `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')
  return XML + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
    `${hojas}</Types>`
}

const RELS = XML + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  `<Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`

/* Cuatro estilos: el común, el título en negrita, la fecha (formato 14: la fecha corta del idioma de
 * quien abre el archivo, 18/12/2026 en castellano) y el importe (formato 4: miles y dos decimales). */
const ESTILOS = XML + `<styleSheet xmlns="${NS}">` +
  '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
  '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
  '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="4">' +
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
  '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
  '<xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
  '<xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
  '</cellXfs>' +
  '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
  '</styleSheet>'

/* ── El zip, sin comprimir ───────────────────────────────────────────────────────────────────── */

type Archivo = { readonly nombre: string; readonly datos: Uint8Array }

const TABLA_CRC = (() => {
  const tabla = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    tabla[n] = c >>> 0
  }
  return tabla
})()

/** El CRC-32 que pide el zip para cada archivo. */
export function crc32(datos: Uint8Array): number {
  let c = 0xffffffff
  for (const b of datos) c = (TABLA_CRC[(c ^ b) & 0xff] ?? 0) ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

/** Un zip con los archivos tal cual (método 0). La fecha de cada archivo es fija (1/1/1980): así el
 *  mismo contenido da siempre los mismos bytes, y se puede testear. */
export function zip(archivos: readonly Archivo[]): Uint8Array<ArrayBuffer> {
  const codificador = new TextEncoder()
  const locales: Uint8Array[] = []
  const centrales: Uint8Array[] = []
  let desplazamiento = 0
  for (const a of archivos) {
    const nombre = codificador.encode(a.nombre)
    const crc = crc32(a.datos)
    const local = new Uint8Array(30 + nombre.length)
    const l = new DataView(local.buffer)
    l.setUint32(0, 0x04034b50, true)
    l.setUint16(4, 20, true) // versión necesaria: 2.0
    l.setUint16(6, 0x0800, true) // los nombres van en UTF-8
    l.setUint16(8, 0, true) // sin comprimir
    l.setUint16(10, 0, true) // hora
    l.setUint16(12, 0x0021, true) // fecha: 1/1/1980
    l.setUint32(14, crc, true)
    l.setUint32(18, a.datos.length, true)
    l.setUint32(22, a.datos.length, true)
    l.setUint16(26, nombre.length, true)
    l.setUint16(28, 0, true)
    local.set(nombre, 30)

    const central = new Uint8Array(46 + nombre.length)
    const c = new DataView(central.buffer)
    c.setUint32(0, 0x02014b50, true)
    c.setUint16(4, 20, true)
    c.setUint16(6, 20, true)
    c.setUint16(8, 0x0800, true)
    c.setUint16(10, 0, true)
    c.setUint16(12, 0, true)
    c.setUint16(14, 0x0021, true)
    c.setUint32(16, crc, true)
    c.setUint32(20, a.datos.length, true)
    c.setUint32(24, a.datos.length, true)
    c.setUint16(28, nombre.length, true)
    c.setUint32(42, desplazamiento, true)
    central.set(nombre, 46)

    locales.push(local, a.datos)
    centrales.push(central)
    desplazamiento += local.length + a.datos.length
  }
  const tamCentral = centrales.reduce((s, x) => s + x.length, 0)
  const fin = new Uint8Array(22)
  const f = new DataView(fin.buffer)
  f.setUint32(0, 0x06054b50, true)
  f.setUint16(8, archivos.length, true)
  f.setUint16(10, archivos.length, true)
  f.setUint32(12, tamCentral, true)
  f.setUint32(16, desplazamiento, true)

  const partes = [...locales, ...centrales, fin]
  const salida = new Uint8Array(partes.reduce((s, x) => s + x.length, 0))
  let i = 0
  for (const p of partes) {
    salida.set(p, i)
    i += p.length
  }
  return salida
}
