// Hook PostToolUse: si se editó una fuente del robot (robot/**/*.js), vuelve a armar robot/robot.gs.
// robot.gs se commitea junto con sus fuentes y lectores.test.ts falla si quedó viejo.
import { execFileSync } from 'node:child_process'
import { relative } from 'node:path'

let entrada = ''
for await (const trozo of process.stdin) entrada += trozo

const archivo = JSON.parse(entrada).tool_input?.file_path ?? ''
const raiz = process.env.CLAUDE_PROJECT_DIR ?? process.cwd()
const ruta = relative(raiz, archivo).replaceAll('\\', '/')

if (ruta.startsWith('robot/') && ruta.endsWith('.js')) {
  execFileSync(process.execPath, ['robot/armar.mjs'], { cwd: raiz, stdio: ['ignore', 'ignore', 'inherit'] })
}
