/* Los pendientes en un Excel (spec 018 de semaforo-base, RF-1801 a RF-1803): qué va en cada hoja.
 *
 * Las filas son las mismas que muestran las pantallas, con la misma regla: la base dice el estado de
 * cada factura, el saldo de cada deuda y qué presupuesto está sin respuesta; acá sólo se elige qué
 * columnas van y en qué orden. No se suma ni se resta nada: los importes pasan como texto. */

/* dominio/ no importa nada del proyecto (arquitectura.test.ts): los tipos de abajo son los de este
 * archivo. Celda y Hoja tienen la misma forma que las de dominio/excel, y TypeScript las acepta allá por
 * su forma. Los textos de Cobranzas (el estado, qué hacer) los pone la capa de datos con dominio/cobranzas. */

export type Celda =
  | { readonly texto: string }
  | { readonly importe: string }
  | { readonly fecha: string }
  | { readonly entero: number }
  | null

export type Hoja = {
  readonly nombre: string
  readonly columnas: readonly { readonly titulo: string; readonly ancho: number }[]
  readonly filas: readonly (readonly Celda[])[]
}

/** Una factura que figura como deuda en Cobranzas, con su compañía y los textos de su estado. */
export type FacturaPendiente = {
  readonly compania: string
  /** "0002-00003285" */
  readonly factura: string
  readonly numero: number
  readonly fecha: string
  readonly saldo: string
  readonly dias: number
  readonly estado: string
  /** 0 primero: lo que hay que reclamar (dominio/cobranzas, prioridadDeReclamo). */
  readonly prioridad: number
  readonly queHacer: string
  readonly vence: string | null
  readonly diasVencida: number | null
  readonly siniestros: string | null
}

/** Lo que el Excel usa de una deuda de particular (dominio/particulares, Deuda, tiene esto y más). */
export type DeudaPendiente = {
  readonly idDeuda: number
  readonly deudor: string
  readonly telefono: string | null
  readonly detalle: string | null
  readonly patente: string | null
  readonly vehiculo: string | null
  readonly monto: string
  readonly pagado: string
  readonly saldo: string
  readonly fecha: string
  readonly dias: number
  readonly ultimoPago: string | null
  readonly moneda: 'ARS' | 'USD'
}

/** Lo que el Excel usa de una orden (dominio/ordenes, Orden). Llegan ya elegidas: ordenesSinFactura. */
export type OrdenPendiente = {
  readonly id: number
  readonly compania: string | null
  readonly siniestro: string | null
  readonly patente: string | null
  readonly vehiculo: string | null
  readonly fechaEmision: string
  readonly vence: string
  readonly diasParaVencer: number
  readonly montoAutorizado: string | null
}

/** Una fila de vw_presupuestos_sin_respuesta. */
export type PresupuestoSinRespuesta = {
  readonly idTrabajo: number
  readonly numero: number
  readonly fecha: string
  readonly dias: number
  readonly cliente: string | null
  readonly telefono: string | null
  readonly patente: string | null
  readonly vehiculo: string | null
  readonly origen: 'particular' | 'siniestro' | null
  readonly total: string
}

/** Lo que puede pasar con una hoja que no se pudo llenar. Cada caso dice por qué, en una línea. */
export type SinDatos = 'sin_permiso' | 'todavia_no'

export type Pendientes = {
  readonly facturas: readonly FacturaPendiente[]
  /** Sólo las que tienen saldo: las filtra la base. */
  readonly deudas: readonly DeudaPendiente[] | SinDatos
  /** Las sin factura que todavía se pueden facturar (dominio/ordenes, ordenesSinFactura). */
  readonly ordenes: readonly OrdenPendiente[]
  readonly presupuestos: readonly PresupuestoSinRespuesta[] | SinDatos
}

const t = (x: string | null | undefined): Celda => (x === null || x === undefined || x === '' ? null : { texto: x })
const fecha = (x: string | null): Celda => (x === null ? null : { fecha: x })
const importe = (x: string): Celda => ({ importe: x })
const entero = (x: number | null): Celda => (x === null ? null : { entero: x })

const EXPLICACION_SIN_DATOS: Record<SinDatos, string> = {
  sin_permiso: 'No tenés permiso para ver la plata.',
  todavia_no: 'Se activa con la próxima actualización de la base.',
}

/** Las cuatro hojas, en el orden de la spec. */
export function hojasDePendientes(p: Pendientes): Hoja[] {
  return [hojaDeFacturas(p.facturas), hojaDeDeudas(p.deudas), hojaDeOrdenes(p.ordenes), hojaDePresupuestos(p.presupuestos)]
}

export function hojaDeFacturas(facturas: readonly FacturaPendiente[]): Hoja {
  // Lo que hay que reclamar primero, y adentro la más vieja primero.
  const filas = [...facturas]
    .sort((a, b) => a.prioridad - b.prioridad || a.compania.localeCompare(b.compania, 'es') || a.fecha.localeCompare(b.fecha) || a.numero - b.numero)
    .map((f): Celda[] => [
      t(f.compania), t(f.factura), fecha(f.fecha), entero(f.dias), importe(f.saldo), t(f.estado),
      fecha(f.vence), entero(f.diasVencida), t(f.siniestros), t(f.queHacer),
    ])
  return {
    nombre: 'Compañías que deben',
    columnas: [
      { titulo: 'Compañía', ancho: 24 }, { titulo: 'Factura', ancho: 12 }, { titulo: 'Fecha', ancho: 11 }, { titulo: 'Días', ancho: 6 },
      { titulo: 'Debe', ancho: 14 }, { titulo: 'Estado', ancho: 22 }, { titulo: 'Vence', ancho: 11 }, { titulo: 'Días vencida', ancho: 8 },
      { titulo: 'Siniestro', ancho: 16 }, { titulo: 'Qué hacer', ancho: 60 },
    ],
    filas,
  }
}

