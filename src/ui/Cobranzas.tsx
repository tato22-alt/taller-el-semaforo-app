/* Cobranzas: cuánto me deben, quién, desde cuándo, y qué hago hoy para cobrarlo. Fase 3 de la spec 005 de
 * semaforo-base.
 *
 * Arriba, los números que importan y dos gráficos (cuánto debe cada compañía, y cuánto de lo facturado ya se
 * cobró); tocar una barra abre esa compañía. Después, las compañías en el orden en que hay que mirarlas, cada
 * una con qué hacer. Lo que quiere decir cada estado queda plegado al final. Cada compañía se abre hasta sus
 * facturas, y cada factura hasta el mail con que se mandó, que tiene el PDF (RF-509). El reclamo se arma acá
 * y lo manda una persona (R1). Un cobro que se vio fuera del mail (portal, orden de pago, recibo) se anota en
 * la factura, y se deshace ahí mismo. La pantalla no suma ni decide nada: pinta y llama. */

import { useCallback, useEffect, useRef, useState } from 'react'
import { anotarCobro, deshacerCobro, leerCobrosAnotados } from '../datos/cobros-anotados'
import { TODAVIA_NO, leerCobranzas, leerFacturasDe } from '../datos/cobranzas'
import {
  TRAMOS,
  estadoEnPalabras,
  explicacionDe,
  hayPlata,
  numeroDeFactura,
  ordenarCompanias,
  ordenarFacturas,
  plazoEnPalabras,
  queHacer,
  textoDelReclamo,
  tieneAlgoAbierto,
  tramoEnPalabras,
  type EstadoFactura,
  type FacturaCobranza,
  type FilaCobranzas,
} from '../dominio/cobranzas'
import { FUENTES, faltaParaElCobro, fuenteEnPalabras, type CobroAnotado, type Fuente } from '../dominio/cobros-anotados'
import { formatearPesos } from '../dominio/dinero'
import { formatearFecha, hoyEnElTaller } from '../dominio/fechas'
import { leerMonto } from '../dominio/particulares'
import { enlaceAlMail } from '../dominio/ordenes'
import { textoDeFallo, type Fallo, type Resultado } from '../dominio/resultado'
import { GraficosDeCobranza } from './GraficosDeCobranza'

