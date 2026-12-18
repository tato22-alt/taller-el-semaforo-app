/* El botón de Hoy que baja los pendientes en un Excel (spec 018 de semaforo-base, RF-1801).
 *
 * Lee las cuatro listas recién cuando se toca: no carga nada de más al abrir Hoy. Qué va en cada hoja
 * lo decide dominio/pendientes; cómo se escribe el archivo, dominio/excel. */

import { useState } from 'react'
import { leerPendientes } from '../datos/pendientes'
import { armarExcel, TIPO_XLSX } from '../dominio/excel'
import { hoyEnElTaller } from '../dominio/fechas'
import { hojasDePendientes, nombreDelExcel } from '../dominio/pendientes'
import { textoDeFallo, type Fallo } from '../dominio/resultado'

export function BajarPendientes() {
  const [estado, setEstado] = useState<'quieto' | 'armando' | 'listo' | Fallo>('quieto')

  async function bajar(): Promise<void> {
    setEstado('armando')
    const r = await leerPendientes()
    if (!r.ok) return setEstado(r.fallo)
    const archivo = armarExcel(hojasDePendientes(r.dato))
    const url = URL.createObjectURL(new Blob([archivo], { type: TIPO_XLSX }))
    const a = document.createElement('a')
    a.href = url
    a.download = nombreDelExcel(hoyEnElTaller())
    a.click()
    URL.revokeObjectURL(url)
    setEstado('listo')
  }

  return (
    <section className="bajar-pendientes">
      <button type="button" disabled={estado === 'armando'} onClick={() => void bajar()}>
        {estado === 'armando' ? 'Armando el Excel…' : 'Bajar los pendientes en Excel'}
      </button>
      <p className="apagado">
        Compañías y particulares que deben, órdenes sin factura y presupuestos sin respuesta, una hoja cada uno.
      </p>
      {estado === 'listo' && <p className="apagado">Listo: quedó en Descargas.</p>}
      {typeof estado === 'object' && <p className="error">{textoDeFallo(estado)}</p>}
    </section>
  )
}
