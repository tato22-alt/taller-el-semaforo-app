# Estado del proyecto — dónde está todo

> **Al 2026-11-17.** Lo de abajo de esta nota quedó del 2026-10-07 y sirve como historia: lo que vale
> es esta nota. Lo que falta hacer, en orden, está en `PENDIENTES.md` de `semaforo-base` (privado,
> porque lleva números del negocio).
>
> - **Publicado** (https://tato22-alt.github.io/taller-el-semaforo-app/): login, tablero, Importar,
>   Revisar (notas de crédito y, cuando se aplique la M7, los avisos de pago), Órdenes (spec 010, con la
>   factura de cada orden y su pago), Hoy (spec 011), Cobranzas (fase 3 de la spec 005), Retenciones
>   (spec 014, paso 1) y Mandar la factura (spec 016).
> - **Al 2026-12-04, enmienda 2027 de la spec 013 (aplicada en la base real):** deudas en pesos o en
>   dólares (nunca sumados), los dos CUIT del taller (la SRL y Adrián, desde enero) con el mes de cada uno
>   en La plata, el aviso de ARCA atrasado en Hoy, Importar que pregunta de qué CUIT son las compras, y las
>   pestañas Deudas y Pagos de la planilla del robot, que suben solas (`robot/README.md`).
> - **Al 2026-12-18, spec 018 de `semaforo-base` (los pendientes en Excel):** en Hoy, «Bajar los pendientes en
>   Excel» baja un `.xlsx` con cuatro hojas (compañías y particulares que deben, órdenes sin factura y
>   presupuestos sin respuesta), armado en `src/dominio/excel.ts` sin librería. Las dos migraciones de
>   `semaforo-base` (aplicadas y verificadas el mismo día) suman la vista de presupuestos sin respuesta (la
>   orden de la compañía cuenta como respuesta) y dos fechas al calendario del robot: reclamar los lunes y
>   llamar por deudas viejas. Por presupuestos no avisa: no hay señal de respuesta (enmienda de la 018).
> - **La plata del taller** (spec 013, hecha el 2026-11-17, sin publicar): el archivo de Recibidos de ARCA
>   en Importar; en Hoy, la plata de cada auto que salió y quién debe; y la pantalla La plata del taller,
>   con el mes, el IVA estimado y las compras por rubro. La migración de `semaforo-base`
>   (`20261109120000_la_plata_del_taller.sql`) está sin aplicar: hasta entonces Hoy sigue igual y la
>   pantalla nueva dice que se activa con la próxima actualización de la base.
> - La app escribe trece tablas, todas en `src/arquitectura.test.ts`: `importacion`, `comprobante`,
>   `comprobante_vinculo`, `orden_trabajo`, `orden_factura`, `hito_trabajo`, `imputacion` (desde la M7,
>   sin aplicar), `factura_para_mandar`, `archivo_para_mandar`, y `proveedor`, `compra`,
>   `deuda_particular` y `cobro_particular` (spec 013). Y sube archivos a un solo espacio.
> - `src/datos/tipos-base.ts` es el generado por el conector de Supabase (2026-11-03). Lo de la M7 y lo de
>   la spec 013 está sumado a mano hasta que se apliquen; después se regenera entero.
> - **El robot** (`robot/README.md`) sube a la base las órdenes, los envíos de factura y los avisos de
>   pago, llena el Google Calendar del taller y arma los borradores de las facturas. El lector de Triunfo
>   es del 2026-11-05.
> - **Las pruebas** corren en cada Pull Request (`.github/workflows/pruebas.yml`) y antes de publicar.
>   `verificar/` tiene los scripts que abren una pantalla en un navegador contra una base simulada.
> - Lo próximo: aplicar la spec 013, la M7 (cuando ande el respaldo), el control contra ARCA de la 014
>   (con el archivo de Mis Retenciones), y que el robot reconozca los mails que no son pagos.
> - 475 tests en verde.

Punto de entrada cuando volvés. Si esto y el código se contradicen, gana el código.

**Fecha:** 2026-10-07 · **Rama de trabajo:** `claude/zen-hawking-3cmq54` · **`main`:** `b7bf211`

---

## Las piezas

El 2026-10-07 la base se mudó a este repo, bajo `base/`, conservando sus 52 commits. **El
2026-10-17 se separó otra vez, a un repo privado, `semaforo-base`**, con toda su historia y con la
spec y los planes de cobranzas: este repo es público y no tiene por qué mostrar el esquema completo
ni cómo se cobra. Esto es lo que hay en cada pieza, medido, no supuesto.

| Pieza | Qué es | Estado real |
|---|---|---|
| **`semaforo-base`** (privado) | La base de datos. **Es también la API**, vía PostgREST. **Desde el 2026-10-17 el esquema se escribe ahí**, y la spec y los planes de cobranzas también. `semaforo-modelo-datos` sigue como histórico | ✅ **Funcionando y verificada.** 4 tablas, 2 vistas, 0 triggers, **23 migraciones** (la 20 es M1, roles; la 21 es M2, fichas de compañía y tipos de comprobante; la 22 es M3, el libro de ARCA; la 23 es M4, las vistas del arqueo y de las notas de crédito). RLS activa y forzada, `anon` revocado. **Ya tiene presupuestos reales**, emitidos desde la herramienta (visto el 2026-10-08 en el sitio publicado). El talonario de papel terminó en el 15999; la numeración digital arranca en el 16000 |
| **`semaforo-presupuesto`** | La herramienta de presupuestos, **en producción**. Se queda en su repo | ✅ **Conectada y en uso.** Emite, numera con `fn_proximo_numero_presupuesto()`, tiene historial con buscador, y su ficha interna escribe `no_concretado` y `origen` |
| **La app** (la raíz de este repo) | Login y tablero | 🟡 **Lee la base de punta a punta.** Login contra Supabase Auth y tablero leyendo `vw_presupuestos`, **probado el 2026-10-07**. **Escribe sólo `importacion` y `comprobante`** (la pantalla Importar), y un test lo verifica. 81 tests en verde. **Publicada en https://tato22-alt.github.io/taller-el-semaforo-app/** desde el 2026-10-08: Luciano entró desde el sitio y vio los presupuestos reales |

---

## Lo que la app hace hoy, y dónde se aparta de su spec

El tablero (spec 003) **se cerró como prueba del stack y no se amplía** (decisión del
2026-10-07): ya probó auth, RLS, PostgREST y el build, y agrandarlo duplicaría el historial de la
herramienta (spec 004 §3).

Tres cosas del código no coinciden con la spec 003. Quedan escritas para que no se lean como
decisiones:

| Qué dice la spec | Qué hace el código | Qué hacer |
|---|---|---|
| Mostrar la **fecha**, no los días, hasta que la base derive los días (principio III) | Calcula los días en el navegador (`diasDesde` en `dominio/fechas.ts`) | O vuelve a mostrar la fecha, o se especifica `dias_desde_presupuesto` en una vista de `base/`. **Pendiente de decisión** |
| RF-309: no mostrar los no concretados | No los filtra | **Ahora que hay datos, se nota:** los que la herramienta marcó como no concretados aparecen igual. Pendiente de decisión, junto con los días |
| Criterio 8: el sitio publicado carga | ✅ Cumplido el 2026-10-08 | |

Además: `src/datos/tipos-base.ts` está **escrito a mano a partir de las migraciones**, marcado
PROVISORIO, porque `supabase gen types` no corre en la máquina de Luciano. Cuando corra, gana el
generado.

---

## Seguridad — qué está resuelto y qué no

**✅ Resuelto, y verificado en el código de las migraciones:**

- RLS **activada y forzada** en `clientes`, `vehiculos`, `trabajos` y `trabajo_items`.
- Políticas **sólo para `authenticated`**; `anon` no tiene ninguna y tiene `revoke all`,
  incluidas las secuencias.
- Vistas con `security_invoker = true`.
- La `anon key` es pública por diseño y **no es un agujero**: lo que protege es la RLS.

**✅ Cerrado el 2026-10-08:**

1. **Los registros públicos de Supabase Auth, apagados.** Importaba porque las políticas son
   `to authenticated using (true)`: con el registro abierto, cualquiera podía crearse una cuenta
   y leer todo. Revisada la lista de usuarios: **son tres y son los del taller**, así que nadie
   entró por ahí. Las cuentas nuevas se crean a mano desde Authentication → Users.
2. **Insforge, sin proyecto.** Ninguna de las tres cuentas de Luciano tiene un proyecto, y la
   dirección del proyecto viejo no muestra nada. La clave que quedó en el historial
   (commit `6c5252b`) no abre nada. No se reescribe la historia.

**🟠 Pendiente, antes de que entre cobranzas** (detalle en la
auditoría del 2026-10-07, que está fuera del repo hasta contestar N3):

3. **H5 — un presupuesto numerado se puede borrar en dos pasos.** La política de borrado sólo
   deja borrar trabajos sin número, pero el `UPDATE` de `numero_presupuesto` a nulo está
   permitido; después, el `DELETE` también. El número queda libre y el presupuesto emitido
   desaparece. Se arregla con una regla de integridad (rechazar que un número ya puesto cambie),
   con su spec chica. *Leído en las migraciones, no probado contra la base.*
4. **H6 — el usuario robot heredaría acceso total.** Se resuelve con roles, en la primera
   migración de cobranzas (plan, D2). Hasta entonces, **no crear el usuario `robot@`**.

---

## El orden de trabajo

Uno por vez, y cada uno termina cuando **se vio funcionar**, no cuando está escrito.

| # | Qué | Quién | Por qué en este orden |
|---|---|---|---|
| 0 | ~~Apagar los registros públicos en Supabase Auth y borrar el proyecto Insforge~~ | ✅ **Hecho el 2026-10-08** | Eran los dos agujeros reales |
| 1 | ~~Ordenar este repo: Vite + React + las tres capas~~ | ✅ Hecho | |
| 1.5 | ~~Llevar todo a `main`~~ | ✅ Hecho el 2026-10-07 | |
| 1.6 | ~~Login + tablero leyendo `vw_presupuestos`~~ | ✅ **Hecho y probado el 2026-10-07** | El camino de datos más corto que prueba el stack entero |
| 1.7 | ~~Las cuatro preguntas que bloqueaban la spec 005 (P1 a P4)~~ | ✅ **Contestadas el 2026-10-07** | Ver la spec 005 §8 y §9 |
| 2 | ~~Prender Pages~~ | ✅ **Hecho y visto el 2026-10-08** | Source en *GitHub Actions*, las dos variables cargadas, corrida #5 en verde. Cada push a `main` publica solo, y sólo si pasan los tests |
| 3 | **Pasar la planilla de la conciliación manual** (P12) | Luciano | Es el juego de datos de prueba: sin ella, "llega a los totales de la conciliación al peso" no se puede verificar contra nada |
| 4 | **Fase 1 de cobranzas** — aprobada y aplicada el 2026-10-08 (M1 a M4, cada una verificada). La pantalla **Importar** está publicada y se usó con datos reales; **Revisar** está hecha y falta usarla con los datos reales. Las fichas de compañía se cargaron el 2026-10-15. El detalle, con los números, está en el `ESTADO.md` de `semaforo-base` | Luciano aplica, Claude construye | Da el total contra el que se mide todo lo demás |
| 5 | **Fase 0 — instalada el 2026-10-15.** `robot/`: un barrido de Gmail que guarda cada aviso de pago (con el texto de sus PDF) y cada factura enviada en una planilla de la cuenta del taller, y los lectores de nueve compañías. Probado con tests sobre mails inventados; falta que el barrido llegue a "Al día." Instalación paso a paso en `robot/README.md` | Luciano lo instala; Claude escribe los lectores que siguen | El código no lleva ningún dato real |
| 6 | **Fase 2:** parsers e imputaciones (A2, A3) + pantalla **Revisar** | Claude | El núcleo. Acá entra la plata |
| 7 | **Fase 3:** el semáforo y las tareas (A8, A7) | Claude | No estrena tablas: son vistas |
| 8 | **Fase 4:** antes de emitir (A4, A5, A6) | Claude | Previene; no recupera |
| 9 | **Fase 5:** banco y libro de retenciones (A9, A10) | **Enmienda del principio IX primero** | A9 es conciliación bancaria |

**Lo que queda en espera, y no se perdió:** el resumen del mes de la spec 004, y las vistas de
derivación de la spec 002 §3.2.

**Lo que NO se hace:** mudar la herramienta de presupuesto a este repo; ampliar el tablero
(buscador, ficha, botones de no concretado u origen: eso ya lo tiene la herramienta).

**Lo que NO se hace todavía:** gráficos, fotos, IA sobre los mails.

---

## Dónde está cada cosa en este repo

En el repo privado `semaforo-base` están el esquema (`supabase/migrations/`, 23 migraciones), la
constitución, las specs del modelo, y en `specs/005-cobranzas/` la spec de cobranzas (A1 a A10,
el modelo, las preguntas), sus planes, las automatizaciones evaluadas y una verificación
`qa-m*.sql` por migración. `node --test` ahí corre el chequeo de las migraciones nuevas.

```
CLAUDE.md                        Contexto y reglas de esta app. Se lee al inicio de cada sesión
ESTADO.md                        Este archivo
.specify/memory/constitution.md  Puntero a la constitución, que vive en semaforo-base
specs/README.md                  Cómo se trabaja con SDD y el estado de cada spec
specs/002-alcance/spec.md        Los límites del módulo de presupuestos y qué se puede derivar
specs/003-tablero/spec.md        El tablero. Cerrada como prueba del stack
specs/004-frontera/spec.md       La frontera entre la herramienta, la base y esta app
robot/                           El Apps Script de la fase 0: lectores de avisos (con tests) y el barrido de Gmail
.github/workflows/pages.yml      Build, tests y publicación. Si los tests fallan, no publica
src/
  dominio/                       Funciones puras: plata, fechas, patentes, rutas. Con tests
  datos/                         La única capa que conoce Supabase
  ui/                            Pantallas. No conocen Supabase
  arquitectura.test.ts           Verifica las capas y que la app no escriba
```

---

## Investigación del 2026-10-08

Qué conviene automatizar después del robot de pagos: `specs/005-cobranzas/automatizaciones-evaluadas.md`, en `semaforo-base`. La que más podría recuperar no estaba en la spec: **órdenes de trabajo sin factura visible**. Las órdenes vencen al año, y una orden sin factura no prueba un auto reparado: Luciano las revisa con su conciliación.

## Decisiones abiertas

| Qué | Recomendación |
|---|---|
| **Los días del tablero se calculan en el navegador** | Volver a mostrar la fecha: es un cambio de tres líneas y no pide migración. Los días entran cuando haya una vista que los derive |
| **N3 a N9 del plan completo** | **N3** (repo público y datos de terceros) antes de la fase 0; las demás, antes de la fase 2 o 3 |
| **P5 a P8 y P12 a P15 de la spec 005** | No bloquean la fase 1. P9, P10 y P11 se contestaron al aprobarla |
| **Los umbrales del semáforo** | Decisión de negocio, no técnica. Se necesita recién en la fase 3 |
| **La planilla de la conciliación manual** | Es el paso 3 de arriba |

## Decisiones cerradas el 2026-10-07

| Qué | Decisión |
|---|---|
| ¿Qué pasa con el tablero? | Queda como está, cerrado como prueba del stack. No se amplía |
| P1 — ¿el robot que escribe evidencia viola el principio VI? | No. Escrito como aclaración en la constitución, v3.0.1 |
| P2 — ¿se enmienda el principio IX para la conciliación bancaria? | Todavía no. Se decide al llegar a la fase 5 |
| P3 — ¿se abre el alcance de tres pantallas? | Sí, como **segundo módulo declarado**: Cobranzas, con su propia frontera. Escrito en el `CLAUDE.md` |
| ¿La app tiene un tope de módulos? *(2026-10-18)* | **No.** Crece por flujos de trabajo, cada uno con su spec. Siguen la regla madre y el principio IX. Escrito en el `CLAUDE.md` |
| P4 — RF-601 | Se reemplaza por "la app no escribe lo que es de la herramienta". El test sigue diciendo "no escribe nada" hasta el commit de la primera escritura de cobranzas |
| ¿Dónde vive el Apps Script? | En `robot/`, en este repo |
| ¿Fase 0 o fase 1 primero? | Fase 1 |
| P16 / N2 — ¿el robot escribe imputaciones? | No. Escribe `aviso_linea` y una vista hace el cruce exacto con el comprobante (plan, D4). Lo que decide una persona va en `imputacion` |
| ¿Dónde viven la spec y el plan de cobranzas? | En `specs/005-cobranzas/` del repo privado `semaforo-base`, una sola vez *(2026-10-17)* |
| ¿Dónde vive el esquema? *(2026-10-17)* | En el repo privado `semaforo-base`, con su historia. Este repo es público para que GitHub Pages lo publique gratis, y no lleva SQL del esquema, datos reales ni documentos del negocio |
| ¿Qué tablas no escribe esta app? | Las cuatro de la herramienta: `trabajos`, `trabajo_items`, `clientes` y `vehiculos` |
| N10 — ¿cómo se aplican las migraciones? *(2026-10-08)* | Se siguen pegando en el SQL Editor, una por vez, cada una con su verificación `qa-…sql` que devuelve una tabla de `ok`/`FALLA`. La CLI no corre en la máquina de Luciano |
| Fase 1 de cobranzas *(2026-10-08)* | **Aprobada**, con P9 (sólo NC de candidato único), P10 (se importan también las B) y P11 (desde ene-2025) |
| N1 — ¿quién emite las facturas? *(2026-10-08)* | **`cuit_emisor` entra en la clave del comprobante desde la primera migración** (spec 005 §4.2), porque el emisor puede cambiar |
| Los commits de `main` a nombre de Claude | Se quedan como están: reescribir `main` cuesta más de lo que arregla. De acá en adelante, a nombre de Luciano y sin firma |
