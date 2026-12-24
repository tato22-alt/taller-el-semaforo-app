/* Los dos gráficos de Cobrar, en HTML y CSS (sin librería).
 *
 * - La deuda por compañía: cuánto debe cada una, partido en lo que hay que reclamar y lo que está esperando.
 * - Lo facturado por compañía: cuánto de lo que se le facturó ya se cobró, y qué es el resto.
 *
 * Qué parte va en cada barra y cuánto mide lo decide dominio/graficos.ts. Acá sólo se pinta. Cada barra es un
 * botón: al tocarla se abren las facturas de esa compañía en la lista de abajo (RF-509: todo número se abre
 * hasta el comprobante). Al pasar el mouse o el dedo, una línea debajo del gráfico dice los montos exactos;
 * la lista de compañías los tiene igual, para quien no usa el gráfico. */

import { useState } from 'react'
import { estadoEnPalabras, type FilaCobranzas } from '../dominio/cobranzas'
import { formatearPesos } from '../dominio/dinero'
import { GRUPOS, barrasDeLaDeuda, barrasDeLoFacturado, pesosCortos, type Grupo, type Parte } from '../dominio/graficos'

type Props = {
  readonly filas: readonly FilaCobranzas[]
  readonly abrir: (f: FilaCobranzas) => void
}

const MUESTRA = 8

export function GraficosDeCobranza({ filas, abrir }: Props) {
  const deuda = barrasDeLaDeuda(filas)
  const facturado = barrasDeLoFacturado(filas)
  const [todas, setTodas] = useState(false)
  const visibles = todas ? facturado : facturado.slice(0, MUESTRA)

  return (
    <div className="graficos">
      <figure className="tarjeta grafico">
        <figcaption>
          <h3>Lo que te deben, por compañía</h3>
          <Leyenda grupos={['reclamar', 'esperando']} />
        </figcaption>
        {deuda.length === 0 ? (
          <p className="apagado">Ninguna compañía te debe.</p>
        ) : (
          <Barras
            filas={deuda.map((b) => ({ fila: b.fila, partes: b.partes, etiqueta: pesosCortos(b.fila.deuda) }))}
            abrir={abrir}
            lectura={(f, partes) => `${f.compania}: te debe ${formatearPesos(f.deuda)}. ${detalle(partes)}`}
          />
        )}
      </figure>

      <figure className="tarjeta grafico">
        <figcaption>
          <h3>Cuánto de lo facturado ya cobraste</h3>
          <Leyenda grupos={['cobrado', 'esperando', 'reclamar', 'no_se_sabe']} />
        </figcaption>
        <Barras
          filas={visibles.map((b) => ({ fila: b.fila, partes: b.partes, etiqueta: `${Math.round(b.cobrado)} %` }))}
          abrir={abrir}
          lectura={(f, partes) => `${f.compania}: facturado ${formatearPesos(f.facturado)}. ${detalle(partes)}`}
          completas
        />
        {facturado.length > MUESTRA && (
          <button type="button" className="enlace" onClick={() => setTodas(!todas)}>
            {todas ? 'Ver menos' : `Ver las ${facturado.length}`}
          </button>
        )}
      </figure>
    </div>
  )
}

function detalle(partes: readonly Parte[]): string {
  return partes.map((p) => `${estadoEnPalabras(p.estado)} ${formatearPesos(p.importe)}`).join(' · ')
}

type Fila = { readonly fila: FilaCobranzas; readonly partes: readonly Parte[]; readonly etiqueta: string }

function Barras({ filas, abrir, lectura, completas = false }: {
  filas: readonly Fila[]
  abrir: (f: FilaCobranzas) => void
  lectura: (f: FilaCobranzas, partes: readonly Parte[]) => string
  completas?: boolean
}) {
  const [foco, setFoco] = useState<string | null>(null)
  return (
    <>
      <ul className="barras">
        {filas.map(({ fila, partes, etiqueta }) => {
          const texto = lectura(fila, partes)
          return (
            <li key={fila.cuit ?? fila.compania}>
              <button
                type="button"
                className="barra-fila"
                aria-label={`${texto} Ver sus facturas.`}
                onPointerEnter={() => setFoco(texto)}
                onFocus={() => setFoco(texto)}
                onClick={() => abrir(fila)}
              >
                <span className="barra-nombre">{fila.compania}</span>
                <span className={`barra-pista${completas ? ' completa' : ''}`} aria-hidden="true">
                  {partes.map((p) => (
                    <span key={p.estado} className={`barra-parte grupo-${p.grupo}`} style={{ width: `${p.ancho}%` }} />
                  ))}
                </span>
                <span className="barra-valor">{etiqueta}</span>
              </button>
            </li>
          )
        })}
      </ul>
      <p className="lectura apagado" aria-live="polite">{foco ?? 'Tocá una barra para ver sus facturas.'}</p>
    </>
  )
}

function Leyenda({ grupos }: { grupos: readonly Grupo[] }) {
  return (
    <ul className="leyenda">
      {grupos.flatMap((grupo) => GRUPOS.filter((g) => g.grupo === grupo)).map((g) => (
        <li key={g.grupo} title={g.explicacion}>
          <span className={`muestra grupo-${g.grupo}`} aria-hidden="true" />
          {g.nombre}
        </li>
      ))}
    </ul>
  )
}
