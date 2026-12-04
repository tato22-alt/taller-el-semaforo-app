/* La planilla de la plata (enmienda 2027 de la spec 013 de semaforo-base, RF-1323 a RF-1328).
 *
 * Dos pestañas en este mismo libro, Deudas y Pagos, donde una persona carga quién debe y qué pagó. En
 * cada barrido, el robot le pone un código a cada fila nueva (D-1, P-1) y la sube a la base, una vez.
 * Si la fila cambia, la vuelve a mandar y la base decide si todavía se puede corregir. Al lado de cada
 * fila escribe qué pasó. Qué dice una fila y si se entiende lo decide lectores/planilla.js, con tests.
 *
 * Usa el mismo usuario del robot y sólo llama a fn_robot_planilla_deuda y fn_robot_planilla_pago: no lee
 * ninguna deuda de la base. Sin permisos nuevos: las pestañas son de este libro (spreadsheets.currentonly). */

/** El código más alto que se dio, para no reusar uno aunque alguien borre la fila. */
const PROPIEDAD_ULTIMO_CODIGO = { D: 'PLANILLA_ULTIMA_DEUDA', P: 'PLANILLA_ULTIMO_PAGO' }

/**
 * Sube las deudas y después los pagos (un pago necesita que su deuda ya esté). La llama barrer().
 * @param {number} inicio cuándo arrancó la corrida
 * @returns {string} una línea para el registro
 */
function subirLaPlanilla(inicio = Date.now()) {
  const libro = SpreadsheetApp.getActive()
  const deudas = prepararPestania(libro, 'Deudas', ENCABEZADO_DEUDAS)
  const pagos = prepararPestania(libro, 'Pagos', ENCABEZADO_PAGOS)
  prepararListas(deudas, pagos)
  if (!hayPropiedadesDelRobot()) return 'Planilla sin subir: faltan las propiedades del robot.'

  const hoy = Utilities.formatDate(new Date(), ZONA, 'yyyy-MM-dd')
  let sesion = null
  const entrar = () => {
    if (sesion === null) sesion = entrarALaBase()
    return sesion
  }
  const d = subirPestania(deudas, 'D', COL_DEUDA, deudaParaLaBase, 'fn_robot_planilla_deuda', hoy, entrar, inicio)
  ponerEtiquetas(deudas)
  const p = subirPestania(pagos, 'P', COL_PAGO, pagoParaLaBase, 'fn_robot_planilla_pago', hoy, entrar, inicio)
  return `Planilla: ${d} deudas y ${p} pagos subidos o corregidos.`
}

/** Lo mismo, sin dejar que un error corte el barrido: queda en el registro. */
function subirLaPlanillaSinCortar(inicio) {
  try {
    return subirLaPlanilla(inicio)
  } catch (e) {
    return `Planilla sin subir: ${(e && e.message) || e}`
  }
}

/**
 * Recorre una pestaña: código a las filas nuevas, la fecha de hoy a las que no la tienen, y a la base
 * lo que cambió desde la última vez.
 * @returns {number} cuántas filas entraron o se corrigieron
 */
