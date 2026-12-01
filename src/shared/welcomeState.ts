export const WELCOME_DISMISSED_STORAGE_KEY = 'ad-tempus-welcome-dismissed'

export function shouldShowWelcome(
  search: string,
  getStoredValue: (key: string) => string | null,
): boolean {
  try {
    const params = new URLSearchParams(search)
    if (params.get('autostart') === '1') {
      return false
    }
  } catch {
    // Ignore malformed query strings
  }

  try {
    return getStoredValue(WELCOME_DISMISSED_STORAGE_KEY) !== '1'
  } catch {
    return true
  }
}

export function persistWelcomeDismissed(setStoredValue: (key: string, value: string) => void): void {
  try {
    setStoredValue(WELCOME_DISMISSED_STORAGE_KEY, '1')
  } catch {
    // Ignore storage errors in restricted environments
  }
}
