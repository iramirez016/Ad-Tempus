'use server'

import config from '@payload-config'
import { getPayload } from 'payload'
import { appAuth } from '@/lib/app-auth'

export type AuthResult = { ok: boolean; message: string; fieldErrors?: Record<string, string> }

const text = (value: FormDataEntryValue | null, max = 100) =>
  typeof value === 'string' ? value.trim().slice(0, max) : ''

export async function signUpAction(formData: FormData): Promise<AuthResult> {
  const email = text(formData.get('email'), 180).toLowerCase()
  const password = text(formData.get('password'), 128)
  const displayName = text(formData.get('displayName'), 80)
  if (!email.includes('@')) return { ok: false, message: 'Enter a valid email.', fieldErrors: { email: 'Invalid email' } }
  if (password.length < 8) return { ok: false, message: 'Password must be at least 8 characters.', fieldErrors: { password: 'Too short' } }
  try {
    const payload = await getPayload({ config })
    await payload.create({
      collection: 'users',
      overrideAccess: false,
      data: { email, password, displayName },
    })
    await appAuth.login(email, password)
    return { ok: true, message: 'Your Ad Tempus profile is ready.' }
  } catch {
    return { ok: false, message: 'An account with that email may already exist.' }
  }
}

export async function loginAction(formData: FormData): Promise<AuthResult> {
  const email = text(formData.get('email'), 180).toLowerCase()
  const password = text(formData.get('password'), 128)
  try {
    await appAuth.login(email, password)
    return { ok: true, message: 'Welcome back.' }
  } catch {
    return { ok: false, message: 'Email or password is incorrect.' }
  }
}

export async function logoutAction(): Promise<AuthResult> {
  await appAuth.logout()
  return { ok: true, message: 'Signed out.' }
}

export async function updateProfileAction(formData: FormData): Promise<AuthResult> {
  const user = await appAuth.currentUser()
  if (!user) return { ok: false, message: 'Sign in to update your profile.' }

  const city = text(formData.get('city'), 80)
  const region = text(formData.get('region'), 80)
  const postalCode = text(formData.get('postalCode'), 16)
  const radius = Number(text(formData.get('searchRadius'), 3))
  const seatPreference = text(formData.get('seatPreference'), 10)
  const themePreference = text(formData.get('themePreference'), 20)
  const allowedSeats = ['front', 'middle', 'back']
  const allowedThemes = ['automatic', 'titan', 'signal', 'afterglow', 'midnight']
  if (!city || !region) return { ok: false, message: 'City and region are required.' }
  if (!Number.isFinite(radius) || radius < 1 || radius > 100) return { ok: false, message: 'Search radius must be between 1 and 100 miles.' }
  if (!allowedSeats.includes(seatPreference) || !allowedThemes.includes(themePreference)) return { ok: false, message: 'One of the selected preferences is invalid.' }

  const payload = await getPayload({ config })
  await payload.update({
    collection: 'users',
    id: user.id,
    overrideAccess: false,
    user,
    data: {
      displayName: text(formData.get('displayName'), 80),
      location: { city, region, postalCode, searchRadius: radius },
      seatPreference: seatPreference as 'front' | 'middle' | 'back',
      themePreference: themePreference as 'automatic' | 'titan' | 'signal' | 'afterglow' | 'midnight',
    },
  })
  return { ok: true, message: 'Profile preferences saved.' }
}
