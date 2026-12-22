const recoveryCodePattern = /^[A-F0-9]{32}$/
const formattedRecoveryCodePattern = /^[A-F0-9]{4}(?:-[A-F0-9]{4}){7}$/

export function normalizeRecoveryCode(value: string): string {
  return value.replace(/[\s-]/g, '').toUpperCase()
}

export function isRecoveryCode(value: string): boolean {
  return recoveryCodePattern.test(normalizeRecoveryCode(value))
}

export function isFormattedRecoveryCode(value: string): boolean {
  return formattedRecoveryCodePattern.test(value)
}

export function formatRecoveryCode(value: string): string {
  const normalized = normalizeRecoveryCode(value)
  if (!isRecoveryCode(normalized)) return value
  return normalized.match(/.{4}/g)?.join('-') ?? value
}

export function passwordsMatch(password: string, confirmation: string): boolean {
  return password === confirmation
}

export function matchesAccountDeletionUsername(username: string, confirmation: string): boolean {
  return username === confirmation
}

export function canConfirmAccountDeletion(
  username: string,
  confirmation: string,
  secondConfirmation: boolean,
): boolean {
  return matchesAccountDeletionUsername(username, confirmation) && secondConfirmation
}
