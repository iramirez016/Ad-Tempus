import { initializeApp, getApps } from 'firebase-admin/app'
import { getAuth, type Auth } from 'firebase-admin/auth'

let adminAuth: Auth | null = null

try {
  const configSpecifier = '../../firebase-applet-config.json'
  const mod = (await import(configSpecifier, {
    with: { type: 'json' },
  })) as { default?: { projectId?: string } }
  const projectId = mod.default?.projectId
  if (projectId && projectId !== 'remixed-project-id') {
    if (!getApps().length) {
      initializeApp({ projectId })
    }
    adminAuth = getAuth()
  }
} catch {
  // Optional Firebase config absent (e.g. pre-warming or anonymous-only mode)
}

export { adminAuth }
