// El robot de cobranzas. ARCHIVO ARMADO: no se edita acá. Se edita en robot/ del repo y se
// vuelve a armar con `node robot/armar.mjs`. Se pega entero en el editor de Apps Script.

// ===== lectores/acuses.js =====

/* Acuses: los mails que dicen algo de una factura pero NO son un pago (R3).
 *
 * "Recibimos tu factura", "tu factura fue aprobada", "la fecha de pago es el …". Sirven para
 * saber en qué anda cada factura y qué reclamar, pero nunca suman al cobrado. Por eso no salen
 * como un pago: salen como `acuse`, y el barrido los escribe en su propia pestaña, separada de las
 * líneas de pago. En la base van a ir a la tabla `acuse` (spec §4.3), que no es la de los pagos.
 *
 * Tipos, los de la spec: acuse (la recibieron), aprobacion (la aprobaron), fecha_prometida
 * (dicen cuándo pagan) y autorespuesta (un "recibimos su mail" que no nombra ninguna factura). */

/**
 * @typedef {'acuse' | 'aprobacion' | 'fecha_prometida' | 'autorespuesta'} TipoAcuse
 * @typedef {{
 *   estado: 'acuse', lector: string, version: number, tipo: TipoAcuse,
 *   factura: FacturaCitada | null, siniestro: string | null, monto: string | null,
 *   fechaPrometida: string | null, referencia: string | null
 * }} AcuseLeido
 */

const VERSION_ACUSES = 2

/**
 * @param {string} lector
 * @param {TipoAcuse} tipo
 * @param {Partial<Omit<AcuseLeido, 'estado' | 'lector' | 'version' | 'tipo'>>} datos
 * @returns {AcuseLeido}
 */
function acuse(lector, tipo, datos) {
  return { estado: 'acuse', lector, version: VERSION_ACUSES, tipo, factura: null, siniestro: null, monto: null, fechaPrometida: null, referencia: null, ...datos }
}

/**
 * La factura del asunto estándar del taller, cuando el acuse es una respuesta a ese mail.
 * @param {string} asunto
 * @returns {FacturaCitada | null}
 */
function facturaDelAsunto(asunto) {
  const e = leerAsuntoEnvio(asunto)
  return e ? { texto: `factura n°${e.factura}`, puntoVenta: null, numero: e.factura } : null
}

/**
 * Nación: "Ingreso de Factura N° 0002-00001234 … bajo el Nro de Trámite 00700000".
 * @param {Mail} mail
 * @returns {AcuseLeido | AvisoNoLeido}
 */
function leerAcuseNacion(mail) {
  const f = /Ingreso de Factura N\S* ?(\d{4})-(\d{8})/i.exec(mail.asunto)
  if (!f) return noEntendido('acuse-nacion', VERSION_ACUSES, 'El asunto no tiene la forma "Ingreso de Factura N° 0002-00001234".')
  const tramite = /Tr\S*mite:? ?(\d+)/i.exec(mail.cuerpo)
  return acuse('acuse-nacion', 'acuse', {
    factura: { texto: `${f[1]}-${f[2]}`, puntoVenta: Number(f[1]), numero: Number(f[2]) },
    referencia: tramite ? `trámite ${tramite[1]}` : null,
  })
}

/**
 * Mercantil Andina: "Tu Factura A0002-00001234 ha sido aprobada", con monto, siniestro y la fecha
 * estimada de pago ("2026-10-14").
 * @param {Mail} mail
 * @returns {AcuseLeido | AvisoNoLeido}
 */
function leerAcuseMercantil(mail) {
  const f = /Factura ([A-C])(\d{4})-(\d{8}) ha sido aprobada/i.exec(mail.asunto)
  if (!f) return noEntendido('acuse-mercantil', VERSION_ACUSES, 'El asunto no tiene la forma "Tu Factura A0002-00001234 ha sido aprobada".')
  const cuerpo = mail.cuerpo.replace(/\s+/g, ' ')
  const monto = /monto \$ ?(\d[\d.,]*\d)/i.exec(cuerpo)
  const siniestro = /siniestro Nro\.? ?(\d+)/i.exec(cuerpo)
  const fecha = /fecha estimada de pago es (\d{4}-\d{2}-\d{2})/i.exec(cuerpo)
  return acuse('acuse-mercantil', 'aprobacion', {
    factura: { texto: `${f[1]}${f[2]}-${f[3]}`, puntoVenta: Number(f[2]), numero: Number(f[3]) },
    siniestro: siniestro ? (siniestro[1] ?? null) : null,
    monto: monto ? aImporte(monto[1] ?? '') : null,
    fechaPrometida: fecha ? (fecha[1] ?? null) : null,
  })
}

/**
 * Allianz: la respuesta automática ("Respuesta Automatica") y la que da la fecha de pago, que
 * responde al mail de la factura: "Les informamos que la fecha de pago es el 20-08-2026".
 * @param {Mail} mail
 * @returns {AcuseLeido | AvisoNoLeido}
 */
function leerAcuseAllianz(mail) {
  if (/respuesta autom/i.test(mail.asunto)) return acuse('acuse-allianz', 'autorespuesta', {})
  // Un "RV:" es un reenvío interno de Allianz que nos copió: no es una respuesta al taller.
  if (/^\s*RV\s*:/i.test(mail.asunto)) return { estado: 'sin_lector', lector: null, version: null, motivo: 'Reenvío interno de Allianz.' }
  // Escriben la fecha con guiones o con barras: "20-08-2026", "20/11/2025".
  const fecha = /fecha de pago es el (\d{2}[-/.]\d{2}[-/.]\d{4})/i.exec(mail.cuerpo)
  if (!fecha) return noEntendido('acuse-allianz', VERSION_ACUSES, 'No dice una fecha de pago ("la fecha de pago es el dd/mm/aaaa"): puede ser un pedido o una observación, y lo mira una persona.')
  return acuse('acuse-allianz', 'fecha_prometida', { factura: facturaDelAsunto(mail.asunto), fechaPrometida: aFecha(fecha[1] ?? '') })
}

/**
 * Zurich, por Grant: "Recibimos tu factura … para su proceso de pago", como respuesta al mail de
 * la factura. Los demás mails de esa casilla (habilitaciones de siniestro, accesos) no son acuses.
 * @param {Mail} mail
 * @returns {AcuseLeido | AvisoNoLeido}
 */
function leerAcuseGrant(mail) {
  if (!/recibimos tu factura/i.test(mail.cuerpo)) {
    return { estado: 'sin_lector', lector: null, version: null, motivo: 'Mail de Grant que no es un acuse de factura.' }
  }
  return acuse('acuse-grant', 'acuse', { factura: facturaDelAsunto(mail.asunto) })
}

// ===== lectores/borrador.js =====

/* El borrador con que se manda una factura (spec 016 de semaforo-base): el texto y el mail entero, con
 * sus adjuntos, tal como lo guarda Gmail. Lo puro: no habla con Gmail. Lo hace mandar.js.
 *
 * El texto es el que el taller usa hoy, tal cual (respuesta 3 de la spec): "Buenos días, adjunto factura
 * A y conformidad de trabajos realizados." Desde las 13, "Buenas tardes". Sin copia a nadie.
 *
 * El robot sólo arma el borrador: lo manda una persona (R1). */

/**
 * @typedef {{ nombre: string, tipo: string, base64: string }} Adjunto
 * @typedef {{ para: string, asunto: string, cuerpo: string, adjuntos: Adjunto[] }} Borrador
 * @typedef {{ clase: string, nombre: string, tipo: string, ruta: string }} ArchivoParaMandar
 */

/**
 * @param {number} hora de 0 a 23, en Argentina
 * @returns {string}
 */
function saludoDelTaller(hora) {
  return hora < 13 ? 'Buenos días' : 'Buenas tardes'
}

/**
 * @param {number} hora
 * @param {string | null} letra la de la factura, leída del PDF
 * @returns {string}
 */
function cuerpoDelBorrador(hora, letra) {
  return `${saludoDelTaller(hora)}, adjunto factura ${letra ?? 'A'} y conformidad de trabajos realizados.`
}

/**
 * Los archivos en el orden en que van: la factura, la orden firmada y lo demás. A la factura le pone el
 * nombre que pide la compañía, si pide uno (la ficha, para Allianz).
 * @param {readonly ArchivoParaMandar[]} archivos
 * @param {string | null} nombreDeLaFactura
 * @returns {ArchivoParaMandar[]}
 */
function adjuntosEnOrden(archivos, nombreDeLaFactura) {
  const orden = ['factura', 'orden_firmada', 'otro']
  return [...archivos]
    .sort((a, b) => orden.indexOf(a.clase) - orden.indexOf(b.clase))
    .map((a) => (a.clase === 'factura' && nombreDeLaFactura ? { ...a, nombre: nombreDeLaFactura } : a))
}

const LIMITE_DEL_MAIL = '=_El_Semaforo_016'

/**
 * El mail entero, en el formato que Gmail recibe para un borrador (RFC 2822, partes MIME). Sale todo en
 * ASCII: el cuerpo y los adjuntos van en base64, y el asunto y los nombres, codificados.
 * @param {Borrador} b
 * @returns {string}
 */
function mensajeDelBorrador(b) {
  const partes = [
    [
      'Content-Type: text/plain; charset=UTF-8',
      'Content-Transfer-Encoding: base64',
      '',
      enRenglones(utf8EnBase64(b.cuerpo)),
    ].join('\r\n'),
    ...b.adjuntos.map((a) => [
      `Content-Type: ${a.tipo}; name="${nombreEnAscii(a.nombre)}"`,
      `Content-Disposition: attachment; filename="${nombreEnAscii(a.nombre)}"; filename*=UTF-8''${nombreCodificado(a.nombre)}`,
      'Content-Transfer-Encoding: base64',
      '',
      enRenglones(a.base64.replace(/\s+/g, '')),
    ].join('\r\n')),
  ]
  return [
    `To: ${b.para}`,
    `Subject: ${encabezadoCodificado(b.asunto)}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${LIMITE_DEL_MAIL}"`,
    '',
    ...partes.flatMap((p) => [`--${LIMITE_DEL_MAIL}`, p]),
    `--${LIMITE_DEL_MAIL}--`,
    '',
  ].join('\r\n')
}

/**
 * Un encabezado con tildes o "°" va como palabras codificadas (RFC 2047), de a pedazos que no corten
 * una letra a la mitad. Uno en ASCII va tal cual.
 * @param {string} texto
 * @returns {string}
 */
function encabezadoCodificado(texto) {
  if (/^[\x20-\x7e]*$/.test(texto)) return texto
  /** @type {string[]} */
  const pedazos = []
  let actual = ''
  for (const letra of texto) {
    if (utf8(actual + letra).length > 45) {
      pedazos.push(actual)
      actual = ''
    }
    actual += letra
  }
  if (actual !== '') pedazos.push(actual)
  return pedazos.map((p) => `=?UTF-8?B?${utf8EnBase64(p)}?=`).join('\r\n ')
}

/**
 * @param {string} nombre
 * @returns {string}
 */
function nombreEnAscii(nombre) {
  return nombre.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7e]|["\\]/g, '_')
}

/**
 * @param {string} nombre
 * @returns {string}
 */
function nombreCodificado(nombre) {
  return encodeURIComponent(nombre).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
}

/**
 * @param {string} base64
 * @returns {string}
 */
function enRenglones(base64) {
  return (base64.match(/.{1,76}/g) ?? ['']).join('\r\n')
}

/**
 * Los bytes UTF-8 de un texto. Apps Script no tiene TextEncoder.
 * @param {string} texto
 * @returns {number[]}
 */
function utf8(texto) {
  /** @type {number[]} */
  const bytes = []
  for (const letra of texto) {
    const c = letra.codePointAt(0) ?? 0
    if (c < 0x80) bytes.push(c)
    else if (c < 0x800) bytes.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f))
    else if (c < 0x10000) bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f))
    else bytes.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 0x3f), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f))
  }
  return bytes
}

const ALFABETO_BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

/**
 * @param {string} texto
 * @returns {string}
 */
function utf8EnBase64(texto) {
  const b = utf8(texto)
  let salida = ''
  for (let i = 0; i < b.length; i += 3) {
    const n = ((b[i] ?? 0) << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0)
    salida += ALFABETO_BASE64[(n >> 18) & 63]
    salida += ALFABETO_BASE64[(n >> 12) & 63]
    salida += i + 1 < b.length ? ALFABETO_BASE64[(n >> 6) & 63] : '='
    salida += i + 2 < b.length ? ALFABETO_BASE64[n & 63] : '='
  }
  return salida
}

// ===== lectores/calendario.js =====

/* El calendario del taller (spec 015 de semaforo-base): qué hay que hacer para que el calendario diga lo
 * mismo que la base. Lo puro: no habla con Google. Lo hace calendario.js con lo que decide esto.
 *
 * La base da las fechas de hoy en adelante, cada una con su marca ("turno-12", "vence-40", "pago-7").
 * Los eventos del robot llevan esa marca guardada adentro. Comparando las dos listas por la marca:
 *   - una fecha sin evento se crea;
 *   - un evento cuya fecha, título o descripción cambió se cambia (un turno que se pasó a otro día se
 *     mueve, no se borra y se crea: el evento sigue siendo el mismo);
 *   - un evento cuya marca la base ya no da se borra (un turno deshecho, una orden que se facturó), y
 *     también el segundo de dos eventos con la misma marca, si alguna vez quedó uno repetido.
 * Los eventos sin marca son de las personas, y el robot no los toca (RF-1504), salvo uno: el que es
 * idéntico a una fecha que el robot tiene que crear (el mismo día, título y descripción). Ése lo creó el
 * robot y Google lo cortó antes de que le pusiera la marca: en vez de crear otro igual, se le pone. */

/**
 * @typedef {{ marca: string, fecha: string, titulo: string, descripcion: string }} FechaDelCalendario
 * @typedef {FechaDelCalendario & { id: string }} EventoDelRobot
 * @typedef {{ id: string, fecha: string, titulo: string, descripcion: string }} EventoSinMarca
 * @typedef {{ crear: FechaDelCalendario[], marcar: { id: string, marca: string }[], cambiar: { id: string, fecha: FechaDelCalendario }[], borrar: string[] }} PlanDelCalendario
 */

/**
 * @param {readonly FechaDelCalendario[]} fechas lo que dice la base, de hoy en adelante
 * @param {readonly EventoDelRobot[]} eventos los eventos con la marca del robot, de hoy en adelante
 * @param {readonly EventoSinMarca[]} [sinMarca] los de día completo sin marca, de hoy en adelante
 * @returns {PlanDelCalendario}
 */
function planDelCalendario(fechas, eventos, sinMarca = []) {
  /** @type {Map<string, FechaDelCalendario>} */
  const porMarca = new Map()
  for (const f of fechas) if (!porMarca.has(f.marca)) porMarca.set(f.marca, f)

  /** @type {Set<string>} */
  const conEvento = new Set()
  /** @type {PlanDelCalendario} */
  const plan = { crear: [], marcar: [], cambiar: [], borrar: [] }
  for (const e of eventos) {
    const f = porMarca.get(e.marca)
    if (f === undefined || conEvento.has(e.marca)) {
      plan.borrar.push(e.id)
      continue
    }
    conEvento.add(e.marca)
    if (e.fecha !== f.fecha || e.titulo !== f.titulo || e.descripcion !== f.descripcion) plan.cambiar.push({ id: e.id, fecha: f })
  }
  /** @type {Set<string>} */
  const usados = new Set()
  for (const f of porMarca.values()) {
    if (conEvento.has(f.marca)) continue
    const igual = sinMarca.find((e) => !usados.has(e.id) && e.fecha === f.fecha && e.titulo === f.titulo && e.descripcion === f.descripcion)
    if (igual === undefined) {
      plan.crear.push(f)
      continue
    }
    usados.add(igual.id)
    plan.marcar.push({ id: igual.id, marca: f.marca })
  }
  return plan
}

// ===== lectores/claves.js =====

/* Lo que el robot NO guarda: claves y enlaces que inician sesión (R2, RF-502). Plan 005, fase 0.
 *
 * Vivía en barrido.js. Pasó acá, como función pura y con tests, el 2026-10-23: un mail de acceso a un
 * portal traía "*Contraseña* <la clave>", con la palabra en negrita, y la regla vieja tapaba el
 * asterisco y dejaba la clave. Se aplica a todo lo que se escribe en la planilla y en la base: el
 * cuerpo del mail y el texto de sus PDF. Los lectores leen el texto original, antes de taparlo. */

const TAPADA = '[quitada por el robot]'

/**
 * Hay compañías que mandan el usuario y la clave de su portal por mail, en texto plano. Lo que sigue
 * a "contraseña", "clave" o "password" se reemplaza, aunque entre la palabra y la clave haya
 * asteriscos, dos puntos, comillas o un guion. Se puede aplicar dos veces: lo que ya está tapado
 * queda igual.
 * @param {string} texto
 * @returns {string}
 */
