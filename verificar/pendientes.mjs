// La spec 018 de semaforo-base en el navegador, contra una base simulada: el botón «Bajar los pendientes en
// Excel» de Hoy, con y sin el permiso de ver la plata, y antes de que exista la vista de presupuestos sin
// respuesta. Guarda los archivos que baja, para abrirlos. Datos inventados.
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { readFileSync, existsSync } from 'node:fs'
import { join, extname } from 'node:path'
const require = createRequire(import.meta.url)
let chromium
try { ({ chromium } = require('playwright')) } catch { ({ chromium } = createRequire('/opt/node-tools/node_modules/')('playwright')) }
const DIST = process.argv[2], SALIDA = process.argv[3]
const tipos = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' }
const server = createServer((req, res) => {
  let p = req.url.split('?')[0].replace('/taller-el-semaforo-app', ''); if (p === '/' || p === '') p = '/index.html'
  const f = join(DIST, p); if (!existsSync(f)) { res.writeHead(404); return res.end() }
  res.writeHead(200, { 'content-type': tipos[extname(f)] ?? 'application/octet-stream' }); res.end(readFileSync(f))
}).listen(4175)
const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date())
const mas = (d) => { const [a, m, dd] = hoy.split('-').map(Number); return new Date(Date.UTC(a, m - 1, dd + d)).toISOString().slice(0, 10) }

const facturas = [
  { compania: 'Seguros Inventados', id_comprobante: 1, punto_venta: 2, numero: 3285, fecha_emision: mas(-170), total: '150000.50', cobrado: '0.00', anulado: '0.00',
    saldo: '150000.50', estado: 'a_reclamar', dias: 170, tramo: 'de_4_a_12_meses', envio_visto: true, mail_envio: 'm1', vence: mas(-138), dias_vencida: 138,
    fecha_prometida: null, ultimo_pago: null, siniestros: 'ZZ-900' },
  { compania: 'Otra Compañía', id_comprobante: 2, punto_venta: 2, numero: 3401, fecha_emision: mas(-20), total: '98000.00', cobrado: '0.00', anulado: '0.00',
    saldo: '98000.00', estado: 'en_curso', dias: 20, tramo: 'hasta_60', envio_visto: true, mail_envio: 'm2', vence: mas(12), dias_vencida: null,
    fecha_prometida: null, ultimo_pago: null, siniestros: null },
]
const deudas = [
  { id_deuda: 1, deudor: 'Cliente Inventado', telefono: '2255000001', detalle: 'Paragolpe', numero_presupuesto: 16010, patente: 'AA111AA', vehiculo: 'Gol',
    monto: '80000.00', pagado: '10000.00', saldo: '70000.00', fecha: mas(-45), dias: 45, pagos: 1, ultimo_pago: mas(-40), se_puede_deshacer: false, moneda: 'ARS', codigo_planilla: null },
  { id_deuda: 2, deudor: 'Otro Cliente', telefono: null, detalle: 'Pintura', numero_presupuesto: null, patente: 'AB222BB', vehiculo: null,
    monto: '500.00', pagado: '0.00', saldo: '500.00', fecha: mas(-60), dias: 60, pagos: 0, ultimo_pago: null, se_puede_deshacer: false, moneda: 'USD', codigo_planilla: 'D-3' },
]
const orden = { id_orden: 1, compania: 'Seguros Inventados', siniestro: 'ZZ-1', patente: 'AC333CC', fecha_emision: mas(-300), vence: mas(65), dias_para_vencer: 65,
  monto_autorizado: '420000.00', perito: null, vehiculo: 'RENAULT SANDERO', observaciones: null, anulada: false, anulada_por_mail: false, facturas: null,
  facturada: false, por_mail: false, a_confirmar: false, descartada: false, cerrada: false, cerrada_motivo: null, por_evidencia: null, pago_facturas_sin_aviso: 0,
  pago_falta: null, pago_sin_importe: false, pago_ultimo: null, pago_por_siniestro: false, pago_acuse: null, pago_fecha_prometida: null, gmail_message_id: null }
const presupuestos = [
  { id_trabajo: 7, numero_presupuesto: 16021, fecha_presupuesto: mas(-9), dias: 9, cliente: 'Clienta Inventada', telefono: '2255000002', patente: 'AD444DD',
    vehiculo: 'Fiat Cronos', origen: 'particular', monto_total: '310000.00' },
]

async function probar(nombre, { vePlata, conVista }) {
  const sesion = JSON.stringify({ access_token: 'falso', refresh_token: 'falso', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: { id: '00000000-0000-0000-0000-000000000001', email: 'taller@ejemplo.com', app_metadata: { rol: 'persona', ve_plata: vePlata }, aud: 'authenticated' } })
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, acceptDownloads: true })
  const page = await ctx.newPage()
  await page.addInitScript((s) => localStorage.setItem('sb-mock-auth-token', s), sesion)
  await page.route('http://mock.local/**', async (route) => {
    const url = new URL(route.request().url()); const t = url.pathname.replace('/rest/v1/', '')
    if (url.pathname.startsWith('/auth/v1/')) return route.fulfill({ json: {} })
    const primera = !url.searchParams.get('offset') || url.searchParams.get('offset') === '0'
    if (t === 'vw_cobranza_factura') return route.fulfill({ json: facturas })
    if (t === 'vw_deudas_particulares') return route.fulfill({ json: vePlata ? deudas : [] })
    if (t === 'vw_ordenes_trabajo') return route.fulfill({ json: primera ? [orden] : [] })
    if (t === 'vw_presupuestos_sin_respuesta') return conVista ? route.fulfill({ json: presupuestos })
      : route.fulfill({ status: 404, json: { code: 'PGRST205', message: "Could not find the table 'public.vw_presupuestos_sin_respuesta'" } })
    return route.fulfill({ json: [] })
  })
  page.on('pageerror', (e) => console.log('ERROR EN LA PÁGINA:', e.message))
  await page.goto('http://localhost:4175/taller-el-semaforo-app/#/hoy')
  await page.waitForSelector('.bajar-pendientes button')
  await page.locator('.bajar-pendientes').scrollIntoViewIfNeeded()
  const [descarga] = await Promise.all([page.waitForEvent('download'), page.locator('.bajar-pendientes button').click()])
  const archivo = `${SALIDA}/${nombre}-${descarga.suggestedFilename()}`
  await descarga.saveAs(archivo)
  await page.waitForSelector('.bajar-pendientes :text("Listo")')
  console.log(`${nombre}: bajó ${descarga.suggestedFilename()} → ${archivo}`)
  console.log(`${nombre}: dice "${(await page.locator('.bajar-pendientes').innerText()).replace(/\n+/g, ' | ')}"`)
  await page.locator('.bajar-pendientes').screenshot({ path: `${SALIDA}/${nombre}.png` })
  await ctx.close()
}

const browser = await chromium.launch()
await probar('con-plata', { vePlata: true, conVista: true })
await probar('sin-plata-sin-vista', { vePlata: false, conVista: false })
await browser.close(); server.close()
