import { PERMISSION_KEYS } from '../config/permissions.js'

const KNOWN_PERMISSION_KEYS = new Set(PERMISSION_KEYS)

export const permissionMapIsWithinScope = (
  permissions,
  actorPermissions
) => {
  if (!permissions || typeof permissions !== 'object') return false
  if (!actorPermissions || typeof actorPermissions !== 'object') return false

  return Object.entries(permissions).every(([key, enabled]) => (
    KNOWN_PERMISSION_KEYS.has(key) &&
    (enabled !== true || actorPermissions[key] === true)
  ))
}

export const permissionProfileIsWithinScope = (
  profile,
  actorPermissions
) => Boolean(
  profile &&
  permissionMapIsWithinScope(profile.uprawnienia || {}, actorPermissions)
)

export const getPermissionProfileManagementRestriction = ({
  isOwner = false,
  actorProfileId = null,
  actorPermissions = {},
  profile = null
} = {}) => {
  if (isOwner) return ''
  if (profile?.id && profile.id === actorProfileId) {
    return 'Nie możesz edytować profilu, który jest Ci przypisany.'
  }
  if (!permissionProfileIsWithinScope(profile, actorPermissions)) {
    return 'Ten profil zawiera uprawnienia, których nie posiadasz. Nie możesz go zmieniać.'
  }
  return ''
}

export const getEmployeePermissionAssignmentRestriction = ({
  isOwner = false,
  actorEmployeeId = null,
  targetEmployeeId = null,
  currentProfile = null,
  currentProfileId = null,
  actorPermissions = {}
} = {}) => {
  if (isOwner || !targetEmployeeId) return ''
  if (targetEmployeeId === actorEmployeeId) {
    return 'Nie możesz zmienić własnego profilu uprawnień.'
  }
  if (
    currentProfileId &&
    !permissionProfileIsWithinScope(currentProfile, actorPermissions)
  ) {
    return 'Ten profil zawiera uprawnienia, których nie posiadasz. Nie możesz go zmieniać.'
  }
  return ''
}