function sinClaves(texto) {
  return texto.replace(
    /\b(contrase(?:ñ|n|\uFFFD)a|clave|pass(?:word)?)\b(\s*(?:provisoria|temporal|de acceso)?[\s*_:=\-"'“”]*)(?!\[quitada)[^\s*_:=\-"'“”][^\s*"'“”]*/gi,
    `$1$2${TAPADA}`,
  )
}

/**
 * Algunos avisos traen un enlace que inicia sesión en el portal de la compañía sin pedir clave
 * (cobranzas.com lo hace, con un token que dura días). Es una credencial: no se guarda (R2). Se
 * reemplaza cualquier URL que lleve un token, una sesión o una clave en sus parámetros.
 * @param {string} texto
 * @returns {string}
 */
function sinEnlacesDeSesion(texto) {
  return texto.replace(/https?:\/\/[^\s)\]"'<>]*[?&](token|session|sesion|auth|key|clave|pass\w*)=[^\s)\]"'<>]*/gi, '[enlace de acceso quitado por el robot]')
}

/**
 * Lo que se guarda de un texto: sin claves ni enlaces de sesión.
 * @param {string} texto
 * @returns {string}
 */
function paraGuardar(texto) {
  return sinClaves(sinEnlacesDeSesion(texto))
}

// ===== lectores/comun.js =====

/* Lo que comparten los lectores de avisos de pago. Spec 005 §5.3 · Plan 005, fase 0.
 *
 * Un lector por compañía, en esta carpeta, cada uno en su archivo. Todos son funciones puras:
 * reciben el mail (asunto, cuerpo y el texto de sus PDF) y devuelven lo que el aviso dice, o por
 * qué no se entendió. No usan nada de Google: vitest los corre igual que a src/dominio/, y Apps
 * Script los corre tal cual. En Apps Script todos los archivos comparten el ámbito global, por eso
 * no hay import ni export: cada archivo usa lo de éste por su nombre.
 *
 * Las reglas, que vienen de la spec:
 *  · Se guarda lo que el aviso DICE, no una conclusión (D4). Lo que no dice, queda vacío.
 *  · Ningún lector falla en silencio (RF-507): lo que no entiende vuelve con su motivo.
 *  · La plata viaja como texto ("2345678.90"), nunca como float.
 *  · Cada lector se controla solo: si el aviso trae el bruto, bruto = neto + retenciones al
 *    centavo (R6, RF-506). Si no cierra, lo leído no se da por bueno: queda como `no_cierra`, a la
 *    vista. Es la única cuenta que hace el robot, y no la guarda: sólo la usa para desconfiar.
 *
 * Cada lector tiene su versión. Cuando se corrige uno, se sube su número: así se sabe qué filas
 * leyó la versión vieja y hay que volver a leer (RF-508). */

/**
 * @typedef {{ texto: string, puntoVenta: number | null, numero: number }} FacturaCitada
 * @typedef {{
 *   factura: FacturaCitada | null, siniestro: string | null,
 *   bruto: string | null, neto: string | null
 * }} LineaAviso
 * @typedef {'ganancias' | 'iva' | 'iibb' | 'suss' | 'otro'} Impuesto
 * @typedef {{ certificado: string | null, concepto: string, impuesto: Impuesto, importe: string }} Retencion
 * @typedef {{ resultado: 'cierra' | 'no_cierra' | 'sin_bruto', detalle: string }} Control
 * @typedef {{
 *   estado: 'leido' | 'no_cierra', lector: string, version: number,
 *   tipo: 'pago' | 'retencion',
 *   op: string | null, fechaPago: string | null, neto: string | null,
 *   lineas: LineaAviso[], retenciones: Retencion[], control: Control
 * }} AvisoLeido
 * @typedef {{ estado: 'sin_lector' | 'no_entendido', lector: string | null, version: number | null, motivo: string }} AvisoNoLeido
 * @typedef {{
 *   remitente: string, asunto: string, cuerpo: string, textoPdf: string,
 *   adjuntos: string[], copia: string
 * }} Mail
 */

/* Del Mail, `adjuntos` son los nombres de los archivos, sin bajarlos: alcanzan para saber si un mail
 * trae una orden antes de gastar en Drive (spec 010, RF-1014). `copia` es el encabezado Cc tal cual
 * llega. Los lectores de avisos de pago no usan ninguno de los dos. */

/**
 * La dirección de un encabezado From: "Fulano <a@b.com>" → "a@b.com", en minúsculas.
 * @param {string} from
 * @returns {string}
 */
function direccionDe(from) {
  const m = /<([^>]+)>/.exec(from)
  return (m ? (m[1] ?? '') : from).trim().toLowerCase()
}

/**
 * Un importe como lo escriba la compañía → texto con punto decimal, sin separador de miles.
 * Acepta "2,345,678.90", "2345678.90", "1.234.567,89", "12,34" y "123 456,78" (miles con
 * espacio). Devuelve null si no es un importe.
 * Regla: si hay dos tipos de separador, el último es el decimal. Si hay uno solo, es decimal sólo
 * si aparece una vez y lo siguen exactamente dos dígitos.
 * @param {string} texto
 * @returns {string | null}
 */
function aImporte(texto) {
  const t = texto.trim().replace(/^\$\s*/, '').replace(/(\d) (?=\d{3}\b)/g, '$1')
  if (!/^\d[\d.,]*$/.test(t)) return null
  const ultimaComa = t.lastIndexOf(',')
  const ultimoPunto = t.lastIndexOf('.')
  let entero = t
  let decimales = ''
  if (ultimaComa >= 0 && ultimoPunto >= 0) {
    const sep = ultimaComa > ultimoPunto ? ultimaComa : ultimoPunto
    entero = t.slice(0, sep)
    decimales = t.slice(sep + 1)
  } else if (ultimaComa >= 0 || ultimoPunto >= 0) {
    const partes = t.split(ultimaComa >= 0 ? ',' : '.')
    const ultima = partes[partes.length - 1] ?? ''
    if (partes.length === 2 && ultima.length === 2) {
      entero = partes[0] ?? ''
      decimales = ultima
    }
  }
  entero = entero.replace(/[.,]/g, '')
  if (!/^\d+$/.test(entero) || !/^\d{0,2}$/.test(decimales)) return null
  entero = entero.replace(/^0+(?=\d)/, '')
  return decimales === '' ? entero : entero + '.' + decimales.padEnd(2, '0')
}

/**
 * Un importe que la compañía escribe siempre con punto decimal y sin miles, aunque traiga un solo
 * decimal: "123456.0", "1234.45". aImporte leería "123456.0" como miles; éste no.
 * @param {string} texto
 * @returns {string | null}
 */
function aImporteConPunto(texto) {
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(texto.trim())
  if (!m) return null
  return `${(m[1] ?? '').replace(/^0+(?=\d)/, '')}.${(m[2] ?? '').padEnd(2, '0')}`
}

/**
 * "27-08-2026", "27/08/2026" o "27.08.2026" → "2026-08-27". Las fechas de calendario son texto.
 * @param {string} texto
 * @returns {string | null}
 */
function aFecha(texto) {
  const m = /^(\d{2})[-/.](\d{2})[-/.](\d{4})$/.exec(texto.trim())
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null
}

/**
 * El texto de un PDF en un solo renglón, con los espacios normalizados. Saca también las barras
 * con que algunos extractores escapan asteriscos y guiones ("\*\*123 456,78").
 * @param {string} texto
 * @returns {string}
 */
function enUnRenglon(texto) {
  return texto.replace(/\\([*\-_])/g, '$1').replace(/\s+/g, ' ').trim()
}

/**
 * El impuesto de una retención, por cómo la nombra la compañía. Ante la duda, 'otro': mejor una
 * retención sin clasificar que una clasificada mal.
 * @param {string} concepto
 * @returns {Impuesto}
 */
function impuestoDe(concepto) {
  const c = concepto.replace(/\./g, '')
  if (/ganancias|gcias/i.test(c)) return 'ganancias'
  if (/brutos|iibb/i.test(c)) return 'iibb'
  if (/\biva\b/i.test(c)) return 'iva'
  if (/suss|1784|seguridad social|patron/i.test(c)) return 'suss'
  return 'otro'
}

/**
 * Un importe en centavos, como entero. Sólo para el control de cierre: nunca se guarda.
 * @param {string} importe con punto decimal, como lo devuelve aImporte
 * @returns {number}
 */
function centavos(importe) {
  const [entero, dec] = importe.split('.')
  return Number(entero) * 100 + Number((dec ?? '').padEnd(2, '0'))
}

/**
 * ¿El bruto que dice el aviso es lo neto más lo retenido, al centavo?
 * @param {string | null} bruto
 * @param {string | null} neto
 * @param {readonly Retencion[]} retenciones
 * @returns {Control}
 */
function controlar(bruto, neto, retenciones) {
  if (bruto === null || neto === null) return { resultado: 'sin_bruto', detalle: 'El aviso no trae el bruto: no hay contra qué controlar.' }
  const retenido = retenciones.reduce((s, r) => s + centavos(r.importe), 0)
  const diferencia = centavos(bruto) - centavos(neto) - retenido
  if (diferencia === 0) return { resultado: 'cierra', detalle: '' }
  return {
    resultado: 'no_cierra',
    detalle: `Bruto ${bruto} ≠ neto ${neto} + retenciones ${(retenido / 100).toFixed(2)}: faltan ${(diferencia / 100).toFixed(2)}.`,
  }
}

/**
 * Arma el resultado de un lector, con su control. Si no cierra, el estado lo dice.
 * @param {Omit<AvisoLeido, 'estado' | 'control'>} leido
 * @param {string | null} bruto el bruto total que dice el aviso, si lo dice
 * @returns {AvisoLeido}
 */
function conControl(leido, bruto) {
  const control = controlar(bruto, leido.neto, leido.retenciones)
  return { ...leido, estado: control.resultado === 'no_cierra' ? 'no_cierra' : 'leido', control }
}

/**
 * La suma de los brutos de las líneas, para controlar un aviso que paga varias facturas.
 * @param {readonly LineaAviso[]} lineas
 * @returns {string | null} null si alguna línea no trae bruto
 */
function brutoDeLasLineas(lineas) {
  if (lineas.length === 0 || lineas.some((l) => l.bruto === null)) return null
  const total = lineas.reduce((s, l) => s + centavos(l.bruto ?? '0'), 0)
  return (total / 100).toFixed(2)
}

/**
 * Las retenciones sin repetir: hay PDF que imprimen cada certificado dos veces (original y copia).
 * @param {readonly Retencion[]} retenciones
 * @returns {Retencion[]}
 */
function sinRepetir(retenciones) {
  const vistas = new Set()
  return retenciones.filter((r) => {
    const clave = r.certificado ?? `${r.concepto}|${r.importe}`
    if (vistas.has(clave)) return false
    vistas.add(clave)
    return true
  })
}

/**
 * @param {string} lector
 * @param {number} version
 * @param {string} motivo
 * @returns {AvisoNoLeido}
 */
function noEntendido(lector, version, motivo) {
  return { estado: 'no_entendido', lector, version, motivo }
}

// ===== lectores/cooperacion.js =====

/* Cooperación Seguros · el detalle está en el PDF de la orden de pago. Escrito el 2026-10-23: sus órdenes
 * de pago estaban sin lector.
 *
 * El mail ("Orden de Pago Nro 123456") trae dos PDF: el comprobante de retención de Ganancias y la orden.
 * De la orden se leen:
 *   "FACT.A 0002-00001234 01/08/2026 01/09/2026 100.000,00 Sin: 123 Liq: 456"   una fila por factura
 *   "Total 100.000,00 RET.GCIAS. 2.000,00 TRF BANCO … 0000123456 01/09/2026 98.000,00"
 * El primer Total es el bruto, después las retenciones, y la transferencia con su fecha es lo neto.
 * Del comprobante de retención sale su número ("… 171482 / 2026 COMPROBANTE QUE ORIGINA"). */

const VERSION_COOPERACION = 1

/**
 * @param {Mail} mail
 * @returns {AvisoLeido | AvisoNoLeido}
 */
function leerCooperacion(mail) {
  const lector = 'cooperacion'
  const v = VERSION_COOPERACION
  const t = enUnRenglon(mail.textoPdf)
  if (t === '') return noEntendido(lector, v, 'El mail no trae el PDF de la orden de pago, o no se le pudo sacar el texto.')

  const NUM = String.raw`\d[\d.]*,\d{2}`
  const filas = [...t.matchAll(new RegExp(String.raw`([A-Z][A-Z.]*?)\.?([A-C]) (\d{4})-(\d{8}) \d{2}\/\d{2}\/\d{4} \d{2}\/\d{2}\/\d{4} (${NUM})`, 'g'))]
  if (filas.length === 0) return noEntendido(lector, v, 'No encontré las facturas de la orden de pago.')
  const otroTipo = filas.find((f) => !/^FACT/.test(f[1] ?? ''))
  if (otroTipo) return noEntendido(lector, v, `Paga un comprobante "${otroTipo[1]}": todavía no sé si suma o resta.`)

  const cierre = new RegExp(String.raw`Total (${NUM}) (.*?)(?:TRF|TRANSF\w*|CHEQUE) .*? (\d{2}\/\d{2}\/\d{4}) (${NUM})`).exec(t)
  if (!cierre) return noEntendido(lector, v, 'No encontré el total y la transferencia de la orden.')

  const certificado = /C\.U\.I\.T\. ?: ?\d{11} (\d+ ?\/ ?\d{4}) COMPROBANTE QUE ORIGINA/.exec(t)
  /** @type {Retencion[]} */
  const retenciones = []
  for (const r of (cierre[2] ?? '').matchAll(new RegExp(String.raw`RET\.\s?([A-Z][A-Z.]*?)\.? (${NUM})`, 'g'))) {
    const importe = aImporte(r[2] ?? '')
    if (importe === null || centavos(importe) === 0) continue
    const nombre = r[1] ?? ''
    retenciones.push({ certificado: null, concepto: `RET.${nombre}`, impuesto: impuestoDe(nombre), importe })
  }
  // El comprobante de retención que viene en el mail es el de Ganancias: si hay una sola, es suyo.
  const deGanancias = retenciones.filter((r) => r.impuesto === 'ganancias')
  if (certificado && deGanancias.length === 1 && deGanancias[0]) deGanancias[0].certificado = (certificado[1] ?? '').replace(/\s/g, '')

  const op = /Nro\.?\s*0*(\d+)/i.exec(mail.asunto)
  return conControl({
    lector,
    version: v,
    tipo: 'pago',
    op: op ? (op[1] ?? null) : null,
    fechaPago: aFecha(cierre[3] ?? ''),
    neto: aImporte(cierre[4] ?? ''),
    lineas: filas.map((f) => ({
      factura: { texto: `${f[1]}${f[2]} ${f[3]}-${f[4]}`, puntoVenta: Number(f[3]), numero: Number(f[4]) },
      siniestro: null,
      bruto: aImporte(f[5] ?? ''),
      neto: filas.length === 1 ? aImporte(cierre[4] ?? '') : null,
    })),
    retenciones,
  }, aImporte(cierre[1] ?? ''))
}

// ===== lectores/factura-arca.js =====

/* La factura de ARCA, para armar el mail con que se manda (spec 016 de semaforo-base).
 *
 * El PDF es el de "Comprobantes en línea", pasado a texto por el mismo camino que los avisos (Drive).
 * Trae la factura tres veces (ORIGINAL, DUPLICADO, TRIPLICADO) y, en cada una:
 *   "COD. 01" (01 es Factura A; 06, Factura B; 201, Factura de Crédito Electrónica MiPyME A)
 *   "Punto de Venta: 00002 Comp. Nro: 00003285"
 *   "CUIT: 30111111111" dos veces: primero el del taller, después el de la compañía
 *   el detalle, con "SINIESTRO N° …" escrito por el taller
 *   "Importe Neto Gravado: $ 100000,00" e "Importe Total: $ 121000,00"
 *
 * Acá no se decide nada: se lee. Qué CUIT es el de la compañía, si el siniestro es el de la orden y
 * si la factura cierra, lo decide la base (fn_robot_controla_factura). Lo que no se encuentra va nulo. */

/** El código de ARCA de cada tipo de factura, y la letra con que el taller la nombra en el mail. */
const LETRA_DEL_CODIGO = { 1: 'A', 6: 'B', 11: 'C', 201: 'A', 206: 'B', 211: 'C' }

/**
 * @typedef {{ puntoVenta: number | null, numero: number | null, cuits: string[], neto: string | null,
 *             total: string | null, letra: string | null, siniestros: string[] }} FacturaLeida
 */

/**
 * @param {string} texto el texto del PDF
 * @returns {FacturaLeida}
 */
function leerFacturaArca(texto) {
  const t = enUnRenglon(texto)
  const comprobante = /Punto de Venta:?\s*(\d{1,5})\s*Comp\.?\s*Nro:?\s*(\d{1,8})/i.exec(t)
  const codigo = /\bCOD\.?\s*(\d{1,3})\b/.exec(t)
  const letra = codigo ? /** @type {Record<string, string>} */ (LETRA_DEL_CODIGO)[String(Number(codigo[1]))] ?? null : null
  const neto = /Importe Neto Gravado:?\s*\$?\s*(\d[\d.,]*)/i.exec(t)
  const total = /Importe Total:?\s*\$?\s*(\d[\d.,]*)/i.exec(t)
  return {
    puntoVenta: comprobante ? Number(comprobante[1]) : null,
    numero: comprobante ? Number(comprobante[2]) : null,
    // Con o sin guiones ("30-11111111-1"), y cada uno una vez, en el orden en que aparecen.
    cuits: sinRepetidos([...t.matchAll(/CUIT:?\s*(\d{2})-?(\d{8})-?(\d)\b/gi)].map((m) => `${m[1]}${m[2]}${m[3]}`)),
    neto: neto ? aImporte(neto[1] ?? '') : null,
    total: total ? aImporte(total[1] ?? '') : null,
    letra,
    // Lo que el taller escribió después de "siniestro": "SINIESTRO N° 900000001", "Siniestro: 12345/26".
    siniestros: sinRepetidos([...t.matchAll(/siniestro\s*(?:n(?:ro)?\s*[°º.]?|[°º])?\s*:?\s*([A-Za-z0-9][A-Za-z0-9/-]*)/gi)]
      .map((m) => (m[1] ?? '').replace(/[-/]+$/, ''))
      .filter((s) => /\d/.test(s))),
  }
}

/**
 * @param {string[]} lista
 * @returns {string[]}
 */
function sinRepetidos(lista) {
  return lista.filter((x, i) => lista.indexOf(x) === i)
}

// ===== lectores/fed-patronal.js =====

/* Federación Patronal · todo está en el cuerpo del mail, no hay PDF.
 *
 * "…con fecha 03-02-2026 hemos cursado una transferencia … por un importe de $ 1,234,567.89
 *  correspondiente al pago del egreso nro. 1000001 de la/s factura/s: Fac 2-1234 y que…"
 * y después, si hubo, una tabla de retenciones: "100001 Ret. Ganancias 20,000.10".
 *
 * El importe es lo transferido, ya descontadas las retenciones. El mail no trae el bruto, así que
 * no hay control de cierre. Un egreso puede pagar varias facturas, y entonces no dice cuánto de
 * cada una: las líneas quedan sin importe. */

const VERSION_FED_PATRONAL = 2

/**
 * @param {Mail} mail
 * @returns {AvisoLeido | AvisoNoLeido}
 */
function leerFedPatronal(mail) {
  const lector = 'fed-patronal'
  const v = VERSION_FED_PATRONAL
  const cuerpo = mail.cuerpo.replace(/\s+/g, ' ')

  const fecha = /con fecha (\d{2}-\d{2}-\d{4})/i.exec(cuerpo)
  const importe = /importe de \$\s*([\d.,]+\d)/i.exec(cuerpo)
  const egreso = /egreso nro\.?\s*(\d+)/i.exec(cuerpo)
  const tramo = /factura\/?s?:(.*?)(?: y que |$)/i.exec(cuerpo)
  if (!fecha || !importe || !tramo) return noEntendido(lector, v, 'No encontré la fecha, el importe o la lista de facturas.')

  const facturas = [...(tramo[1] ?? '').matchAll(/Fac\.?\s*(\d+)\s*-\s*(\d+)/gi)].map((m) => ({
    texto: m[0].trim(),
    puntoVenta: Number(m[1]),
    numero: Number(m[2]),
  }))
  if (facturas.length === 0) return noEntendido(lector, v, 'El mail no nombra ninguna factura con el formato "Fac 2-1234".')

  const neto = aImporte(importe[1] ?? '')
  if (neto === null) return noEntendido(lector, v, `No entiendo el importe "${importe[1]}".`)

  // La tabla de retenciones: los renglones que siguen al encabezado "… MONTO RETENIDO", hasta el
  // primero que no tenga la forma "certificado concepto importe".
  /** @type {Retencion[]} */
  const retenciones = []
  const renglones = mail.cuerpo.split(/\r?\n/)
  const encabezado = renglones.findIndex((r) => /monto retenido/i.test(r))
  for (const renglon of encabezado < 0 ? [] : renglones.slice(encabezado + 1)) {
    const r = /^\s*(\d+)\s+(.*?)\s+([\d.,]+\d)\s*$/.exec(renglon)
    if (!r) break
    const monto = aImporte(r[3] ?? '')
    if (monto === null) return noEntendido(lector, v, `No entiendo el importe de la retención "${renglon.trim()}".`)
    const concepto = (r[2] ?? '').trim()
    retenciones.push({ certificado: r[1] ?? null, concepto, impuesto: impuestoDe(concepto), importe: monto })
  }

  return conControl({
    lector,
    version: v,
    tipo: 'pago',
    op: egreso ? (egreso[1] ?? null) : null,
    fechaPago: aFecha(fecha[1] ?? ''),
    neto,
    // Con una sola factura, lo transferido es de ella. Con varias, el mail no lo reparte y acá
    // tampoco.
    lineas: facturas.map((factura) => ({ factura, siniestro: null, bruto: null, neto: facturas.length === 1 ? neto : null })),
    retenciones,
  }, null)
}

// ===== lectores/galicia.js =====

/* Galicia Seguros (y SURA, que es la misma compañía) · el aviso está en el cuerpo del mail.
 *
 * Asunto: "Seguros Galicia – Información de Pago OP 170001234" (o "SURA – … OP 1700001234 …").
 * Cuerpo: "Se acredita dentro de las 48Hs en su cuenta: $ 125.000,00
 *          Correspondientes a las facturas detalladas a continuación:
 *          00002A00001234 del 05/06/2026"                              una por factura
 * o, en vez de las facturas, "Correspondientes a la siguiente Orden de Pago: 1700001234", y el
 * detalle en el PDF adjunto, cuyo formato todavía no vimos. Ese caso se lee igual, como La Caja:
 * hubo un pago, por tanto, con esa orden; las líneas las va a dar el PDF cuando tenga lector.
 * El mail no trae el bruto ni las retenciones.
 *
 * Ojo: el asunto de "Seguros Galicia" corta el número de orden (9 dígitos de 10). Manda el del
 * cuerpo; el del asunto se usa sólo si el cuerpo no lo trae. */

const VERSION_GALICIA = 2

/**
 * @param {Mail} mail
 * @returns {AvisoLeido | AvisoNoLeido}
 */
function leerGalicia(mail) {
  const lector = 'galicia'
  const v = VERSION_GALICIA
  const cuerpo = mail.cuerpo.replace(/\s+/g, ' ')
  const importe = /en su cuenta: ?\$ ?(\d[\d.,]*\d)/i.exec(cuerpo)
  if (!importe) return noEntendido(lector, v, 'No encontré el importe ("en su cuenta: $ …").')
  const neto = aImporte(importe[1] ?? '')
  if (neto === null) return noEntendido(lector, v, `No entiendo el importe "${importe[1]}".`)

  const facturas = [...cuerpo.matchAll(/(\d{4,5}) ?([A-C]) ?(\d{8}) del (\d{2}\/\d{2}\/\d{4})/g)]
  const op = /Orden de Pago:? ?(\d+)/i.exec(cuerpo) ?? /OP:? ?(\d+)/i.exec(mail.asunto)
  const generado = /Generaci[oó]n autom[aá]tica del (\d{1,2}) (\w+) de (\d{4})/i.exec(cuerpo)

  return conControl({
    lector,
    version: v,
    tipo: 'pago',
    op: op ? (op[1] ?? null) : null,
    // El mail dice cuándo se generó el aviso, no el día exacto de la acreditación: no se inventa.
    fechaPago: generado ? fechaConMes(generado[1] ?? '', generado[2] ?? '', generado[3] ?? '') : null,
    neto,
    lineas: facturas.map((f) => ({
      factura: { texto: `${f[1]}${f[2]}${f[3]}`, puntoVenta: Number(f[1]), numero: Number(f[3]) },
      siniestro: null,
      bruto: null,
      neto: facturas.length === 1 ? neto : null,
    })),
    retenciones: [],
  }, null)
}

/**
 * "8", "Junio", "2026" → "2026-06-08".
 * @param {string} dia
 * @param {string} mes
 * @param {string} anio
 * @returns {string | null}
 */
function fechaConMes(dia, mes, anio) {
  const meses = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
  const m = meses.indexOf(mes.toLowerCase().replace('setiembre', 'septiembre')) + 1
  if (m === 0) return null
  return `${anio}-${String(m).padStart(2, '0')}-${dia.padStart(2, '0')}`
}

// ===== lectores/indice.js =====

/* A qué lector va cada mail, y el asunto de las facturas enviadas.
 *
 * Cada lector se elige por el dominio del remitente y, cuando la compañía manda más de un tipo de
 * mail desde el mismo dominio, por el asunto: así un acuse ("Ingreso de Factura") nunca pasa por
 * un lector de pagos (R3). Lo que no tiene lector se guarda igual, como `sin_lector`, y se lee el
 * día que lo tenga. La lista se arma dentro de una función, no al cargar el archivo: en Apps
 * Script los archivos se cargan en orden y los lectores están en otros archivos. */

/**
 * @returns {readonly { readonly dominio: string, readonly asunto: RegExp, readonly leer: (mail: Mail) => AvisoLeido | AcuseLeido | AvisoNoLeido }[]}
 */
function lectores() {
  return [
    // Acuses primero: un acuse nunca tiene que caer en un lector de pagos (R3).
    { dominio: 'nacion-seguros.com.ar', asunto: /ingreso de factura/i, leer: leerAcuseNacion },
    { dominio: 'flowable-managed.com', asunto: /ha sido aprobada/i, leer: leerAcuseMercantil },
    { dominio: 'allianz.com.ar', asunto: /respuesta autom|factura\s*(n|:)/i, leer: leerAcuseAllianz },
    { dominio: 'grant.com.ar', asunto: /factura n/i, leer: leerAcuseGrant },
    { dominio: 'fedpat.com.ar', asunto: /dep[oó]sito de transferencia/i, leer: leerFedPatronal },
    { dominio: 'lasegunda.com.ar', asunto: /retenciones factura/i, leer: leerLaSegunda },
    { dominio: 'lps.com.ar', asunto: /orden de pago/i, leer: leerLps },
    { dominio: 'cooperacionseguros.com.ar', asunto: /orden de pago/i, leer: leerCooperacion },
    { dominio: 'pseguros.com.ar', asunto: /[oó]rdenes de pagos?/i, leer: leerProvincia },
    { dominio: 'riouruguay.com.ar', asunto: /pago/i, leer: leerRioUruguay },
    { dominio: 'nacion-seguros.com.ar', asunto: /aviso de pago/i, leer: leerNacion },
    { dominio: 'sancristobal.com.ar', asunto: /aviso de pago/i, leer: leerSanCristobal },
    { dominio: 'sancorseguros.com', asunto: /comprobante de pago/i, leer: leerSancor },
    { dominio: 'galiciaseguros.com.ar', asunto: /informaci[oó]n de pago/i, leer: leerGalicia },
    { dominio: 'triunfoseguros.com', asunto: /notificaci[oó]n de pago/i, leer: leerTriunfo },
    // "Acceso a Caja de Ahorro…" es un cambio de clave, no un pago.
    { dominio: 'cobranzas.com', asunto: /novedad de caja de ahorro/i, leer: leerLaCaja },
  ]
}

/**
 * Lee un mail con el lector de su compañía. Si no hay lector, lo dice.
 * @param {Mail} mail
 * @returns {AvisoLeido | AcuseLeido | AvisoNoLeido}
 */
function leerAviso(mail) {
  const direccion = direccionDe(mail.remitente)
  const dominio = direccion.slice(direccion.indexOf('@') + 1)
  for (const l of lectores()) {
    const deEseDominio = dominio === l.dominio || dominio.endsWith('.' + l.dominio)
    if (deEseDominio && l.asunto.test(mail.asunto)) return l.leer(mail)
  }
  return { estado: 'sin_lector', lector: null, version: null, motivo: `Todavía no hay lector para ${direccion} con ese asunto.` }
}

/* Facturas enviadas · el asunto estándar del taller: "factura n°3567 siniestro n°900000000001", u
 * "orden de compra n°…" en vez de siniestro. Una respuesta o un reenvío ("Re:", "RV:", "Fwd:")
 * no es un envío nuevo. */

/**
 * @typedef {{ tipo: 'envio' | 'respuesta', factura: number, siniestro: string | null, ordenCompra: string | null }} AsuntoEnvio
 */

/**
 * @param {string} asunto
 * @returns {AsuntoEnvio | null}
 */
function leerAsuntoEnvio(asunto) {
  // "factura n°3567", y también como se escribió a mano alguna vez: "Factura: 3567", "Factura : 3567",
  // "factura °3110", "FACTURA N° 3585", "Factura 3308", "factura de crédito electrónica n°045".
  const factura = /factura\s*(?:de\s+cr[eé]dito\s+electr[oó]nica\s*)?(?:n(?:ro)?\s*[°º.]?|[°º])?\s*:?\s*(\d+)/i.exec(asunto)
  if (!factura) return null
  // "siniestro n°…", "Siniestro: …", "Siniestro …", con o sin espacio antes del número.
  const siniestro = /siniestro\s*(?:n(?:ro)?\s*[°º.]?|[°º])?\s*:?\s*([A-Za-z0-9][^\s]*)/i.exec(asunto)
  const orden = /orden de compra\s*n\s*[°º.]?\s*(\S+)/i.exec(asunto)
  return {
    tipo: /^\s*(re|rv|fw|fwd|reenv\w*)\s*:/i.test(asunto) || /^\s*\[[^\]]*\]\s*(re|rv)\s*:/i.test(asunto) ? 'respuesta' : 'envio',
    factura: Number(factura[1]),
    siniestro: siniestro ? (siniestro[1] ?? null) : null,
    ordenCompra: orden ? (orden[1] ?? null) : null,
  }
}

// ===== lectores/la-caja.js =====

/* La Caja (Caja de Ahorro y Seguro S.A.) · avisa por cobranzas.com, y el aviso casi no dice nada.
 *
 * "Usted tiene una novedad en un pago de Caja de Ahorro y Seguro S.A.
 *  Número de Liquidación | 100000000000001
 *  Fecha de Disponibilidad | 24/08/2026"
 * No trae importe ni facturas: eso está en el portal de cobranzas.com, y lo que dice un portal lo
 * carga una persona (N1). El lector anota que hubo un pago, con su número y su fecha, para que
 * nadie tenga que acordarse de entrar a mirar. Experta, que tiene otro CUIT, puede usar el mismo
 * portal: el aviso no dice de cuál de las dos es, salvo por el nombre del asunto. */

const VERSION_LA_CAJA = 1

/**
 * @param {Mail} mail
 * @returns {AvisoLeido | AvisoNoLeido}
 */
function leerLaCaja(mail) {
  const lector = 'la-caja'
  const v = VERSION_LA_CAJA
  const cuerpo = mail.cuerpo.replace(/[|\s]+/g, ' ')
  const liquidacion = /N[uú]mero de Liquidaci[oó]n (\d+)/i.exec(cuerpo)
  if (!liquidacion) return noEntendido(lector, v, 'No encontré el número de liquidación.')
  const disponible = /Fecha de Disponibilidad (\d{2}\/\d{2}\/\d{4})/i.exec(cuerpo)

  return conControl({
    lector,
    version: v,
    tipo: 'pago',
    op: liquidacion[1] ?? null,
    fechaPago: disponible ? aFecha(disponible[1] ?? '') : null,
    neto: null,
    lineas: [],
    retenciones: [],
  }, null)
}

// ===== lectores/la-segunda.js =====

/* La Segunda · el número de factura está en el asunto, y las retenciones en el PDF.
 *
 * "Envío de Retenciones Factura/s Nro. 1234". Es el mail de los certificados de retención que se
 * generan al pagar: nombra la factura (nivel N3). El número viene sin punto de venta ni tipo.
 *
 * Versión 3 (spec 014): lee las retenciones del PDF. Trae un certificado por impuesto, separados por
 * una raya de guiones, y el nombre de cada uno va ANTES de su raya, al final del certificado anterior:
 *   RETENCION I.V.A.
 *   -----------------------------
 *   00-0001-123456            el número de certificado
 *   15/10/2026                la fecha
 *   … la compañía, el taller, sus domicilios y CUIT …
 *   FACTURA 1234
 *   500000.00                 la base: el total de la factura
 *   69421.49                  lo retenido
 *   OP. Nº 1234567
 *   RETENCION GANANCIAS       el nombre del certificado que sigue
 * Los importes van con punto decimal y sin miles. El PDF no dice lo que se transfirió: el bruto y el
 * neto de los renglones quedan nulos, como en la versión 2. Sin texto de PDF, se lee sólo el asunto;
 * con texto que no tiene esa forma, el lector lo dice. */

const VERSION_LA_SEGUNDA = 3

/**
 * @param {Mail} mail
 * @returns {AvisoLeido | AvisoNoLeido}
 */
