/* Cobros anotados a mano (tabla cobro_conciliado de semaforo-base). Que la base los sume a lo pagado, no
 * deje anotarlos al robot, no duplique y no deje corregir sino deshacer, lo prueba qa-cobro-conciliado.sql
 * contra el Postgres local. Quién lo anotó y quién lo deshizo lo pone la base. */

import { esFuente, type CobroAnotado, type CobroNuevo } from '../dominio/cobros-anotados'
import { bien, mal, type Resultado } from '../dominio/resultado'
import { obtenerCliente, type ClienteBase } from './cliente-supabase'
import { clasificar } from './respuesta'
import { sesionActual } from './sesion'

type Fila = { id_cobro: number; id_comprobante: number; bruto: string; fecha_pago: string | null; fuente: string; nota: string }

/** Los cobros vigentes de estas facturas. Sin facturas, no pregunta. */
export async function leerCobrosAnotados(ids: readonly number[], base: ClienteBase | null = null): Promise<Resultado<readonly CobroAnotado[]>> {
  if (ids.length === 0) return bien([])
  const cliente = await clienteConSesion(base)
  if (!cliente.ok) return cliente
  const r = await cliente.dato
    .from('cobro_conciliado')
    .select('id_cobro, id_comprobante, bruto, fecha_pago, fuente, nota')
    .in('id_comprobante', [...ids])
    .is('deshecho_en', null)
  if (r.error !== null) return mal(clasificar(r.error))
  return bien((r.data as unknown as Fila[]).flatMap((f) => (esFuente(f.fuente) ? [{
    idCobro: f.id_cobro,
    idComprobante: f.id_comprobante,
    bruto: String(f.bruto),
    fechaPago: f.fecha_pago,
    fuente: f.fuente,
    nota: f.nota,
  }] : [])))
}

/** Anota un cobro. El importe va como texto: PostgREST lo acepta y no se pierde ningún centavo. */
export async function anotarCobro(c: CobroNuevo, base: ClienteBase | null = null): Promise<Resultado<null>> {
  const cliente = await clienteConSesion(base)
  if (!cliente.ok) return cliente
  const r = await cliente.dato.from('cobro_conciliado').insert({
    id_comprobante: c.idComprobante,
    bruto: c.bruto as unknown as number,
    fecha_pago: c.fechaPago,
    fuente: c.fuente,
    nota: c.nota.trim(),
  })
  if (r.error !== null && r.error.code === '23505') {
    return mal({ tipo: 'regla', detalle: 'Esta factura ya tiene un cobro anotado de ese mismo lugar. Si estaba mal, deshacelo y anotalo de nuevo.' })
  }
  return r.error !== null ? mal(clasificar(r.error)) : bien(null)
}

/** Deshace un cobro: la factura deja de contarlo. No borra nada. */
export async function deshacerCobro(idCobro: number, base: ClienteBase | null = null): Promise<Resultado<null>> {
  const cliente = await clienteConSesion(base)
  if (!cliente.ok) return cliente
  const r = await cliente.dato
    .from('cobro_conciliado')
    .update({ deshecho_en: new Date().toISOString() })
    .eq('id_cobro', idCobro)
    .is('deshecho_en', null)
  return r.error !== null ? mal(clasificar(r.error)) : bien(null)
}

async function clienteConSesion(base: ClienteBase | null): Promise<Resultado<ClienteBase>> {
  const cliente = base === null ? obtenerCliente() : bien(base)
  if (!cliente.ok) return cliente
  const sesion = await sesionActual(cliente.dato)
  if (!sesion.ok) return mal(sesion.fallo)
  if (sesion.dato === null) return mal({ tipo: 'sin_sesion' })
  return cliente
}