export function hojaDeDeudas(deudas: readonly DeudaPendiente[] | SinDatos): Hoja {
  const nombre = 'Particulares que deben'
  if (typeof deudas === 'string') return hojaSinDatos(nombre, deudas)
  // Pesos y dólares nunca en la misma columna (enmienda 2027 de la spec 013): las de dólares llevan las suyas.
  const hayDolares = deudas.some((d) => d.moneda === 'USD')
  const filas = [...deudas]
    .sort((a, b) => a.fecha.localeCompare(b.fecha) || a.idDeuda - b.idDeuda)
    .map((d): Celda[] => {
      const plata = [importe(d.monto), importe(d.pagado), importe(d.saldo)]
      const vacias: Celda[] = [null, null, null]
      return [
        t(d.deudor), t(d.telefono), t(d.patente), t(d.vehiculo), fecha(d.fecha), entero(d.dias),
        ...(d.moneda === 'USD' ? vacias : plata),
        ...(hayDolares ? (d.moneda === 'USD' ? plata : vacias) : []),
        fecha(d.ultimoPago), t(d.detalle),
      ]
    })
  const pesos = [{ titulo: 'Monto', ancho: 13 }, { titulo: 'Pagado', ancho: 13 }, { titulo: 'Falta', ancho: 13 }]
  const dolares = hayDolares ? [{ titulo: 'Monto US$', ancho: 12 }, { titulo: 'Pagado US$', ancho: 12 }, { titulo: 'Falta US$', ancho: 12 }] : []
  return {
    nombre,
    columnas: [
      { titulo: 'Cliente', ancho: 24 }, { titulo: 'Teléfono', ancho: 14 }, { titulo: 'Patente', ancho: 10 }, { titulo: 'Vehículo', ancho: 18 },
      { titulo: 'Desde', ancho: 11 }, { titulo: 'Días', ancho: 6 }, ...pesos, ...dolares, { titulo: 'Último pago', ancho: 11 }, { titulo: 'Detalle', ancho: 30 },
    ],
    filas,
  }
}

export function hojaDeOrdenes(ordenes: readonly OrdenPendiente[]): Hoja {
  const filas = [...ordenes].sort((a, b) => a.diasParaVencer - b.diasParaVencer || a.id - b.id).map((o): Celda[] => [
    t(o.compania), t(o.siniestro), t(o.patente), t(o.vehiculo), fecha(o.fechaEmision), fecha(o.vence), entero(o.diasParaVencer),
    o.montoAutorizado === null ? null : importe(o.montoAutorizado),
  ])
  return {
    nombre: 'Órdenes sin factura',
    columnas: [
      { titulo: 'Compañía', ancho: 24 }, { titulo: 'Siniestro', ancho: 16 }, { titulo: 'Patente', ancho: 10 }, { titulo: 'Vehículo', ancho: 18 },
      { titulo: 'Fecha de la orden', ancho: 11 }, { titulo: 'Vence', ancho: 11 }, { titulo: 'Días que faltan', ancho: 9 }, { titulo: 'Autorizado', ancho: 14 },
    ],
    filas,
  }
}

const ORIGEN: Record<'particular' | 'siniestro', string> = { particular: 'Particular', siniestro: 'Seguro' }

export function hojaDePresupuestos(presupuestos: readonly PresupuestoSinRespuesta[] | SinDatos): Hoja {
  const nombre = 'Presupuestos sin respuesta'
  if (typeof presupuestos === 'string') return hojaSinDatos(nombre, presupuestos)
  // El más viejo primero: es el que se está por perder.
  const filas = [...presupuestos]
    .sort((a, b) => b.dias - a.dias || a.numero - b.numero)
    .map((p): Celda[] => [
      entero(p.numero), fecha(p.fecha), entero(p.dias), t(p.cliente), t(p.telefono), t(p.patente), t(p.vehiculo),
      t(p.origen === null ? null : ORIGEN[p.origen]), importe(p.total),
    ])
  return {
    nombre,
    columnas: [
      { titulo: 'N°', ancho: 8 }, { titulo: 'Fecha', ancho: 11 }, { titulo: 'Días', ancho: 6 }, { titulo: 'Cliente', ancho: 24 },
      { titulo: 'Teléfono', ancho: 14 }, { titulo: 'Patente', ancho: 10 }, { titulo: 'Vehículo', ancho: 18 }, { titulo: 'Particular o seguro', ancho: 12 },
      { titulo: 'Total', ancho: 14 },
    ],
    filas,
  }
}

function hojaSinDatos(nombre: string, por: SinDatos): Hoja {
  return { nombre, columnas: [{ titulo: 'Aviso', ancho: 60 }], filas: [[{ texto: EXPLICACION_SIN_DATOS[por] }]] }
}

/** "pendientes-2026-12-18.xlsx" */
export function nombreDelExcel(hoy: string): string {
  return `pendientes-${hoy}.xlsx`
}
