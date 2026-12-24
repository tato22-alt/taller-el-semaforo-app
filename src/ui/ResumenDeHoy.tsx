/* El resumen de arriba de Hoy: cuatro números, cada uno lleva a lo que hay que hacer con él.
 *
 * Los tres de los autos los cuenta dominio/hitos.ts (armarHoy), con los datos que Hoy ya leyó. Lo que hay para
 * reclamar a las compañías es un monto de la base (vw_cobranzas), el mismo que muestra Cobrar. */

import { useEffect, useState } from 'react'
import { TODAVIA_NO, leerCobranzas } from '../datos/cobranzas'
import type { FilaCobranzas } from '../dominio/cobranzas'
import { pesosCortos } from '../dominio/graficos'

type Props = {
  readonly paraHacer: number
  readonly enTaller: number
  readonly turnos: number
  /** Baja hasta una sección de Hoy (su id). */
  readonly ir: (id: string) => void
}

export function ResumenDeHoy({ paraHacer, enTaller, turnos, ir }: Props) {
  const [total, setTotal] = useState<FilaCobranzas | null>(null)
  useEffect(() => {
    // Si no se puede leer (sin permiso, o antes de la migración), el número no aparece: Hoy sigue igual.
    void leerCobranzas().then((r) => {
      if (r.ok && r.dato !== TODAVIA_NO) setTotal(r.dato.find((f) => f.fila === 'total') ?? null)
    })
  }, [])

  return (
    <div className="numeros resumen-hoy">
      <button type="button" className="numero-tarjeta numero-accion" onClick={() => ir('para-hacer')}>
        <span className="numero-etiqueta">Para hacer hoy</span>
        <strong className="numero-valor">{paraHacer}</strong>
        <span className="numero-nota">{paraHacer === 0 ? 'Nada pendiente con los autos' : 'Llamar, dar turno, avisar'}</span>
      </button>
      <button type="button" className="numero-tarjeta numero-accion" onClick={() => ir('en-el-taller')}>
        <span className="numero-etiqueta">En el taller</span>
        <strong className="numero-valor">{enTaller}</strong>
        <span className="numero-nota">{enTaller === 1 ? 'auto adentro' : 'autos adentro'}</span>
      </button>
      <button type="button" className="numero-tarjeta numero-accion" onClick={() => ir('turnos')}>
        <span className="numero-etiqueta">Turnos esta semana</span>
        <strong className="numero-valor">{turnos}</strong>
        <span className="numero-nota">{turnos === 1 ? 'auto por entrar' : 'autos por entrar'}</span>
      </button>
      {total !== null && (
        <a className="numero-tarjeta numero-accion" href="#/cobranzas">
          <span className="numero-etiqueta"><span className="muestra grupo-reclamar" aria-hidden="true" />A reclamar</span>
          <strong className="numero-valor">{pesosCortos(total.aReclamar)}</strong>
          <span className="numero-nota">
            {total.facturasAReclamar === 1 ? '1 factura vencida' : `${total.facturasAReclamar} facturas vencidas`} · Ir a Cobrar
          </span>
        </a>
      )}
    </div>
  )
}
