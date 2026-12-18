/* Los pendientes para el Excel (spec 018 de semaforo-base). Sólo lectura: junta lo que ya leen las otras
 * pantallas, y los presupuestos sin respuesta, que deriva la base (vw_presupuestos_sin_respuesta).
 *
 * Si una hoja no se puede llenar porque falta una migración o el permiso, el archivo sale igual, y esa
 * hoja lo dice. Si falla una lectura de verdad (la red, la sesión), no sale: un Excel a medias se leería
 * como completo. */

import { ordenesSinFactura } from '../dominio/ordenes'
import type { Pendientes, PresupuestoSinRespuesta } from '../dominio/pendientes'
import { bien, mal, type Resultado } from '../dominio/resultado'
import { TODAVIA_NO } from './avisos'
import { obtenerCliente, type ClienteBase } from './cliente-supabase'
import { leerFacturasQueSeDeben } from './cobranzas'
import { leerOrdenes } from './ordenes'
import { leerDeudasConSaldo } from './particulares'
import { clasificar } from './respuesta'
import { sesionActual } from './sesion'

type FilaPresupuesto = {
  id_trabajo: number; numero_presupuesto: number; fecha_presupuesto: string; dias: number; cliente: string | null
  telefono: string | null; patente: string | null; vehiculo: string | null; origen: string | null; monto_total: string
}

const COLUMNAS = 'id_trabajo, numero_presupuesto, fecha_presupuesto, dias, cliente, telefono, patente, vehiculo, origen, monto_total'

/** Códigos con los que PostgREST dice que la vista no existe: la app puede publicarse antes que la migración. */
const SIN_LA_MIGRACION = new Set(['42P01', 'PGRST205'])

export async function leerPresupuestosSinRespuesta(
  base: ClienteBase | null = null,
): Promise<Resultado<readonly PresupuestoSinRespuesta[] | typeof TODAVIA_NO>> {
  const cliente = base === null ? obtenerCliente() : bien(base)
  if (!cliente.ok) return cliente
  const sesion = await sesionActual(cliente.dato)
  if (!sesion.ok) return mal(sesion.fallo)
  if (sesion.dato === null) return mal({ tipo: 'sin_sesion' })
  const r = await cliente.dato.from('vw_presupuestos_sin_respuesta').select(COLUMNAS).order('fecha_presupuesto').order('id_trabajo')
  if (r.error !== null) return r.error.code !== undefined && SIN_LA_MIGRACION.has(r.error.code) ? bien(TODAVIA_NO) : mal(clasificar(r.error))
  return bien((r.data as unknown as FilaPresupuesto[]).map((f) => ({
    idTrabajo: f.id_trabajo,
    numero: f.numero_presupuesto,
    fecha: f.fecha_presupuesto,
    dias: f.dias,
    cliente: f.cliente,
    telefono: f.telefono,
    patente: f.patente,
    vehiculo: f.vehiculo,
    origen: f.origen === 'particular' || f.origen === 'siniestro' ? f.origen : null,
    total: String(f.monto_total),
  })))
}

/** Las cuatro listas, leídas a la vez. */
export async function leerPendientes(base: ClienteBase | null = null): Promise<Resultado<Pendientes>> {
  const [facturas, deudas, ordenes, presupuestos] = await Promise.all([
    leerFacturasQueSeDeben(base), leerDeudasConSaldo(base), leerOrdenes(base), leerPresupuestosSinRespuesta(base),
  ])
  if (!facturas.ok) return facturas
  if (!deudas.ok) return deudas
  if (!ordenes.ok) return ordenes
  if (!presupuestos.ok) return presupuestos
  return bien({
    facturas: facturas.dato === TODAVIA_NO ? [] : facturas.dato,
    deudas: deudas.dato === TODAVIA_NO ? 'todavia_no' : deudas.dato,
    ordenes: ordenesSinFactura(ordenes.dato),
    presupuestos: presupuestos.dato === TODAVIA_NO ? 'todavia_no' : presupuestos.dato,
  })
}
