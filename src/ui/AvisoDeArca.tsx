/* El aviso de ARCA atrasado (enmienda 2027 de la spec 013, E4). Va arriba de Hoy y de La plata.
 *
 * La base dice de qué fecha es lo último importado; si está atrasado lo decide dominio/plata. Si está
 * al día, o si no se pudo leer, no muestra nada: es un aviso, no una pantalla. */

import { useEffect, useState } from 'react'
import { leerArcaAlDia } from '../datos/plata'
import { avisoDeArca } from '../dominio/plata'

export function AvisoDeArca() {
  const [avisos, setAvisos] = useState<readonly string[]>([])
  useEffect(() => {
    void leerArcaAlDia().then((r) => {
      if (r.ok) setAvisos(r.dato.map(avisoDeArca).filter((a): a is string => a !== null))
    })
  }, [])
  if (avisos.length === 0) return null
  return (
    <div className="tarjeta aviso-arca">
      {avisos.map((a) => <p key={a}>{a}</p>)}
      <p className="apagado">
        Se baja de ARCA → Mis Comprobantes, un mes por vez, con la clave fiscal de cada CUIT, y se sube en <a href="#/importar">Importar</a>.
      </p>
    </div>
  )
}
