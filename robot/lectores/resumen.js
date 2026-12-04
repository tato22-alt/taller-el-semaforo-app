// @ts-check
/* El resumen de los lunes (spec 015 de semaforo-base, enmienda del 2026-12-03): las órdenes de trabajo sin
 * factura que vencen en los próximos 60 días, en un mail que el robot deja en la bandeja del taller. Lo
 * puro: el texto, el mail entero y cuándo toca. No habla con Gmail: lo hace resumen.js.
 *
 * Usa encabezadoCodificado, enRenglones y utf8EnBase64 de borrador.js (en robot.gs van todos juntos). */

/**
 * @typedef {{ id_orden: number, compania: string | null, siniestro: string | null, patente: string | null,
 *   vehiculo: string | null, vence: string, dias_para_vencer: number, monto_autorizado: number | string | null,
 *   a_confirmar: boolean }} OrdenPorVencer
 * @typedef {{ deudor: string, moneda: string, saldo: number | string, dias: number, patente: string | null,
 *   vehiculo: string | null, detalle: string | null }} DeudaVieja
 * @typedef {{ hoy: string, dias: number, por_vencer: OrdenPorVencer[], vencidas: number,
 *   arca_hasta: string | null, ordenes_hasta: string | null, deudas?: DeudaVieja[] }} DatosDelResumen
 */

const LINK_ORDENES = 'https://tato22-alt.github.io/taller-el-semaforo-app/#/ordenes'
const LINK_HOY = 'https://tato22-alt.github.io/taller-el-semaforo-app/#/hoy'
/** Con más días que esto, el mail avisa que ARCA está atrasado (RF-1509): el archivo es mensual. */
const DIAS_ARCA_VIEJO = 35
/** Con más días que esto sin una orden nueva, el mail avisa que el robot puede estar parado. */
const DIAS_ORDENES_VIEJO = 10

/** "2026-12-04" → "04/12". Las fechas de la base son de calendario: se tratan como texto.
 * @param {string} fecha */
function diaYMes(fecha) {
  const [, m, d] = String(fecha).split('-')
  return `${d}/${m}`
}

/** "2026-10-02" → "02/10/2026"
 * @param {string} fecha */
function fechaEntera(fecha) {
  const [a, m, d] = String(fecha).split('-')
  return `${d}/${m}/${a}`
}

/** Días entre dos fechas de calendario ("2026-12-03"), sin husos horarios.
 * @param {string} desde
 * @param {string} hasta */
function diasEntre(desde, hasta) {
  const aDia = (/** @type {string} */ f) => {
    const [a = 0, m = 1, d = 1] = f.split('-').map(Number)
    return Date.UTC(a, m - 1, d) / 86400000
  }
  return Math.round(aDia(hasta) - aDia(desde))
}

/** "en 6 días", "mañana", "hoy"
 * @param {number} dias */
function cuandoVence(dias) {
  if (dias <= 0) return 'hoy'
  if (dias === 1) return 'mañana'
  return `en ${dias} días`
}

/** 1234567.5 → "$1.234.567,50"
 * @param {number | string} monto */
function pesos(monto) {
  const [entero = '0', dec = '00'] = Number(monto).toFixed(2).split('.')
  return `$${entero.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${dec}`
}

/**
 * Un renglón por orden: lo que hace falta para encontrarla en el portal o en el mail.
 * @param {OrdenPorVencer} o
 */
function renglonDeOrden(o) {
  const auto = [o.vehiculo, o.patente].filter(Boolean).join(' ')
  return [
    `• Vence el ${diaYMes(o.vence)} (${cuandoVence(o.dias_para_vencer)})`,
    o.compania || 'compañía sin identificar',
    auto,
    o.siniestro ? `siniestro ${o.siniestro}` : '',
    o.monto_autorizado != null ? `autorizado ${pesos(o.monto_autorizado)}` : '',
    o.a_confirmar ? 'PARA CONFIRMAR en la app' : '',
  ].filter((p) => p !== '').join(' · ')
}

/**
 * Un renglón por deuda de un particular (enmienda 2027 de la spec 013): quién, cuánto, de qué auto y hace
 * cuánto. Los dólares, en dólares: no se convierten.
 * @param {DeudaVieja} d
 */
function renglonDeDeuda(d) {
  const [entero = '0', dec = '00'] = Number(d.saldo).toFixed(2).split('.')
  const monto = `${d.moneda === 'USD' ? 'US$ ' : '$'}${entero.replace(/\B(?=(\d{3})+(?!\d))/g, '.')}${dec === '00' ? '' : ',' + dec}`
  const auto = [d.vehiculo, d.patente].filter(Boolean).join(' ') || d.detalle || ''
  return [`• ${d.deudor}: ${monto}`, auto, `hace ${d.dias} días`].filter((p) => p !== '').join(' · ')
}

