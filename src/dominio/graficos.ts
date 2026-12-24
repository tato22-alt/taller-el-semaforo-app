/* Los gráficos de Cobrar: de qué partes está hecha cada barra y qué ancho le toca a cada una.
 *
 * Cada parte es un monto que ya da la base (vw_cobranzas), y cada barra entera también: la de la deuda mide
 * `deuda` y la de lo facturado mide `facturado`. Acá no se suma plata: sólo se calcula qué porcentaje del
 * ancho ocupa cada parte, en centavos enteros (sin float). El porcentaje cobrado se muestra redondeado, y es
 * una lectura de dos magnitudes de la base (principio III: la base entrega magnitudes, la app las interpreta). */

/* Como todo dominio/, este archivo no importa nada del proyecto (lo verifica arquitectura.test.ts). Por eso
 * declara acá la forma mínima que necesita de una fila de vw_cobranzas: una FilaCobranzas de
 * dominio/cobranzas.ts la cumple sin convertir nada. */

type EstadoFactura = 'a_reclamar' | 'en_curso' | 'aprobada' | 'pago_no_visible' | 'sin_evidencia' | 'pagada_sin_importe' | 'cobrada' | 'anulada'

export type FilaCobranzas = {
  readonly fila: 'compania' | 'sin_ficha' | 'total'
  readonly cuit: string | null
  readonly compania: string
  readonly facturado: string
  readonly cobrado: string
  readonly anulado: string
  readonly deuda: string
  readonly aReclamar: string
  readonly enCurso: string
  readonly aprobada: string
  readonly pagadaSinImporte: string
  readonly pagoNoVisible: string
  readonly sinEvidencia: string
}

/** "1234.56" → 123456n: los centavos como entero, sin pasar por float. */
function centavos(importe: string): bigint {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(importe.trim())
  if (!m) return 0n
  const valor = BigInt(m[2] ?? '0') * 100n + BigInt(((m[3] ?? '') + '00').slice(0, 2))
  return m[1] === '-' ? -valor : valor
}

/** Cómo se agrupan los estados en los gráficos. Cada grupo tiene un color, el mismo en toda la app. */
export type Grupo = 'cobrado' | 'esperando' | 'reclamar' | 'no_se_sabe'

export const GRUPOS: readonly { readonly grupo: Grupo; readonly nombre: string; readonly explicacion: string }[] = [
  { grupo: 'cobrado', nombre: 'Cobrado', explicacion: 'Los avisos de pago cubren la factura.' },
  { grupo: 'esperando', nombre: 'Esperando pago', explicacion: 'Mandada y en plazo, o aprobada con fecha de pago.' },
  { grupo: 'reclamar', nombre: 'A reclamar', explicacion: 'Venció y la compañía no avisó el pago.' },
  { grupo: 'no_se_sabe', nombre: 'No se sabe', explicacion: 'Sin señal de envío, o vencida en una compañía que no avisa sus pagos.' },
]

export type Parte = {
  readonly estado: EstadoFactura
  readonly grupo: Grupo
  readonly importe: string
  /** De 0 a 100: el ancho, en porcentaje de la escala del gráfico. */
  readonly ancho: number
}

const GRUPO_DE: Record<EstadoFactura, Grupo | null> = {
  cobrada: 'cobrado', pagada_sin_importe: 'cobrado',
  en_curso: 'esperando', aprobada: 'esperando',
  a_reclamar: 'reclamar',
  sin_evidencia: 'no_se_sabe', pago_no_visible: 'no_se_sabe',
  anulada: null,
}

export function grupoDe(e: EstadoFactura): Grupo | null {
  return GRUPO_DE[e]
}

function importeDe(f: FilaCobranzas, e: EstadoFactura): string {
  switch (e) {
    case 'a_reclamar': return f.aReclamar
    case 'en_curso': return f.enCurso
    case 'aprobada': return f.aprobada
    case 'pago_no_visible': return f.pagoNoVisible
    case 'sin_evidencia': return f.sinEvidencia
    case 'pagada_sin_importe': return f.pagadaSinImporte
    case 'cobrada': return f.cobrado
    case 'anulada': return f.anulado
  }
}

