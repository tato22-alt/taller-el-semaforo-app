# Spec 005 — Rediseño: cuatro secciones, un sistema de diseño, y una app que se usa

**Estado:** aprobada por Luciano el 2026-12-23 ("hacelo vos"). **Pasos 1 y 3 hechos, y el arranque del 2** (§4 y §5).
**No toca la base:** ni tablas, ni vistas, ni el robot, ni la herramienta de presupuestos.

Salió de recorrer las 9 pantallas en un navegador de verdad, en celular (390 px) y en compu, contra una
base simulada con datos inventados. 

---

## 1. Lo que encontré

### Navegación
- **Arriba hay 8 links de texto apilados en tres renglones.** En el celular se comen la sexta parte de
  la pantalla antes de mostrar algo útil.
- **El link de la pantalla en la que estás desaparece, y los demás cambian de lugar.** Cada vez que
  cambiás de pantalla, el menú se reacomoda: no hay memoria muscular posible.
- **La pantalla de inicio es el Tablero,** que está cerrado ("no se amplía") y repite el historial de la
  herramienta de presupuestos. Lo que hay que hacer hoy está en otra pantalla, Hoy, y hay que ir a buscarla.

### Demasiadas pantallas, que se repiten
- **Son 9:** Tablero, Ficha, Hoy, Cobranzas, La plata, Importar, Revisar, Órdenes y Retenciones.
- **"Te deben" aparece en tres lugares:** Cobranzas, La plata y Hoy.
- **Las órdenes por vencer, en dos:** el cuadro de Hoy y la pantalla Órdenes.
- **Los presupuestos, en dos:** el Tablero y el historial de la herramienta.

### Pantallas largas y con mucho texto
- **Cobranzas mide 3.000 px en el celular,** unas 4 pantallas de scroll. Arriba, cada estado lleva siempre
  su explicación ("Venció, y la compañía avisa sus pagos por mail: si no avisó éste, no pagó."): sirve la
  primera vez y estorba las cien siguientes.
- **Hoy mide 2.300 px** y mezcla cuatro temas: órdenes, autos, deudas de particulares y el Excel.
- **Hay 114 textos grises explicativos** en las pantallas. Algunos hablan del sistema y no del taller:
  "la base todavía no guarda la fecha de ingreso", "Las partes de arriba suman exactamente eso, lo mismo
  que ARCA". Eso es vocabulario de software, y el `CLAUDE.md` lo prohíbe.
- **Cada tarjeta tiene 3 a 5 acciones del mismo peso** (Entró, Salió, ¿Fue otro día?, Mensaje,
  Dar turno). No queda claro cuál es la que importa.

### Robustez
- **Un solo dato con forma inesperada deja la app entera en blanco.** En la recorrida, una fila de
  Retenciones con un campo mal formado tiró la pantalla, y todas las que siguieron quedaron en blanco
  hasta recargar. No hay ninguna red que lo ataje (en React se llama *error boundary*). Hoy los datos
  vienen bien, pero el día que no, el síntoma sería "la app no anda" sin ninguna pista.

### Lo que está bien y se queda
- Las capas del código, las 3 dependencias y los tests.
- Las tarjetas con el borde de color por urgencia (rojo, naranja, azul): se leen rápido.
- El mensaje de WhatsApp armado y el reclamo para copiar: devuelven mucho por un toque.
- La tipografía, los colores y la columna centrada en la compu.

---

## 2. La propuesta: 4 pantallas

| Pantalla | Qué contesta | Junta lo que hoy está en |
|---|---|---|
| **Hoy** (inicio) | Qué hago hoy, en orden | Hoy, el cuadro de órdenes, a quién reclamar |
| **Autos** | Qué autos hay, y buscar una patente | Hoy (en el taller, turnos), Tablero, Ficha |
| **Cobrar** | Cuánto me deben y quién | Cobranzas (con los gráficos), Órdenes, Revisar, Retenciones |
| **Plata** | Cómo viene el mes | La plata, Importar |