function leerLaSegunda(mail) {
  const lector = 'la-segunda'
  const v = VERSION_LA_SEGUNDA
  const m = /Factura\/?s?\s+Nro\.?\s*([\d\s,;/y-]+)/i.exec(mail.asunto)
  if (!m) return noEntendido(lector, v, 'El asunto no tiene la forma "Envío de Retenciones Factura/s Nro. 1234".')

  const numeros = [...(m[1] ?? '').matchAll(/\d+/g)].map((n) => n[0])
  if (numeros.length === 0) return noEntendido(lector, v, 'El asunto no trae ningún número de factura.')

  const certificados = certificadosLaSegunda(mail.textoPdf)
  if (typeof certificados === 'string') return noEntendido(lector, v, certificados)

  const ops = [...new Set(certificados.map((c) => c.op))]
  return conControl({
    lector,
    version: v,
    tipo: 'retencion',
    op: ops.length === 1 ? (ops[0] ?? null) : null,
    fechaPago: certificados[0]?.fecha ?? null,
    neto: null,
    lineas: numeros.map((n) => ({ factura: { texto: n, puntoVenta: null, numero: Number(n) }, siniestro: null, bruto: null, neto: null })),
    retenciones: sinRepetir(certificados.map((c) => c.retencion)),
  }, null)
}

/**
 * Los certificados del PDF, o por qué no se pudieron leer. Sin texto de PDF, ninguno.
 * @param {string} textoPdf
 * @returns {{ retencion: Retencion, fecha: string | null, op: string }[] | string}
 */
function certificadosLaSegunda(textoPdf) {
  if (textoPdf.trim() === '') return []
  const partes = textoPdf.split(/-{10,}/)
  if (partes.length < 2) return 'El PDF no tiene la forma de los certificados de La Segunda (no hay rayas entre certificados).'
  /** @type {{ retencion: Retencion, fecha: string | null, op: string }[]} */
  const certificados = []
  for (let i = 1; i < partes.length; i++) {
    // El nombre es lo que queda después del renglón "OP. Nº" del certificado anterior (sin la marca con
    // que el robot junta dos PDF del mismo mail).
    const anterior = (partes[i - 1] ?? '').replace(/-+\s*siguiente PDF\s*-+/gi, ' ')
    const fin = [...anterior.matchAll(/OP\.?\s*N[º°o]?\.?\s*\d+/gi)].pop()
    const concepto = enUnRenglon(fin === undefined ? anterior : anterior.slice((fin.index ?? 0) + fin[0].length))
    const bloque = partes[i] ?? ''
    // El número de certificado es el primer renglón después de la raya: si no está ahí, no se busca más
    // abajo, donde hay CUIT con la misma forma.
    const primero = bloque.split(/\r?\n/).map((r) => r.trim()).find((r) => r !== '') ?? ''
    const certificado = /^(\d+-\d+-\d+)$/.exec(primero)
    const fecha = /\b(\d{2}\/\d{2}\/\d{4})\b/.exec(bloque)
    const factura = /FACTURA\s+(\d+)\s+(\d+(?:\.\d{1,2})?)\s+(\d+(?:\.\d{1,2})?)\s+OP\.?\s*N[º°o]?\.?\s*(\d+)/i.exec(enUnRenglon(bloque))
    if (concepto === '' || !certificado || !factura) {
      return `No pude leer el certificado ${i} del PDF: le falta el nombre, el número o el renglón "FACTURA … OP. Nº …".`
    }
    if ((bloque.match(/FACTURA\s+\d+/gi) ?? []).length > 1) {
      return `El certificado ${i} nombra más de una factura: todavía no sé leer cómo reparte lo retenido.`
    }
    const importe = aImporteConPunto(factura[3] ?? '')
    if (importe === null) return `No entiendo el importe retenido del certificado ${i}.`
    certificados.push({
      retencion: { certificado: certificado[1] ?? null, concepto, impuesto: impuestoDe(concepto), importe },
      fecha: fecha ? aFecha(fecha[1] ?? '') : null,
      op: factura[4] ?? '',
    })
  }
  return certificados
}

// ===== lectores/lps.js =====

/* La Perseverancia Seguros (LPS) · el detalle está en el PDF de la orden de pago.
 *
 * El PDF trae la orden y, a continuación, un certificado por impuesto. De la orden se leen:
 *   "Fecha Tipo y Nro.Comprobante Imp.Cancelado Cotiz. …
 *    01/01/2026 FS - A / 00002 / 1234 100.000,00 1,0000 $"     una fila por factura, con su bruto
 *   "SUBTOTAL 100.000,00 RET.GANANCIAS 2.000,00 RET.I.V.A. … TOTAL 80.000,00"
 * SUBTOTAL es el bruto, TOTAL lo transferido, y en el medio las retenciones. Los certificados
 * repiten lo mismo con más detalle; no se leen, para no contar dos veces.
 *
 * Versión 2 (2026-10-23): desde mayo de 2026 el PDF trae la tabla de otra forma, y la versión 1 no la
 * encontraba: esas órdenes quedaban sin entender. Los espacios del comprobante cambiaron
 * ("FS -A / 00002/ 3553") y el cierre trae primero los nombres y después los importes:
 *   "SUBTOTAL RET.GANANCIAS RET.I.V.A. … RET. MEDICOS 100.000,00 2.000,00 16.800,00 … 0,00
 *    RET.TASA LOCAL 0,00 TOTAL 80.000,00"
 * Se leen las dos formas. */

const VERSION_LPS = 2

/**
 * @param {Mail} mail
 * @returns {AvisoLeido | AvisoNoLeido}
 */
function leerLps(mail) {
  const lector = 'lps'
  const v = VERSION_LPS
  const t = enUnRenglon(mail.textoPdf)
  if (t === '') return noEntendido(lector, v, 'El mail no trae el PDF de la orden de pago, o no se le pudo sacar el texto.')

  const filas = [...t.matchAll(/(\d{2}\/\d{2}\/\d{4}) ([A-Z]{1,3}) ?- ?([A-C]) ?\/ ?(\d+) ?\/ ?(\d+) (\d[\d.]*,\d{2}) 1,0000/g)]
  if (filas.length === 0) return noEntendido(lector, v, 'No encontré la tabla de comprobantes cancelados.')
  const otroTipo = filas.find((f) => !(f[2] ?? '').startsWith('F'))
  if (otroTipo) return noEntendido(lector, v, `Cancela un comprobante de tipo "${otroTipo[2]}": todavía no sé si suma o resta.`)

  const cierre = cierreLps(t)
  if (cierre === null) return noEntendido(lector, v, 'No encontré el SUBTOTAL y el TOTAL de la orden.')

  /** @type {Retencion[]} */
  const retenciones = []
  for (const [nombre, texto] of cierre.retenciones) {
    const importe = aImporte(texto)
    if (importe === null || centavos(importe) === 0) continue
    retenciones.push({ certificado: null, concepto: `RET.${nombre}`, impuesto: impuestoDe(nombre), importe })
  }

  // Un número de orden todo en ceros no es un número: se busca en el PDF.
  const op = /N[uú]mero:?\s*0*([1-9]\d*)/i.exec(mail.asunto) ?? /Afectado a la OP:?\s*0*(\d+)/i.exec(t)
  const fecha = /Fecha ?: ?(\d{2}\/\d{2}\/\d{4})/.exec(t)

  return conControl({
    lector,
    version: v,
    tipo: 'pago',
    op: op ? (op[1] ?? null) : null,
    fechaPago: fecha ? aFecha(fecha[1] ?? '') : null,
    neto: aImporte(cierre.total),
    lineas: filas.map((f) => ({
      factura: { texto: `${f[2]} ${f[3]} ${f[4]}-${f[5]}`, puntoVenta: Number(f[4]), numero: Number(f[5]) },
      siniestro: null,
      bruto: aImporte(f[6] ?? ''),
      neto: filas.length === 1 ? aImporte(cierre.total) : null,
    })),
    retenciones,
  }, aImporte(cierre.subtotal))
}

/**
 * El cierre de la orden: el bruto (SUBTOTAL), cada retención con su nombre, y lo transferido (TOTAL).
 * Lee la forma vieja, con cada importe después de su nombre, y la nueva, con todos los nombres primero.
 * @param {string} t el PDF en un renglón
 * @returns {{ subtotal: string, retenciones: [string, string][], total: string } | null}
 */
function cierreLps(t) {
  const NUM = String.raw`\d[\d.]*,\d{2}`
  const nueva = new RegExp(String.raw`SUBTOTAL ((?:RET\.\s?[A-Z][A-Z.]* )+)((?:${NUM} ?)+)(.*?)(?<![A-Z.])TOTAL (${NUM})`).exec(t)
  if (nueva) {
    const nombres = [...(nueva[1] ?? '').matchAll(/RET\.\s?([A-Z][A-Z.]*)/g)].map((m) => m[1] ?? '')
    const importes = (nueva[2] ?? '').trim().split(' ')
    if (importes.length === nombres.length + 1) {
      /** @type {[string, string][]} */
      const retenciones = nombres.map((n, i) => [n, importes[i + 1] ?? ''])
      for (const r of (nueva[3] ?? '').matchAll(new RegExp(String.raw`RET\.\s?([A-Z][A-Z. ]*?) (${NUM})`, 'g'))) retenciones.push([(r[1] ?? '').trim(), r[2] ?? ''])
      return { subtotal: importes[0] ?? '', retenciones, total: nueva[4] ?? '' }
    }
  }
  const vieja = new RegExp(String.raw`SUBTOTAL (${NUM}) (.*?)(?<![A-Z.])TOTAL (${NUM})`).exec(t)
  if (!vieja) return null
  /** @type {[string, string][]} */
  const retenciones = [...(vieja[2] ?? '').matchAll(new RegExp(String.raw`RET\.\s?([A-Z][A-Z. ]*?) (${NUM})`, 'g'))].map((r) => [(r[1] ?? '').trim(), r[2] ?? ''])
  return { subtotal: vieja[1] ?? '', retenciones, total: vieja[3] ?? '' }
}

// ===== lectores/nacion.js =====

/* Nación Seguros · el detalle está en el PDF de la orden de pago.
 *
 * La orden tiene una tabla con una fila por comprobante, y cada fila trae todo junto:
 *   "Factura A 0002-00001234 01000000/1 01/02/2026 10,000.00                         bruto
 *    Retención Impto a las Gcias-LOCAC-NAC Cert: 0000-2026-000001 - 200.00           una por impuesto
 *    Retención IVA-GRAL-NAC Cert: 0000-2026-000003 - 1,600.00
 *    8,000.00"                                                                       neto de esa factura
 * Los certificados que vienen después repiten lo mismo; no se leen, para no contar dos veces.
 *
 * Ojo: Nación también manda "Ingreso de Factura N° X", que es un acuse y no un pago (R3). Ese
 * mail no pasa por acá: este lector sólo lee los avisos de pago (ver indice.js). */

const VERSION_NACION = 1

/**
 * @param {Mail} mail
 * @returns {AvisoLeido | AvisoNoLeido}
 */
function leerNacion(mail) {
  const lector = 'nacion'
  const v = VERSION_NACION
  const t = enUnRenglon(mail.textoPdf)
  if (t === '') return noEntendido(lector, v, 'El mail no trae el PDF de la orden de pago, o no se le pudo sacar el texto.')

  const tabla = /Bruto Neto (.*?) Total ARS/.exec(t)
  if (!tabla) return noEntendido(lector, v, 'No encontré la tabla de comprobantes de la orden.')

  const filas = (tabla[1] ?? '').split(/ (?=(?:Factura|Nota de Cr[eé]dito|Nota de D[eé]bito) [A-C] \d{4}-\d{8})/)
  /** @type {LineaAviso[]} */
  const lineas = []
  /** @type {Retencion[]} */
  const retenciones = []
  for (const fila of filas) {
    const f = /^(Factura|Nota de Cr[eé]dito|Nota de D[eé]bito) ([A-C]) (\d{4})-(\d{8}) \S+ \d{2}\/\d{2}\/\d{4} (\d[\d,]*\.\d{2})/.exec(fila)
    if (!f) return noEntendido(lector, v, `No entiendo esta fila de la orden: "${fila.slice(0, 80)}".`)
    if (f[1] !== 'Factura') return noEntendido(lector, v, `La orden incluye una ${f[1]}: todavía no sé si suma o resta.`)
    for (const r of fila.matchAll(/Retenci[oó]n (.+?) Cert: ?([\d-]+) - (\d[\d,]*\.\d{2})/g)) {
      const concepto = r[1] ?? ''
      retenciones.push({ certificado: r[2] ?? null, concepto, impuesto: impuestoDe(concepto), importe: aImporte(r[3] ?? '') ?? '' })
    }
    const montos = [...fila.matchAll(/(\d[\d,]*\.\d{2})/g)]
    lineas.push({
      factura: { texto: `${f[1]} ${f[2]} ${f[3]}-${f[4]}`, puntoVenta: Number(f[3]), numero: Number(f[4]) },
      siniestro: null,
      bruto: aImporte(f[5] ?? ''),
      neto: aImporte(montos[montos.length - 1]?.[1] ?? ''),
    })
  }
  if (retenciones.some((r) => r.importe === '')) return noEntendido(lector, v, 'No entiendo el importe de alguna retención.')

  const neto = /Importe Moneda Pago ?: ?(\d[\d,]*\.\d{2})/.exec(t)
  const op = /Orden de Pago Nro\.? ?: ?(\d+)/.exec(t)
  const fecha = /Datos del Pago .*?(\d{2}\/\d{2}\/\d{4})/.exec(t)

  return conControl({
    lector,
    version: v,
    tipo: 'pago',
    op: op ? (op[1] ?? null) : null,
    fechaPago: fecha ? aFecha(fecha[1] ?? '') : null,
    neto: neto ? aImporte(neto[1] ?? '') : null,
    lineas,
    retenciones,
  }, brutoDeLasLineas(lineas))
}

// ===== lectores/ordenes-para-confirmar.js =====

/* Las órdenes que manda una persona: entran para confirmar. Spec 010 de semaforo-base, RF-1014.
 *
 * Un perito, un analista o un estudio mandan la orden desde su casilla, sin formato fijo. El robot no
 * puede leerlas como a las de Orion, pero sí reconocer las que *parecen* una orden: el remitente o
 * alguien en copia es de una aseguradora o de un estudio conocido, y el mail trae un PDF con nombre de
 * orden ("ord rep", "orden de trabajo", "informe orden trabajo", "OT_…"). Ésas suben a la base
 * marcadas para confirmar: una persona dice con un toque si es una orden o no, y hasta entonces no
 * cuentan para los avisos. Así llegó la orden que nadie vio vencer (auditoría del 2026-10-19).
 *
 * Los dominios no se escriben acá: viven en la pestaña dominios_ordenes de la planilla. En el código
 * están sólo los de las compañías a las que el taller factura, que el robot suma solo a la pestaña. Los
 * estudios y los peritos se agregan allá: son datos del negocio, y este repo es público. */

/* Los dominios de las compañías a las que el taller les facturó desde el 1/1/2025, con el nombre EXACTO
 * de su ficha en la base: la base busca la compañía por ese nombre. El robot suma a la pestaña los que
 * todavía no ofreció, una sola vez: uno que se borra de la pestaña no vuelve (barrido.js). */
/** @type {readonly (readonly [string, string])[]} */
const DOMINIOS_ORDENES_INICIALES = [
  ['lps.com.ar', 'LPS'],
  ['mapfre.com.ar', 'Mapfre'],
  ['pseguros.com.ar', 'Provincia'],
  ['victoria.com.ar', 'Victoria'],
  ['cooperacionseguros.com.ar', 'Cooperación'],
  ['nacion-seguros.com.ar', 'Nación'],
  ['sancorseguros.com', 'Sancor'],
  ['sancristobal.com.ar', 'San Cristóbal'],
  ['riouruguay.com.ar', 'Río Uruguay'],
  ['lasegunda.com.ar', 'La Segunda'],
  ['allianz.com.ar', 'Allianz'],
  ['fedpat.com.ar', 'Federación Patronal'],
  ['lamercantil.com.ar', 'Mercantil Andina'],
  ['triunfoseguros.com', 'Triunfo'],
  // Los que faltaban, al cruzar con las facturas emitidas desde el 1/1/2025 (2026-10-21).
  ['segurosrivadavia.com', 'Rivadavia'],
  ['lacaja.com.ar', 'La Caja'],
  ['zurich.com', 'Zurich'],
  ['experta.com.ar', 'Experta'],
  ['galiciaseguros.com.ar', 'Galicia'],
  ['sanjorge-sa.com.ar', 'San Jorge (concesionaria)'],
]

/* Los correos que usa cualquiera. Si alguien los agregara a la pestaña, el robot traería los PDF de
 * medio mundo, y los del propio taller: se ignoran. Un perito con casilla de Gmail no entra por acá. */
const DOMINIOS_DE_TODOS = ['gmail.com', 'googlemail.com', 'hotmail.com', 'hotmail.com.ar', 'outlook.com', 'outlook.com.ar',
  'live.com', 'live.com.ar', 'yahoo.com', 'yahoo.com.ar', 'icloud.com', 'fibertel.com.ar', 'speedy.com.ar']

/* Un PDF con nombre de orden. Los que se vieron en el último año: "ord rep.pdf", "Ord. Rep. 123.pdf",
 * "orden_trabajo.pdf", "Orden de reparación.pdf", "informeOrdenTrabajo.pdf", "OT_123_456.pdf",
 * "OT 123.pdf", "O.T. 123.pdf", "04-07330 ORDEN.pdf" (así los nombran los peritos de Victoria),
 * "Orden actualizada.pdf", "Orden 123.pdf". */
const ADJUNTO_DE_ORDEN = /ord(?:en)?[ _.-]*(?:de[ _-]?)?(?:rep|trabajo|mano)|informe ?orden ?trabajo|^OT_|^o\.?\s?t\.?[\s_-]*\d|(?:^|[\s_-])orden(?:[\s_-]+actualizada)?(?:[\s_-]+\d+)?\.pdf$/i

/* Una orden de pago, de compra o un certificado tampoco es una orden de trabajo, aunque diga "orden". */
const ADJUNTO_QUE_NO_ES_ORDEN = /pago|compra|certificado|retenci/i

/* El PDF de una orden de La Mercantil hecha a mano trae la TASACIÓN en el nombre, no el siniestro:
 * "Orden_Reparacion_540194.pdf", "Orden_Mano_Obra_480093.pdf". */
const ADJUNTO_CON_TASACION = /^orden_(?:reparacion|mano_obra)_(\d+)/i

/**
 * La pestaña dominios_ordenes (o la lista inicial) como mapa dominio → compañía. Acepta un "@"
 * delante, o un mail entero ("perito@estudio.example" vale por "estudio.example"). La compañía
 * vacía queda null: un estudio que trabaja para varias; la persona la elige al confirmar.
 * @param {readonly (readonly unknown[])[]} filas
 * @returns {Map<string, string | null>}
 */
function dominiosDeOrdenes(filas) {
  /** @type {Map<string, string | null>} */
  const dominios = new Map()
  for (const f of filas) {
    // Lo que se copia de Gmail viene como "Nombre <perito@estudio.example>": vale la dirección.
    const escrito = String(f[0] ?? '').trim().toLowerCase()
    const entre = /<([^<>]+)>/.exec(escrito)
    const direccion = entre ? (entre[1] ?? '').trim() : escrito
    const dominio = direccion.slice(direccion.lastIndexOf('@') + 1)
    if (!/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(dominio) || DOMINIOS_DE_TODOS.includes(dominio)) {
      if (escrito !== '') console.log(`dominios_ordenes: se ignora "${escrito}" (no es un dominio, o es de un correo de todos).`)
      continue
    }
    const compania = String(f[1] ?? '').trim()
    dominios.set(dominio, compania === '' ? null : compania)
  }
  return dominios
}

/**
 * ¿Parece una orden mandada por una persona? Si sí, vuelve para confirmar (aConfirmar: true).
 * @param {Mail} mail
 * @param {ReadonlyMap<string, string | null>} dominios
 * @returns {OrdenLeida | null}
 */
function leerOrdenParaConfirmar(mail, dominios) {
  const deOrden = mail.adjuntos.filter((n) => /\.pdf$/i.test(n) && ADJUNTO_DE_ORDEN.test(n) && !ADJUNTO_QUE_NO_ES_ORDEN.test(n))
  const adjunto = deOrden[0]
  if (adjunto === undefined) return null

  // El remitente primero, después la copia. Un dominio conocido sin compañía (un estudio) cuenta
  // para reconocer la orden; la compañía la da el primero que la sepa.
  /** @type {(string | null)[]} */
  const companias = []
  for (const direccion of [...direccionesDe(mail.remitente), ...direccionesDe(mail.copia)]) {
    const compania = companiaDelDominio(direccion, dominios)
    if (compania !== undefined) companias.push(compania)
  }
  if (companias.length === 0) return null

  const tasacion = ADJUNTO_CON_TASACION.exec(adjunto)
  // Un mail con varias órdenes (un PDF por siniestro) entra una vez, con el primer número; quien la
  // confirma tiene que saber que hay más.
  const numeros = [...new Set(deOrden.map(numeroDelAdjunto).filter((n) => n !== null))]
  return {
    tipo: 'orden',
    plataforma: 'otra',
    compania: companias.find((c) => c !== null) ?? null,
    siniestro: siniestroDeUnaPersona(mail, adjunto),
    patente: patenteDe(mail.asunto),
    vehiculo: null,
    perito: null,
    peritoMail: null,
    // El PDF de una persona no tiene un formato conocido: el monto queda vacío antes que equivocado.
    monto: null,
    ...franquiciaYRepuestos(mail.cuerpo),
    referencia: tasacion ? `Tasación ${tasacion[1] ?? ''}` : null,
    nota: numeros.length > 1 ? `El mail trae ${deOrden.length} órdenes: ${deOrden.join(', ')}` : null,
    aConfirmar: true,
    lector: `ordenes v${VERSION_ORDENES}`,
  }
}

/**
 * El siniestro de una orden mandada por una persona, de lo más seguro a lo menos:
 *  1. rotulado en el asunto ("Siniestro 123", "Stro. N° 12/3", "Siniestro/Carpeta: 123/1");
 *  2. el número que abre el asunto, como lo escribe Provincia ("RE: 1234567 PEREZ INVENTADO");
 *  3. un tramo de 8 o más dígitos entre guiones, como el asunto viejo de La Mercantil reenviado;
 *  4. rotulado en el texto del PDF;
 *  5. un número del nombre del PDF, separado por bordes (nunca un pedazo de un código largo), salvo
 *     el de los PDF de La Mercantil, que es la tasación.
 * Si nada, null: la orden entra igual para confirmar, y la persona completa el número.
 * @param {Mail} mail
 * @param {string} adjunto
 * @returns {string | null}
 */
function siniestroDeUnaPersona(mail, adjunto) {
  const asunto = mail.asunto
  const rotulado = siniestroRotulado(asunto)
  if (rotulado !== null) return rotulado
  const abre = /^(?:(?:re|rv|fwd?|reenv\w*)\s*:\s*)*(\d{6,})\b/i.exec(asunto)
  if (abre?.[1]) return abre[1]
  const tramo = /(?:^|\s[–—-]\s)(\d{8,})(?=\s[–—-]\s|\s*$)/.exec(asunto)
  if (tramo?.[1]) return tramo[1]
  const enElPdf = siniestroRotulado(mail.textoPdf)
  if (enElPdf !== null) return enElPdf
  return ADJUNTO_CON_TASACION.test(adjunto) ? null : numeroDelAdjunto(adjunto)
}

/**
 * Un número de 6 o más dígitos del nombre de un PDF, separado por bordes: "ord rep 123456.pdf" da
 * 123456; "3f2a…-123456789abc-77-informe.pdf" no da nada (es un código, no un siniestro).
 * @param {string} nombre
 * @returns {string | null}
 */
function numeroDelAdjunto(nombre) {
  const m = /(?:^|[\s_-])(\d{6,})(?=[\s_.-]|$)/.exec(nombre.replace(/\.pdf$/i, ''))
  return m ? (m[1] ?? null) : null
}

/**
 * Las direcciones de un encabezado From o Cc, en minúsculas. Por las direcciones y no por las comas:
 * un nombre puede llevar una ("Perez, Juan" <jp@ejemplo.com>). El nombre visible no cuenta, aunque
 * parezca un mail: '"analista@lps.com.ar" <alguien@gmail.com>' es de gmail.com, no de lps.com.ar.
 * @param {string} encabezado
 * @returns {string[]}
 */
function direccionesDe(encabezado) {
  const sinNombres = encabezado.replace(/"(?:[^"\\]|\\.)*"/g, '')
  const entre = [...sinNombres.matchAll(/<([^<>]+)>/g)].map((m) => m[1] ?? '')
  const sueltas = sinNombres.replace(/<[^<>]*>/g, ' ').match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g) ?? []
  return [...entre, ...sueltas].map((d) => d.trim().toLowerCase()).filter((d) => d.includes('@'))
}

/**
 * La compañía del dominio de una dirección, si el dominio (o uno del que es subdominio) está en la
 * lista. undefined si no está; null si está, pero sin compañía.
 * @param {string} direccion
 * @param {ReadonlyMap<string, string | null>} dominios
 * @returns {string | null | undefined}
 */
function companiaDelDominio(direccion, dominios) {
  const dominio = direccion.slice(direccion.lastIndexOf('@') + 1)
  for (const [d, compania] of dominios) {
    if (dominio === d || dominio.endsWith(`.${d}`)) return compania
  }
  return undefined
}