export function Cobranzas() {
  const [filas, setFilas] = useState<readonly FilaCobranzas[] | typeof TODAVIA_NO | Fallo | null>(null)
  // Qué compañía tiene las facturas abiertas. Vive acá y no en cada tarjeta porque los gráficos también
  // las abren: tocar una barra baja hasta esa compañía y muestra sus facturas.
  const [abierta, setAbierta] = useState<string | null>(null)
  const lista = useRef<HTMLElement>(null)

  useEffect(() => {
    void leerCobranzas().then((r) => setFilas(r.ok ? r.dato : r.fallo))
  }, [])

  if (filas === null) return <p className="apagado">Buscando lo que te deben…</p>
  if (filas === TODAVIA_NO) {
    return (
      <div className="cobranzas">
        <h2>Cobranzas</h2>
        <p className="apagado">Esta pantalla se activa con la próxima actualización de la base.</p>
      </div>
    )
  }
  if ('tipo' in filas) return <p className="error tarjeta">{textoDeFallo(filas)}</p>

  const total = filas.find((f) => f.fila === 'total')
  const companias = ordenarCompanias(filas.filter((f) => f.fila === 'compania'))
  const abiertas = companias.filter(tieneAlgoAbierto)
  const alDia = companias.filter((f) => !tieneAlgoAbierto(f))
  const sinFicha = filas.find((f) => f.fila === 'sin_ficha')
  const clave = (f: FilaCobranzas): string => f.cuit ?? f.compania

  function abrir(f: FilaCobranzas): void {
    setAbierta(clave(f))
    // Después de pintar: baja hasta la tarjeta de la compañía.
    requestAnimationFrame(() => lista.current?.querySelector(`[data-clave="${CSS.escape(clave(f))}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }
  const alternar = (f: FilaCobranzas): void => setAbierta(abierta === clave(f) ? null : clave(f))

  return (
    <div className="cobranzas">
      <h2>Cobranzas</h2>
      {total !== undefined && <Numeros total={total} />}
      <GraficosDeCobranza filas={filas} abrir={abrir} />
      <section ref={lista}>
        <h3>Compañías con algo para hacer</h3>
        {abiertas.length === 0 && <p className="apagado">Ninguna compañía tiene nada abierto.</p>}
        {abiertas.map((f) => <Compania key={clave(f)} fila={f} abierta={abierta === clave(f)} alternar={() => alternar(f)} />)}
        {sinFicha !== undefined && tieneAlgoAbierto(sinFicha) && (
          <Compania fila={sinFicha} abierta={abierta === clave(sinFicha)} alternar={() => alternar(sinFicha)} />
        )}
      </section>
      {alDia.length > 0 && (
        <details className="plegado">
          <summary>Al día ({alDia.length})</summary>
          <ul className="notas">
            {alDia.map((f) => <li key={clave(f)}>{f.compania} · cobrado {formatearPesos(f.cobrado)}</li>)}
          </ul>
        </details>
      )}
      {total !== undefined && <QueQuiereDecir total={total} />}
    </div>
  )
}

/** Los números que importan, arriba y grandes. Cada uno es un monto que da la base. */
function Numeros({ total }: { total: FilaCobranzas }) {
  const facturas = (n: number): string => (n === 1 ? '1 factura' : `${n} facturas`)
  return (
    <div className="numeros">
      <div className="numero-tarjeta principal">
        <span className="numero-etiqueta">Te deben</span>
        <strong className="numero-valor">{formatearPesos(total.deuda)}</strong>
        <span className="numero-nota">{facturas(total.facturasDeuda)}</span>
      </div>
      <div className="numero-tarjeta grupo-reclamar">
        <span className="numero-etiqueta"><span className="muestra grupo-reclamar" aria-hidden="true" />A reclamar</span>
        <strong className="numero-valor">{formatearPesos(total.aReclamar)}</strong>
        <span className="numero-nota">{facturas(total.facturasAReclamar)} vencidas sin aviso de pago</span>
      </div>
      <div className="numero-tarjeta">
        <span className="numero-etiqueta"><span className="muestra grupo-no_se_sabe" aria-hidden="true" />Sin señal de envío</span>
        <strong className="numero-valor">{formatearPesos(total.sinEvidencia)}</strong>
        <span className="numero-nota">{facturas(total.facturasSinEvidencia)}: ¿se mandaron?</span>
      </div>
      <div className="numero-tarjeta">
        <span className="numero-etiqueta"><span className="muestra grupo-no_se_sabe" aria-hidden="true" />No se ve el pago</span>
        <strong className="numero-valor">{formatearPesos(total.pagoNoVisible)}</strong>
        <span className="numero-nota">{facturas(total.facturasPagoNoVisible)}: confirmalo en el portal</span>
      </div>
    </div>
  )
}

/** Lo facturado, partido en lo que cada estado suma, con qué quiere decir cada uno. Plegado: sirve la
 *  primera vez, y a la vista estorba las cien siguientes. */
function QueQuiereDecir({ total }: { total: FilaCobranzas }) {
  const partes: readonly { estado: EstadoFactura; importe: string; facturas?: number }[] = [
    { estado: 'a_reclamar', importe: total.aReclamar, facturas: total.facturasAReclamar },
    { estado: 'en_curso', importe: total.enCurso },
    { estado: 'aprobada', importe: total.aprobada },
    { estado: 'pago_no_visible', importe: total.pagoNoVisible, facturas: total.facturasPagoNoVisible },
    { estado: 'sin_evidencia', importe: total.sinEvidencia, facturas: total.facturasSinEvidencia },
    { estado: 'pagada_sin_importe', importe: total.pagadaSinImporte },
    { estado: 'cobrada', importe: total.cobrado },
    { estado: 'anulada', importe: total.anulado },
  ]
  return (
    <details className="plegado tarjeta resumen-cobranzas">
      <summary>¿Qué quiere decir cada estado?</summary>
      <ul className="estados">
        {partes.map((p) => (
          <li key={p.estado} className={`estado-${p.estado}`}>
            <span className="estado-nombre">{estadoEnPalabras(p.estado)}</span>
            <span className="estado-importe">
              {formatearPesos(p.importe)}
              {p.facturas !== undefined && p.facturas > 0 && <span className="apagado"> · {p.facturas}</span>}
            </span>
            <span className="estado-explicacion apagado">{explicacionDe(p.estado)}</span>
          </li>
        ))}
      </ul>
      <p className="apagado">Facturado: {formatearPesos(total.facturado)} en {total.facturas} facturas, igual que en ARCA. Las partes de arriba suman eso.</p>
    </details>
  )
}

function Compania({ fila, abierta, alternar }: { fila: FilaCobranzas; abierta: boolean; alternar: () => void }) {
  const tramos = TRAMOS.filter((t) => hayPlata(fila.deudaPorTramo[t]))
  const tareas = queHacer(fila)
  // En el orden en que importan; la primera letra la pone en mayúscula la hoja de estilos.
  const montos = ([
    ['te debe', fila.deuda], ['en plazo', fila.enCurso], ['aprobada', fila.aprobada], ['no se ve el pago', fila.pagoNoVisible],
    ['sin señal de envío', fila.sinEvidencia], ['pagada sin importe', fila.pagadaSinImporte],
  ] as const).filter(([, importe]) => hayPlata(importe)).map(([que, importe]) => `${que} ${formatearPesos(importe)}`)
  return (
    <div className={`tarjeta compania-cobranza${hayPlata(fila.aReclamar) ? ' con-reclamo' : ''}`} data-clave={fila.cuit ?? fila.compania}>
      <p className="compania-encabezado">
        <strong>{fila.compania}</strong>
        {hayPlata(fila.aReclamar) && <span className="monto-reclamar">A reclamar {formatearPesos(fila.aReclamar)}</span>}
      </p>
      {montos.length > 0 && <p className="compania-montos">{montos.join(' · ')}</p>}
      {tramos.length > 0 && (
        <p className="compania-linea apagado">
          La deuda, por antigüedad: {tramos.map((t) => `${tramoEnPalabras(t)} ${formatearPesos(fila.deudaPorTramo[t])}`).join(' · ')}
        </p>
      )}
      {fila.fila === 'compania' && <p className="compania-linea apagado">{plazoEnPalabras(fila.plazoDias, fila.plazoOrigen)}</p>}
      {fila.fila === 'sin_ficha' && (
        <p className="compania-linea apagado">Facturas a un CUIT sin ficha de compañía (particulares y otros): sin ficha no se sabe por dónde se mandan ni cuándo vencen.</p>
      )}
      {tareas.length > 0 && <ul className="que-hacer">{tareas.map((t) => <li key={t}>{t}</li>)}</ul>}
      <button type="button" className={abierta ? 'secundario' : ''} onClick={alternar}>{abierta ? 'Ocultar las facturas' : `Ver las facturas (${fila.facturas})`}</button>
      {abierta && <Facturas cuit={fila.fila === 'sin_ficha' ? null : fila.cuit} />}
    </div>
  )
}

function Facturas({ cuit }: { cuit: string | null }) {
  const [facturas, setFacturas] = useState<readonly FacturaCobranza[] | Fallo | null>(null)
  const [copiado, setCopiado] = useState<'si' | 'no' | null>(null)
  const [cobros, setCobros] = useState<readonly CobroAnotado[]>([])
  const [ocupado, setOcupado] = useState(false)
  const [fallo, setFallo] = useState<Fallo | null>(null)

  const leer = useCallback(async () => {
    const r = await leerFacturasDe(cuit)
    setFacturas(r.ok ? ordenarFacturas(r.dato) : r.fallo)
    if (!r.ok) return
    // Si no se pueden leer los cobros anotados, las facturas se ven igual: sólo falta poder deshacerlos.
    const c = await leerCobrosAnotados(r.dato.map((f) => f.id))
    setCobros(c.ok ? c.dato : [])
  }, [cuit])

  useEffect(() => { void leer() }, [leer])

  async function hacer(accion: () => Promise<Resultado<null>>): Promise<boolean> {
    setOcupado(true)
    setFallo(null)
    const r = await accion()
    if (!r.ok) setFallo(r.fallo)
    else await leer()
    setOcupado(false)
    return r.ok
  }

  if (facturas === null) return <p className="apagado">Buscando las facturas…</p>
  if ('tipo' in facturas) return <p className="error">{textoDeFallo(facturas)}</p>

  const abiertas = facturas.filter((f) => f.estado !== 'cobrada' && f.estado !== 'anulada')
  const cerradas = facturas.filter((f) => f.estado === 'cobrada' || f.estado === 'anulada')
  const hayReclamo = abiertas.some((f) => f.estado === 'a_reclamar')
  const reclamo = hayReclamo ? textoDelReclamo(abiertas, { pesos: formatearPesos, fecha: formatearFecha, hora: new Date().getHours() }) : ''

  function copiar() {
    void navigator.clipboard.writeText(reclamo).then(() => setCopiado('si'), () => setCopiado('no'))
  }

  return (
    <div className="facturas-cobranza">
      {hayReclamo && (
        <div className="reclamo">
          <button type="button" onClick={copiar}>Copiar el reclamo</button>
          <span className="apagado"> {copiado === 'si' ? 'Copiado: pegalo en el mail a la compañía.' : 'Lo pegás en un mail a la compañía y lo mandás vos.'}</span>
          {copiado === 'no' && <textarea readOnly value={reclamo} rows={8} aria-label="El reclamo, para copiar" />}
        </div>
      )}
      {fallo !== null && <p className="error">{textoDeFallo(fallo)}</p>}
      <ul className="filas">
        {abiertas.map((f) => <Factura key={f.id} f={f} cobros={cobros.filter((c) => c.idComprobante === f.id)} ocupado={ocupado} hacer={hacer} />)}
      </ul>
      {cerradas.length > 0 && (
        <details className="plegado">
          <summary>Cobradas y anuladas ({cerradas.length})</summary>
          <ul className="filas">{cerradas.map((f) => <Factura key={f.id} f={f} cobros={cobros.filter((c) => c.idComprobante === f.id)} ocupado={ocupado} hacer={hacer} />)}</ul>
        </details>
      )}
    </div>
  )
}

type PropsFactura = {
  f: FacturaCobranza
  cobros: readonly CobroAnotado[]
  ocupado: boolean
  hacer: (accion: () => Promise<Resultado<null>>) => Promise<boolean>
}

function Factura({ f, cobros, ocupado, hacer }: PropsFactura) {
  const parcial = hayPlata(f.cobrado) && hayPlata(f.saldo)
  const puedeCobrarse = f.estado !== 'cobrada' && f.estado !== 'anulada'
  return (
    <li className={`factura-cobranza estado-${f.estado}`}>
      <p className="factura-linea">
        <strong>{numeroDeFactura(f)}</strong>
        <span>{formatearFecha(f.fecha)}</span>
        <span className="monto">{formatearPesos(hayPlata(f.saldo) ? f.saldo : f.total)}</span>
      </p>
      <p className="factura-linea apagado">
        <span className={`etiqueta-estado estado-${f.estado}`}>{estadoEnPalabras(f.estado)}</span>
        {f.diasVencida !== null && f.diasVencida > 0 && <span>· venció hace {f.diasVencida} {f.diasVencida === 1 ? 'día' : 'días'}</span>}
        {f.fechaPrometida !== null && <span>· prometieron pagar el {formatearFecha(f.fechaPrometida)}</span>}
        {parcial && <span>· pagaron {formatearPesos(f.cobrado)} de {formatearPesos(f.total)}</span>}
        {f.siniestros !== null && <span>· siniestro {f.siniestros}</span>}
        {!f.envioVisto && (f.estado === 'en_curso' || f.estado === 'a_reclamar' || f.estado === 'pago_no_visible') && <span>· el robot no vio el mail del envío</span>}
        {f.mailEnvio !== null && <a href={enlaceAlMail(f.mailEnvio)} target="_blank" rel="noreferrer">Ver el mail del envío</a>}
      </p>
      {cobros.map((c) => (
        <p key={c.idCobro} className="factura-linea apagado cobro-anotado">
          <span>Anotado a mano: {formatearPesos(c.bruto)}{c.fechaPago !== null && ` el ${formatearFecha(c.fechaPago)}`}, visto en {fuenteEnPalabras(c.fuente)} ({c.nota})</span>
          <button type="button" className="enlace" disabled={ocupado} onClick={() => void hacer(() => deshacerCobro(c.idCobro))}>Deshacer</button>
        </p>
      ))}
      {puedeCobrarse && <AnotarCobro f={f} ocupado={ocupado} hacer={hacer} />}
    </li>
  )
}

/** Un cobro que se vio fuera del mail. El importe se propone del saldo; dónde se vio, siempre. */
function AnotarCobro({ f, ocupado, hacer }: Omit<PropsFactura, 'cobros'>) {
  const hoy = hoyEnElTaller()
  const [abierto, setAbierto] = useState(false)
  const [importe, setImporte] = useState(() => formatearPesos(f.saldo).replace(/[$\s]/g, ''))
  const [fechaPago, setFechaPago] = useState('')
  const [fuente, setFuente] = useState<Fuente>('portal')
  const [nota, setNota] = useState('')
  const [aviso, setAviso] = useState<string | null>(null)

  if (!abierto) return <button type="button" className="enlace" onClick={() => setAbierto(true)}>Ya la pagaron: anotar el cobro</button>

  async function anotar(): Promise<void> {
    const bruto = leerMonto(importe)
    const falta = faltaParaElCobro({ monto: bruto, nota, fechaPago, hoy })
    if (falta !== null) return setAviso(falta)
    if (bruto === null) return
    setAviso(null)
    const ok = await hacer(() => anotarCobro({ idComprobante: f.id, bruto, fechaPago: fechaPago === '' ? null : fechaPago, fuente, nota }))
    if (ok) setAbierto(false)
  }

  return (
    <div className="anotar-cobro">
      <label>Cuánto pagaron <input inputMode="decimal" value={importe} onChange={(e) => setImporte(e.target.value)} /></label>
      <label>Dónde lo viste{' '}
        <select value={fuente} onChange={(e) => setFuente(e.target.value as Fuente)}>
          {FUENTES.map((x) => <option key={x} value={x}>{fuenteEnPalabras(x)}</option>)}
        </select>
      </label>
      <label>Qué dice (número de orden de pago, recibo…) <input value={nota} onChange={(e) => setNota(e.target.value)} /></label>
      <label>Fecha del pago, si la sabés <input type="date" max={hoy} value={fechaPago} onChange={(e) => setFechaPago(e.target.value)} /></label>
      {aviso !== null && <p className="error">{aviso}</p>}
      <p className="acciones">
        <button type="button" disabled={ocupado} onClick={() => void anotar()}>Anotar el cobro</button>
        <button type="button" className="enlace" onClick={() => setAbierto(false)}>Cancelar</button>
      </p>
    </div>
  )
}
