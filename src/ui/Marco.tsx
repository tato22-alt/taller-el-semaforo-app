/* El marco de la app: barra lateral en la compu, pestañas abajo en el celular, y las pestañas de la
 * sección arriba del contenido. Siempre las mismas cuatro secciones, en el mismo orden, con la actual
 * marcada: así la mano aprende dónde está cada cosa.
 *
 * Qué sección y qué pestañas corresponden a cada ruta lo decide dominio/ruta.ts. Acá sólo se pinta. */

import type { ReactNode } from 'react'
import { SECCIONES, hashDeRuta, pestanasDe, seccionDe, type Ruta, type Seccion } from '../dominio/ruta'
import { Icono } from './Iconos'

type Props = {
  readonly ruta: Ruta
  readonly email: string
  readonly vePlata: boolean
  readonly salir: () => void
  readonly children: ReactNode
}

export function Marco({ ruta, email, vePlata, salir, children }: Props) {
  const actual = seccionDe(ruta)
  const pestanas = pestanasDe(actual, vePlata)
  const destino = (s: Seccion): string => {
    const primera = pestanasDe(s, vePlata)[0]
    return primera === undefined ? '#/' : hashDeRuta(primera.ruta)
  }

  return (
    <div className="app">
      <aside className="lateral">
        <Marca />
        <nav className="lateral-nav" aria-label="Secciones">
          {SECCIONES.map((s) => (
            <a key={s.seccion} href={destino(s.seccion)} className="lateral-item" aria-current={s.seccion === actual ? 'page' : undefined}>
              <Icono de={s.seccion} />
              {s.nombre}
            </a>
          ))}
        </nav>
        <div className="lateral-usuario">
          <span className="lateral-email" title={email}>{email}</span>
          <button type="button" className="enlace" onClick={salir}>Salir</button>
        </div>
      </aside>

      <header className="barra-superior">
        <Marca />
        <button type="button" className="enlace" onClick={salir}>Salir</button>
      </header>

      <main className="contenido">
        {pestanas.length > 1 && (
          <nav className="pestanas" aria-label="Pantallas de la sección">
            {pestanas.map((p) => (
              <a key={p.nombre} href={hashDeRuta(p.ruta)} className="pestana" aria-current={p.ruta.pantalla === ruta.pantalla ? 'page' : undefined}>
                {p.nombre}
              </a>
            ))}
          </nav>
        )}
        {children}
      </main>

      <nav className="barra-inferior" aria-label="Secciones">
        {SECCIONES.map((s) => (
          <a key={s.seccion} href={destino(s.seccion)} className="inferior-item" aria-current={s.seccion === actual ? 'page' : undefined}>
            <Icono de={s.seccion} />
            <span>{s.nombre}</span>
          </a>
        ))}
      </nav>
    </div>
  )
}

/** El nombre del taller con sus tres luces. */
export function Marca() {
  return (
    <a className="marca" href="#/hoy">
      <span className="marca-luces" aria-hidden="true"><i /><i /><i /></span>
      El Semáforo
    </a>
  )
}
