import { fileURLToPath } from 'url'
import { dirname, resolve } from 'path'
import { exec } from './src/exec.js'

const run = async () => {
  // Install dependencies from the committed lockfile. `npm ci` fails when package.json and the
  // lockfile disagree, and --ignore-scripts matters because this step runs with the token in env.
  {
    const __dirname = dirname(fileURLToPath(import.meta.url))
    const { stdout, stderr } = await exec('npm ci --omit=dev --ignore-scripts --no-audit --no-fund', {
      cwd: resolve(__dirname),
    })
    console.log(stdout)
    if (stderr) console.log(stderr)
  }

  const { default: releaseActionMain } = await import('./src/index.js')
  await releaseActionMain()
}

run().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
