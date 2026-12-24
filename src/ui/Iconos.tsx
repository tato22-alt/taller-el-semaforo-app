/* Los íconos de las cuatro secciones, dibujados a mano en SVG: cuatro íconos no justifican una librería. */

import type { Seccion } from '../dominio/ruta'

const TRAZOS: Record<Seccion, string> = {
  // Una lista con tildes: lo que hay que hacer hoy.
  hoy: 'M9 6h11M9 12h11M9 18h11M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2',
  // Un auto visto de costado.
  autos: 'M3 13l2-5a2 2 0 0 1 2-1h10a2 2 0 0 1 2 1l2 5v4a1 1 0 0 1-1 1h-1M3 13v4a1 1 0 0 0 1 1h1M3 13h18M7 18a2 2 0 1 0 0-.01M17 18a2 2 0 1 0 0-.01M9 18h6',
  // Un comprobante con el signo de pesos.
  cobrar: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM14.5 8.5c-.5-1-1.5-1.5-2.5-1.5-1.4 0-2.5.8-2.5 2s1.1 1.6 2.5 2 2.5.8 2.5 2-1.1 2-2.5 2c-1 0-2-.5-2.5-1.5M12 6v1M12 15v1',
  // Barras de un gráfico.
  plata: 'M4 20h16M7 16v-5M12 16V7M17 16v-8',
}

export function Icono({ de }: { de: Seccion }) {
  return (
    <svg className="icono" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={TRAZOS[de]} />
    </svg>
  )
}
