/* Las órdenes que faltan facturar, arriba de Hoy (spec 010 de semaforo-base, RF-1015, enmienda del 2026-12-04).
 *
 * Las mismas del resumen de los lunes: las que vencen sin factura en los próximos días, de color según lo que
 * les falta, y cuántas ya vencieron. Tocar una lleva a Órdenes, donde se factura, se confirma o se cierra. Si
 * no se pudo leer, no muestra nada: Hoy sigue andando. Qué va y de qué color lo decide dominio/ordenes. */

import { useEffect, useState } from 'react'
import { leerOrdenes } from '../datos/ordenes'
import { formatearFecha } from '../dominio/fechas'
import { DIAS_DE_AVISO, ordenesQueFaltan, siniestroEnPalabras, urgenciaDeOrden, vencimientoEnPalabras, type Orden } from '../dominio/ordenes'

export function OrdenesEnHoy() {
  const [ordenes, setOrdenes] = useState<readonly Orden[] | null>(null)
  useEffect(() => {
    void leerOrdenes().then((r) => {
      if (r.ok) setOrdenes(r.dato)
    })
  }, [])
  if (ordenes === null) return null

  const { porVencer, vencidas } = ordenesQueFaltan(ordenes)
  return (
    <section className="ordenes-en-hoy">
      <h3>Órdenes por vencer sin factura ({porVencer.length})</h3>
      {porVencer.length === 0 && <p className="apagado">Ninguna en los próximos {DIAS_DE_AVISO} días.</p>}
      {porVencer.map((o) => (
        <a key={o.id} className={`orden-que-falta urgencia-${urgenciaDeOrden(o) ?? 'amarilla'}`} href="#/ordenes">
          <span className="cuando">{vencimientoEnPalabras(o.diasParaVencer)}</span>
          <span>
            <strong>{o.compania ?? 'Sin compañía'}</strong>
            {o.patente !== null && <span className="patente">{o.patente}</span>}
            {o.vehiculo !== null && <span className="apagado"> {o.vehiculo}</span>}
          </span>
          <span className="apagado">
            {siniestroEnPalabras(o.siniestro)} · el {formatearFecha(o.vence)}
            {o.aConfirmar && ' · para confirmar'}
          </span>
        </a>
      ))}
      {vencidas > 0 && (
        <p className="apagado">
          Y {vencidas} {vencidas === 1 ? 'ya venció' : 'ya vencieron'} sin factura: <a href="#/ordenes">ver en Órdenes</a>.
        </p>
      )}
    </section>
  )
}
