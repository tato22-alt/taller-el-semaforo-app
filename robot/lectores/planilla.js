// @ts-check
/* La planilla de la plata (enmienda 2027 de la spec 013 de semaforo-base, RF-1323 a RF-1328): las pestañas
 * Deudas y Pagos, donde una persona carga quién debe y qué pagó, y el robot lo sube a la base.
 *
 * Lo puro: qué dice cada fila, si se entiende, qué código le toca y qué se escribe al lado. No habla con
 * Sheets ni con la base: lo hace planilla.js. La base decide si la fila es nueva, cambió o ya no se puede
 * cambiar (fn_robot_planilla_deuda y fn_robot_planilla_pago); acá sólo se deja todo con la forma que
 * entiende: fechas aaaa-mm-dd, importes como texto con punto decimal, y vacíos como null.
 *
 * Una fila que no se entiende no se adivina: no sube, y al lado dice por qué. */

const ENCABEZADO_DEUDAS = ['Código', 'Fecha', 'Quién debe', 'Teléfono', 'Patente', 'N.º presupuesto', 'Qué se le hizo', 'Moneda', 'Monto', 'En la app', 'Para elegir en Pagos', 'huella']
const ENCABEZADO_PAGOS = ['Código', 'Fecha', 'De qué deuda', 'Monto', 'En la app', 'huella']

/** Las columnas, desde 0. Lo que escribe el robot: código, "en la app", la lista para Pagos y la huella. */
const COL_DEUDA = { codigo: 0, fecha: 1, deudor: 2, telefono: 3, patente: 4, presupuesto: 5, concepto: 6, moneda: 7, monto: 8, enLaApp: 9, etiqueta: 10, huella: 11 }
const COL_PAGO = { codigo: 0, fecha: 1, deuda: 2, monto: 3, enLaApp: 4, huella: 5 }

/** Lo que el robot escribe en "Moneda" como opciones de la lista. */
const MONEDAS_DE_LA_PLANILLA = ['Pesos', 'Dólares']

/** Lo que contesta la base y quiere decir que la fila ya está como tiene que estar: no se vuelve a mandar
 *  mientras no cambie. Lo demás (un error, "deuda_sin_subir") se reintenta en la corrida siguiente. */
const PLANILLA_TERMINADA = ['subida', 'sin_cambios', 'corregida', 'fija', 'deshecha_en_la_app', 'presupuesto_no_existe',
  'subido', 'corregido', 'fijo', 'deshecho_en_la_app', 'deuda_deshecha']

/**
 * @typedef {{ p_codigo: string, p_huella: string, p_fecha: string, p_deudor: string, p_telefono: string | null,
 *   p_patente: string | null, p_presupuesto: number | null, p_concepto: string | null, p_moneda: 'ARS' | 'USD',
 *   p_monto: string }} DeudaParaLaBase
 * @typedef {{ p_codigo: string, p_huella: string, p_deuda: string, p_fecha: string, p_monto: string }} PagoParaLaBase
 * @typedef {{ ok: true, datos: DeudaParaLaBase } | { ok: false, motivo: string }} LecturaDeDeuda
 * @typedef {{ ok: true, datos: PagoParaLaBase } | { ok: false, motivo: string }} LecturaDePago
 */

/** @param {unknown} v */
function textoDeCelda(v) {
  return v === null || v === undefined ? '' : String(v).trim()
}

/**
 * ¿La persona no escribió nada en esta fila? Lo que escribe el robot no cuenta.
 * @param {readonly unknown[]} fila
 * @param {readonly number[]} columnasDelRobot
 */
function filaVacia(fila, columnasDelRobot) {
  return fila.every((v, i) => columnasDelRobot.includes(i) || textoDeCelda(v) === '')
}

/**
 * Una fecha de la planilla → "aaaa-mm-dd". Sheets entrega un Date si la celda es fecha; si es texto, se
 * acepta "dd/mm/aaaa" (o "d/m/aa"). Vacía: hoy. Nulo: no se entiende.
 * @param {unknown} v
 * @param {string} hoy "2026-12-04"
 * @returns {string | null}
 */