// ===== lectores/ordenes.js =====

/* Las órdenes de trabajo que llegan por mail. Spec 010 de semaforo-base.
 *
 * Las casillas automáticas, cuyas órdenes entran solas (RF-1005, RF-1015):
 *
 *  · Orion, que usan varias compañías. Hoy manda desde sistemas@mg.sistema-orion.com; antes, desde
 *    sistema.orion@cesvi.com.ar y sistemas@mg.cesvi.com.ar, a veces con "[EXTERNO]" delante del
 *    asunto. El asunto lo dice casi todo:
 *      "Orden De Trabajo <COMPAÑÍA-CON-GUIONES>-<SINIESTRO><VEHÍCULO>-<PATENTE>-<PERITO>"
 *    El número de siniestro va pegado al vehículo, sin separador: se corta donde empieza la marca.
 *    El monto viene en el PDF adjunto. Una anulación llega con el mismo asunto, y el cuerpo dice
 *    "dejar sin efecto" o "no dar curso".
 *  · La Mercantil, en dos formatos de asunto:
 *      hoy (…flowable-managed.com):
 *        "Orden de reparación – Siniestro N – Tasación N – Dominio X"
 *        "Anulación de Orden de reparación – Siniestro: N – Tasación N – Dominio: X"
 *      antes (no-responder@lamercantil.com.ar), sin rótulos:
 *        "Orden de reparación – <ASEGURADO> – <SINIESTRO> – <PATENTE>"
 *    El perito y su mail vienen en el cuerpo; el monto queda en su portal.
 *  · Nación, por el sistema Valua (avisos@sistemavalua.info), con plantilla fija:
 *      "ORDEN DE TRABAJO - NACION SEGUROS *STRO Nro N". El monto, en el PDF.
 *  · Cooperación, desde la casilla de su inspector (…@cooperacionseguros.com.ar):
 *      "ORDEN DE TRABAJO - STRO N/N …"
 *
 * Lo que manda una persona (un perito, un estudio) no tiene formato fijo: lo reconoce
 * ordenes-para-confirmar.js, y entra para confirmar (RF-1014).
 *
 * Se parecen y no son órdenes (auditoría del 2026-10-19): las órdenes de pago, las de compra de
 * repuestos ("Orden de compra"; en Cooperación, "ORDEN - Siniestro"), y la "Actualización de estado"
 * y el "Aviso de Conformidad" de La Mercantil.
 *
 * Lo que lee entra solo a la base (RF-1005, enmendado el 2026-10-18: nadie las carga a mano). Por
 * eso, ante la duda, deja el campo vacío antes que adivinar: un monto vacío se completa, uno
 * equivocado pasa desapercibido. */

/* El tipo Mail está en comun.js: en Apps Script todos los archivos comparten el ámbito. */

/**
 * @typedef {{
 *   readonly tipo: 'orden' | 'anulacion',
 *   readonly plataforma: 'orion' | 'mercantil' | 'nacion' | 'cooperacion' | 'grant' | 'otra',
 *   readonly compania: string | null,
 *   readonly siniestro: string | null,
 *   readonly patente: string | null,
 *   readonly vehiculo: string | null,
 *   readonly perito: string | null,
 *   readonly peritoMail: string | null,
 *   readonly monto: string | null,
 *   readonly franquicia: string | null,
 *   readonly repuestos: string | null,
 *   readonly referencia: string | null,
 *   readonly nota: string | null,
 *   readonly aConfirmar: boolean,
 *   readonly lector: string,
 * }} OrdenLeida
 */

/* `aConfirmar` es true sólo en las que el robot adivinó (RF-1014): hasta que una persona dice que es
 * una orden, no cuenta para los avisos ni para lo autorizado. `nota` es lo que tiene que saber quien la
 * confirma y no entra en otro campo (por ejemplo, que el mail trae más de una orden). */

const VERSION_ORDENES = 9

/* Las casillas de Orion: la de hoy y las dos que usó hasta fines de 2025. */
const REMITENTES_ORION = ['sistemas@mg.sistema-orion.com', 'sistema.orion@cesvi.com.ar', 'sistemas@mg.cesvi.com.ar']

/* La casilla de Grant, el gestor de siniestros de Zurich: manda la "orden de adjudicación". */
const REMITENTE_GRANT_ZURICH = 'zurich@grant.com.ar'

/* Lo que se parece a una orden y no es, por el asunto. Vale para las casillas automáticas, que
 * deciden por el asunto. En el mail de una persona manda el adjunto: si trae un PDF con nombre de
 * orden, entra para confirmar aunque el asunto diga otra cosa (un falso positivo cuesta un toque; un
 * falso negativo se pierde). */
const NO_ES_ORDEN = /[oó]rden(?:es)? de (?:pago|compra)|actualizaci[oó]n de estado|aviso de conformidad/i

/* Cooperación pide repuestos con el asunto "ORDEN - Siniestro …" (a veces detrás de un "RE:"): es una
 * compra, no una orden de trabajo. Sólo en Cooperación: en otra compañía ese asunto puede ser una orden. */
const COMPRA_COOPERACION = /(?:^|:\s*)orden\s*[-–—]\s*siniestro/i

/* El comienzo del asunto de Orion, por compañía, y el nombre de su ficha en la base (tiene que ser
 * idéntico: la base busca la compañía por ese nombre). Una compañía que no está acá queda en la
 * planilla sin cargar, con "sin_compania": hay que sumarla a esta lista. */
const COMPANIAS_ORION = [
  ['SANCOR-COOPERATIVA-DE-SEGUROS-LTDA---CASA-CENTRAL', 'Sancor'],
  ['LA-SEGUNDA-COOP-LTDA-DE-SEGUROS-GRALES', 'La Segunda'],
  ['RÍO-URUGUAY-COOP-DE-SEGUROS-LTDA---CASA-CENTRAL', 'Río Uruguay'],
  ['RIO-URUGUAY-COOP-DE-SEGUROS-LTDA---CASA-CENTRAL', 'Río Uruguay'],
  ['SAN-CRISTÓBAL-SMSG---CASA-CENTRAL', 'San Cristóbal'],
  ['SAN-CRISTOBAL-SMSG---CASA-CENTRAL', 'San Cristóbal'],
  ['SEGUROS-BERNARDINO-RIVADAVIA-COOP-LTDA', 'Rivadavia'],
  ['PROVINCIA-SEGUROS', 'Provincia'],
  ['ALLIANZ-ARGENTINA---CÍA-DE-SEGUROS-GRALES-SA', 'Allianz'],
  ['ALLIANZ-ARGENTINA---CIA-DE-SEGUROS-GRALES-SA', 'Allianz'],
  // Zurich Aseguradora Argentina S.A.: la que antes era QBE, no Zurich Argentina.
  ['ZAASA', 'Zurich ex QBE'],
  // Las que faltaban y se encontraron al cruzar con las facturas desde el 1/1/2025 (2026-10-21).
  ['ZURICH-COMPAÑÍA-DE-SEGUROS', 'Zurich'],
  ['ZURICH-COMPANIA-DE-SEGUROS', 'Zurich'],
  ['SEGUROS-GALICIA-SA', 'Galicia'],
  // SURA pasó a ser Seguros Galicia, con el mismo CUIT: sus órdenes viejas se facturan a Galicia.
  ['SEGUROS-SURA-SA', 'Galicia'],
  ['SEGURCOOP-COOP-DE-SEGUROS-LTDA', 'Segurcoop'],
]

/* Las marcas con las que empieza el vehículo: es donde termina el número de siniestro. */
const MARCAS = ['ALFA-ROMEO', 'AUDI', 'BAIC', 'BMW', 'CHERY', 'CHEVROLET', 'CHRYSLER', 'CITROEN', 'DODGE', 'DS', 'FIAT', 'FORD',
  'HONDA', 'HYUNDAI', 'IVECO', 'JEEP', 'KIA', 'MERCEDES-BENZ', 'MERCEDES', 'MITSUBISHI', 'NISSAN', 'PEUGEOT', 'RAM',
  'RENAULT', 'SUZUKI', 'TOYOTA', 'VOLKSWAGEN', 'VW']

const PATENTE_Y_PERITO = /-([A-Z]{2}\d{3}[A-Z]{2}|[A-Z]{3}\d{3})-([A-ZÁÉÍÓÚÑ-]+)$/

/**
 * Lee una orden de trabajo. Devuelve null si el mail no es una orden (un recordatorio, un acuse, una
 * orden de pago o de compra).
 * @param {Mail} mail
 * @param {ReadonlyMap<string, string | null>} [dominios] de qué dominios se esperan órdenes de
 *   personas, con su compañía: la pestaña dominios_ordenes. Sin ella, la lista inicial.
 * @returns {OrdenLeida | null}
 */
function leerOrden(mail, dominios = dominiosDeOrdenes(DOMINIOS_ORDENES_INICIALES)) {
  // Las casillas viejas de Orion le agregan "[EXTERNO]" al asunto.
  const m = { ...mail, asunto: mail.asunto.replace(/^\s*\[externo\]\s*/i, '').trim() }
  const direccion = direccionDe(m.remitente)
  // Una casilla automática decide sola, por el asunto: lo que no entiende es un recordatorio.
  if (esCasillaDeOrdenes(direccion)) {
    if (NO_ES_ORDEN.test(m.asunto)) return null
    if (REMITENTES_ORION.includes(direccion)) return leerOrdenOrion(m)
    if (direccion === 'avisos@sistemavalua.info') return leerOrdenNacion(m)
    if (direccion === REMITENTE_GRANT_ZURICH) return leerOrdenGrant(m)
    return leerOrdenMercantil(m)
  }
  // Cooperación manda desde la casilla de su inspector, que también escribe otras cosas: si el asunto
  // no tiene la forma de siempre, el mail todavía puede ser una orden para confirmar.
  if (/@(?:[\w-]+\.)*cooperacionseguros\.com\.ar$/.test(direccion)) {
    if (COMPRA_COOPERACION.test(m.asunto)) return null
    const cooperacion = NO_ES_ORDEN.test(m.asunto) ? null : leerOrdenCooperacion(m)
    if (cooperacion) return cooperacion
  }
  return leerOrdenParaConfirmar(m, dominios)
}

/**
 * ¿Es una de las casillas automáticas que sólo mandan órdenes con plantilla fija (Orion, La Mercantil,
 * Valua, Grant)? Ésas deciden solas; lo que no entienden no pasa a la regla de las personas.
 * @param {string} direccion
 */
function esCasillaDeOrdenes(direccion) {
  return REMITENTES_ORION.includes(direccion) || direccion.endsWith('flowable-managed.com') ||
    direccion === 'no-responder@lamercantil.com.ar' || direccion === 'avisos@sistemavalua.info' ||
    direccion === REMITENTE_GRANT_ZURICH
}

/** @param {Mail} mail @returns {OrdenLeida | null} */
function leerOrdenOrion(mail) {
  const asunto = mail.asunto.trim()
  if (!/^orden de trabajo /i.test(asunto)) return null
  const resto = asunto.replace(/^orden de trabajo /i, '').trim()

  const final = PATENTE_Y_PERITO.exec(resto)
  const patente = final ? (final[1] ?? null) : null
  const perito = final ? enPalabras(final[2] ?? '') : null
  const antes = final ? resto.slice(0, final.index) : resto

  const conocida = COMPANIAS_ORION.find(([prefijo]) => antes.startsWith(`${prefijo}-`))
  const compania = conocida ? (conocida[1] ?? null) : null
  const sinCompania = conocida ? antes.slice((conocida[0] ?? '').length + 1) : antes

  // El siniestro va pegado al vehículo: se corta donde aparece la marca.
  // La marca tiene que ir seguida de un guion, para no confundirla con letras del número de siniestro.
  const marca = MARCAS.map((m) => ({ m, i: sinCompania.indexOf(`${m}-`) }))
    .filter((x) => x.i > 0)
    .sort((a, b) => a.i - b.i)[0]
  // Una marca que no está en la lista: el siniestro son las cifras del principio (con la letra que
  // a veces las encabeza, como en Allianz), sólo si el vehículo empieza pegado a ellas. Si no, queda
  // sin siniestro: un número cortado por la mitad cargaría la orden con un siniestro equivocado.
  const cifras = /^[A-Z]?\d+(?=[A-Z])/.exec(sinCompania)
  const corte = marca ? marca.i : cifras ? cifras[0].length : 0
  const siniestro = conocida && corte > 0 ? sinCompania.slice(0, corte) : null
  const vehiculo = corte > 0 ? enPalabras(sinCompania.slice(corte)) : null

  return {
    tipo: esAnulacionOrion(mail.cuerpo) ? 'anulacion' : 'orden',
    plataforma: 'orion',
    compania,
    siniestro,
    patente,
    vehiculo,
    perito,
    peritoMail: null,
    monto: montoDelPdf(mail.textoPdf),
    ...franquiciaYRepuestos(mail.cuerpo),
    referencia: null,
    nota: null,
    aConfirmar: false,
    lector: `ordenes v${VERSION_ORDENES}`,
  }
}

/**
 * Orion manda la anulación con el mismo asunto que la orden: lo dice el cuerpo ("dejar sin efecto
 * esta orden", "no dar curso a esta orden"). Si el cuerpo sólo deja sin efecto la orden ANTERIOR, el
 * mail es la orden nueva que la reemplaza: se lee como orden, para que no se pierda.
 * @param {string} cuerpo
 */
function esAnulacionOrion(cuerpo) {
  if (!/dejar sin efecto|no dar curso|anulad/i.test(cuerpo)) return false
  return !/(orden|la) anterior/i.test(cuerpo) || /esta orden/i.test(cuerpo)
}

/** @param {Mail} mail @returns {OrdenLeida | null} */
function leerOrdenMercantil(mail) {
  const asunto = mail.asunto
  const esAnulacion = /anulaci[oó]n\s+(?:de\s+)?(?:la\s+)?orden de reparaci[oó]n/i.test(asunto)
  if (!esAnulacion && !/^orden de reparaci[oó]n/i.test(asunto.trim())) return null
  // El formato de hoy rotula cada dato ("Siniestro N"); el viejo no rotula ninguno.
  const { siniestro, patente } = /siniestro/i.test(asunto) ? rotulosMercantil(asunto) : tramosMercantil(asunto)
  const perito = /perito interviniente,?\s*\*?([^*\n]+?)\*?,/i.exec(mail.cuerpo)
  const mailPerito = /email:\s*([^\s<>]+@[^\s<>]+)/i.exec(mail.cuerpo)
  // La tasación distingue una orden de otra del mismo siniestro (una ampliación trae otra).
  const tasacion = /tasaci[oó]n:?\s*(\d+)/i.exec(asunto)
  return {
    tipo: esAnulacion ? 'anulacion' : 'orden',
    plataforma: 'mercantil',
    compania: 'Mercantil Andina',
    siniestro,
    patente,
    vehiculo: null,
    perito: perito ? (perito[1] ?? '').trim() : null,
    peritoMail: mailPerito ? (mailPerito[1] ?? '').toLowerCase() : null,
    monto: null,
    franquicia: null,
    repuestos: null,
    referencia: tasacion ? `Tasación ${tasacion[1] ?? ''}` : null,
    nota: null,
    aConfirmar: false,
    lector: `ordenes v${VERSION_ORDENES}`,
  }
}

/**
 * El asunto rotulado de La Mercantil: el de hoy, "… – Siniestro N – Tasación N – Dominio X", y el de
 * sus anulaciones viejas, "… – Siniestro/Carpeta: N/1 – Patente: X" (el siniestro es lo de antes de la
 * barra; lo de después es la carpeta).
 * @param {string} asunto
 * @returns {{ siniestro: string | null, patente: string | null }}
 */
function rotulosMercantil(asunto) {
  const siniestro = /siniestro(?:\s*\/\s*carpeta)?:?\s*(\d+)/i.exec(asunto)
  const patente = /(?:dominio|patente):?\s*([A-Z]{2}\s?\d{3}\s?[A-Z]{2}|[A-Z]{3}\s?\d{3})(?![A-Z0-9])/i.exec(asunto)
  return {
    siniestro: siniestro ? (siniestro[1] ?? null) : null,
    patente: patente ? (patente[1] ?? '').replace(/\s/g, '').toUpperCase() : null,
  }
}

/**
 * El asunto viejo de La Mercantil no rotula nada: "Orden de reparación – <ASEGURADO> – <SINIESTRO> –
 * <PATENTE>". El siniestro es el tramo que es todo dígitos (doce, en los que se vieron); la patente,
 * el último tramo. El asegurado no se guarda: es el nombre de una persona y la orden no lo necesita.
 * @param {string} asunto
 * @returns {{ siniestro: string | null, patente: string | null }}
 */
function tramosMercantil(asunto) {
  const tramos = asunto.split(/\s+[–—-]\s+/).map((t) => t.trim())
  const siniestro = tramos.slice(1).find((t) => /^\d{8,}$/.test(t)) ?? null
  const ultimo = (tramos[tramos.length - 1] ?? '').replace(/\s/g, '').toUpperCase()
  return { siniestro, patente: /^(?:[A-Z]{2}\d{3}[A-Z]{2}|[A-Z]{3}\d{3})$/.test(ultimo) ? ultimo : null }
}

/** @param {Mail} mail @returns {OrdenLeida | null} */
function leerOrdenNacion(mail) {
  const asunto = mail.asunto
  if (!/^orden de trabajo\b/i.test(asunto)) return null
  // Valua es un sistema que usan otras compañías (se vieron Paraná y Galeno). Es Nación sólo si el
  // asunto lo dice; si es Paraná, también se sabe. Cualquier otra entra para confirmar, sin compañía:
  // si entrara como segura sin compañía, la base no la aceptaría y nadie la vería.
  const compania = /naci[oó]n seguros/i.test(asunto) ? 'Nación' : /paran[aá] seguros/i.test(asunto) ? 'Paraná' : null
  return {
    tipo: 'orden',
    plataforma: 'nacion',
    compania,
    siniestro: siniestroRotulado(asunto),
    patente: patenteDe(asunto) ?? patenteRotulada(mail.textoPdf),
    vehiculo: null,
    perito: null,
    peritoMail: null,
    monto: montoDelPdf(mail.textoPdf),
    ...franquiciaYRepuestos(mail.cuerpo),
    referencia: null,
    nota: null,
    aConfirmar: compania === null,
    lector: `ordenes v${VERSION_ORDENES}`,
  }
}

/**
 * Zurich, por Grant: "Zurich Seguros: Orden 123 - Siniestro 0001-AUT1-60-1". Es la "orden de
 * adjudicación" con la que se factura: sin PDF, sin patente y sin monto. Muchas veces el mismo trabajo
 * ya llegó por Orion, con el siniestro escrito de otra forma ("12345678" acá, "123456781" allá): por
 * eso entra para confirmar, para no contarlo dos veces. Lo demás que manda Grant (el cambio de
 * contraseña, las respuestas automáticas) no es una orden.
 * @param {Mail} mail
 * @returns {OrdenLeida | null}
 */
function leerOrdenGrant(mail) {
  const a = /^zurich seguros:\s*orden\s+(\d+)\s*[-–—]\s*siniestro\s+(\S+)/i.exec(mail.asunto)
  if (!a) return null
  return {
    tipo: 'orden',
    plataforma: 'grant',
    // El siniestro con "AUT" es del sistema nuevo de Zurich Aseguradora (la ex QBE): la misma orden
    // llega por Orion como ZAASA. El de sólo números es de Zurich Argentina.
    compania: /AUT/i.test(a[2] ?? '') ? 'Zurich ex QBE' : 'Zurich',
    siniestro: a[2] ?? null,
    patente: null,
    vehiculo: null,
    perito: null,
    peritoMail: null,
    monto: null,
    ...franquiciaYRepuestos(mail.cuerpo),
    referencia: `Grant ${a[1] ?? ''}`,
    nota: 'Adjudicación de Grant: si ya está la orden de Orion de este siniestro, es la misma.',
    aConfirmar: true,
    lector: `ordenes v${VERSION_ORDENES}`,
  }
}

/**
 * Cooperación: "ORDEN DE TRABAJO - STRO N/N", "ORDEN DE TRABAJO SINIESTRO N/N" o, sin rótulo,
 * "ORDEN DE TRABAJO - N/N …". Sin el número con barra, no es la forma de siempre.
 * Una respuesta o un reenvío del hilo tampoco: si trae la orden adjunta, la ve la regla de las de
 * personas, para confirmar.
 * @param {Mail} mail
 * @returns {OrdenLeida | null}
 */
function leerOrdenCooperacion(mail) {
  const asunto = mail.asunto
  if (/^(?:re|rv|fwd?|reenv\w*)\s*:/i.test(asunto) || !/orden de trabajo/i.test(asunto)) return null
  const stro = /\b(?:stro|siniestro)\b\.?\s*(?:n(?:ro|[°º])?\.?\s*)?:?\s*(\d+\/\d+)/i.exec(asunto) ??
    /orden de trabajo\s*[-–—]?\s*(\d+\/\d+)/i.exec(asunto)
  if (!stro) return null
  return {
    tipo: 'orden',
    plataforma: 'cooperacion',
    compania: 'Cooperación',
    siniestro: stro[1] ?? null,
    patente: patenteDe(asunto),
    vehiculo: null,
    perito: null,
    peritoMail: null,
    // Todavía no se vio un PDF de Cooperación: hasta leerlo contra uno real, el monto queda vacío.
    monto: null,
    ...franquiciaYRepuestos(mail.cuerpo),
    referencia: null,
    nota: null,
    aConfirmar: false,
    lector: `ordenes v${VERSION_ORDENES}`,
  }
}

/**
 * El total de la orden en el PDF, si se encuentra uno solo y claro. Si no, null: la orden entra
 * sin monto. Mejor vacío que un monto equivocado.
 * @param {string} texto
 * @returns {string | null}
 */
function montoDelPdf(texto) {
  const deOrion = montoDeOrion(texto)
  if (deOrion !== null) return deOrion
  const totales = [...texto.matchAll(/total(?:\s+(?:general|orden|autorizado|a pagar))?\s*:?\s*\$?\s*([\d.,]+\d)/gi)]
    .map((m) => aImporte(m[1] ?? ''))
    .filter((m) => m !== null)
  return totales.length > 0 ? (totales[totales.length - 1] ?? null) : null
}

/**
 * El "Total Peritado" de una orden de Orion (Sistema de Peritación ORION CESVICOM). El cuadro del PDF es:
 *
 *   Total (Sin IVA)        $ 1000632
 *   IVA                    $  210133
 *   Depreciación           $       0
 *   Deducción Franquicia   $       0
 *   Total Peritado         $ 1210765
 *
 * en pesos enteros. Al pasar el PDF a texto, los rótulos y los importes pueden quedar en otro orden
 * (el total, antes o después de su rótulo), pero los importes salen siempre en el orden del cuadro.
 * Por eso no se busca "el número que sigue a Total Peritado": se toman los importes del cuadro y se
 * controla la cuenta, sin IVA + IVA − depreciación − franquicia = total. Si no cierra, null: mejor
 * vacío que un monto equivocado.
 * @param {string} texto
 * @returns {string | null}
 */
function montoDeOrion(texto) {
  const t = texto.replace(/\s+/g, ' ')
  const desde = t.search(/Total \(Sin IVA\)/i)
  if (desde < 0 || !/Total Peritado/i.test(t)) return null
  // El cuadro termina en el pie de la página ("Página 2 de 3") o, si no está, poco después.
  const cuadro = t.slice(desde, desde + 400).split(/P[aá]gina \d/i)[0] ?? ''
  const importes = [...cuadro.matchAll(/\$ ?(\d[\d.,]*)/g)].map((m) => aImporte(m[1] ?? ''))
  if (importes.length < 3 || importes.some((i) => i === null)) return null
  const centavos = importes.map((i) => Math.round(Number(i) * 100))
  const total = centavos[centavos.length - 1] ?? 0
  const sinIva = centavos[0] ?? 0
  const iva = centavos[1] ?? 0
  const descuentos = centavos.slice(2, -1).reduce((a, b) => a + b, 0)
  if (total <= 0 || Math.abs(sinIva + iva - descuentos - total) > 100) return null
  return importes[importes.length - 1] ?? null
}

/**
 * El número de siniestro rotulado: "Siniestro 123456", "Stro. N° 123/4", "STRO Nro 99-1". Con barra
 * o guion, como lo escriba la compañía. null si no hay rótulo: un número suelto puede ser cualquier cosa.
 * @param {string} texto
 * @returns {string | null}
 */
function siniestroRotulado(texto) {
  // "Siniestro/Carpeta: N/1" (La Mercantil): el siniestro es lo de antes de la barra.
  const carpeta = /\bsiniestro\s*\/\s*carpeta:?\s*(\d+)/i.exec(texto)
  if (carpeta) return carpeta[1] ?? null
  const m = /\b(?:siniestro|stro)\b\.?\s*(?:n(?:ro|[°º]|[uú]mero)?\.?\s*)?:?\s*(\d+(?:[/-]\d+)*)/i.exec(texto)
  return m ? (m[1] ?? null) : null
}

/**
 * La patente rotulada: "Dominio: AB123CD", "Patente AB 123 CD".
 * @param {string} texto
 * @returns {string | null}
 */
function patenteRotulada(texto) {
  const m = /(?:dominio|patente)\s*:?\s*([A-Z]{2}\s?\d{3}\s?[A-Z]{2}|[A-Z]{3}\s?\d{3})(?![A-Z0-9])/i.exec(texto)
  return m ? (m[1] ?? '').replace(/\s/g, '').toUpperCase() : null
}

