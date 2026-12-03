import { initializeApp, getApps } from 'firebase-admin/app'
import { getAuth, type Auth } from 'firebase-admin/auth'

let adminAuth: Auth | null = null

let configProjectId: string | undefined
if (!process.env.FIREBASE_PROJECT_ID) {
  try {
    const configSpecifier = '../../firebase-applet-config.json'
    const mod = (await import(configSpecifier, {
      with: { type: 'json' },
    })) as { default?: { projectId?: string } }
    configProjectId = mod.default?.projectId
  } catch {
    // Optional Firebase config absent (e.g. pre-warming or anonymous-only mode)
  }
}

const projectId = process.env.FIREBASE_PROJECT_ID || configProjectId
if (projectId && projectId !== 'remixed-project-id') {
  if (!getApps().length) {
    initializeApp({ projectId })
  }
  adminAuth = getAuth()
}

export { adminAuth }