function subirPestania(hoja, letra, col, leer, funcion, hoy, entrar, inicio) {
  const props = PropertiesService.getScriptProperties()
  const filas = hoja.getDataRange().getValues().slice(1)
  const delRobot = [col.codigo, col.enLaApp, col.huella].concat(col.etiqueta === undefined ? [] : [col.etiqueta])
  let ultimo = Number(props.getProperty(PROPIEDAD_ULTIMO_CODIGO[letra]) || 0)
  let hechas = 0

  for (let i = 0; i < filas.length; i++) {
    if (Date.now() - inicio > LIMITE_SUBIDA_MS) break
    const fila = filas[i]
    if (filaVacia(fila, delRobot)) continue
    const n = i + 2
    let codigo = String(fila[col.codigo] || '').trim()
    if (!new RegExp(`^${letra}-\\d+$`).test(codigo)) {
      ultimo = proximoCodigo(filas.map((f) => f[col.codigo]), letra, ultimo)
      codigo = `${letra}-${ultimo}`
      fila[col.codigo] = codigo
      hoja.getRange(n, col.codigo + 1).setValue(codigo)
      props.setProperty(PROPIEDAD_ULTIMO_CODIGO[letra], String(ultimo))
    }
    // Sin fecha es de hoy: se escribe, para que mañana la fila no parezca cambiada.
    if (String(fila[col.fecha] || '').trim() === '') {
      fila[col.fecha] = hoy
      hoja.getRange(n, col.fecha + 1).setValue(hoy)
    }

    const lectura = leer(fila, codigo, hoy)
    if (!lectura.ok) {
      hoja.getRange(n, col.enLaApp + 1).setValue(lectura.motivo)
      continue
    }
    // La huella se guarda sólo cuando la base contestó algo definitivo: si es la misma, no hay nada que mandar.
    if (String(fila[col.huella] || '') === lectura.datos.p_huella) continue

    const sesion = entrar()
    if (typeof sesion === 'string') {
      hoja.getRange(n, col.enLaApp + 1).setValue(`No subió: ${sesion}. Se vuelve a intentar en la próxima corrida.`)
      continue
    }
    const respuesta = llamarALaBase(sesion, funcion, lectura.datos)
    hoja.getRange(n, col.enLaApp + 1).setValue(respuestaEnLaPlanilla(respuesta))
    if (PLANILLA_TERMINADA.includes(String(respuesta))) hoja.getRange(n, col.huella + 1).setValue(lectura.datos.p_huella)
    if (['subida', 'subido', 'corregida', 'corregido'].includes(String(respuesta))) hechas++
  }
  return hechas
}

/** La columna "Para elegir en Pagos": "D-3 · Fulano · AB123CD", de donde sale la lista de Pagos. */
function ponerEtiquetas(hoja) {
  const filas = hoja.getDataRange().getValues().slice(1)
  if (filas.length === 0) return
  const etiquetas = filas.map((f) => {
    const codigo = String(f[COL_DEUDA.codigo] || '').trim()
    return [/^D-\d+$/.test(codigo) ? etiquetaDeDeuda(codigo, f) : '']
  })
  hoja.getRange(2, COL_DEUDA.etiqueta + 1, etiquetas.length, 1).setValues(etiquetas)
}

/** La pestaña, con su encabezado. Si no está, la crea al principio del libro. */
function prepararPestania(libro, nombre, encabezado) {
  let hoja = libro.getSheetByName(nombre)
  if (!hoja) {
    hoja = libro.insertSheet(nombre, 0)
    hoja.appendRow(encabezado)
    hoja.setFrozenRows(1)
    hoja.getRange(1, 1, 1, encabezado.length).setFontWeight('bold')
    // Lo que escribe el robot, en gris; la huella, escondida: es para el robot.
    hoja.getRange('A:A').setFontColor('#71717a')
    hoja.hideColumns(encabezado.length)
  }
  return hoja
}

/** Las listas para elegir: la moneda en Deudas y la deuda en Pagos. */
function prepararListas(deudas, pagos) {
  const moneda = SpreadsheetApp.newDataValidation().requireValueInList(MONEDAS_DE_LA_PLANILLA, true).setAllowInvalid(false).build()
  deudas.getRange(2, COL_DEUDA.moneda + 1, deudas.getMaxRows() - 1, 1).setDataValidation(moneda)
  const lista = deudas.getRange(2, COL_DEUDA.etiqueta + 1, deudas.getMaxRows() - 1, 1)
  const deuda = SpreadsheetApp.newDataValidation().requireValueInRange(lista, true).setAllowInvalid(false).build()
  pagos.getRange(2, COL_PAGO.deuda + 1, pagos.getMaxRows() - 1, 1).setDataValidation(deuda)
}
