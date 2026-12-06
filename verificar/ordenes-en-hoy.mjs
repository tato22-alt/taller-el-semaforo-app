// RF-1015 de la spec 010 en el navegador, contra una base simulada: el cuadro de órdenes que faltan facturar
// arriba de Hoy, y los colores en Órdenes. Datos inventados.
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
}).listen(4174)
const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date())
const mas = (d) => { const [a, m, dd] = hoy.split('-').map(Number); return new Date(Date.UTC(a, m - 1, dd + d)).toISOString().slice(0, 10) }
let n = 0
const orden = (dias, o) => ({ id_orden: ++n, compania: 'Seguros Inventados', siniestro: `ZZ-${n}`, patente: null, fecha_emision: mas(dias - 365), vence: mas(dias),
  dias_para_vencer: dias, monto_autorizado: null, perito: null, vehiculo: null, observaciones: null, anulada: false, anulada_por_mail: false, facturas: null,
  facturada: false, por_mail: false, a_confirmar: false, descartada: false, cerrada: false, cerrada_motivo: null, por_evidencia: null, pago_facturas_sin_aviso: 0,
  pago_falta: null, pago_sin_importe: false, pago_ultimo: null, pago_por_siniestro: false, pago_acuse: null, pago_fecha_prometida: null, gmail_message_id: null, ...o })
const ordenes = [
  orden(1, { compania: 'Compañía Uno', a_confirmar: true }),
  orden(6, { compania: 'Compañía Dos', patente: 'AA111AA', vehiculo: 'VOLKSWAGEN SURAN' }),
  orden(7, { compania: 'Compañía Tres', patente: 'AB222BB', vehiculo: 'FORD RANGER' }),
  orden(19, { compania: 'Compañía Cuatro', patente: 'AC333CC', vehiculo: 'RENAULT SANDERO' }),
  orden(42, { compania: 'Compañía Dos', patente: 'AD444DD', vehiculo: 'SUBARU FORESTER' }),
  orden(57, { compania: 'Compañía Cinco', patente: 'AE555EE', vehiculo: 'TOYOTA ETIOS' }),
  orden(120, { compania: 'Compañía Seis' }),
  orden(-20, { compania: 'Compañía Siete' }), orden(-300, {}),
  orden(10, { facturada: true, facturas: '2-3601 del 2026-11-20' }),
]
const sesion = JSON.stringify({ access_token: 'falso', refresh_token: 'falso', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600,
  user: { id: '00000000-0000-0000-0000-000000000001', email: 'taller@ejemplo.com', app_metadata: { rol: 'persona' }, aud: 'authenticated' } })
const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })
const page = await ctx.newPage()
await page.addInitScript((s) => localStorage.setItem('sb-mock-auth-token', s), sesion)
await page.route('http://mock.local/**', async (route) => {
  const url = new URL(route.request().url()); const t = url.pathname.replace('/rest/v1/', '')
  if (url.pathname.startsWith('/auth/v1/')) return route.fulfill({ json: {} })
  if (t === 'vw_ordenes_trabajo') return route.fulfill({ json: url.searchParams.get('offset') && url.searchParams.get('offset') !== '0' ? [] : ordenes })
  return route.fulfill({ json: [] })
})
page.on('pageerror', (e) => console.log('ERROR EN LA PÁGINA:', e.message))
await page.goto('http://localhost:4174/taller-el-semaforo-app/#/hoy')
await page.waitForSelector('.ordenes-en-hoy')
console.log('CUADRO:', (await page.locator('.ordenes-en-hoy').innerText()).replace(/\n+/g, ' | '))
await page.screenshot({ path: `${SALIDA}/hoy-ordenes.png` })
await page.locator('.orden-que-falta').first().click(); await page.waitForSelector('.ordenes h2')
console.log('LLEVA A:', page.url().split('#')[1])
await page.screenshot({ path: `${SALIDA}/ordenes-colores.png` })
console.log('CLASES:', (await page.locator('.ordenes .tarjeta.orden').evaluateAll((e) => e.map((x) => x.className.replace('tarjeta orden ', '')))).join(' | '))
await browser.close(); server.close()
