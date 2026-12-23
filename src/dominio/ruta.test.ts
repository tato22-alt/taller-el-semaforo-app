import { describe, expect, it } from 'vitest'
import { SECCIONES, hashDeRuta, pestanasDe, rutaDesdeHash, seccionDe, type Ruta } from './ruta'

describe('rutaDesdeHash', () => {
  it('entiende el tablero y la ficha', () => {
    expect(rutaDesdeHash('#/autos')).toEqual({ pantalla: 'tablero' })
    expect(rutaDesdeHash('#/tablero')).toEqual({ pantalla: 'tablero' })
    expect(rutaDesdeHash('#/ficha/12')).toEqual({ pantalla: 'ficha', idTrabajo: 12 })
    expect(rutaDesdeHash('#/importar')).toEqual({ pantalla: 'importar' })
    expect(rutaDesdeHash('#/revisar')).toEqual({ pantalla: 'revisar' })
    expect(rutaDesdeHash('#/ordenes')).toEqual({ pantalla: 'ordenes' })
    expect(rutaDesdeHash('#/hoy')).toEqual({ pantalla: 'hoy' })
    expect(rutaDesdeHash('#/retenciones')).toEqual({ pantalla: 'retenciones' })
    expect(rutaDesdeHash('#/cobranzas')).toEqual({ pantalla: 'cobranzas' })
  })

  it('arranca en Hoy, y cae a Hoy ante cualquier hash raro: nunca una pantalla en blanco', () => {
    expect(rutaDesdeHash('')).toEqual({ pantalla: 'hoy' })
    expect(rutaDesdeHash('#/')).toEqual({ pantalla: 'hoy' })
    expect(rutaDesdeHash('#/ficha/abc')).toEqual({ pantalla: 'hoy' })
    expect(rutaDesdeHash('#/ficha/0')).toEqual({ pantalla: 'hoy' })
    expect(rutaDesdeHash('#/ficha/-3')).toEqual({ pantalla: 'hoy' })
    expect(rutaDesdeHash('#/lo-que-sea')).toEqual({ pantalla: 'hoy' })
  })
})

describe('hashDeRuta', () => {
  it('es la vuelta de rutaDesdeHash', () => {
    const ficha = { pantalla: 'ficha', idTrabajo: 7 } as const
    expect(rutaDesdeHash(hashDeRuta(ficha))).toEqual(ficha)
    expect(rutaDesdeHash(hashDeRuta({ pantalla: 'tablero' }))).toEqual({ pantalla: 'tablero' })
    expect(rutaDesdeHash(hashDeRuta({ pantalla: 'importar' }))).toEqual({ pantalla: 'importar' })
    expect(rutaDesdeHash(hashDeRuta({ pantalla: 'revisar' }))).toEqual({ pantalla: 'revisar' })
    expect(rutaDesdeHash(hashDeRuta({ pantalla: 'ordenes' }))).toEqual({ pantalla: 'ordenes' })
    expect(rutaDesdeHash(hashDeRuta({ pantalla: 'hoy' }))).toEqual({ pantalla: 'hoy' })
    expect(rutaDesdeHash(hashDeRuta({ pantalla: 'retenciones' }))).toEqual({ pantalla: 'retenciones' })
    expect(rutaDesdeHash(hashDeRuta({ pantalla: 'cobranzas' }))).toEqual({ pantalla: 'cobranzas' })
  })
})

describe('las cuatro secciones', () => {
  const todas: readonly Ruta[] = [
    { pantalla: 'hoy' }, { pantalla: 'tablero' }, { pantalla: 'ficha', idTrabajo: 3 }, { pantalla: 'cobranzas' },
    { pantalla: 'ordenes' }, { pantalla: 'revisar' }, { pantalla: 'retenciones' }, { pantalla: 'plata' }, { pantalla: 'importar' },
  ]

  it('son cuatro, siempre en el mismo orden', () => {
    expect(SECCIONES.map((s) => s.nombre)).toEqual(['Hoy', 'Autos', 'Cobrar', 'Plata'])
  })

  it('cada pantalla cae en una sección, y las rutas viejas siguen andando', () => {
    expect(todas.map(seccionDe)).toEqual(['hoy', 'autos', 'autos', 'cobrar', 'cobrar', 'cobrar', 'cobrar', 'plata', 'plata'])
    expect(seccionDe(rutaDesdeHash('#/ordenes'))).toBe('cobrar')
  })

  it('toda pantalla con pestaña es una pestaña de su propia sección', () => {
    for (const s of SECCIONES) {
      for (const p of pestanasDe(s.seccion, true)) expect(seccionDe(p.ruta)).toBe(s.seccion)
    }
  })

  it('la plata del mes es sólo para quien tiene el permiso; Importar queda para todos', () => {
    expect(pestanasDe('plata', true).map((p) => p.nombre)).toEqual(['El mes', 'Importar de ARCA'])
    expect(pestanasDe('plata', false).map((p) => p.nombre)).toEqual(['Importar de ARCA'])
  })
})