**En el celular, una barra fija abajo con las 4,** siempre en el mismo orden, con la que estás marcada.
Es lo que usan las apps del teléfono, y se alcanza con el pulgar.

### Hoy, una sola lista
Una lista de tareas en orden de urgencia, mezclando los temas: "Vence la orden de Compañía Uno mañana",
"Darle turno a AB323CD", "Reclamar 6 facturas a Compañía Uno", "Carlos Ruiz debe $100.000". **Cada tarea
con un solo botón principal**; el resto, en un "Más" que se abre. Al resolverla, se va de la lista.
Cuando no queda nada: "Nada pendiente por hoy".

Qué es urgente lo decide `dominio/` con una función pura y testeada, igual que el semáforo de hoy: la
base sigue dando las magnitudes y la app decide el orden (principio III).

### Cobrar, más corta
- Arriba, **un solo número** (te deben) y los **gráficos por compañía** que pediste.
- Debajo, **las compañías con algo que hacer**, cada una con su botón (Copiar el reclamo).
- **Las explicaciones de cada estado pasan a un "¿Qué quiere decir?"** que se abre al tocarlo.
- **Órdenes, Revisar y Retenciones son pestañas** dentro de Cobrar, porque todas son "cobrarle a la
  compañía".

### Textos
- Todo texto que explica el sistema se reescribe en palabras del taller, o se va.
- Las explicaciones largas, detrás de un "¿Qué es esto?".

---

## 3. Cómo lo haría, en pasos que se ven funcionar

1. **La red para errores y la barra de 4 pantallas.** Hoy pasa a ser el inicio y las pantallas viejas
   quedan adentro de las nuevas tal como están. Es chico, y ya se nota el cambio.
2. **Hoy como lista única.**
3. **Cobrar:** pestañas, gráficos y textos cortos.
4. **Autos:** absorbe Tablero y Ficha.
5. **Plata:** absorbe Importar.

Al final de cada paso: los tests en verde, las capturas de antes y después, y qué tocar para probarlo
en el sitio. **Las tablas de la base no se tocan:** es todo de la app.

Lo que no cambia: la herramienta de presupuestos, el robot y la base.

---

## 4. Paso 1, hecho el 2026-12-23

- **El marco:** barra lateral en la compu (desde 960 px de ancho) y barra de pestañas abajo en el
  celular, con las cuatro secciones (Hoy, Autos, Cobrar, Plata) siempre en el mismo orden y la actual
  marcada. Las secciones con más de una pantalla las muestran como pestañas arriba del contenido.
  Qué sección y qué pestañas tiene cada ruta lo decide `src/dominio/ruta.ts`, con tests.
- **Hoy es el inicio.** Las rutas viejas (`#/cobranzas`, `#/ordenes`, `#/`…) siguen andando: cada una
  cae en su sección. El tablero de presupuestos pasa a `#/autos`.
- **La red para errores** (`src/ui/RedDeErrores.tsx`): si una pantalla se rompe, se ve un aviso y el
  resto de la app sigue andando.
- **El sistema de diseño**, en `src/ui/estilos.css`: tokens de color (neutros, acento y el semáforo, cada
  uno con línea, fondo y texto), espacios de a 4 px, cinco tamaños de letra, y botón principal,
  secundario y de texto. Los cinco botones repetidos con selectores distintos pasaron a ser uno.
- **Accesibilidad:** todo lo que se toca mide 44 px o más (medido en el navegador, en las nueve
  pantallas), y el gris del texto secundario pasó de `#71717a` a `#52525b`, que pasa AA sobre todos los
  fondos de la app.

Lo que todavía no cambió: el contenido de cada pantalla (pasos 2 a 5).

---

## 5. Gráficos y números, hechos el 2026-12-24 (con la skill dataviz)

**Cobrar (Cobranzas):**
- **Cuatro números arriba:** te deben (el grande), a reclamar, sin señal de envío y no se ve el pago,
  cada uno con su cantidad de facturas. Todos son montos de `vw_cobranzas`.