/**
 * La patente de un asunto: la rotulada y, si no hay, una suelta en mayúsculas ("… - AB123CD").
 * Sólo en el asunto: en el texto de un PDF, una tira así puede ser un código cualquiera.
 * @param {string} asunto
 * @returns {string | null}
 */
function patenteDe(asunto) {
  const suelta = /(?<![A-Za-z0-9])([A-Z]{2}\d{3}[A-Z]{2}|[A-Z]{3}\d{3})(?![A-Za-z0-9])/.exec(asunto)
  return patenteRotulada(asunto) ?? (suelta ? (suelta[1] ?? null) : null)
}

/**
 * Lo que dice el cuerpo de la franquicia y de los repuestos, tal cual. Una frase va de coma a coma (o
 * renglón). Un punto seguido de un dígito es de miles ($340.000), no el final de la frase.
 * @param {string} cuerpo
 * @returns {{ franquicia: string | null, repuestos: string | null }}
 */
function franquiciaYRepuestos(cuerpo) {
  return {
    franquicia: frase(cuerpo, /[^,\n.]*franquicia(?:[^,\n.]|\.(?=\d))*/i),
    repuestos: frase(cuerpo, /[^,\n.]*repuesto(?:[^,\n.]|\.(?=\d))*/i),
  }
}

/** "PERITO-INVENTADO" → "PERITO INVENTADO". @param {string} texto */
function enPalabras(texto) {
  return texto.replace(/-+/g, ' ').trim()
}

/** La primera oración que cumple el patrón, en un renglón. @param {string} texto @param {RegExp} patron */
function frase(texto, patron) {
  const m = patron.exec(texto)
  return m ? enUnRenglon(m[0]).trim() : null
}

// ===== lectores/para-la-base.js =====

/* Lo que el robot le manda a la base por cada aviso: el mail como está en la planilla y lo que dice
 * su lector. Fase 2 de cobranzas (plan-fase-2.md en semaforo-base).
 *
 * Es una función pura, como los lectores: se testea sin Google. La base (fn_robot_guarda_aviso)
 * recibe esto entero y decide qué hacer; acá sólo se vuelve a leer el mail con los lectores de hoy y
 * se deja todo con la forma que la base entiende: fechas aaaa-mm-dd, importes como texto con punto
 * decimal, y vacíos como null. Lo que no tiene esa forma no se manda roto: el aviso va como
 * no_entendido, con el motivo, y una persona lo ve en Revisar. */

/** Las columnas de la pestaña "avisos", en su orden (barrido.js, COLUMNAS.avisos). */
const COL_AVISO = { id: 0, fecha: 1, remitente: 2, asunto: 3, cuerpo: 4, pdfs: 5, textoPdf: 6, pdfsDrive: 12, base: 13 }

/**
 * @typedef {{
 *   id: string, fecha: string, remitente: string, asunto: string, cuerpo: string, textoPdf: string,
 *   pdfs: string[], pdfsDrive: string[], leido: AvisoLeido | AcuseLeido | AvisoNoLeido
 * }} AvisoParaLaBase
 */

/**
 * Un renglón de la pestaña "avisos" → lo que se le manda a fn_robot_guarda_aviso.
 * @param {readonly unknown[]} fila
 * @returns {AvisoParaLaBase}
 */
function avisoParaLaBase(fila) {
  const texto = (/** @type {number} */ i) => {
    const v = fila[i]
    return v === null || v === undefined ? '' : String(v)
  }
  const lista = (/** @type {number} */ i) => texto(i).split('\n').map((x) => x.trim()).filter((x) => x !== '')
  const mail = { remitente: texto(COL_AVISO.remitente), asunto: texto(COL_AVISO.asunto), cuerpo: texto(COL_AVISO.cuerpo),
    textoPdf: texto(COL_AVISO.textoPdf), adjuntos: lista(COL_AVISO.pdfs), copia: '' }
  return {
    id: texto(COL_AVISO.id),
    fecha: texto(COL_AVISO.fecha),
    remitente: mail.remitente,
    asunto: mail.asunto,
    // Otra vez sin claves: una fila vieja de la planilla puede traer una que la regla de antes no tapó.
    cuerpo: paraGuardar(mail.cuerpo),
    textoPdf: paraGuardar(mail.textoPdf),
    pdfs: mail.adjuntos,
    pdfsDrive: lista(COL_AVISO.pdfsDrive),
    leido: conFormaDeLaBase(leerAviso(mail)),
  }
}

/**
 * Lo leído, con fechas e importes revisados. Si algo no tiene la forma que guarda la base, el aviso
 * pasa a no_entendido: mejor a la vista que perdido en un error de la subida.
 * @param {AvisoLeido | AcuseLeido | AvisoNoLeido} leido
 * @returns {AvisoLeido | AcuseLeido | AvisoNoLeido}
 */
function conFormaDeLaBase(leido) {
  /** @type {string[]} */
  const problemas = []
  const fecha = (/** @type {string | null} */ f, /** @type {string} */ que) => {
    if (f === null || f === '') return null
    if (/^\d{4}-\d{2}-\d{2}$/.test(f)) return f
    problemas.push(`${que} "${f}" no es una fecha`)
    return null
  }
  const importe = (/** @type {string | null} */ i, /** @type {string} */ que) => {
    if (i === null || i === '') return null
    if (/^\d+(\.\d{1,2})?$/.test(i)) return i
    problemas.push(`${que} "${i}" no es un importe`)
    return null
  }

  if (leido.estado === 'acuse') {
    const a = { ...leido, monto: importe(leido.monto, 'el monto'), fechaPrometida: fecha(leido.fechaPrometida, 'la fecha prometida') }
    return problemas.length === 0 ? a : noEntendido(leido.lector, leido.version, `Acuse con ${problemas.join('; ')}.`)
  }
  if (leido.estado !== 'leido' && leido.estado !== 'no_cierra') return leido

  const lineas = leido.lineas.map((l) => ({ ...l, bruto: importe(l.bruto, 'el bruto'), neto: importe(l.neto, 'el neto') }))
  const retenciones = leido.retenciones.map((r) => {
    if (r.importe === '') problemas.push(`la retención "${r.concepto}" no tiene un importe legible`)
    return { ...r, importe: importe(r.importe, `la retención "${r.concepto}"`) ?? '' }
  })
  const a = { ...leido, fechaPago: fecha(leido.fechaPago, 'la fecha de pago'), neto: importe(leido.neto, 'el neto'), lineas, retenciones }
  return problemas.length === 0 ? a : noEntendido(leido.lector, leido.version, `El lector leyó ${problemas.join('; ')}.`)
}

/**
 * ¿Hay que subir (o volver a subir) este renglón? Sí si nunca entró, o si la vez anterior la base
 * contestó con un error: se reintenta en la próxima corrida.
 * @param {readonly unknown[]} fila
 * @returns {boolean}
 */
function avisoPendienteDeSubir(fila) {
  const base = fila[COL_AVISO.base]
  const texto = base === null || base === undefined ? '' : String(base)
  return String(fila[COL_AVISO.id] ?? '') !== '' && (texto === '' || texto.startsWith('error'))
}

/**
 * Lo que contestó la base, en una celda: "guardado", "releído · vinculó 1 orden".
 * @param {{ resultado: string, vinculadas: number }} r
 * @returns {string}
 */
function respuestaDeLaBase(r) {
  const que = r.resultado === 'releido' ? 'releído' : r.resultado
  if (!r.vinculadas) return que
  return `${que} · vinculó ${r.vinculadas} ${r.vinculadas === 1 ? 'orden' : 'órdenes'}`
}

// ===== lectores/planilla.js =====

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

// ===== lectores/provincia.js =====

/* Provincia Seguros · el detalle está en el PDF de la orden de pago. Escrito el 2026-10-23: sus órdenes
 * de pago estaban sin lector.
 *
 * El mail ("Ordenes de pagos y certificados de retencion") trae un PDF con la orden y un certificado por
 * impuesto. Los importes van con coma de miles y punto decimal ("2,315,842.00"). De la orden se leen:
 *   "Informacion del Pago 13-OCT-2026" y "Número de Orden 3728707"
 *   por factura: "E0002-00001234 FC A 26-SEP-2026 … 100,000.00 100,000.00 GCIAS_SERVICIOS
 *                 IB_BSAS_PG_SERV IVA_RG_4569_80 SUSS_RG 1784 (1,600.00) (2,900.00) (13,900.00) (800.00) …"
 *   y al final "Importe Total Pagado: 80,800.00".
 * Cada importe sale dos veces (la columna de la factura y la del pago): se toma el primero. El bruto de
 * cada factura es su primer importe sin paréntesis; las retenciones, los primeros importes entre
 * paréntesis, uno por cada nombre de impuesto. Si dos facturas van en la misma orden, las retenciones
 * del mismo impuesto se juntan en una, que es la que tiene certificado:
 *   "Certificado de Retencion Ingresos Brutos Buenos Aires Numero de Certificado 645194". */

const VERSION_PROVINCIA = 1

const MESES_PROVINCIA = { ENE: '01', FEB: '02', MAR: '03', ABR: '04', MAY: '05', JUN: '06', JUL: '07', AGO: '08', SEP: '09', OCT: '10', NOV: '11', DIC: '12' }

/**
 * "13-OCT-2026" → "2026-10-13".
 * @param {string} texto
 * @returns {string | null}
 */
function fechaProvincia(texto) {
  const m = /^(\d{2})-([A-Z]{3})-(\d{4})$/.exec(texto)
  const mes = m ? MESES_PROVINCIA[/** @type {keyof typeof MESES_PROVINCIA} */ (m[2] ?? '')] : undefined
  return m && mes ? `${m[3]}-${mes}-${m[1]}` : null
}

/**
 * @param {Mail} mail
 * @returns {AvisoLeido | AvisoNoLeido}
 */
function leerProvincia(mail) {
  const lector = 'provincia'
  const v = VERSION_PROVINCIA
  const t = enUnRenglon(mail.textoPdf)
  if (t === '') return noEntendido(lector, v, 'El mail no trae el PDF de la orden de pago, o no se le pudo sacar el texto.')

  const desde = t.indexOf('Número de Factura')
  const hasta = t.indexOf('Importe Total Pagado:')
  if (desde < 0 || hasta < desde) return noEntendido(lector, v, 'No encontré la tabla de facturas de la orden de pago.')
  const tabla = t.slice(desde, hasta)
  const neto = /Importe Total Pagado: (\d{1,3}(?:,\d{3})*\.\d{2})/.exec(t)

  const marcas = [...tabla.matchAll(/E?(\d{4,5})-(\d{8}) ([A-Z]{2}) ([A-C])/g)]
  if (marcas.length === 0) return noEntendido(lector, v, 'No encontré ninguna factura en la orden de pago.')
  const otroTipo = marcas.find((m) => m[3] !== 'FC')
  if (otroTipo) return noEntendido(lector, v, `Paga un comprobante "${otroTipo[3]}": todavía no sé si suma o resta.`)

  const IMPORTE = /\d{1,3}(?:,\d{3})*\.\d{2}/
  /** @type {LineaAviso[]} */
  const lineas = []
  /** @type {Map<Impuesto, { concepto: string, centavos: number }>} */
  const porImpuesto = new Map()
  for (const [i, m] of marcas.entries()) {
    const tramo = tabla.slice((m.index ?? 0) + m[0].length, marcas[i + 1]?.index ?? tabla.length)
    const bruto = new RegExp(String.raw`(?<!\()\b(${IMPORTE.source})\b(?!\))`).exec(tramo)
    if (!bruto) return noEntendido(lector, v, `No encontré el importe de la factura ${m[1]}-${m[2]}.`)
    lineas.push({
      factura: { texto: `${m[3]} ${m[4]} ${m[1]}-${m[2]}`, puntoVenta: Number(m[1]), numero: Number(m[2]) },
      siniestro: null,
      bruto: aImporteConComa(bruto[1] ?? ''),
      neto: null,
    })
    const nombres = [...tramo.matchAll(/\b(GCIAS\w*|IB_\w+|IVA_\w+|SUSS_RG \d+)/g)].map((n) => n[1] ?? '')
    const retenidos = [...tramo.matchAll(new RegExp(String.raw`\((${IMPORTE.source})\)`, 'g'))].map((r) => r[1] ?? '')
    if (retenidos.length < nombres.length) return noEntendido(lector, v, `Las retenciones de la factura ${m[1]}-${m[2]} no tienen su importe.`)
    for (const [j, nombre] of nombres.entries()) {
      const importe = aImporteConComa(retenidos[j] ?? '')
      if (importe === null) continue
      const impuesto = impuestoProvincia(nombre)
      const antes = porImpuesto.get(impuesto)
      porImpuesto.set(impuesto, { concepto: antes?.concepto ?? nombre, centavos: (antes?.centavos ?? 0) + centavos(importe) })
    }
  }

  /** @type {Map<Impuesto, string>} */
  const certificados = new Map([...t.matchAll(/(Ingresos Brutos|SUSS|IVA|Ganancias)\b.{0,60}?Numero de Certificado (\d+)/g)]
    .map((c) => /** @type {[Impuesto, string]} */ ([impuestoDe(c[1] ?? ''), c[2] ?? ''])))
  /** @type {Retencion[]} */
  const retenciones = [...porImpuesto.entries()]
    .filter(([, r]) => r.centavos > 0)
    .map(([impuesto, r]) => ({ certificado: certificados.get(impuesto) ?? null, concepto: r.concepto, impuesto, importe: (r.centavos / 100).toFixed(2) }))

  const netoTexto = neto ? aImporteConComa(neto[1] ?? '') : null
  if (lineas.length === 1 && lineas[0]) lineas[0] = { ...lineas[0], neto: netoTexto }
  const op = /Número de Orden (\d+)/.exec(t)
  const fecha = /Informacion del Pago (\d{2}-[A-Z]{3}-\d{4})/.exec(t)
  return conControl({
    lector,
    version: v,
    tipo: 'pago',
    op: op ? (op[1] ?? null) : null,
    fechaPago: fecha ? fechaProvincia(fecha[1] ?? '') : null,
    neto: netoTexto,
    lineas,
    retenciones,
  }, brutoDeLasLineas(lineas))
}

/**
 * Cómo nombra Provincia cada impuesto en la tabla: GCIAS_SERVICIOS, IB_BSAS_PG_SERV, IVA_RG_4569_80, SUSS_RG 1784.
 * @param {string} nombre
 * @returns {Impuesto}
 */
function impuestoProvincia(nombre) {
  if (/^IB_/.test(nombre)) return 'iibb'
  return impuestoDe(nombre.replace(/_/g, ' '))
}

/**
 * "2,315,842.00" → "2315842.00": coma de miles, punto decimal.
 * @param {string} texto
 * @returns {string | null}
 */
function aImporteConComa(texto) {
  return /^\d{1,3}(?:,\d{3})*\.\d{2}$/.test(texto) ? aImporteConPunto(texto.replace(/,/g, '')) : null
}

// ===== lectores/resumen.js =====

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

// ===== lectores/rio-uruguay.js =====

/* Río Uruguay Seguros (RUS) · el detalle está en el PDF "OrdenesDePago".
 *
 * De la orden: "Total a Pagar: $80.000,00" (lo transferido), "Factura: 1234" (sin punto de
 * venta), las fechas de emisión y de pago, y el siniestro "4:1234567". De cada certificado: su
 * título "CONSTANCIA DE RETENCIÓN: 'RETENCIÓN IVA …'", su "Nro de Certificado: 0000123456",
 * su "Total retenido 16800.00", y el importe de la factura, "FACTURA A 03/02/2026 100000.0".
 *
 * El texto del PDF sale desordenado (el total de un certificado puede aparecer antes que su
 * título), así que títulos, números y totales se juntan por orden de aparición. Si ese orden
 * fallara, el control de cierre lo detecta: bruto = neto + retenciones. (Ya pasó: el número de la
 * resolución, "RG 2854", queda pegado antes de "Total retenido"; por eso un total escrito antes
 * de esas palabras tiene que tener decimales.)
 *
 * Un PDF con más de una orden todavía no se lee: no vimos ninguno. */

const VERSION_RIO_URUGUAY = 1

/**
 * @param {Mail} mail
 * @returns {AvisoLeido | AvisoNoLeido}
 */
function leerRioUruguay(mail) {
  const lector = 'rio-uruguay'
  const v = VERSION_RIO_URUGUAY
  const t = enUnRenglon(mail.textoPdf)
  if (t === '') return noEntendido(lector, v, 'El mail no trae el PDF de la orden de pago, o no se le pudo sacar el texto.')

  const aPagar = [...t.matchAll(/Total a Pagar:? \$? ?(\d[\d.]*,\d{2})/gi)]
  if (aPagar.length === 0) return noEntendido(lector, v, 'No encontré el "Total a Pagar" de la orden.')
  if (aPagar.length > 1) return noEntendido(lector, v, `El PDF trae ${aPagar.length} órdenes de pago: todavía no sé separarlas.`)

  const factura = /Factura: ?(\d+)/.exec(t)
  if (!factura) return noEntendido(lector, v, 'La orden no nombra la factura ("Factura: 1234").')
  const bruto = /FACTURA ([A-C]) \d{2}\/\d{2}\/\d{4} (\d+(?:\.\d{1,2})?)\b/.exec(t)

  const titulos = [...t.matchAll(/CONSTANCIA DE RETENCI[OÓ]N: ?'([^']+)'/gi)].map((m) => m[1] ?? '')
  const totales = [...t.matchAll(/Total retenido (\d+(?:\.\d{1,2})?)\b|(\d+\.\d{1,2}) Total retenido/gi)].map((m) => m[1] ?? m[2] ?? '')
  const certificados = [...t.matchAll(/Nro de Certificado: ?(\d+)/gi)].map((m) => m[1] ?? '')
  if (titulos.length !== totales.length || titulos.length !== certificados.length) {
    return noEntendido(lector, v, `Encontré ${titulos.length} certificados, ${totales.length} totales retenidos y ${certificados.length} números de certificado: no sé cuál va con cuál.`)
  }

  /** @type {Retencion[]} */
  const retenciones = []
  for (let i = 0; i < titulos.length; i++) {
    const importe = aImporteConPunto(totales[i] ?? '')
    if (importe === null) return noEntendido(lector, v, `No entiendo el total retenido "${totales[i]}".`)
    const concepto = (titulos[i] ?? '').replace(/^RETENCI[OÓ]N /i, '')
    retenciones.push({ certificado: certificados[i] ?? null, concepto, impuesto: impuestoDe(concepto), importe })
  }

  const op = /PAGO (\d{5,})/.exec(t)
  const fechas = /Fecha Emisi[oó]n Fecha Pago .*?\d{2}\/\d{2}\/\d{4} (\d{2}\/\d{2}\/\d{4})/.exec(t)
  const siniestro = /Siniestro .*?(\d+:\d+) \d{2}\/\d{2}\/\d{4}/.exec(t)
  const neto = aImporte(aPagar[0]?.[1] ?? '')
  const brutoFactura = bruto ? aImporteConPunto(bruto[2] ?? '') : null

  return conControl({
    lector,
    version: v,
    tipo: 'pago',
    op: op ? (op[1] ?? null) : null,
    fechaPago: fechas ? aFecha(fechas[1] ?? '') : null,
    neto,
    lineas: [{
      factura: { texto: `${bruto ? `${bruto[1]} ` : ''}${factura[1]}`, puntoVenta: null, numero: Number(factura[1]) },
      siniestro: siniestro ? (siniestro[1] ?? null) : null,
      bruto: brutoFactura,
      neto,
    }],
    retenciones: sinRepetir(retenciones),
  }, brutoFactura)
}

// ===== lectores/san-cristobal.js =====

/* San Cristóbal · el detalle está en el PDF, que imprime cada cosa dos veces (original y copia).
 *
 * Tiene dos formatos de recibo, y en los dos los certificados de retención son iguales:
 *
 *  · El de indemnización (el más nuevo; a veces dos recibos en un PDF): "O.Pago: 1020260203", "Certificado Stro. … Importe Neto
 *    05-01-12345678 5012345678 … (00000001) 80 000,00" (póliza, siniestro y neto, con los miles
 *    separados por espacio). No trae factura ni bruto: es la regla propia de San Cristóbal (spec
 *    §5.3). La línea sale con el siniestro y sin factura; atribuirla por importe (base + IVA =
 *    total de la factura) es una SUGERENCIA N5 que decide una persona, no el lector.
 *
 *  · El "Recibo de Pago" a proveedor: "O.P: 1020260203 … Detalle de Facturas … Factura
 *    00002A00001234 100 000,00 … Total 80 000,00 … Importe Bruto 100 000,00". Trae la factura y
 *    el bruto, así que se controla el cierre.
 *
 * Los certificados: los de AFIP (SICORE), "Certificado Nro.: 0000 - 2026 - 00001 … Concepto:
 * Ganancias Regimen: 094 … Monto de la Retención: **2 000,00", y la constancia de Ingresos
 * Brutos, "Total Retenido-Percibido". Como todo sale dos veces, se cuentan una vez por número. */

const VERSION_SAN_CRISTOBAL = 2
const IMPORTE_SC = '(\\d{1,3}(?: \\d{3})*,\\d{2})'

/**
 * @param {Mail} mail
 * @returns {AvisoLeido | AvisoNoLeido}
 */
function leerSanCristobal(mail) {
  const lector = 'san-cristobal'
  const v = VERSION_SAN_CRISTOBAL
  const t = enUnRenglon(mail.textoPdf)
  if (t === '') return noEntendido(lector, v, 'El mail no trae el PDF del recibo, o no se le pudo sacar el texto.')

  const retenciones = retencionesSanCristobal(t)
  if (retenciones === null) return noEntendido(lector, v, 'No entiendo el importe de alguna retención.')
  const op = /O\.\s?P(?:ago)?: ?(\d+)/.exec(t)
  const fecha = /Pago: ?(\d{2}\/\d{2}\/\d{4})/.exec(t) ?? /Fecha: ?(\d{2}\/\d{2}\/\d{4})/.exec(t)
  const comun = { lector, version: v, tipo: /** @type {const} */ ('pago'), op: op ? (op[1] ?? null) : null, fechaPago: fecha ? aFecha(fecha[1] ?? '') : null, retenciones }

  // "Recibo de Pago" a proveedor: con facturas y bruto.
  if (/Detalle de Facturas/.test(t)) {
    const vistas = new Map()
    for (const f of t.matchAll(new RegExp(`Factura (\\d{4,5}) ?([A-C]) ?(\\d{8}) ${IMPORTE_SC}`, 'g'))) vistas.set(f[0], f)
    if (vistas.size === 0) return noEntendido(lector, v, 'El recibo tiene "Detalle de Facturas" pero no encontré ninguna factura.')
    const total = new RegExp(`\\bTotal ${IMPORTE_SC}`).exec(t)
    const bruto = new RegExp(`Importe Bruto ${IMPORTE_SC}`).exec(t)
    if (!total || !bruto) return noEntendido(lector, v, 'No encontré el Total o el Importe Bruto del recibo.')
    const neto = aImporte(total[1] ?? '')
    const facturas = [...vistas.values()]
    return conControl({
      ...comun,
      neto,
      lineas: facturas.map((f) => ({
        factura: { texto: `Factura ${f[1]}${f[2]}${f[3]}`, puntoVenta: Number(f[1]), numero: Number(f[3]) },
        siniestro: null,
        bruto: aImporte(f[4] ?? ''),
        neto: facturas.length === 1 ? neto : null,
      })),
    }, aImporte(bruto[1] ?? ''))
  }

  // Recibo de indemnización: siniestro y neto. Puede haber más de uno en el mismo PDF, bajo la misma
  // orden y con un solo juego de certificados: una línea por recibo, y las retenciones del total.
  const recibos = [...t.matchAll(new RegExp(`Importe Neto (\\S+) (\\d+) .*?\\(\\d+\\) ${IMPORTE_SC}`, 'g'))]
  if (recibos.length === 0) return noEntendido(lector, v, 'No encontré ni el detalle de facturas ni el siniestro con su importe neto.')
  const distintos = new Map(recibos.map((r) => [`${r[2]}|${r[3]}`, r]))
  /** @type {LineaAviso[]} */
  const lineas = [...distintos.values()].map((r) => ({ factura: null, siniestro: r[2] ?? null, bruto: null, neto: aImporte(r[3] ?? '') }))
  const factura = distintos.size === 1 ? /Factura:? ?(\d{4,5}) ?([A-C]) ?(\d{8})/i.exec(t) : null
  if (factura && lineas[0]) lineas[0].factura = { texto: factura[0], puntoVenta: Number(factura[1]), numero: Number(factura[3]) }
  const neto = distintos.size === 1 ? (lineas[0]?.neto ?? null) : null

  // El recibo no dice el bruto, pero los certificados sí dicen sus bases: la de Ganancias (régimen
  // 094) es el neto gravado y la de IVA (régimen 212) el IVA. Su suma es el total de la factura, y
  // alcanza para controlar el cierre. Se usa sólo para eso: no se guarda como bruto de nada.
  const bruto = brutoPorBases(t)
  const leido = { ...comun, neto, lineas }
  if (distintos.size === 1) return conControl(leido, bruto)
  const control = controlar(bruto, sumar(lineas.map((l) => l.neto ?? '0')), retenciones)
  return { ...leido, estado: control.resultado === 'no_cierra' ? 'no_cierra' : 'leido', control }
}

