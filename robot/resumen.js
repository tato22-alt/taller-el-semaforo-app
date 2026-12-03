/* El resumen de los lunes (spec 015 de semaforo-base, enmienda del 2026-12-03, RF-1507 a RF-1510).
 *
 * Los lunes desde las 8, al final del barrido de cada hora: le pide a la base las órdenes sin factura que
 * vencen en los próximos 60 días (fn_robot_resumen_semanal) y deja un mail con la lista en la bandeja del
 * Gmail del taller. Qué dice el mail lo decide lectores/resumen.js, con tests; acá sólo se hace.
 *
 * NO MANDA NADA (R1). El mail se agrega directo a la bandeja (Gmail messages.insert): no tiene
 * destinatario, no pasa por ningún servidor de correo y no sale de esta casilla. Es la única excepción a
 * "ningún insert" de RF-501, y sólo en este archivo: un test lo verifica.
 *
 * Permiso (appsscript.json): gmail.insert, "agregar correos a tu buzón", el más chico de Gmail para esto. */

/** Dónde queda anotado el lunes del último resumen, para dejar uno solo por semana. */
const PROPIEDAD_RESUMEN = 'RESUMEN_DE_LOS_LUNES'

/**
 * Deja el resumen si es lunes desde las 8 y todavía no se dejó esta semana. La llama barrer().
 * @returns {string} una línea para el registro ('' si no tocaba)
 */
function resumenDeLosLunes() {
  const ahora = new Date()
  const hoy = Utilities.formatDate(ahora, ZONA, 'yyyy-MM-dd')
  const props = PropertiesService.getScriptProperties()
  if (!tocaElResumen(Number(Utilities.formatDate(ahora, ZONA, 'u')), Number(Utilities.formatDate(ahora, ZONA, 'H')), hoy,
    props.getProperty(PROPIEDAD_RESUMEN))) return ''
  const r = dejarResumenAhora()
  if (/^Resumen de los lunes: dejado/.test(r)) props.setProperty(PROPIEDAD_RESUMEN, hoy)
  return r
}

/**
 * Deja el resumen ya, sea el día que sea. Para probarlo a mano desde el editor, y la primera vez, para dar
 * el permiso de Gmail. No anota la semana: el lunes deja el suyo igual.
 * @returns {string}
 */
function dejarResumenAhora() {
  if (!hayPropiedadesDelRobot()) return 'Resumen de los lunes sin dejar: faltan las propiedades del robot.'
  const sesion = entrarALaBase()
  if (typeof sesion === 'string') return `Resumen de los lunes sin dejar: ${sesion}.`
  const datos = llamarALaBase(sesion, 'fn_robot_resumen_semanal', {})
  if (typeof datos === 'string' || datos === null) return `Resumen de los lunes sin dejar: ${datos}`

  const casilla = Gmail.Users.getProfile('me').emailAddress
  const fecha = Utilities.formatDate(new Date(), ZONA, 'EEE, d MMM yyyy HH:mm:ss Z')
  const mail = mailDelResumen(datos, casilla, fecha)
  Gmail.Users.Messages.insert({ raw: Utilities.base64EncodeWebSafe(mail), labelIds: ['INBOX', 'UNREAD'] }, 'me')
  console.log(mail)
  return `Resumen de los lunes: dejado en la bandeja, con ${datos.por_vencer.length} órdenes por vencer.`
}

/** Lo mismo que resumenDeLosLunes, sin dejar que un error corte el barrido: queda en el registro. */
function resumenDeLosLunesSinCortar() {
  try {
    return resumenDeLosLunes()
  } catch (e) {
    return `Resumen de los lunes sin dejar: ${(e && e.message) || e}`
  }
}
