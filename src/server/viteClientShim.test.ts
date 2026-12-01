import test from 'node:test'
import assert from 'node:assert/strict'
import { NO_HMR_VITE_CLIENT_SCRIPT } from './viteClientShim'

test('no-HMR Vite client shim exports all required Vite module symbols without WebSocket', async () => {
  assert.equal(NO_HMR_VITE_CLIENT_SCRIPT.includes('WebSocket'), false)
  assert.equal(NO_HMR_VITE_CLIENT_SCRIPT.includes('24678'), false)

  const moduleUrl = `data:text/javascript;base64,${Buffer.from(NO_HMR_VITE_CLIENT_SCRIPT).toString('base64')}`
  const mod = await import(moduleUrl)

  assert.equal(typeof mod.updateStyle, 'function')
  assert.equal(typeof mod.removeStyle, 'function')
  assert.equal(typeof mod.createHotContext, 'function')
  assert.equal(typeof mod.injectQuery, 'function')
  assert.equal(typeof mod.ErrorOverlay, 'function')

  const hot = mod.createHotContext('/src/styles.css')
  assert.doesNotThrow(() => {
    hot.accept()
    hot.prune(() => {})
    hot.dispose(() => {})
  })

  assert.equal(
    mod.injectQuery('/src/App.tsx?foo=1#hash', 't=123'),
    '/src/App.tsx?t=123&foo=1#hash',
  )
  assert.equal(mod.injectQuery('https://example.com/a.js', 't=123'), 'https://example.com/a.js')
})