- **Gráfico "Lo que te deben, por compañía":** una barra por compañía que debe, todas en la misma
  escala, partida en a reclamar (rojo) y esperando pago (azul). Cada barra mide exactamente la `deuda`
  que da la base: **el navegador no suma plata**, sólo calcula qué porcentaje del ancho ocupa cada parte.
- **Gráfico "Cuánto de lo facturado ya cobraste":** una barra al 100 % por compañía (el 100 % es el
  `facturado` de la base), con cobrado, esperando, a reclamar y no se sabe; lo anulado queda como el
  fondo. Al lado, el porcentaje cobrado, que es una lectura de dos magnitudes de la base (principio III).
  Primero las que menos cobraron; se ven 8 y el resto con "Ver las N".
- **Cada barra es un botón** (RF-509): al tocarla se abren las facturas de esa compañía y la pantalla
  baja hasta ella. Al pasar el mouse o el dedo, una línea debajo del gráfico dice los montos exactos.
  La lista de compañías tiene los mismos montos, para quien no usa el gráfico.
- **Colores:** verde, azul y rojo, en ese orden, pasaron el validador de daltonismo de la skill dataviz
  (separación ΔE ≥ 29). El gris de "no se sabe" es de contexto y siempre va con su nombre en la leyenda.
- **Lo que quiere decir cada estado** pasó a un "¿Qué quiere decir cada estado?" plegado al final.

**Hoy:** arriba, cuatro números que llevan a su acción: lo que hay para hacer hoy, los autos en el taller,
los turnos de la semana (bajan hasta su sección) y lo que hay para reclamar a las compañías (lleva a
Cobrar). Hoy como lista única de tareas (paso 2 completo) queda para el próximo paso.

La lógica está en `src/dominio/graficos.ts`, con sus tests. Como todo `dominio/`, no importa nada del
proyecto: declara la forma mínima de una fila de `vw_cobranzas` que necesita, y un test verifica que
conoce todos los estados que define `cobranzas.ts`.

---

## Anexo — Crítica de diseño (skill design-critique, 2026-12-22)

Sobre las capturas de las 9 pantallas, en celular (390 px) y en compu (1280 px), contra una base
simulada. Lo medible se midió: contraste con la fórmula de WCAG, el tamaño de los botones en el
navegador, y la hoja de estilos.

### Primera impresión
Se ve como un **documento con links**, no como una app. En la compu es una columna angosta de 736 px
en el medio de una pantalla de 1280, con un menú de links subrayados arriba. Lo que más llama la
atención en el celular es el menú de 8 links; en Hoy, el cuadro rojo de órdenes. Lo segundo está
bien; lo primero no.

### Usabilidad
| Hallazgo | Gravedad | Qué hacer |
|---|---|---|
| El menú tiene 8 links de texto en tres renglones y cambia de orden en cada pantalla (desaparece el de la pantalla actual) | 🔴 | Barra fija abajo con 4 pantallas en el celu; barra lateral en la compu; la actual, marcada |
| El inicio es el Tablero (cerrado). Lo que hay que hacer está en Hoy | 🔴 | Hoy como inicio |
| **Todos los botones y links miden menos de 44 px de alto** (el mínimo para el pulgar). Los del menú y los de texto, 22 px | 🔴 | Botones de 44 px mínimo; las acciones de texto ("La anularon", "¿Fue otro día?") pasan a botones secundarios o a un menú "Más" |
| Cada tarjeta tiene 3 a 5 acciones del mismo peso | 🟡 | Una acción principal (botón lleno), el resto en un menú "⋯" |
| Las acciones de texto son links subrayados, igual que la navegación: no se distingue "ir a otra pantalla" de "hacer algo" | 🟡 | Links sólo para navegar; para hacer algo, siempre un botón |
| Un dato con forma inesperada deja toda la app en blanco | 🔴 | Error boundary con un mensaje en palabras del taller |

### Jerarquía visual
- **Lo primero que se ve:** el menú, en el celular. Debería ser el título de la pantalla y su número
  principal (por ejemplo, en Cobrar, "Te deben $…").
- **El orden de lectura** se corta: cada pantalla es una pila de secciones del mismo peso
  (h3 de 1rem en negrita), sin un encabezado que diga dónde estás ni qué es lo más importante.
