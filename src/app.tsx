import { usarRuta } from './ui/usarRuta'
import { usarSesion } from './ui/usarSesion'
import { Tablero } from './ui/Tablero'
import { Ficha } from './ui/Ficha'
import { Importar } from './ui/Importar'
import { Revisar } from './ui/Revisar'
import { Ordenes } from './ui/Ordenes'
import { Hoy } from './ui/Hoy'
import { Retenciones } from './ui/Retenciones'
import { Cobranzas } from './ui/Cobranzas'
import { LaPlata } from './ui/LaPlata'
import { Login } from './ui/Login'
import { Marca, Marco } from './ui/Marco'
import { RedDeErrores } from './ui/RedDeErrores'
import { cerrarSesion } from './datos/sesion'
import { hashDeRuta, type Ruta } from './dominio/ruta'
import { textoDeFallo } from './dominio/resultado'

export function App() {
  const ruta = usarRuta()
  const estado = usarSesion()

  if (estado.fase !== 'adentro') {
    return (
      <div className="afuera">
        <Marca />
        {estado.fase === 'cargando' && <p className="apagado">Abriendo…</p>}
        {estado.fase === 'rota' && <p className="error tarjeta">{textoDeFallo(estado.fallo)}</p>}
        {estado.fase === 'afuera' && <Login />}
      </div>
    )
  }

  // El mail de quien entró queda siempre a la vista, en el marco: con la base vacía, "no hay sesión" y
  // "no hay datos" se ven igual, y ésa es la línea que los separa.
  return (
    <Marco ruta={ruta} email={estado.sesion.email} vePlata={estado.sesion.vePlata} salir={() => void cerrarSesion()}>
      <RedDeErrores key={hashDeRuta(ruta)}>
        <Pantalla ruta={ruta} vePlata={estado.sesion.vePlata} />
      </RedDeErrores>
    </Marco>
  )
}

function Pantalla({ ruta, vePlata }: { ruta: Ruta; vePlata: boolean }) {
  switch (ruta.pantalla) {
    case 'hoy':
      return <Hoy />
    case 'tablero':
      return <Tablero />
    case 'ficha':
      return <Ficha idTrabajo={ruta.idTrabajo} />
    case 'cobranzas':
      return <Cobranzas />
    case 'ordenes':
      return <Ordenes />
    case 'revisar':
      return <Revisar />
    case 'retenciones':
      return <Retenciones />
    case 'plata':
      return <LaPlata vePlata={vePlata} />
    case 'importar':
      return <Importar vePlata={vePlata} />
  }
}
