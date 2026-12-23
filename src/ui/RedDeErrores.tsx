/* La red para errores. Si una pantalla se rompe (por ejemplo, porque la base mandó un dato con una forma
 * que la app no espera), se ve un aviso en palabras del taller en vez de la app entera en blanco, y el
 * resto sigue andando: el menú, las otras pantallas.
 *
 * React sólo ataja estos errores con un componente de clase (no hay versión con hooks). App lo monta con
 * una key por pantalla, así que al cambiar de pantalla la red vuelve a empezar. */

import { Component, type ErrorInfo, type ReactNode } from 'react'

type Props = { readonly children: ReactNode }
type Estado = { readonly roto: boolean }

export class RedDeErrores extends Component<Props, Estado> {
  override state: Estado = { roto: false }

  static getDerivedStateFromError(): Estado {
    return { roto: true }
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    // Para quien abra la consola del navegador: qué se rompió y dónde.
    console.error('La pantalla se rompió:', error, info.componentStack)
  }

  override render(): ReactNode {
    if (!this.state.roto) return this.props.children
    return (
      <div className="tarjeta aviso-roto" role="alert">
        <h2>Esta pantalla no se pudo mostrar</h2>
        <p>Algo de lo que llegó de la base no tiene la forma esperada. Las otras pantallas siguen andando.</p>
        <p className="apagado">Si vuelve a pasar, avisale a Luciano qué pantalla era.</p>
        <button type="button" onClick={() => window.location.reload()}>Volver a cargar</button>
      </div>
    )
  }
}