/** La deuda: lo que hay que reclamar primero, después lo que está esperando. Juntas suman `deuda`. */
const DEUDA: readonly EstadoFactura[] = ['a_reclamar', 'en_curso', 'aprobada']
/** Lo facturado entero: cobrado primero, y lo anulado no se dibuja (queda como el fondo de la barra). */
const FACTURADO: readonly EstadoFactura[] = ['cobrada', 'pagada_sin_importe', 'en_curso', 'aprobada', 'a_reclamar', 'sin_evidencia', 'pago_no_visible']

/** Un porcentaje con un decimal, de centavos enteros: 1 de 3 da 33,3. */
export function porcentaje(parte: bigint, total: bigint): number {
  if (total <= 0n || parte <= 0n) return 0
  return Number((parte * 1000n) / total) / 10
}

function partes(f: FilaCobranzas, estados: readonly EstadoFactura[], escala: bigint): Parte[] {
  return estados.flatMap((estado) => {
    const grupo = GRUPO_DE[estado]
    const importe = importeDe(f, estado)
    const c = centavos(importe)
    return grupo === null || c <= 0n ? [] : [{ estado, grupo, importe, ancho: porcentaje(c, escala) }]
  })
}

export type BarraDeuda<F extends FilaCobranzas = FilaCobranzas> = { readonly fila: F; readonly partes: readonly Parte[] }

/** El gráfico de la deuda: una barra por compañía que debe, todas en la misma escala (la que más debe
 *  ocupa todo el ancho), de la que más debe a la que menos. */
export function barrasDeLaDeuda<F extends FilaCobranzas>(filas: readonly F[]): BarraDeuda<F>[] {
  const deben = filas.filter((f) => f.fila !== 'total' && centavos(f.deuda) > 0n)
  const escala = deben.reduce((m, f) => (centavos(f.deuda) > m ? centavos(f.deuda) : m), 0n)
  return [...deben]
    .sort((a, b) => {
      const d = centavos(b.deuda) - centavos(a.deuda)
      return d > 0n ? 1 : d < 0n ? -1 : a.compania.localeCompare(b.compania)
    })
    .map((fila) => ({ fila, partes: partes(fila, DEUDA, escala) }))
}

export type BarraFacturado<F extends FilaCobranzas = FilaCobranzas> = { readonly fila: F; readonly partes: readonly Parte[]; readonly cobrado: number }

/** El gráfico de lo facturado: una barra al 100 % por compañía (el total es lo facturado, que da la base),
 *  y cuánto de eso ya se cobró. Las que menos cobraron, primero: son las que hay que mirar. */
export function barrasDeLoFacturado<F extends FilaCobranzas>(filas: readonly F[]): BarraFacturado<F>[] {
  return filas
    .filter((f) => f.fila !== 'total' && centavos(f.facturado) > 0n)
    .map((fila) => {
      const total = centavos(fila.facturado)
      return { fila, partes: partes(fila, FACTURADO, total), cobrado: porcentaje(centavos(fila.cobrado), total) }
    })
    .sort((a, b) => a.cobrado - b.cobrado || a.fila.compania.localeCompare(b.fila.compania))
}

/** "1.234.567,89" → "$1,2 M": para las etiquetas cortas de los gráficos. El monto exacto va en la lista. */
export function pesosCortos(importe: string): string {
  const c = centavos(importe)
  const pesos = Number(c / 100n)
  if (pesos >= 1_000_000) return `$${(pesos / 1_000_000).toLocaleString('es-AR', { maximumFractionDigits: 1 })} M`
  if (pesos >= 1_000) return `$${Math.round(pesos / 1_000).toLocaleString('es-AR')} mil`
  return `$${pesos.toLocaleString('es-AR')}`
}