function fechaDeLaPlanilla(v, hoy) {
  if (v instanceof Date || (typeof v === 'object' && v !== null && typeof /** @type {Date} */ (v).getFullYear === 'function')) {
    const d = /** @type {Date} */ (v)
    if (isNaN(d.getTime())) return null
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  }
  const t = textoDeCelda(v)
  if (t === '') return hoy
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return t
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(t)
  if (!m) return null
  const [, d = '', mes = '', a = ''] = m
  const anio = a.length === 2 ? `20${a}` : a
  const fecha = `${anio}-${mes.padStart(2, '0')}-${d.padStart(2, '0')}`
  const comprobada = new Date(`${fecha}T12:00:00Z`)
  return !isNaN(comprobada.getTime()) && comprobada.getUTCDate() === Number(d) ? fecha : null
}

/**
 * Un monto de la planilla → "150000.50". Sheets entrega un número si la celda es número; si es texto, los
 * puntos son de miles y la coma es decimal, como se escribe acá ("150.000", "1.500,50", "$ 800").
 * Nulo: no se entiende, o no es mayor que cero.
 * @param {unknown} v
 * @returns {string | null}
 */
function montoDeLaPlanilla(v) {
  if (typeof v === 'number') return isFinite(v) && v > 0 ? v.toFixed(2) : null
  const limpio = textoDeCelda(v).replace(/[$\s]|US|U\$S/gi, '')
  const m = /^(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?$/.exec(limpio)
  if (!m) return null
  const enteros = (m[1] ?? '').replace(/\./g, '').replace(/^0+(?=\d)/, '')
  const monto = `${enteros}.${(m[2] ?? '').padEnd(2, '0')}`
  return /^0+\.00$/.test(monto) ? null : monto
}

/**
 * "Pesos", "$", "ARS" → ARS · "Dólares", "USD", "U$S", "US$" → USD. Nulo: no se entiende.
 * @param {unknown} v
 * @returns {'ARS' | 'USD' | null}
 */
function monedaDeLaPlanilla(v) {
  const t = textoDeCelda(v).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  if (['pesos', 'peso', '$', 'ars'].includes(t)) return 'ARS'
  if (['dolares', 'dolar', 'usd', 'u$s', 'us$', 'u$d'].includes(t)) return 'USD'
  return null
}

/**
 * Una fila de Deudas → lo que se le manda a fn_robot_planilla_deuda, o por qué no se puede.
 * @param {readonly unknown[]} fila
 * @param {string} codigo el de la fila (D-1), que ya le puso el robot
 * @param {string} hoy
 * @returns {LecturaDeDeuda}
 */
function deudaParaLaBase(fila, codigo, hoy) {
  const deudor = textoDeCelda(fila[COL_DEUDA.deudor])
  if (deudor === '') return { ok: false, motivo: 'Falta quién debe.' }
  const monto = montoDeLaPlanilla(fila[COL_DEUDA.monto])
  if (monto === null) return { ok: false, motivo: 'No se entiende el monto. Escribilo así: 150.000 o 150.000,50.' }
  const moneda = monedaDeLaPlanilla(fila[COL_DEUDA.moneda])
  if (moneda === null) return { ok: false, motivo: 'Falta la moneda: Pesos o Dólares.' }
  const fecha = fechaDeLaPlanilla(fila[COL_DEUDA.fecha], hoy)
  if (fecha === null) return { ok: false, motivo: 'No se entiende la fecha. Escribila así: 15/11/2026.' }
  if (fecha > hoy) return { ok: false, motivo: 'La fecha es de más adelante: es desde cuándo debe.' }
  const textoPresupuesto = textoDeCelda(fila[COL_DEUDA.presupuesto]).replace(/\./g, '')
  const presupuesto = textoPresupuesto === '' ? null : Number(textoPresupuesto)
  if (presupuesto !== null && (!Number.isInteger(presupuesto) || presupuesto < 16000)) {
    return { ok: false, motivo: 'El N.º de presupuesto es el del talonario o la app, desde 16000.' }
  }
  const patente = textoDeCelda(fila[COL_DEUDA.patente]).toUpperCase().replace(/\s/g, '') || null
  const concepto = textoDeCelda(fila[COL_DEUDA.concepto]) || null
  if (presupuesto === null && patente === null && concepto === null) {
    return { ok: false, motivo: 'Falta de qué auto es: el N.º de presupuesto, la patente o qué se le hizo.' }
  }
  const datos = {
    p_codigo: codigo, p_fecha: fecha, p_deudor: deudor, p_telefono: textoDeCelda(fila[COL_DEUDA.telefono]) || null,
    p_patente: patente, p_presupuesto: presupuesto, p_concepto: concepto, p_moneda: moneda, p_monto: monto,
  }
  return { ok: true, datos: { ...datos, p_huella: huellaDe(datos) } }
}

/**
 * Una fila de Pagos → lo que se le manda a fn_robot_planilla_pago, o por qué no se puede. La deuda se
 * elige de la lista ("D-12 · Fulano"): vale lo que está antes del punto.
 * @param {readonly unknown[]} fila
 * @param {string} codigo
 * @param {string} hoy
 * @returns {LecturaDePago}
 */
function pagoParaLaBase(fila, codigo, hoy) {
  const deuda = /^D-\d+\b/.exec(textoDeCelda(fila[COL_PAGO.deuda]))
  if (!deuda) return { ok: false, motivo: 'Elegí de qué deuda es, de la lista.' }
  const monto = montoDeLaPlanilla(fila[COL_PAGO.monto])
  if (monto === null) return { ok: false, motivo: 'No se entiende el monto. Escribilo así: 150.000 o 150.000,50.' }
  const fecha = fechaDeLaPlanilla(fila[COL_PAGO.fecha], hoy)
  if (fecha === null) return { ok: false, motivo: 'No se entiende la fecha. Escribila así: 15/11/2026.' }
  if (fecha > hoy) return { ok: false, motivo: 'La fecha es de más adelante: es el día que pagó.' }
  const datos = { p_codigo: codigo, p_deuda: deuda[0], p_fecha: fecha, p_monto: monto }
  return { ok: true, datos: { ...datos, p_huella: huellaDe(datos) } }
}

/**
 * Lo que dice la fila, como texto: si cambia, la base sabe que hay que corregir. Sin el código, que no
 * es de la persona.
 * @param {Record<string, unknown>} datos
 */
function huellaDe(datos) {
  return JSON.stringify(Object.keys(datos).filter((k) => k !== 'p_codigo').sort().map((k) => [k, datos[k]]))
}

/**
 * El próximo código libre: D-8 si el más alto es D-7. Nunca se reusa uno, aunque se borre la fila.
 * @param {readonly unknown[]} codigos los que ya hay en la columna
 * @param {'D' | 'P'} letra
 * @param {number} ultimoUsado el más alto que se dio alguna vez (lo guarda el robot)
 */
function proximoCodigo(codigos, letra, ultimoUsado) {
  const usados = codigos.map((c) => new RegExp(`^${letra}-(\\d+)$`).exec(textoDeCelda(c))).filter((m) => m !== null)
    .map((m) => Number(/** @type {RegExpExecArray} */ (m)[1]))
  return Math.max(ultimoUsado, 0, ...usados) + 1
}

/**
 * Lo que aparece en la lista de Pagos para elegir una deuda.
 * @param {string} codigo
 * @param {readonly unknown[]} fila
 */
function etiquetaDeDeuda(codigo, fila) {
  const auto = textoDeCelda(fila[COL_DEUDA.patente]) || textoDeCelda(fila[COL_DEUDA.concepto])
  return [codigo, textoDeCelda(fila[COL_DEUDA.deudor]), auto].filter((p) => p !== '').join(' · ')
}

/**
 * Lo que contesta la base, en palabras, para la columna "En la app".
 * @param {unknown} respuesta
 */
function respuestaEnLaPlanilla(respuesta) {
  switch (respuesta) {
    case 'subida': case 'subido': case 'sin_cambios': return '✓ En la app'
    case 'corregida': case 'corregido': return '✓ Corregido en la app'
    case 'fija': return 'No se cambió: pasó una semana o ya tiene pagos. Si está mal, avisá y se corrige en la app.'
    case 'fijo': return 'No se cambió: pasó una semana. Si está mal, avisá y se corrige en la app.'
    case 'deshecha_en_la_app': case 'deshecho_en_la_app': return 'Se deshizo en la app: no se vuelve a subir.'
    case 'presupuesto_no_existe': return 'Ese N.º de presupuesto no está en la app. Revisalo, o dejalo vacío y poné la patente.'
    case 'deuda_sin_subir': return 'Esperando: la deuda todavía no subió.'
    case 'deuda_deshecha': return 'Esa deuda se deshizo en la app: este pago no sube.'
    default: return `No subió: ${String(respuesta).slice(0, 200)}. Se vuelve a intentar en la próxima corrida.`
  }
}
