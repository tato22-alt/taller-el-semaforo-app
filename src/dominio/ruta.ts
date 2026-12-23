/* Ruteo por hash, sin dependencias.
 *
 * GitHub Pages sirve el sitio en un subpath y no sabe reescribir rutas: con un
 * router de history API, refrescar /ficha/12 da 404. El hash lo resuelve porque
 * nunca llega al servidor.
 *
 * Son pocas pantallas: una librería de ruteo sería más código de configuración
 * que esto. La decisión de no agregar la dependencia está en el CLAUDE.md. */

export type Ruta =
  | { readonly pantalla: 'tablero' }
  | { readonly pantalla: 'ficha'; readonly idTrabajo: number }
  | { readonly pantalla: 'importar' }
  | { readonly pantalla: 'revisar' }
  | { readonly pantalla: 'ordenes' }
  | { readonly pantalla: 'hoy' }
  | { readonly pantalla: 'retenciones' }
  | { readonly pantalla: 'cobranzas' }
  | { readonly pantalla: 'plata' }

/** El inicio es Hoy: lo primero que se ve al entrar es qué hay que hacer. */
export const RUTA_INICIAL: Ruta = { pantalla: 'hoy' }

/** "#/ficha/12" → { pantalla: 'ficha', idTrabajo: 12 }.
 *  Cualquier cosa que no se entienda cae a Hoy: nunca una pantalla en blanco. */
export function rutaDesdeHash(hash: string): Ruta {
  const limpio = hash.replace(/^#\/?/, '')
  const partes = limpio.split('/').filter((p) => p !== '')

  if ((partes[0] === 'autos' || partes[0] === 'tablero') && partes.length === 1) return { pantalla: 'tablero' }
  if (partes[0] === 'importar' && partes.length === 1) return { pantalla: 'importar' }
  if (partes[0] === 'revisar' && partes.length === 1) return { pantalla: 'revisar' }
  if (partes[0] === 'ordenes' && partes.length === 1) return { pantalla: 'ordenes' }
  if (partes[0] === 'hoy' && partes.length === 1) return { pantalla: 'hoy' }
  if (partes[0] === 'retenciones' && partes.length === 1) return { pantalla: 'retenciones' }
  if (partes[0] === 'cobranzas' && partes.length === 1) return { pantalla: 'cobranzas' }
  if (partes[0] === 'plata' && partes.length === 1) return { pantalla: 'plata' }

  if (partes[0] === 'ficha') {
    const id = Number(partes[1])
    if (Number.isInteger(id) && id > 0) return { pantalla: 'ficha', idTrabajo: id }
  }
  return RUTA_INICIAL
}

/** El camino inverso, para armar los links sin escribir strings a mano. */
export function hashDeRuta(ruta: Ruta): string {
  switch (ruta.pantalla) {
    case 'tablero':
      return '#/autos'
    case 'ficha':
      return `#/ficha/${ruta.idTrabajo}`
    case 'importar':
      return '#/importar'
    case 'revisar':
      return '#/revisar'
    case 'ordenes':
      return '#/ordenes'
    case 'hoy':
      return '#/hoy'
    case 'retenciones':
      return '#/retenciones'
    case 'cobranzas':
      return '#/cobranzas'
    case 'plata':
      return '#/plata'
  }
}

/* --- Las cuatro secciones de la app -------------------------------------------
 *
 * La barra de navegación muestra cuatro secciones, siempre en el mismo orden. Cada pantalla vive adentro
 * de una, y las secciones con más de una pantalla las muestran como pestañas. Las rutas viejas
 * (#/cobranzas, #/ordenes…) siguen andando: cada una cae en su sección y en su pestaña. */

export type Seccion = 'hoy' | 'autos' | 'cobrar' | 'plata'

export const SECCIONES: readonly { readonly seccion: Seccion; readonly nombre: string }[] = [
  { seccion: 'hoy', nombre: 'Hoy' },
  { seccion: 'autos', nombre: 'Autos' },
  { seccion: 'cobrar', nombre: 'Cobrar' },
  { seccion: 'plata', nombre: 'Plata' },
]

export function seccionDe(ruta: Ruta): Seccion {
  switch (ruta.pantalla) {
    case 'hoy':
      return 'hoy'
    case 'tablero':
    case 'ficha':
      return 'autos'
    case 'cobranzas':
    case 'ordenes':
    case 'revisar':
    case 'retenciones':
      return 'cobrar'
    case 'plata':
    case 'importar':
      return 'plata'
  }
}

export type Pestana = { readonly ruta: Ruta; readonly nombre: string }

/** Las pestañas de una sección, en orden. La primera es adonde lleva la barra de navegación. La plata
 *  del mes sólo la ve quien tiene el permiso (spec 013): esconderla no protege nada, lo hace la base. */
export function pestanasDe(seccion: Seccion, vePlata: boolean): readonly Pestana[] {
  switch (seccion) {
    case 'hoy':
      return [{ ruta: { pantalla: 'hoy' }, nombre: 'Hoy' }]
    case 'autos':
      return [{ ruta: { pantalla: 'tablero' }, nombre: 'Presupuestos' }]
    case 'cobrar':
      return [
        { ruta: { pantalla: 'cobranzas' }, nombre: 'Cobranzas' },
        { ruta: { pantalla: 'ordenes' }, nombre: 'Órdenes' },
        { ruta: { pantalla: 'revisar' }, nombre: 'Revisar' },
        { ruta: { pantalla: 'retenciones' }, nombre: 'Retenciones' },
      ]
    case 'plata':
      return [
        ...(vePlata ? [{ ruta: { pantalla: 'plata' } as const, nombre: 'El mes' }] : []),
        { ruta: { pantalla: 'importar' }, nombre: 'Importar de ARCA' },
      ]
  }
}
