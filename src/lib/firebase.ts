import { initializeApp, type FirebaseOptions } from 'firebase/app'
import { getAuth, GoogleAuthProvider, type Auth } from 'firebase/auth'

const configModules = import.meta.glob<{ default?: FirebaseOptions }>(
  '../../firebase-applet-config.json',
  { eager: true },
)
const firebaseConfig = Object.values(configModules)[0]?.default

const hasValidConfig = Boolean(
  firebaseConfig?.apiKey &&
    firebaseConfig?.projectId &&
    firebaseConfig.projectId !== 'remixed-project-id',
)

const app = hasValidConfig && firebaseConfig ? initializeApp(firebaseConfig) : null
export const auth: Auth | null = app ? getAuth(app) : null
export const googleAuthProvider: GoogleAuthProvider | null = app ? new GoogleAuthProvider() : null
