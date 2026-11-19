export const FIREBASE_PASSWORD_SPECIAL_CHARACTERS = Object.freeze([
  '^', '$', '*', '.', '[', ']', '{', '}', '(', ')', '?', '-', '"', '!', '@', '#',
  '%', '&', '/', '\\', ',', '>', '<', "'", ':', ';', '|', '_', '~'
])

const SPECIAL_CHARACTER_SET = new Set(FIREBASE_PASSWORD_SPECIAL_CHARACTERS)

export const getPasswordRequirementState = password => {
  const value = String(password || '')
  const characters = Array.from(value)

  return Object.freeze({
    minimumLength: characters.length >= 8,
    lowercase: /\p{Ll}/u.test(value),
    uppercase: /\p{Lu}/u.test(value),
    number: /[0-9]/u.test(value),
    specialCharacter: characters.some(character => (
      SPECIAL_CHARACTER_SET.has(character)
    ))
  })
}

export const passwordMeetsRequirements = password => (
  Object.values(getPasswordRequirementState(password)).every(Boolean)
)

export const PASSWORD_REQUIREMENTS_ERROR =
  'Hasło musi mieć co najmniej 8 znaków oraz zawierać małą literę, wielką literę, cyfrę i znak specjalny.'