/**
 * Base de Ganancias + base de IVA de los certificados SICORE, o null si falta alguna.
 * @param {string} t
 * @returns {string | null}
 */
function brutoPorBases(t) {
  /** @type {Map<string, string>} */
  const bases = new Map()
  for (const b of t.matchAll(new RegExp(`Regimen: (094|212) (?:(?!Regimen:).)*?Monto Cmpte\\. que origina Retenci[oó]n: \\**${IMPORTE_SC}`, 'g'))) {
    const importe = aImporte(b[2] ?? '')
    if (importe !== null && !bases.has(b[1] ?? '')) bases.set(b[1] ?? '', importe)
  }
  const ganancias = bases.get('094')
  const iva = bases.get('212')
  return ganancias && iva ? sumar([ganancias, iva]) : null
}

/**
 * Suma importes en centavos. Sólo para controlar: el resultado nunca se guarda.
 * @param {readonly string[]} importes
 * @returns {string}
 */
function sumar(importes) {
  return (importes.reduce((s, i) => s + centavos(i), 0) / 100).toFixed(2)
}

/**
 * Los certificados de San Cristóbal, contados una vez cada uno.
 * @param {string} t el texto del PDF en un renglón
 * @returns {Retencion[] | null} null si algún importe no se entiende
 */
function retencionesSanCristobal(t) {
  /** @type {Retencion[]} */
  const retenciones = []
  for (const r of t.matchAll(new RegExp(`Certificado Nro\\.: (\\d+ - \\d+ - \\d+)(?: Certificado Nro\\.: [\\d -]+?)? Fecha: .*?Concepto: ([^:]+?) Regimen: (\\d+).*?Monto de la Retenci[oó]n: \\**${IMPORTE_SC}`, 'g'))) {
    const concepto = `${r[2] ?? ''} (régimen ${r[3] ?? ''})`
    retenciones.push({ certificado: (r[1] ?? '').replace(/ /g, ''), concepto, impuesto: impuestoDe(concepto), importe: aImporte(r[4] ?? '') ?? '' })
  }
  const iibb = new RegExp(`Total Retenido-Percibido ${IMPORTE_SC}`).exec(t)
  if (iibb) {
    const constancia = /N[uú]mero Constancia .*?(\d{6,} - \d+ - \d+)/.exec(t)
    retenciones.push({
      certificado: constancia ? (constancia[1] ?? '').replace(/ /g, '') : null,
      concepto: 'Ingresos Brutos',
      impuesto: 'iibb',
      importe: aImporte(iibb[1] ?? '') ?? '',
    })
  }
  return retenciones.some((r) => r.importe === '') ? null : sinRepetir(retenciones)
}

// ===== lectores/sancor.js =====

/* Sancor Seguros · el detalle está en el PDF "Orden de Pago General".
 *
 * El mail trae la orden y, aparte, una constancia por impuesto. La orden ya tiene todo:
 *   "Factura A N°: 0002-00001234 de 01.02.2026 Us: XXX N°Stro:2001234567 60.000,00"   una por factura
 *   "Ret. IIBB Buenos Aires (Pcia.) 3.000,00- Ganancias 2 2.000,00- IVA 1 14.000,00-"  las retenciones
 *   "IMPORTE TOTAL: 80.000,00"                                                         lo transferido
 * Las constancias repiten las retenciones; no se leen, para no contar dos veces. Un mail que trae
 * sólo constancias, sin la orden, todavía no se lee. La spec avisa que Sancor puede descontar
 * notas de crédito en la orden: si aparece una, el lector no adivina el signo y lo dice.
 *
 * Versión 2, por lo que mostraron 40 PDF reales: el punto de venta viene con 4 o con 5 dígitos
 * ("0002-" o "00002-"), a veces mezclados en la misma orden; la nota de crédito se escribe "Nota
 * de crédito" y su importe puede quedar lejos de su renglón. Por eso las retenciones se reconocen
 * por su nombre, y si queda un importe con "-" sin nombre conocido, o un comprobante que no se
 * pudo leer, el lector lo dice en vez de cerrar de casualidad. */

const VERSION_SANCOR = 2

/**
 * @param {Mail} mail
 * @returns {AvisoLeido | AvisoNoLeido}
 */
function leerSancor(mail) {
  const lector = 'sancor'
  const v = VERSION_SANCOR
  const t = enUnRenglon(mail.textoPdf)
  if (t === '') return noEntendido(lector, v, 'El mail no trae PDF, o no se les pudo sacar el texto.')

  const total = /IMPORTE TOTAL: ?(\d[\d.]*,\d{2})/.exec(t)
  if (!total) return noEntendido(lector, v, 'No encontré la "Orden de Pago General" (sólo constancias de retención, o un formato nuevo).')

  const orden = t.slice(0, total.index)
  if (/Nota de (cr[eé]dito|d[eé]bito)/i.test(orden)) {
    return noEntendido(lector, v, 'La orden incluye una nota de crédito o débito: todavía no sé leer cómo la descuenta.')
  }
  const filas = [...orden.matchAll(/Factura ([A-C]) N°: ?(\d{4,5})-(\d{8}) de (\d{2}\.\d{2}\.\d{4}) Us: \S+ N°Stro: ?(\S+) (\d[\d.]*,\d{2})/g)]
  const nombradas = [...orden.matchAll(/N°: ?\d{4,5}-\d{8}/g)].length
  if (filas.length === 0) return noEntendido(lector, v, 'La orden no nombra ningún comprobante con el formato "Factura A N°: 0002-00001234".')
  if (filas.length !== nombradas) return noEntendido(lector, v, `La orden nombra ${nombradas} comprobantes y pude leer ${filas.length}.`)

  // Las retenciones van entre la última factura y el IMPORTE TOTAL, cada una terminada en "-", y se
  // reconocen por su nombre. Un importe con "-" que no sea de una retención conocida no se adivina.
  const ultima = filas[filas.length - 1]
  const tramo = orden.slice((ultima?.index ?? 0) + (ultima?.[0].length ?? 0))
  /** @type {Retencion[]} */
  const retenciones = []
  for (const r of tramo.matchAll(/(Ret\. [^\d-]+?|Ganancias(?: \d)?|IVA(?: \d)?|Seguridad Social[^\d-]*?) (\d{1,3}(?:\.\d{3})*,\d{2})-/g)) {
    const concepto = (r[1] ?? '').trim()
    retenciones.push({ certificado: null, concepto, impuesto: impuestoDe(concepto), importe: aImporte(r[2] ?? '') ?? '' })
  }
  const descuentos = [...tramo.matchAll(/\d,\d{2}-/g)].length
  if (descuentos !== retenciones.length) {
    return noEntendido(lector, v, `La orden descuenta ${descuentos} importes y reconozco ${retenciones.length} retenciones: hay algo más que no sé qué es.`)
  }

  /** @type {LineaAviso[]} */
  const lineas = filas.map((f) => ({
    factura: { texto: `Factura ${f[1]} ${f[2]}-${f[3]}`, puntoVenta: Number(f[2]), numero: Number(f[3]) },
    siniestro: f[5] ?? null,
    bruto: aImporte(f[6] ?? ''),
    neto: null,
  }))
  const neto = aImporte(total[1] ?? '')
  if (lineas.length === 1 && lineas[0]) lineas[0].neto = neto

  const op = /N[uú]mero: ?(\d+)/.exec(t)
  const fecha = /COMPROBANTE DE PAGO .*?Fecha: ?(\d{2}\.\d{2}\.\d{4})/.exec(t) ?? /Fecha: ?(\d{2}\.\d{2}\.\d{4})/.exec(t)

  return conControl({
    lector,
    version: v,
    tipo: 'pago',
    op: op ? (op[1] ?? null) : null,
    fechaPago: fecha ? aFecha(fecha[1] ?? '') : null,
    neto,
    lineas,
    retenciones,
  }, brutoDeLasLineas(lineas))
}

// ===== lectores/triunfo.js =====

/* Triunfo Cooperativa de Seguros · "Notificación de Pago", con dos PDF: la orden de pago y el
 * certificado de retención de Ganancias. El cuerpo del mail no dice nada: todo está en los PDF.
 *
 * De la orden de pago:
 *   "Orden de Pago Número Fecha Documento 0001-00012345 30.10.2026"
 *   una línea por factura: "7100000001 0002A00003285Factura siniestros 20.10.2026 121.000,00 1,0000 ARS 121.000,00"
 *     (el número interno del documento; el punto de venta, la letra y el número pegados; el importe
 *     en la moneda local es el último)
 *   "Total Comprobantes: 121.000,00": el bruto
 *   los conceptos: "RET. IMP. A LAS GCIAS. 7100000001 30.10.2026 ARS2.420,00" (una por retención) y
 *     "TRANSF/DEBITO BANCO … CBU:****12345 30.10.2026 ARS118.580,00": lo transferido
 *   abajo, de cada factura: "7100000001/0002A00003285 <denuncia> <siniestro> <asegurado>". Ahí el número de
 *     factura a veces se corta y sus últimas cifras pasan al renglón de abajo, pegadas a la denuncia: por
 *     eso el siniestro se busca por el número interno del documento, que llega entero.
 * Del certificado: "Nº de certificado: 0001-00000123" y "pagado el 30.10.2026".
 *
 * Visto en los cuatro avisos que llegaron, de abril de 2025 a octubre de 2026. Siempre una retención
 * de Ganancias y una sola factura; el lector lee varias, y si no cierra, el control lo dice. */

const VERSION_TRIUNFO = 1

/**
 * @param {Mail} mail
 * @returns {AvisoLeido | AvisoNoLeido}
 */
function leerTriunfo(mail) {
  const lector = 'triunfo'
  const v = VERSION_TRIUNFO
  const t = enUnRenglon(mail.textoPdf)
  if (t === '') return noEntendido(lector, v, 'El mail no trae los PDF de la orden de pago, o no se les pudo sacar el texto.')

  const orden = /Orden de Pago N[uú]mero Fecha Documento (\d{4}-\d{8}) (\d{2}\.\d{2}\.\d{4})/i.exec(t)
  if (!orden) return noEntendido(lector, v, 'No encontré el número de la orden de pago ("Orden de Pago Número …").')
  if ([...t.matchAll(/Orden de Pago N[uú]mero/gi)].length > 1) return noEntendido(lector, v, 'El PDF trae más de una orden de pago: todavía no sé separarlas.')

  const facturas = [...t.matchAll(/(\d{10}) (\d{4})([A-C])(\d{8}) ?Factura siniestros (\d{2}\.\d{2}\.\d{4}) [\d.]+,\d{2} [\d.,]+ ARS (\d[\d.]*,\d{2})/gi)]
  if (facturas.length === 0) return noEntendido(lector, v, 'La orden no trae ninguna línea "Factura siniestros": puede ser otro comprobante, y lo mira una persona.')
  const comprobantes = /Total Comprobantes: ?(\d[\d.]*,\d{2})/i.exec(t)

  // El siniestro de cada documento, en el cuadro de abajo: "<doc>/<factura> <denuncia> <siniestro>".
  /** @type {Map<string, string>} */
  const siniestros = new Map()
  for (const s of t.matchAll(/(\d{10})\/\d{4}[A-C]\d+ (\d+) (\d+)/g)) siniestros.set(s[1] ?? '', s[3] ?? '')

  const transferencias = [...t.matchAll(/TRANSF\/DEBITO.*?\d{2}\.\d{2}\.\d{4} ARS ?(\d[\d.]*,\d{2})/gi)]
  if (transferencias.length !== 1) return noEntendido(lector, v, `Encontré ${transferencias.length} transferencias en la orden: no sé cuál es lo pagado.`)
  const neto = aImporte(transferencias[0]?.[1] ?? '')

  const certificados = [...t.matchAll(/N[º°o] de certificado: ?(\d{4}-\d{8})/gi)].map((m) => m[1] ?? '')
  /** @type {Retencion[]} */
  const retenciones = []
  for (const r of t.matchAll(/(RET\. [^\d]+?) ?\d{6,} \d{2}\.\d{2}\.\d{4} ARS ?(\d[\d.]*,\d{2})/gi)) {
    const concepto = (r[1] ?? '').trim()
    retenciones.push({ certificado: null, concepto, impuesto: impuestoDe(concepto), importe: aImporte(r[2] ?? '') ?? '' })
  }
  // Un certificado por retención, en el mismo orden. Si no son tantos como las retenciones, no se adivina.
  const conCertificado = certificados.length === retenciones.length
    ? retenciones.map((r, i) => ({ ...r, certificado: certificados[i] ?? null }))
    : retenciones

  /** @type {LineaAviso[]} */
  const lineas = facturas.map((f) => ({
    factura: { texto: `${f[3]} ${f[2]}-${f[4]}`, puntoVenta: Number(f[2]), numero: Number(f[4]) },
    siniestro: siniestros.get(f[1] ?? '') ?? null,
    bruto: aImporte(f[6] ?? ''),
    neto: null,
  }))
  const primera = lineas[0]
  if (lineas.length === 1 && primera) primera.neto = neto

  const pagado = /pagado el (\d{2}\.\d{2}\.\d{4})/i.exec(t)
  return conControl({
    lector,
    version: v,
    tipo: 'pago',
    op: orden[1] ?? null,
    fechaPago: aFecha((pagado ?? orden)[pagado ? 1 : 2] ?? ''),
    neto,
    lineas,
    retenciones: conCertificado,
  }, comprobantes ? aImporte(comprobantes[1] ?? '') : brutoDeLasLineas(lineas))
}

// ===== calendario.js =====

/* El calendario del taller (spec 015 de semaforo-base). Es lo único del robot que habla con Google
 * Calendar.
 *
 * Una vez por hora, al final del barrido: le pide a la base las fechas de hoy en adelante
 * (fn_robot_fechas_calendario) y deja igual el calendario "El Semáforo" de la cuenta del taller. Qué
 * crear, cambiar o borrar lo decide planDelCalendario (lectores/calendario.js, con tests); acá sólo se
 * hace.
 *
 * - Sólo toca los eventos con su marca: una propiedad oculta del evento con la marca que dio la base.
 *   Lo que carga una persona en el mismo calendario no lo toca nunca (RF-1504).
 * - No toca nada de antes de hoy: lo que pasó queda como está.
 * - Nunca agrega invitados: a un invitado Google le manda un mail, y el robot no le manda nada a nadie
 *   (R1). Un test lo verifica.
 *
 * Permiso (appsscript.json): el de Google Calendar. Apps Script no tiene uno más chico que deje crear
 * un calendario. */

const NOMBRE_CALENDARIO = 'El Semáforo'
const DESCRIPCION_CALENDARIO = 'Turnos, vencimientos de órdenes y fechas de pago, puestos solos por el robot del taller ' +
  'desde la app. Se le pueden agregar eventos a mano (pagos a proveedores, la VTV): el robot no los toca.'
/** La propiedad oculta donde cada evento del robot guarda su marca. */
const PROPIEDAD_DEL_ROBOT = 'semaforo'
/** Hasta dónde mira: lo más lejano es el vencimiento de una orden, al año. */
const ANIOS_ADELANTE = 2
/** Entre un cambio y otro. Google corta si se crean o borran muchos eventos seguidos ("Has creado o
 *  eliminado demasiados calendarios o eventos de calendario en poco tiempo"): el 2026-10-28, la primera
 *  carga, unos 200 de golpe, se cortó a los 20 segundos. */
const PAUSA_CALENDARIO_MS = 1000

/**
 * Pone el calendario al día. La llama barrer() al final de cada corrida; la primera vez se corre a mano,
 * para dar el permiso de Calendar.
 * @returns {string} una línea para el registro
 */
function sincronizarCalendario(inicio = Date.now()) {
  if (!hayPropiedadesDelRobot()) return 'Calendario sin actualizar: faltan las propiedades del robot.'
  const sesion = entrarALaBase()
  if (typeof sesion === 'string') return `Calendario sin actualizar: ${sesion}.`
  const { url, clave, token } = sesion
  const r = UrlFetchApp.fetch(`${url}/rest/v1/rpc/fn_robot_fechas_calendario`, {
    method: 'post', contentType: 'application/json', headers: { apikey: clave, Authorization: `Bearer ${token}` },
    muteHttpExceptions: true, payload: '{}',
  })
  if (r.getResponseCode() !== 200) return `Calendario sin actualizar: error HTTP ${r.getResponseCode()}: ${r.getContentText().slice(0, 200)}`
  const fechas = JSON.parse(r.getContentText())

  const calendario = calendarioDelTaller()
  const hoy = Utilities.formatDate(new Date(), ZONA, 'yyyy-MM-dd')
  const desde = aDiaDelCalendario(hoy)
  const hasta = new Date(desde.getFullYear() + ANIOS_ADELANTE, desde.getMonth(), desde.getDate())
  const porId = new Map()
  const eventos = []
  const sinMarca = []
  for (const e of calendario.getEvents(desde, hasta)) {
    if (!e.isAllDayEvent()) continue
    const fecha = Utilities.formatDate(e.getAllDayStartDate(), ZONA, 'yyyy-MM-dd')
    // Google devuelve también lo que termina justo hoy a las 0: eso es de ayer, y no se toca.
    if (fecha < hoy) continue
    porId.set(e.getId(), e)
    const marca = e.getTag(PROPIEDAD_DEL_ROBOT)
    const visto = { id: e.getId(), fecha, titulo: e.getTitle(), descripcion: e.getDescription() }
    if (marca) eventos.push({ ...visto, marca })
    else sinMarca.push(visto)
  }

  const plan = planDelCalendario(fechas, eventos, sinMarca)
  /** Cada cambio, en el orden en que se hace. */
  const tareas = [
    ...plan.borrar.map((id) => ({ que: 'borrados', hacer: () => porId.get(id).deleteEvent() })),
    ...plan.marcar.map(({ id, marca }) => ({ que: 'cambiados', hacer: () => porId.get(id).setTag(PROPIEDAD_DEL_ROBOT, marca) })),
    ...plan.cambiar.map(({ id, fecha }) => ({ que: 'cambiados', hacer: () => {
      const e = porId.get(id)
      if (Utilities.formatDate(e.getAllDayStartDate(), ZONA, 'yyyy-MM-dd') !== fecha.fecha) e.setAllDayDate(aDiaDelCalendario(fecha.fecha))
      if (e.getTitle() !== fecha.titulo) e.setTitle(fecha.titulo)
      if (e.getDescription() !== fecha.descripcion) e.setDescription(fecha.descripcion)
    } })),
    ...plan.crear.map((fecha) => ({ que: 'creados', hacer: () => crearConMarca(calendario, fecha) })),
  ]
  const hecho = { borrados: 0, cambiados: 0, creados: 0 }
  let googleFreno = false
  for (const tarea of tareas) {
    if (Date.now() - inicio > LIMITE_SUBIDA_MS) break
    try {
      tarea.hacer()
    } catch (e) {
      if (!esElFrenoDeGoogle(e)) throw e
      googleFreno = true
      break
    }
    hecho[tarea.que]++
    Utilities.sleep(PAUSA_CALENDARIO_MS)
  }

  if (tareas.length === 0) return `Calendario al día: ${fechas.length} fechas.`
  const hechos = hecho.borrados + hecho.cambiados + hecho.creados
  const quedan = tareas.length - hechos
  return `Calendario: ${hecho.creados} eventos nuevos, ${hecho.cambiados} cambiados y ${hecho.borrados} borrados` +
    (quedan === 0 ? '.' : `; quedan ${quedan}, siguen solos en la próxima corrida` +
      (googleFreno ? ' (Google pidió esperar: hay un límite de eventos seguidos).' : '.'))
}

/** Crea el evento y le pone la marca. Si Google corta entre las dos cosas, lo borra: un evento sin marca
 *  sería de una persona, y el robot crearía otro igual en la próxima corrida. */
function crearConMarca(calendario, fecha) {
  const e = calendario.createAllDayEvent(fecha.titulo, aDiaDelCalendario(fecha.fecha), { description: fecha.descripcion })
  try {
    e.setTag(PROPIEDAD_DEL_ROBOT, fecha.marca)
  } catch (error) {
    try { e.deleteEvent() } catch (_) { /* si tampoco se puede borrar, la próxima corrida le pone la marca */ }
    throw error
  }
}

/** ¿Es el límite de Google, que se pasa esperando? Con el idioma de la cuenta en castellano o en inglés. */
function esElFrenoDeGoogle(e) {
  return /demasiad|too many/i.test(String((e && e.message) || e))
}

/** Lo mismo, sin dejar que un error del calendario corte el barrido: queda en el registro. */
function sincronizarCalendarioSinCortar(inicio) {
  try {
    return sincronizarCalendario(inicio)
  } catch (e) {
    return `Calendario sin actualizar: ${(e && e.message) || e}`
  }
}

/** El calendario "El Semáforo" de la cuenta del taller. Si no está, lo crea, con la hora de Argentina. */
function calendarioDelTaller() {
  const propio = CalendarApp.getCalendarsByName(NOMBRE_CALENDARIO).find((c) => c.isOwnedByMe())
  return propio ?? CalendarApp.createCalendar(NOMBRE_CALENDARIO, { summary: DESCRIPCION_CALENDARIO, timeZone: ZONA })
}

/** "2026-10-27" → el día 27/10/2026 a las 0, en la zona del script (la de Argentina). */
function aDiaDelCalendario(fecha) {
  const [anio, mes, dia] = fecha.split('-').map(Number)
  return new Date(anio, mes - 1, dia)
}

// ===== mandar.js =====

/* La factura lista para mandar (spec 016 de semaforo-base). Es lo único del robot que escribe en Gmail,
 * y lo único que escribe es un BORRADOR: lo manda una persona (R1).
 *
 * En cada corrida, al final del barrido, le pide a la base dos listas (fn_robot_facturas_para_mandar):
 * - armar: las facturas con la factura y la orden firmada subidas desde la app. Baja los archivos del
 *   espacio "facturas-para-mandar", lee la factura (lectores/factura-arca.js), le pregunta a la base si
 *   cierra con la orden (fn_robot_controla_factura) y, si cierra, arma el borrador con los adjuntos
 *   (lectores/borrador.js) y lo anota con su conversación de Gmail.
 * - mirar: los borradores armados. Si en su conversación hay un mail enviado, lo anota como mandado (y
 *   la base registra el envío con el número del PDF); si el borrador ya no está, como borrado.
 *
 * Permiso (appsscript.json): el de Gmail para crear borradores (gmail.compose). Google no tiene uno que
 * deje crear borradores sin dejar mandar: lo que garantiza que no manda es el código, y un test lo
 * verifica (ninguna llamada a "send" en el robot). */

const ESPACIO_FACTURAS = 'facturas-para-mandar'

/**
 * Arma los borradores que estén listos y mira los que ya están. La llama barrer() al final de cada
 * corrida; la primera vez se corre a mano, para dar el permiso de Gmail.
 * @returns {string} una línea para el registro
 */
function armarFacturas(inicio = Date.now()) {
  if (!hayPropiedadesDelRobot()) return 'Facturas sin armar: faltan las propiedades del robot.'
  const sesion = entrarALaBase()
  if (typeof sesion === 'string') return `Facturas sin armar: ${sesion}.`
  const listas = llamarALaBase(sesion, 'fn_robot_facturas_para_mandar', {})
  if (typeof listas === 'string') return `Facturas sin armar: ${listas}`

  const hecho = { mandadas: 0, borradas: 0, armadas: 0, noCierran: 0, errores: /** @type {string[]} */ ([]) }
  for (const m of listas.mirar) {
    try {
      const visto = loQueSeVeDelBorrador(m)
      if (visto === null) continue
      const r = llamarALaBase(sesion, 'fn_robot_anota_lo_visto',
        { p_id: m.id, p_visto: visto.visto, p_message_id: visto.visto === 'mandado' ? visto.id : null, p_fecha: visto.visto === 'mandado' ? visto.fecha : null })
      if (typeof r === 'string' && /^error/.test(r)) hecho.errores.push(r)
      else if (visto.visto === 'mandado') hecho.mandadas++
      else hecho.borradas++
    } catch (e) {
      hecho.errores.push(`borrador ${m.borrador}: ${(e && e.message) || e}`)
    }
  }
  let quedan = 0
  for (const a of listas.armar) {
    if (Date.now() - inicio > LIMITE_SUBIDA_MS) {
      quedan++
      continue
    }
    try {
      const r = armarUnaFactura(sesion, a)
      if (r === 'armada') hecho.armadas++
      else if (r === 'no_cierra') hecho.noCierran++
      else hecho.errores.push(r)
    } catch (e) {
      hecho.errores.push(`orden ${a.orden}: ${(e && e.message) || e}`)
    }
  }

  const cuantos = (n, uno, varios) => (n === 0 ? '' : `${n} ${n === 1 ? uno : varios}`)
  const partes = [
    cuantos(hecho.armadas, 'borrador armado', 'borradores armados'),
    cuantos(hecho.noCierran, 'no cierra (lo dice la tarjeta)', 'no cierran (lo dice la tarjeta)'),
    cuantos(hecho.mandadas, 'mandada', 'mandadas'),
    cuantos(hecho.borradas, 'borrador borrado sin mandar', 'borradores borrados sin mandar'),
    quedan > 0 ? `quedan ${quedan}, siguen en la próxima corrida` : '',
    hecho.errores.length > 0 ? `${hecho.errores.length} con error (${hecho.errores[0]})` : '',
  ].filter((p) => p !== '')
  return partes.length === 0 ? 'Facturas para mandar: nada nuevo.' : `Facturas para mandar: ${partes.join(', ')}.`
}