/**
 * El asunto y el texto del mail.
 * @param {DatosDelResumen} d
 * @returns {{ asunto: string, cuerpo: string }}
 */
function textoDelResumen(d) {
  const n = d.por_vencer.length
  const primera = d.por_vencer[0]
  const asunto = primera === undefined
    ? `Órdenes por vencer: ninguna sin factura en los próximos ${d.dias} días`
    : `Órdenes por vencer: ${n} sin factura en los próximos ${d.dias} días` +
      (primera.dias_para_vencer <= 7 ? ` (la primera vence ${cuandoVence(primera.dias_para_vencer)})` : '')

  const avisos = []
  if (d.arca_hasta === null || diasEntre(d.arca_hasta, d.hoy) > DIAS_ARCA_VIEJO) {
    avisos.push(`OJO: las facturas de ARCA en la app llegan ${d.arca_hasta ? `sólo hasta el ${fechaEntera(d.arca_hasta)}` : 'vacías'}. ` +
      'Subí el archivo de Mis Comprobantes en la pantalla Importar: hasta entonces, alguna de estas órdenes puede estar facturada.')
  }
  if (d.ordenes_hasta === null || diasEntre(d.ordenes_hasta, d.hoy) > DIAS_ORDENES_VIEJO) {
    avisos.push(`OJO: el robot no sube órdenes nuevas desde el ${d.ordenes_hasta ? fechaEntera(d.ordenes_hasta) : '(nunca)'}. ` +
      'Las que llegaron después no están en esta lista.')
  }

  const cuerpo = [
    n === 0
      ? `No hay órdenes de trabajo sin factura que venzan en los próximos ${d.dias} días.`
      : `Estas son las órdenes de trabajo sin factura que vencen en los próximos ${d.dias} días, la primera la que vence antes:`,
    '',
    ...d.por_vencer.map(renglonDeOrden),
    ...(n === 0 ? [] : ['']),
    ...(avisos.length === 0 ? [] : [...avisos, '']),
    'Si alguna ya está facturada, confirmá su factura en la app y deja de aparecer. Si no se reparó, cerrala ahí mismo.',
    d.vencidas > 0 ? `Además hay ${d.vencidas} órdenes ya vencidas sin factura: están en la app, en "vencidas sin factura".` : '',
    '',
    `Órdenes en la app: ${LINK_ORDENES}`,
    ...deudasViejas(d.deudas ?? []),
    '',
    '--',
    'Lo deja el robot del taller los lunes. No se mandó a nadie: este mail está sólo en esta casilla.',
  ].filter((linea, i, todas) => !(linea === '' && todas[i - 1] === ''))
  return { asunto, cuerpo: cuerpo.join('\n') }
}

/**
 * La parte de quién debe hace más de 30 días. Vacía si nadie.
 * @param {DeudaVieja[]} deudas
 */
function deudasViejas(deudas) {
  if (deudas.length === 0) return []
  return [
    '',
    `Particulares que deben hace más de 30 días (${deudas.length}), el que más hace primero:`,
    '',
    ...deudas.map(renglonDeDeuda),
    '',
    `En Hoy está el recordatorio de WhatsApp de cada uno, ya armado: ${LINK_HOY}`,
  ]
}

/**
 * El mail entero, como lo guarda Gmail. De y Para son la misma casilla: no va a ningún otro lado.
 * @param {DatosDelResumen} d
 * @param {string} casilla la del taller (la del robot)
 * @param {string} fecha la fecha del encabezado, en el formato de los mails (RFC 2822)
 */
function mailDelResumen(d, casilla, fecha) {
  const { asunto, cuerpo } = textoDelResumen(d)
  return [
    `From: Robot del taller <${casilla}>`,
    `To: ${casilla}`,
    `Date: ${fecha}`,
    `Subject: ${encabezadoCodificado(asunto)}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    enRenglones(utf8EnBase64(cuerpo)),
    '',
  ].join('\r\n')
}

/**
 * ¿Toca dejar el resumen? Los lunes desde las 8, una sola vez por semana.
 * @param {number} diaDeLaSemana 1 = lunes … 7 = domingo, en Argentina
 * @param {number} hora 0 a 23, en Argentina
 * @param {string} hoy "2026-12-07"
 * @param {string | null} hecho el lunes del último resumen que se dejó
 */
function tocaElResumen(diaDeLaSemana, hora, hoy, hecho) {
  return diaDeLaSemana === 1 && hora >= 8 && hecho !== hoy
}