- **Lo destacado:** las patentes en grande están muy bien, porque es como el taller identifica un auto.
  Los montos, en cambio, van del mismo tamaño que el texto: en Cobranzas no se distingue a primera
  vista el número que importa.
- **Espacio:** en la compu sobra (la columna ocupa el 57 % del ancho). En el celular falta: las
  tarjetas van pegadas a explicaciones largas.

### Consistencia
| Elemento | Problema | Qué hacer |
|---|---|---|
| Tamaños de letra | **7 tamaños distintos** (0.85, 0.9, 0.95, 1, 1.1, 1.25 y 1.35 rem), elegidos pantalla por pantalla | Una escala de 5: 12, 14, 16, 20, 28 px |
| Colores | 19 colores escritos a mano en el CSS, y sólo 6 como variables. Rojo, naranja y amarillo en 3 o 4 tonos cada uno | Tokens: neutros, acento, y los 4 del semáforo (rojo, ámbar, verde, gris), cada uno con fondo, borde y texto |
| Botones | El mismo botón está escrito **5 veces** con selectores distintos (`.opciones button`, `.nota > button`, `.orden .acciones button`…) | Tres clases para toda la app: principal, secundario y peligro |
| Títulos | Cobranzas y Retenciones tienen h2; Hoy usa un h2 más chico; Órdenes deja un espacio grande antes del texto | Un componente de encabezado de pantalla igual en todas |
| Bordes de color | Rojo, naranja y azul a la izquierda de la tarjeta, pero el azul a veces es "para hacer" y a veces "en plazo" | Un significado por color, el mismo en toda la app |

### Accesibilidad
- **Contraste:** el texto gris (`#71717a`) da 4,6:1 sobre el fondo y **4,4:1 sobre las tarjetas
  rosadas**: por debajo del 4,5:1 que pide WCAG AA para texto chico. El azul del acento (6,4:1) y el
  verde del botón de WhatsApp (5,0:1) pasan.
- **Tamaño de toque:** ninguna acción llega a 44 px (ver arriba). Es el problema de accesibilidad más
  grande, y en un taller (manos sucias, guantes, una mano ocupada) pesa más que en una oficina.
- **Lectura:** la letra base de 16 px con interlineado 1,5 está bien. El problema son los textos de
  0,85 rem (13,6 px) en gris, que son justamente las explicaciones.
- La página declara el idioma (`lang="es-AR"`), bien.

### Lo que funciona
- **Las patentes grandes y en negrita:** el dato que el taller busca, al frente.
- **El borde de color por urgencia:** se lee antes que el texto.
- **El mensaje de WhatsApp y el reclamo armados:** un toque que ahorra escribir.
- **La base neutra** (tipografía del sistema, grises de la familia zinc, tarjetas blancas con borde
  suave): es justamente la base de los SaaS de hoy. No hay que tirar nada: hay que ordenarlo.

### Prioridades para que se vea como un SaaS profesional
1. **El marco de la app.** Barra lateral en la compu (logo, las 4 pantallas, el usuario abajo) y
   barra de pestañas abajo en el celular. Cada pantalla con su encabezado: título, el número que
   importa y una sola acción principal. Esto solo cambia la sensación de "documento" a "app".
2. **Un sistema de diseño chico, en CSS plano.** Tokens de color, espacio (de 4 en 4 px) y letra; tres
   botones; tarjeta, insignia de estado ("A reclamar", "En plazo") y tarjeta de número (KPI). Con eso
   se reescriben las pantallas sin inventar estilos en cada una.
3. **En la compu, tablas en vez de tarjetas** para las listas largas (facturas, órdenes, retenciones):
   se comparan filas de un vistazo. En el celular siguen siendo tarjetas.
4. **Acciones de 44 px** y una sola acción principal por tarjeta.
5. **Menos texto a la vista:** las explicaciones detrás de un "¿Qué quiere decir?".

Todo esto se puede hacer sin agregar dependencias: no hace falta Tailwind ni una librería de
componentes.