/** Lo mismo, sin dejar que un error corte el barrido: queda en el registro. */
function armarFacturasSinCortar(inicio) {
  try {
    return armarFacturas(inicio)
  } catch (e) {
    return `Facturas sin armar: ${(e && e.message) || e}`
  }
}

/**
 * Baja los archivos, lee la factura, pregunta a la base y, si cierra, arma el borrador.
 * @returns {string} 'armada', 'no_cierra' o el error
 */
function armarUnaFactura(sesion, a) {
  const archivos = a.archivos.map((x) => ({ ...x, blob: bajarArchivo(sesion, x) }))
  const factura = archivos.find((x) => x.clase === 'factura')
  if (!factura) return `orden ${a.orden}: falta la factura`
  const leido = leerFacturaArca(textoDePdf(factura.blob))
  const control = llamarALaBase(sesion, 'fn_robot_controla_factura', { p_id: a.id, p_leido: leido })
  if (typeof control === 'string') return `orden ${a.orden}: ${control}`
  if (!control.armar) return 'no_cierra'

  const hora = Number(Utilities.formatDate(new Date(), ZONA, 'H'))
  const adjuntos = adjuntosEnOrden(archivos, control.archivo)
    .map((x) => ({ nombre: x.nombre, tipo: x.tipo, base64: Utilities.base64Encode(x.blob.getBytes()) }))
  const mensaje = mensajeDelBorrador({ para: control.para, asunto: control.asunto, cuerpo: cuerpoDelBorrador(hora, leido.letra), adjuntos })
  const borrador = Gmail.Users.Drafts.create({ message: { raw: Utilities.base64EncodeWebSafe(mensaje) } }, 'me')
  const anotado = llamarALaBase(sesion, 'fn_robot_anota_borrador', { p_id: a.id, p_borrador_id: borrador.id, p_hilo_id: borrador.message.threadId })
  return typeof anotado === 'string' && /^error/.test(anotado) ? `orden ${a.orden}: el borrador se armó pero no se anotó (${anotado})` : 'armada'
}

/**
 * ¿Se mandó el borrador, o se borró? Se mira la conversación, no el asunto: así se reconoce aunque una
 * persona lo cambie antes de mandar, o aunque no diga el número (Allianz).
 * @returns {{ visto: 'mandado', id: string, fecha: string } | { visto: 'borrado' } | null} null: sigue esperando
 */
function loQueSeVeDelBorrador(m) {
  const hilo = siExiste(() => Gmail.Users.Threads.get('me', m.hilo, { format: 'minimal' }))
  const enviado = hilo && (hilo.messages || [])
    .find((x) => (x.labelIds || []).includes('SENT') && !(x.labelIds || []).includes('DRAFT'))
  if (enviado) return { visto: 'mandado', id: enviado.id, fecha: Utilities.formatDate(new Date(Number(enviado.internalDate)), ZONA, 'yyyy-MM-dd') }
  if (siExiste(() => Gmail.Users.Drafts.get('me', m.borrador, { format: 'minimal' })) === null) return { visto: 'borrado' }
  return null
}

/** Lo que devuelve Gmail, o null si no existe. Cualquier otro error sigue de largo: no es "se borró". */
function siExiste(pedir) {
  try {
    return pedir()
  } catch (e) {
    if (/not found|no se encontr|404/i.test(String((e && e.message) || e))) return null
    throw e
  }
}

/** Un archivo del espacio de la base, con el token del robot (que sólo puede leer). */
function bajarArchivo({ url, clave, token }, archivo) {
  const ruta = archivo.ruta.split('/').map(encodeURIComponent).join('/')
  const r = UrlFetchApp.fetch(`${url}/storage/v1/object/authenticated/${ESPACIO_FACTURAS}/${ruta}`, {
    headers: { apikey: clave, Authorization: `Bearer ${token}` }, muteHttpExceptions: true,
  })
  if (r.getResponseCode() !== 200) throw new Error(`no se pudo bajar "${archivo.nombre}" (HTTP ${r.getResponseCode()})`)
  return r.getBlob().setName(archivo.nombre).setContentType(archivo.tipo)
}

/**
 * Una función de la base. Devuelve lo que contesta, o un texto que empieza con "error".
 * @returns {any}
 */
function llamarALaBase({ url, clave, token }, funcion, datos) {
  const r = UrlFetchApp.fetch(`${url}/rest/v1/rpc/${funcion}`, {
    method: 'post', contentType: 'application/json', headers: { apikey: clave, Authorization: `Bearer ${token}` },
    muteHttpExceptions: true, payload: JSON.stringify(datos),
  })
  if (r.getResponseCode() !== 200 && r.getResponseCode() !== 204) return `error HTTP ${r.getResponseCode()}: ${r.getContentText().slice(0, 200)}`
  const texto = r.getContentText()
  return texto === '' ? null : JSON.parse(texto)
}

// ===== resumen.js =====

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

// ===== planilla.js =====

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

// ===== barrido.js =====

/* El barrido de Gmail. Plan 005, fase 0: el corpus, sin tocar la base.
 *
 * Es lo único que habla con Google. Corre dentro de la cuenta del taller, ligado a una planilla,
 * y escribe ahí, en pestañas:
 *   remitentes   de quién se esperan avisos de pago (se edita a mano; es un dato, no código)
 *   avisos       cada mail de esos remitentes, una vez, con su cuerpo y el texto de sus PDF
 *   lineas       qué factura (o siniestro) nombra cada aviso, bruto y neto, y si el aviso cierra
 *   retenciones  las retenciones que informa cada aviso
 *   acuses       "recibimos / aprobamos tu factura", "la fecha de pago es…": NO son pagos (R3)
 *   enviados     las facturas que mandó el taller, con el asunto estándar. Se suben a la base
 *                (spec 012): con ellas la base vincula sola cada factura a su orden
 *   ordenes      las órdenes de trabajo (spec 010). Éstas además se suben solas a la base: la
 *                columna "base" dice qué contestó (cargada, a_confirmar, ya_estaba, sin_compania…)
 *   dominios_ordenes  de qué dominios se esperan órdenes mandadas por una persona, con su compañía
 *                (las compañías las suma el robot; los estudios y peritos se agregan acá a mano)
 *
 * Permisos (appsscript.json): leer Gmail, crear archivos propios en Drive, escribir en esta
 * planilla, llamar a la API de Drive para sacar el texto de los PDF, y Google Calendar para el
 * calendario del taller (calendario.js, spec 015). Ninguno deja mandar, borrar ni modificar un mail
 * (R1): no es una promesa, es lo que Google le autoriza.
 *
 * Se puede correr todas las veces que se quiera: un mail que ya está en la planilla se saltea.
 * Cada corrida para a los 4 minutos y medio (Apps Script corta a los 6) y la siguiente sigue
 * donde quedó. */

const DESDE = '2025/01/01'
const ZONA = 'America/Argentina/Buenos_Aires'
const LIMITE_MS = 4.5 * 60 * 1000
/** Entre mail y mail al releer: Gmail corta si se le piden demasiados por minuto. */
const PAUSA_GMAIL_MS = 300
/** Una celda de Sheets admite 50.000 caracteres. */
const MAX_CELDA = 49000

const COLUMNAS = {
  remitentes: ['remitente', 'compañía'],
  avisos: ['message_id', 'fecha', 'remitente', 'asunto', 'cuerpo', 'pdfs', 'texto_pdf', 'lector', 'version', 'estado', 'motivo', 'control', 'pdfs_drive', 'base'],
  lineas: ['message_id', 'fecha_aviso', 'remitente', 'tipo', 'op', 'fecha_pago', 'factura_como_dice', 'punto_venta', 'numero', 'siniestro', 'bruto', 'neto', 'neto_del_aviso', 'control', 'lector', 'version'],
  retenciones: ['message_id', 'certificado', 'concepto', 'impuesto', 'importe'],
  acuses: ['message_id', 'fecha', 'remitente', 'tipo', 'factura_como_dice', 'punto_venta', 'numero', 'siniestro', 'monto', 'fecha_prometida', 'referencia', 'lector'],
  enviados: ['message_id', 'fecha', 'para', 'asunto', 'tipo', 'factura', 'siniestro', 'orden_de_compra', 'base'],
  ordenes: ['message_id', 'fecha', 'plataforma', 'tipo', 'compania', 'siniestro', 'patente', 'vehiculo', 'perito', 'perito_mail', 'monto', 'franquicia', 'repuestos', 'pdfs_drive', 'lector', 'base', 'referencia', 'a_confirmar', 'remitente', 'asunto', 'adjuntos', 'nota'],
  dominios_ordenes: ['dominio', 'compañía'],
}

/* Las casillas automáticas que mandan órdenes de trabajo (spec 010, RF-1015): Orion (la de hoy y las
 * dos viejas), La Mercantil (la de hoy y la vieja), Nación por Valua, Zurich por Grant, y cualquiera de
 * Cooperación. Se barren aparte de los avisos de pago. Las de personas las trae otra búsqueda, por
 * dominio (RF-1014). */
const REMITENTES_ORDENES = ['sistemas@mg.sistema-orion.com', 'sistema.orion@cesvi.com.ar', 'sistemas@mg.cesvi.com.ar',
  'no-responder@mail.lamercantil.flowable-managed.com', 'no-responder@lamercantil.com.ar', 'avisos@sistemavalua.info',
  'zurich@grant.com.ar', 'cooperacionseguros.com.ar']

/* Los remitentes conocidos. Son casillas automáticas de las compañías, no de personas. Cada uno se
 * ofrece a la pestaña una sola vez (sumarRemitentesNuevos): manda la pestaña, y uno que alguien borró
 * no vuelve. Triunfo, desde el 2026-10-27: manda la orden de pago y el certificado en PDF. */
const REMITENTES_INICIALES = [
  ['no_responder@fedpat.com.ar', 'Federación Patronal'],
  ['enviosautomaticos@lasegunda.com.ar', 'La Segunda'],
  ['pagossc@sancristobal.com.ar', 'San Cristóbal'],
  ['noresponder@lps.com.ar', 'LPS'],
  ['no-responder@lps.com.ar', 'LPS'],
  ['nacion-seguros@nacion-seguros.com.ar', 'Nación'],
  ['noresponder@cooperacionseguros.com.ar', 'Cooperación'],
  ['retenciones.rus@riouruguay.com.ar', 'Río Uruguay'],
  ['infoproveedores@sancorseguros.com', 'Sancor'],
  ['applebsp@pseguros.com.ar', 'Provincia'],
  ['proveedoresmdp@allianz.com.ar', 'Allianz'],
  ['help@allianz.com.ar', 'Allianz'],
  ['no-responder@mail.lamercantil.flowable-managed.com', 'Mercantil Andina'],
  ['ar-sap@galiciaseguros.com.ar', 'Galicia / SURA'],
  ['no-reply@cobranzas.com', 'La Caja (portal cobranzas.com)'],
  ['facturacion.zurich@grant.com.ar', 'Zurich (Grant): acuses de factura'],
  ['triunfonet_erp@triunfoseguros.com', 'Triunfo'],
]

/* ------------------------------------------------------------------------------------------- */
/* Lo que se corre                                                                              */
/* ------------------------------------------------------------------------------------------- */

/** Trae de Gmail lo nuevo. Es la función del disparador horario. */
function barrer() {
  const inicio = Date.now()
  const hojas = prepararHojas()
  const remitentes = leerRemitentes(hojas.remitentes)
  if (remitentes.length === 0) throw new Error('La pestaña "remitentes" está vacía.')
  // Primero la planilla de la plata (enmienda 2027 de la spec 013): es rápida, y lo que cargó una
  // persona no tiene que esperar a que termine Gmail.
  const planilla = subirLaPlanillaSinCortar(inicio)

  const nuevosAvisos = barrerConsulta(
    `from:(${remitentes.join(' OR ')}) after:${DESDE}`,
    idsGuardados(hojas.avisos),
    (id) => guardarAviso(id, hojas),
    inicio,
  )
  const nuevosEnvios = barrerConsulta(
    // Cualquier asunto con "factura": el estándar, y los escritos a mano ("Factura: 3586",
    // "Siniestro … Factura 3308"). Lo que no es un envío queda como 'otro'.
    `in:sent subject:factura after:${DESDE}`,
    idsGuardados(hojas.enviados),
    (id) => guardarEnvio(id, hojas),
    inicio,
  )
  // Las dos búsquedas de órdenes comparten la lista de vistos: un mail que traen las dos se lee una vez.
  const dominios = dominiosDeOrdenes(hojas.dominios_ordenes.getDataRange().getValues().slice(1))
  const ordenesVistas = idsGuardados(hojas.ordenes)
  const nuevasOrdenes = barrerConsulta(
    `from:(${REMITENTES_ORDENES.join(' OR ')}) subject:(orden) after:${DESDE}`,
    ordenesVistas,
    (id) => guardarOrden(id, hojas, dominios),
    inicio,
  )
  // Las que manda una persona (RF-1014): de un dominio de la pestaña, como remitente o en copia, con
  // algún PDF. Trae también avisos y pólizas de esas compañías: guardarOrden los descarta por el
  // nombre del adjunto, sin bajarlos. Lo que manda el taller mismo no se mira.
  const deDominios = [...dominios.keys()].join(' OR ')
  const paraConfirmar = dominios.size === 0 ? { guardados: 0, cortado: false } : barrerConsulta(
    `(from:(${deDominios}) OR cc:(${deDominios})) has:attachment filename:pdf -from:me after:${DESDE}`,
    ordenesVistas,
    (id) => guardarOrden(id, hojas, dominios),
    inicio,
  )
  // Primero las órdenes, después los envíos y al final los avisos: la base vincula cada factura a una
  // orden que ya esté, y un pago a una factura que ya tenga su orden.
  const subidas = subirOrdenes(hojas.ordenes, inicio)
  const envios = subirEnvios(hojas.enviados, inicio)
  const avisos = subirAvisos(hojas.avisos, inicio)
  // Al final, el calendario (spec 015): con lo que la base ya sabe después de esta corrida. Y las
  // facturas para mandar (spec 016): arma los borradores que estén listos y mira los que ya están.
  const calendario = sincronizarCalendarioSinCortar(inicio)
  const facturas = armarFacturasSinCortar(inicio)
  // Y los lunes, el resumen de las órdenes por vencer (spec 015, enmienda del 2026-12-03).
  const resumen = resumenDeLosLunesSinCortar()
  console.log(`Avisos nuevos: ${nuevosAvisos.guardados}. Envíos nuevos: ${nuevosEnvios.guardados}. ` +
    `Mails de órdenes nuevos: ${nuevasOrdenes.guardados + paraConfirmar.guardados}. ${planilla} ${subidas} ${envios} ${avisos} ${calendario} ${facturas}` +
    (resumen ? ` ${resumen}` : '') +
    (nuevosAvisos.cortado || nuevosEnvios.cortado || nuevasOrdenes.cortado || paraConfirmar.cortado ? ' Quedan más: la próxima corrida sigue.' : ' Al día.'))
}

/**
 * Vuelve a leer todos los avisos de la planilla con los lectores de hoy, sin ir a Gmail (RF-508).
 * Se corre a mano después de corregir o agregar un lector. Rehace "lineas" y "retenciones", y marca
 * para volver a subir a la base los avisos cuya lectura cambió (la base guarda la nueva y deja la
 * vieja: nada se borra).
 */
function releer() {
  const hojas = prepararHojas()
  vaciar(hojas.lineas)
  vaciar(hojas.retenciones)
  vaciar(hojas.acuses)
  const filas = hojas.avisos.getDataRange().getValues().slice(1)
  const lineas = []
  const retenciones = []
  const acuses = []
  filas.forEach((f, i) => {
    const aviso = { id: String(f[0]), fecha: String(f[1]), remitente: String(f[2]) }
    const leido = leerAviso({ remitente: aviso.remitente, asunto: String(f[3]), cuerpo: String(f[4]), textoPdf: String(f[6]),
      adjuntos: String(f[5]).split('\n').filter((n) => n !== ''), copia: '' })
    const estado = estadoDe(leido)
    // Si cambió el lector, la versión, el estado o el control, la base tiene que ver la lectura nueva.
    if ([0, 1, 2, 4].some((k) => String(f[7 + k] ?? '') !== String(estado[k] ?? ''))) hojas.avisos.getRange(i + 2, 14).setValue('')
    hojas.avisos.getRange(i + 2, 8, 1, 5).setValues([estado])
    lineas.push(...filasDeLineas(aviso, leido))
    retenciones.push(...filasDeRetenciones(aviso.id, leido))
    acuses.push(...filasDeAcuses(aviso, leido))
  })
  agregar(hojas.lineas, lineas)
  agregar(hojas.retenciones, retenciones)
  agregar(hojas.acuses, acuses)
  console.log(`Releídos ${filas.length} avisos: ${lineas.length} líneas, ${retenciones.length} retenciones, ${acuses.length} acuses.`)
}

/* ------------------------------------------------------------------------------------------- */
/* Gmail                                                                                        */
/* ------------------------------------------------------------------------------------------- */

function barrerConsulta(consulta, vistos, guardar, inicio) {
  let pagina
  let guardados = 0
  do {
    const r = Gmail.Users.Messages.list('me', { q: consulta, maxResults: 100, pageToken: pagina })
    for (const m of r.messages || []) {
      if (vistos.has(m.id)) continue
      if (Date.now() - inicio > LIMITE_MS) return { guardados, cortado: true }
      guardar(m.id)
      vistos.add(m.id)
      guardados++
    }
    pagina = r.nextPageToken
  } while (pagina)
  return { guardados, cortado: false }
}

function guardarAviso(id, hojas) {
  const msg = Gmail.Users.Messages.get('me', id, { format: 'full' })
  const partes = aplanar(msg.payload)
  const aviso = { id, fecha: fechaDe(msg), remitente: encabezado(msg, 'From') }
  const asunto = encabezado(msg, 'Subject')
  const cuerpo = cuerpoDe(partes)

  const { nombres, idsDrive, textoPdf } = guardarPdfs(id, partes, aviso.fecha)

  const leido = leerAviso({ remitente: aviso.remitente, asunto, cuerpo, textoPdf, adjuntos: adjuntosDe(partes), copia: encabezado(msg, 'Cc') })
  // Se lee el texto tal cual y se guarda sin claves (lectores/claves.js).
  agregar(hojas.avisos, [[id, aviso.fecha, aviso.remitente, asunto, cortar(paraGuardar(cuerpo)), nombres.join('\n'), cortar(paraGuardar(textoPdf)), ...estadoDe(leido), idsDrive.join('\n')]])
  agregar(hojas.lineas, filasDeLineas(aviso, leido))
  agregar(hojas.retenciones, filasDeRetenciones(id, leido))
  agregar(hojas.acuses, filasDeAcuses(aviso, leido))
}

/**
 * Una orden de trabajo, a su pestaña. A la base la sube después subirOrdenes (RF-1005).
 * Lo que no es una orden (un recordatorio, un aviso de pago) se guarda igual, con tipo "otro", para no
 * volver a leerlo.
 *
 * Primero se decide sin bajar nada: alcanzan el remitente, la copia, el asunto y los NOMBRES de los
 * adjuntos. Sólo si es una orden se suben sus PDF a Drive y se vuelve a leer con su texto (el monto
 * está ahí). La búsqueda de las órdenes de personas trae muchos mails de las compañías que no son
 * órdenes: bajar sus PDF sería llenar Drive y gastar el tiempo de la corrida en nada.
 */
function guardarOrden(id, hojas, dominios) {
  agregar(hojas.ordenes, [filaParaMail(id, dominios)])
}

/**
 * La fila de "ordenes" de un mail. Una que no es orden ('otro') guarda igual de quién es, el asunto,
 * los adjuntos y con qué versión del lector se leyó: si el lector se equivocó, se encuentra y se
 * relee con releerOrdenesOtro (nada se pierde). Los PDF de las casillas automáticas se suben a Drive
 * aunque el mail no sea una orden; los de la búsqueda por dominio, no (son avisos y pólizas).
 */
function filaParaMail(id, dominios, yaEnDrive = []) {
  const msg = Gmail.Users.Messages.get('me', id, { format: 'full' })
  const partes = aplanar(msg.payload)
  const fecha = fechaDe(msg)
  const mail = {
    remitente: encabezado(msg, 'From'),
    asunto: encabezado(msg, 'Subject'),
    cuerpo: paraGuardar(cuerpoDe(partes)),
    textoPdf: '',
    adjuntos: adjuntosDe(partes),
    copia: encabezado(msg, 'Cc'),
  }
  if (leerOrden(mail, dominios) === null) {
    const idsDrive = esCasillaDeOrdenes(direccionDe(mail.remitente)) ? guardarPdfs(id, partes, fecha, yaEnDrive).idsDrive : []
    return filaDeOrden(id, fecha, null, idsDrive, mail)
  }
  const { idsDrive, textoPdf } = guardarPdfs(id, partes, fecha, yaEnDrive)
  return filaDeOrden(id, fecha, leerOrden({ ...mail, textoPdf }, dominios), idsDrive, mail)
}

/**
 * Vuelve a leer, con el lector de hoy, los mails de "ordenes" que no pueden entrar a la base: los que
 * quedaron como 'otro', y las órdenes que la base no acepta porque el lector no supo la compañía o el
 * siniestro (una compañía de Orion que no conocía, una marca que no estaba en la lista). Los trae de
 * Gmail por su id y reemplaza la fila, sin agregar otra. Los PDF que ya están en Drive no se vuelven a
 * subir. Se corre a mano después de mejorar el lector o de sumar un dominio a dominios_ordenes.
 * Comparte el límite de tiempo del barrido: si se corta, se vuelve a correr y sigue.
 */
function releerOrdenesOtro() {
  const inicio = Date.now()
  const hojas = prepararHojas()
  const dominios = dominiosDeOrdenes(hojas.dominios_ordenes.getDataRange().getValues().slice(1))
  const filas = hojas.ordenes.getDataRange().getValues().slice(1)
  // Por dónde iba la vuelta anterior, si se cortó: una 'otro' releída sigue siendo 'otro', y empezar
  // siempre de arriba haría que nunca se llegue al final.
  const props = PropertiesService.getScriptProperties()
  let i = Number(props.getProperty('releer_desde_fila') || 0)
  let releidas = 0
  let ahoraEntran = 0
  let corte = ''
  for (; i < filas.length; i++) {
    const f = filas[i] ?? []
    if (!hayQueReleer(f)) continue
    if (Date.now() - inicio > LIMITE_MS) { corte = 'se acabó el tiempo'; break }
    let nueva
    try {
      nueva = filaParaMail(String(f[0]), dominios, String(f[13] ?? '').split('\n').filter((d) => d !== ''))
    } catch (e) {
      // Gmail limita cuántos mails se piden por minuto: se frena acá y la próxima vez sigue.
      if (!/quota|rate ?limit/i.test(String(e.message))) throw e
      corte = 'Gmail pidió una pausa'
      break
    }
    hojas.ordenes.getRange(i + 2, 1, 1, nueva.length).setValues([nueva])
    releidas++
    if (!hayQueReleer(nueva)) ahoraEntran++
    Utilities.sleep(PAUSA_GMAIL_MS)
  }
  if (corte) props.setProperty('releer_desde_fila', String(i))
  else props.deleteProperty('releer_desde_fila')
  console.log(`Releídos ${releidas} mails: ${ahoraEntran} ahora pueden entrar a la base. ` +
    (corte ? `Quedan más (${corte}): esperá un minuto y ejecutá releerOrdenesOtro de nuevo, sigue desde la fila ${i + 2}.` : 'Terminó.'))
}

/**
 * Completa el monto de las órdenes que entraron sin él (PENDIENTES 2.2). El lector de antes no sabía
 * leer el cuadro "Total Peritado" de Orion: las órdenes quedaron en la planilla y en la base sin monto.
 * Esto vuelve a leer el PDF que ya está en Drive (no pide nada a Gmail), anota el monto en la planilla
 * y se lo pasa a la base, que lo pone sólo si la orden no tenía ninguno. Se corre a mano, una vez,
 * después de pegar el robot nuevo. Si se acaba el tiempo, se vuelve a correr y sigue donde quedó.
 */
function completarMontos() {
  const inicio = Date.now()
  const hojas = prepararHojas()
  const filas = hojas.ordenes.getDataRange().getValues().slice(1)
  const sesion = entrarALaBase()
  if (typeof sesion === 'string') { console.log(`Montos sin completar: ${sesion}.`); return }
  const props = PropertiesService.getScriptProperties()
  let i = Number(props.getProperty('montos_desde_fila') || 0)
  let miradas = 0
  let completadas = 0
  let corte = false
  for (; i < filas.length; i++) {
    const f = filas[i] ?? []
    if (!faltaElMonto(f)) continue
    if (Date.now() - inicio > LIMITE_MS) { corte = true; break }
    miradas++
    const monto = montoDeLosPdf(String(f[13]).split('\n').filter((d) => d !== ''))
    if (monto === null) continue
    hojas.ordenes.getRange(i + 2, 11).setValue(monto)
    const r = UrlFetchApp.fetch(`${sesion.url}/rest/v1/rpc/fn_robot_completa_monto`, {
      method: 'post', contentType: 'application/json', headers: { apikey: sesion.clave, Authorization: `Bearer ${sesion.token}` },
      muteHttpExceptions: true,
      // El monto viaja como texto: no pasa por un float.
      payload: JSON.stringify({ p_gmail_message_id: String(f[0]), p_monto: monto }),
    })
    if (r.getResponseCode() === 200 && JSON.parse(r.getContentText()) === 'completado') completadas++
  }
  if (corte) props.setProperty('montos_desde_fila', String(i))
  else props.deleteProperty('montos_desde_fila')
  console.log(`Miré ${miradas} órdenes sin monto: ${completadas} quedaron con su monto en la base. ` +
    (corte ? `Se acabó el tiempo: ejecutá completarMontos de nuevo, sigue desde la fila ${i + 2}.` : 'Terminó.'))
}

