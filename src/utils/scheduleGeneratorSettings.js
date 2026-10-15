export const GENERATOR_RULE_MODES = Object.freeze([
  'hard',
  'suggestion',
  'off'
])

export const DEFAULT_GENERATOR_SETTINGS = Object.freeze({
  useEmploymentProfiles: true,
  profileRules: {
    targetHours: { mode: 'suggestion' },
    maximumDailyHours: { mode: 'hard' },
    maximumWeeklyHours: { mode: 'hard' },
    minimumRest: { mode: 'hard' },
    minimumWeeklyRest: { mode: 'suggestion' },
    maximumConsecutiveDays: { mode: 'suggestion' },
    weekendRotation: { mode: 'suggestion' },
    breaks: { mode: 'off' }
  },
  competenceStars: {
    enabled: true,
    minimumAutomaticStars: 2
  }
})

const normalizeMode = (mode, fallback = 'suggestion') => (
  GENERATOR_RULE_MODES.includes(mode) ? mode : fallback
)

const normalizeInteger = (value, fallback, minimum, maximum) => {
  const normalizedValue = Math.trunc(Number(value))
  if (!Number.isFinite(normalizedValue)) return fallback
  return Math.min(maximum, Math.max(minimum, normalizedValue))
}

const getLegacyMode = (source, key, fallback) => {
  if (source.profileRules?.[key]?.mode) {
    return source.profileRules[key].mode
  }
  if (source[key]?.mode) return source[key].mode
  return fallback
}

export const normalizeGeneratorSettings = settings => {
  const source = settings || {}
  const defaults = DEFAULT_GENERATOR_SETTINGS.profileRules

  return {
    useEmploymentProfiles:
      typeof source.useEmploymentProfiles === 'boolean'
        ? source.useEmploymentProfiles
        : true,
    profileRules: Object.fromEntries(
      Object.keys(defaults).map(key => [key, {
        mode: normalizeMode(
          getLegacyMode(source, key, defaults[key].mode),
          defaults[key].mode
        )
      }])
    ),
    competenceStars: {
      enabled:
        typeof source.competenceStars?.enabled === 'boolean'
          ? source.competenceStars.enabled
          : true,
      minimumAutomaticStars: normalizeInteger(
        source.competenceStars?.minimumAutomaticStars,
        DEFAULT_GENERATOR_SETTINGS.competenceStars
          .minimumAutomaticStars,
        1,
        5
      )
    }
  }
}

export const buildGeneratorSettingsDocument = (
  settings,
  { updatedAt = null, updatedBy = null } = {}
) => ({
  ...normalizeGeneratorSettings(settings),
  settingsVersion: 3,
  updatedAt,
  updatedBy
})