/**
 * ¿Es una orden sin monto, con su PDF en Drive?
 * @param {readonly unknown[]} f
 */
function faltaElMonto(f) {
  return String(f[3]) === 'orden' && String(f[10] ?? '') === '' && String(f[13] ?? '') !== ''
}

/**
 * El monto que dicen los PDF de una orden, que ya están en Drive. Null si ninguno lo dice claro.
 * @param {readonly string[]} idsDrive
 * @returns {string | null}
 */
function montoDeLosPdf(idsDrive) {
  for (const id of idsDrive) {
    const r = UrlFetchApp.fetch(`https://www.googleapis.com/drive/v3/files/${id}?alt=media`, {
      headers: { Authorization: `Bearer ${ScriptApp.getOAuthToken()}` },
      muteHttpExceptions: true,
    })
    if (r.getResponseCode() !== 200) continue
    const monto = montoDelPdf(textoDePdf(r.getBlob()))
    if (monto !== null) return monto
  }
  return null
}

/**
 * ¿La fila no puede entrar a la base así como está? Una 'otro', o una orden sin compañía o sin siniestro
 * que no es para confirmar (la base la rechaza). Lo que la base ya cargó no se toca.
 * @param {readonly unknown[]} f
 */
function hayQueReleer(f) {
  if (String(f[3]) === 'otro') return true
  if (SUBIDA_TERMINADA.includes(String(f[15] ?? '')) || String(f[17] ?? '') === 'sí') return false
  return String(f[4] ?? '') === '' || String(f[5] ?? '') === ''
}

/** Las columnas de "ordenes", en su orden. a_confirmar dice "sí" en las que el robot adivinó (RF-1014). */
function filaDeOrden(id, fecha, o, idsDrive, mail) {
  const drive = idsDrive.join('\n')
  const deDonde = [mail.remitente, mail.asunto, mail.adjuntos.join('\n')]
  if (o === null) return [id, fecha, '', 'otro', '', '', '', '', '', '', '', '', '', drive, `ordenes v${VERSION_ORDENES}`, '', '', '', ...deDonde, '']
  return [id, fecha, o.plataforma, o.tipo, o.compania || '', o.siniestro || '', o.patente || '', o.vehiculo || '', o.perito || '',
    o.peritoMail || '', o.monto || '', o.franquicia || '', o.repuestos || '', drive, o.lector, '', o.referencia || '',
    o.aConfirmar ? 'sí' : '', ...deDonde, o.nota || '']
}

/* ------------------------------------------------------------------------------------------- */
/* La base (spec 010: las órdenes se cargan solas)                                              */
/* ------------------------------------------------------------------------------------------- */

/* Lo que contesta la base y ya no hace falta volver a mandar. Cualquier otra cosa (sin_compania,
 * sin_siniestro, un error de red) se reintenta en la próxima corrida: así, sumar una compañía a la
 * lista del lector y correr releerOrdenesOtro, o completar a mano el siniestro en la planilla, alcanza
 * para que la orden entre. */
const SUBIDA_TERMINADA = ['cargada', 'a_confirmar', 'ya_estaba', 'reenvio', 'anulada']

/** Hasta cuándo puede subir órdenes una corrida: un margen antes de los 6 minutos de Apps Script. */
const LIMITE_SUBIDA_MS = 5.25 * 60 * 1000

/**
 * Sube a la base las órdenes de la pestaña que todavía no entraron, de la más vieja a la más nueva:
 * una anulación tiene que llegar después de su orden. El robot entra con su propio usuario (rol
 * robot) y sólo puede llamar a fn_robot_guarda_orden: no lee ni borra nada.
 *
 * Necesita cuatro propiedades del script: SUPABASE_URL, SUPABASE_CLAVE_PUBLICA, ROBOT_MAIL y
 * ROBOT_CLAVE. Si faltan, no sube nada y lo dice: la planilla se sigue llenando igual.
 * Comparte el reloj con el barrido: si se acaba el tiempo, corta y la próxima corrida sigue.
 * @returns {string} una línea para el registro
 */
function subirOrdenes(hoja, inicio = Date.now()) {
  if (!hayPropiedadesDelRobot()) return 'Órdenes sin subir: faltan las propiedades del robot.'

  const pendientes = hoja.getDataRange().getValues().slice(1)
    .map((f, i) => ({ f, fila: i + 2 }))
    .filter(({ f }) => (f[3] === 'orden' || f[3] === 'anulacion') && !SUBIDA_TERMINADA.includes(String(f[15])))
    .sort((a, b) => String(a.f[1]).localeCompare(String(b.f[1])))
  if (pendientes.length === 0) return 'Órdenes en la base: al día.'

  const sesion = entrarALaBase()
  if (typeof sesion === 'string') return `Órdenes sin subir: ${sesion}.`
  const { url, clave, token } = sesion

  let cargadas = 0
  let hechas = 0
  for (const { f, fila } of pendientes) {
    if (Date.now() - inicio > LIMITE_SUBIDA_MS) return `Órdenes a la base: ${cargadas} de ${hechas}; quedan ${pendientes.length - hechas}, siguen en la próxima corrida.`
    const r = UrlFetchApp.fetch(`${url}/rest/v1/rpc/fn_robot_guarda_orden`, {
      method: 'post', contentType: 'application/json', headers: { apikey: clave, Authorization: `Bearer ${token}` },
      muteHttpExceptions: true,
      payload: JSON.stringify({
        p_gmail_message_id: String(f[0]), p_tipo: f[3], p_compania: String(f[4]) || null, p_siniestro: String(f[5]),
        p_patente: String(f[6]) || null, p_fecha: String(f[1]).slice(0, 10),
        // El monto viaja como texto, igual que lo guarda la planilla: no pasa por un float.
        p_monto: String(f[10]) || null, p_perito: String(f[8]) || null, p_perito_mail: String(f[9]) || null,
        p_vehiculo: String(f[7]) || null, p_referencia: String(f[16] ?? '') || null,
        // Lo que dice el mail de la franquicia y los repuestos: va a la base tal cual, para no perderlo.
        // La nota (por ejemplo, que el mail trae varias órdenes) también, para quien la confirma.
        p_observaciones: [f[11], f[12], f[21]].map((x) => String(x ?? '')).filter((x) => x !== '' && x !== 'undefined').join(' · ') || null,
        // Las que el robot adivinó (RF-1014): entran aunque no sepa la compañía, y no cuentan hasta que
        // una persona las confirma. Las filas de antes de esta columna no la tienen: no son a confirmar.
        p_a_confirmar: String(f[17] ?? '') === 'sí',
      }),
    })
    const respuesta = r.getResponseCode() === 200 ? JSON.parse(r.getContentText()) : `error HTTP ${r.getResponseCode()}: ${r.getContentText().slice(0, 200)}`
    hoja.getRange(fila, 16).setValue(respuesta)
    if (respuesta === 'cargada' || respuesta === 'a_confirmar' || respuesta === 'anulada') cargadas++
    hechas++
  }
  return `Órdenes a la base: ${cargadas} de ${pendientes.length} pendientes.`
}

/** ¿Están las cuatro propiedades con que el robot entra a la base? */
function hayPropiedadesDelRobot() {
  const props = PropertiesService.getScriptProperties()
  return ['SUPABASE_URL', 'SUPABASE_CLAVE_PUBLICA', 'ROBOT_MAIL', 'ROBOT_CLAVE'].every((k) => !!props.getProperty(k))
}

/**
 * Entra a la base con el usuario del robot. Devuelve la URL, la clave pública y el token, o por qué
 * no pudo (para el registro).
 * @returns {{ url: string, clave: string, token: string } | string}
 */
function entrarALaBase() {
  const props = PropertiesService.getScriptProperties()
  const url = props.getProperty('SUPABASE_URL')
  const clave = props.getProperty('SUPABASE_CLAVE_PUBLICA')
  const r = UrlFetchApp.fetch(`${url}/auth/v1/token?grant_type=password`, {
    method: 'post', contentType: 'application/json', headers: { apikey: clave },
    payload: JSON.stringify({ email: props.getProperty('ROBOT_MAIL'), password: props.getProperty('ROBOT_CLAVE') }),
    muteHttpExceptions: true,
  })
  if (r.getResponseCode() !== 200) return `el robot no pudo entrar a la base (HTTP ${r.getResponseCode()})`
  return { url: String(url), clave: String(clave), token: JSON.parse(r.getContentText()).access_token }
}

/* Lo que contesta la base por un envío de factura. Cualquiera de éstas quiere decir que la base ya lo
 * tiene: si todavía no vinculó (falta el CSV de ARCA, hay dos órdenes), lo vuelve a intentar ella
 * sola cuando se sube el CSV. Un error (de red, de permisos) se reintenta en la próxima corrida. */
const ENVIO_EN_LA_BASE = ['vinculada', 'ya_estaba', 'sin_factura_en_arca', 'factura_ambigua', 'sin_siniestro', 'sin_orden', 'varias_ordenes']

/**
 * Sube a la base los envíos de factura de la pestaña que todavía no entraron (spec 012, RF-1201): la
 * base busca la factura en ARCA y la orden de ese siniestro, y si no hay dudas las vincula.
 * @returns {string} una línea para el registro
 */
function subirEnvios(hoja, inicio = Date.now()) {
  if (!hayPropiedadesDelRobot()) return 'Envíos sin subir: faltan las propiedades del robot.'
  const pendientes = hoja.getDataRange().getValues().slice(1)
    .map((f, i) => ({ f, fila: i + 2 }))
    .filter(({ f }) => f[4] === 'envio' && Number(f[5]) > 0 && !ENVIO_EN_LA_BASE.includes(String(f[8] ?? '')))
    .sort((a, b) => String(a.f[1]).localeCompare(String(b.f[1])))
  if (pendientes.length === 0) return 'Envíos en la base: al día.'

  const sesion = entrarALaBase()
  if (typeof sesion === 'string') return `Envíos sin subir: ${sesion}.`
  const { url, clave, token } = sesion

  let vinculadas = 0
  let hechas = 0
  for (const { f, fila } of pendientes) {
    if (Date.now() - inicio > LIMITE_SUBIDA_MS) return `Envíos a la base: ${hechas}, con ${vinculadas} facturas vinculadas; quedan ${pendientes.length - hechas}, siguen en la próxima corrida.`
    const r = UrlFetchApp.fetch(`${url}/rest/v1/rpc/fn_robot_registra_envio`, {
      method: 'post', contentType: 'application/json', headers: { apikey: clave, Authorization: `Bearer ${token}` },
      muteHttpExceptions: true,
      payload: JSON.stringify({
        p_gmail_message_id: String(f[0]), p_fecha: String(f[1]).slice(0, 10), p_numero: Number(f[5]),
        p_siniestro: String(f[6] ?? '') || null, p_para: String(f[2] ?? '') || null,
      }),
    })
    const respuesta = r.getResponseCode() === 200 ? JSON.parse(r.getContentText()) : `error HTTP ${r.getResponseCode()}: ${r.getContentText().slice(0, 200)}`
    hoja.getRange(fila, 9).setValue(respuesta)
    if (respuesta === 'vinculada') vinculadas++
    hechas++
  }
  return `Envíos a la base: ${hechas}, con ${vinculadas} facturas vinculadas a su orden.`
}

/**
 * Sube a la base los avisos de la pestaña que todavía no entraron (fase 2 de cobranzas): el mail como
 * está en la planilla y lo que dice su lector hoy, por fn_robot_guarda_aviso. La base guarda la
 * evidencia, vincula las órdenes que el aviso nombra con factura y siniestro, y deriva qué facturas
 * están pagadas. Lo que contesta queda en la columna "base"; un error se reintenta en la próxima
 * corrida. Comparte el reloj con el barrido.
 * @returns {string} una línea para el registro
 */
function subirAvisos(hoja, inicio = Date.now()) {
  if (!hayPropiedadesDelRobot()) return 'Avisos sin subir: faltan las propiedades del robot.'
  const pendientes = hoja.getDataRange().getValues().slice(1)
    .map((f, i) => ({ f, fila: i + 2 }))
    .filter(({ f }) => avisoPendienteDeSubir(f))
    .sort((a, b) => String(a.f[1]).localeCompare(String(b.f[1])))
  if (pendientes.length === 0) return 'Avisos en la base: al día.'

  const sesion = entrarALaBase()
  if (typeof sesion === 'string') return `Avisos sin subir: ${sesion}.`
  const { url, clave, token } = sesion

  let vinculadas = 0
  let hechas = 0
  for (const { f, fila } of pendientes) {
    if (Date.now() - inicio > LIMITE_SUBIDA_MS) return `Avisos a la base: ${hechas}, con ${vinculadas} órdenes vinculadas; quedan ${pendientes.length - hechas}, siguen en la próxima corrida.`
    const r = UrlFetchApp.fetch(`${url}/rest/v1/rpc/fn_robot_guarda_aviso`, {
      method: 'post', contentType: 'application/json', headers: { apikey: clave, Authorization: `Bearer ${token}` },
      muteHttpExceptions: true,
      payload: JSON.stringify({ p_aviso: avisoParaLaBase(f) }),
    })
    if (r.getResponseCode() === 200) {
      const respuesta = JSON.parse(r.getContentText())
      hoja.getRange(fila, 14).setValue(respuestaDeLaBase(respuesta))
      vinculadas += Number(respuesta.vinculadas) || 0
    } else {
      hoja.getRange(fila, 14).setValue(`error HTTP ${r.getResponseCode()}: ${r.getContentText().slice(0, 200)}`)
    }
    hechas++
  }
  return `Avisos a la base: ${hechas}, con ${vinculadas} órdenes vinculadas.`
}

/**
 * Los PDF de un mail van a Drive, y se les saca el texto. Se reconocen por la extensión, nunca por
 * el tipo MIME: hay compañías que los mandan como application/octet-stream (spec 005 §5.3). Se
 * guarda el id de Drive de cada uno, en el mismo orden que los nombres: es lo único que distingue
 * dos PDF del mismo día con el mismo nombre, y lo que deja llegar al archivo desde la app.
 */
function guardarPdfs(id, partes, fecha, yaEnDrive = []) {
  const nombres = []
  const idsDrive = []
  const textos = []
  for (const p of partes.filter((p) => p.filename && /\.pdf$/i.test(p.filename))) {
    const blob = Utilities.newBlob(bytesDe(id, p), 'application/pdf', p.filename)
    // Al releer un mail cuyos PDF ya se subieron, sólo hace falta el texto: subirlos otra vez los duplica.
    if (yaEnDrive.length === 0) {
      idsDrive.push(Drive.Files.create({ name: `${fecha.slice(0, 10)} ${p.filename}`, parents: [carpetaDeLosPdf()] }, blob).id)
    }
    nombres.push(p.filename)
    textos.push(textoDePdf(blob))
  }
  return { nombres, idsDrive: yaEnDrive.length > 0 ? yaEnDrive : idsDrive, textoPdf: textos.join('\n\n----- siguiente PDF -----\n\n') }
}

function guardarEnvio(id, hojas) {
  const msg = Gmail.Users.Messages.get('me', id, { format: 'metadata', metadataHeaders: ['Subject', 'To'] })
  const asunto = encabezado(msg, 'Subject')
  const e = leerAsuntoEnvio(asunto)
  agregar(hojas.enviados, [[id, fechaDe(msg), encabezado(msg, 'To'), asunto,
    e ? e.tipo : 'otro', e ? e.factura : '', e && e.siniestro ? e.siniestro : '', e && e.ordenCompra ? e.ordenCompra : '']])
}

function encabezado(msg, nombre) {
  const h = (msg.payload.headers || []).find((x) => x.name.toLowerCase() === nombre.toLowerCase())
  return h ? h.value : ''
}

function fechaDe(msg) {
  return Utilities.formatDate(new Date(Number(msg.internalDate)), ZONA, 'yyyy-MM-dd HH:mm')
}

function aplanar(parte) {
  return [parte, ...(parte.parts || []).flatMap(aplanar)]
}

/** Los nombres de los archivos adjuntos, sin bajarlos. */
function adjuntosDe(partes) {
  return partes.filter((p) => p.filename).map((p) => p.filename)
}

/** El servicio de Gmail devuelve los datos en base64 "web-safe"; según la versión, ya decodificados. */
function aBytes(data) {
  return typeof data === 'string' ? Utilities.base64DecodeWebSafe(data) : data
}

function bytesDe(id, parte) {
  if (parte.body.data) return aBytes(parte.body.data)
  return aBytes(Gmail.Users.Messages.Attachments.get('me', id, parte.body.attachmentId).data)
}

/** El texto plano del mail, en su codificación (hay compañías que mandan Latin-1). Si sólo hay HTML, sin etiquetas. */
function cuerpoDe(partes) {
  const texto = partes.find((p) => p.mimeType === 'text/plain' && p.body && p.body.data && !p.filename)
  if (texto) return decodificar(texto)
  const html = partes.find((p) => p.mimeType === 'text/html' && p.body && p.body.data && !p.filename)
  if (!html) return ''
  return decodificar(html)
    .replace(/<(br|\/p|\/div|\/tr)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/[ \t]+/g, ' ')
}

function decodificar(parte) {
  const tipo = ((parte.headers || []).find((h) => h.name.toLowerCase() === 'content-type') || { value: '' }).value
  const charset = (/charset="?([\w-]+)/i.exec(tipo) || [])[1] || 'UTF-8'
  return Utilities.newBlob(aBytes(parte.body.data)).getDataAsString(charset)
}

/* ------------------------------------------------------------------------------------------- */
/* Drive                                                                                        */
/* ------------------------------------------------------------------------------------------- */

/** La carpeta de los PDF. La crea la primera vez y guarda su id en las propiedades del script. */
function carpetaDeLosPdf() {
  const props = PropertiesService.getScriptProperties()
  let id = props.getProperty('carpeta_pdf')
  if (!id) {
    id = Drive.Files.create({ name: 'Cobranzas · avisos de pago (robot)', mimeType: 'application/vnd.google-apps.folder' }).id
    props.setProperty('carpeta_pdf', id)
  }
  return id
}

/**
 * El texto de un PDF: Drive lo convierte en un documento de Google (con OCR si es una imagen), se
 * exporta como texto y el documento temporal se borra. Si falla, el aviso se guarda igual, con el
 * error en lugar del texto: un PDF ilegible no puede frenar el barrido.
 */
function textoDePdf(blob) {
  let doc
  try {
    doc = Drive.Files.create({ name: 'temporal-ocr', mimeType: 'application/vnd.google-apps.document' }, blob, { ocrLanguage: 'es' })
    const r = UrlFetchApp.fetch(`https://www.googleapis.com/drive/v3/files/${doc.id}/export?mimeType=text/plain`, {
      headers: { Authorization: `Bearer ${ScriptApp.getOAuthToken()}` },
      muteHttpExceptions: true,
    })
    return r.getResponseCode() === 200 ? r.getContentText('UTF-8') : `[no se pudo leer el PDF: HTTP ${r.getResponseCode()}]`
  } catch (e) {
    return `[no se pudo leer el PDF: ${e.message}]`
  } finally {
    if (doc) Drive.Files.remove(doc.id)
  }
}

/* ------------------------------------------------------------------------------------------- */
/* La planilla                                                                                  */
/* ------------------------------------------------------------------------------------------- */

function prepararHojas() {
  const libro = SpreadsheetApp.getActive()
  const hojas = {}
  for (const [nombre, columnas] of Object.entries(COLUMNAS)) {
    let hoja = libro.getSheetByName(nombre)
    if (!hoja) {
      hoja = libro.insertSheet(nombre)
      hoja.appendRow(columnas)
      hoja.setFrozenRows(1)
      // Todo como texto: que Sheets no convierta "0002" en 2 ni "1234567.89" en otra cosa.
      hoja.getRange('A:Z').setNumberFormat('@')
    } else if (hoja.getRange(1, columnas.length).getValue() === '') {
      // Una planilla armada con una versión anterior: le faltan las columnas nuevas, que van siempre
      // al final. Se completa el encabezado; las filas viejas quedan con esas celdas vacías.
      hoja.getRange(1, 1, 1, columnas.length).setValues([columnas])
    }
    hojas[nombre] = hoja
  }
  sumarRemitentesNuevos(hojas.remitentes)
  sumarDominiosNuevos(hojas.dominios_ordenes)
  return hojas
}

/**
 * Suma a la pestaña dominios_ordenes las compañías de la lista inicial que el robot todavía no le
 * ofreció. La primera vez la llena; cuando una versión nueva del robot trae una compañía más, la
 * agrega sola, sin que nadie la tipee. Lo ofrecido queda anotado en las propiedades del script: un
 * dominio que alguien borró de la pestaña no vuelve.
 */
function sumarDominiosNuevos(hoja) {
  const props = PropertiesService.getScriptProperties()
  const ofrecidos = new Set(JSON.parse(props.getProperty('dominios_ofrecidos') || '[]'))
  const enLaPestania = dominiosDeOrdenes(hoja.getDataRange().getValues().slice(1))
  agregar(hoja, DOMINIOS_ORDENES_INICIALES.filter(([d]) => !ofrecidos.has(d) && !enLaPestania.has(d)).map(([d, c]) => [d, c]))
  props.setProperty('dominios_ofrecidos', JSON.stringify(DOMINIOS_ORDENES_INICIALES.map(([d]) => d)))
}

/**
 * Lo mismo para la pestaña remitentes: la primera vez la llena, y cuando una versión nueva del robot
 * conoce una casilla más (Triunfo, el 2026-10-27), la agrega sola. Lo ofrecido queda anotado: una casilla
 * que alguien borró de la pestaña no vuelve.
 */
function sumarRemitentesNuevos(hoja) {
  const props = PropertiesService.getScriptProperties()
  const ofrecidos = new Set(JSON.parse(props.getProperty('remitentes_ofrecidos') || '[]'))
  const enLaPestania = new Set(leerRemitentes(hoja).map((r) => r.toLowerCase()))
  agregar(hoja, REMITENTES_INICIALES.filter(([r]) => !ofrecidos.has(r) && !enLaPestania.has(r)).map(([r, c]) => [r, c]))
  props.setProperty('remitentes_ofrecidos', JSON.stringify(REMITENTES_INICIALES.map(([r]) => r)))
}

function leerRemitentes(hoja) {
  return hoja.getDataRange().getValues().slice(1).map((f) => String(f[0]).trim()).filter((r) => r.includes('@'))
}

function idsGuardados(hoja) {
  return new Set(hoja.getDataRange().getValues().slice(1).map((f) => String(f[0])))
}

function agregar(hoja, filas) {
  if (filas.length === 0) return
  hoja.getRange(hoja.getLastRow() + 1, 1, filas.length, filas[0].length).setValues(filas)
}

function vaciar(hoja) {
  if (hoja.getLastRow() > 1) hoja.getRange(2, 1, hoja.getLastRow() - 1, hoja.getLastColumn()).clearContent()
}

function cortar(texto) {
  return texto.length > MAX_CELDA ? texto.slice(0, MAX_CELDA) + '\n[… cortado: no entra en una celda]' : texto
}

/** lector, version, estado, motivo, control: las columnas H a L de "avisos". */
function estadoDe(leido) {
  if (leido.estado === 'acuse') return [leido.lector, leido.version, 'acuse', leido.tipo, '']
  if (leido.estado === 'leido' || leido.estado === 'no_cierra') {
    return [leido.lector, leido.version, leido.estado, leido.estado === 'no_cierra' ? leido.control.detalle : '', leido.control.resultado]
  }
  return [leido.lector || '', leido.version || '', leido.estado, leido.motivo, '']
}

function filasDeLineas(aviso, leido) {
  if (leido.estado !== 'leido' && leido.estado !== 'no_cierra') return []
  return leido.lineas.map((l) => [aviso.id, aviso.fecha, aviso.remitente, leido.tipo, leido.op || '', leido.fechaPago || '',
    l.factura ? l.factura.texto : '', l.factura && l.factura.puntoVenta !== null ? l.factura.puntoVenta : '', l.factura ? l.factura.numero : '',
    l.siniestro || '', l.bruto || '', l.neto || '', leido.neto || '', leido.control.resultado, leido.lector, leido.version])
}

function filasDeAcuses(aviso, leido) {
  if (leido.estado !== 'acuse') return []
  const f = leido.factura
  return [[aviso.id, aviso.fecha, aviso.remitente, leido.tipo, f ? f.texto : '', f && f.puntoVenta !== null ? f.puntoVenta : '', f ? f.numero : '',
    leido.siniestro || '', leido.monto || '', leido.fechaPrometida || '', leido.referencia || '', leido.lector]]
}

function filasDeRetenciones(id, leido) {
  if (leido.estado !== 'leido' && leido.estado !== 'no_cierra') return []
  return leido.retenciones.map((r) => [id, r.certificado || '', r.concepto, r.impuesto, r.importe])
}
