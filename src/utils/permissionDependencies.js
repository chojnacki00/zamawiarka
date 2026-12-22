export const normalizePermissionDependencies = permissions => {
  const normalized = { ...(permissions || {}) }

  if (normalized.can_manage_schedule === true) {
    normalized.can_view_schedule = true
  }

  if (normalized.can_manage_team_work_time === true) {
    normalized.can_use_work_time = true
  }

  if (normalized.can_correct_work_time === true) {
    normalized.can_use_work_time = true
    normalized.can_manage_team_work_time = true
  }

  if (
    normalized.can_display_work_time_qr === true ||
    normalized.can_register_work_time_without_qr === true ||
    normalized.can_manage_work_time_qr_terminals === true
  ) {
    normalized.can_use_work_time = true
  }

  if (normalized.can_view_schedule !== true) {
    normalized.can_manage_schedule = false
  }

  if (normalized.can_use_work_time !== true) {
    normalized.can_manage_team_work_time = false
    normalized.can_correct_work_time = false
    normalized.can_display_work_time_qr = false
    normalized.can_register_work_time_without_qr = false
    normalized.can_manage_work_time_qr_terminals = false
  }

  if (normalized.can_manage_team_work_time !== true) {
    normalized.can_correct_work_time = false
  }

  return normalized
}

export const togglePermissionWithDependencies = (
  permissions,
  permissionKey
) => {
  if (
    permissionKey === 'can_manage_schedule' &&
    permissions?.can_view_schedule !== true
  ) {
    return normalizePermissionDependencies(permissions)
  }

  if (
    permissionKey === 'can_manage_team_work_time' &&
    permissions?.can_use_work_time !== true
  ) {
    return normalizePermissionDependencies(permissions)
  }

  if (
    permissionKey === 'can_correct_work_time' &&
    (
      permissions?.can_use_work_time !== true ||
      permissions?.can_manage_team_work_time !== true
    )
  ) {
    return normalizePermissionDependencies(permissions)
  }

  if (
    [
      'can_display_work_time_qr',
      'can_register_work_time_without_qr',
      'can_manage_work_time_qr_terminals'
    ].includes(permissionKey) &&
    permissions?.can_use_work_time !== true
  ) {
    return normalizePermissionDependencies(permissions)
  }

  const nextPermissions = {
    ...(permissions || {}),
    [permissionKey]: permissions?.[permissionKey] !== true
  }

  if (
    permissionKey === 'can_view_schedule' &&
    !nextPermissions.can_view_schedule
  ) {
    nextPermissions.can_manage_schedule = false
  }

  if (
    permissionKey === 'can_use_work_time' &&
    !nextPermissions.can_use_work_time
  ) {
    nextPermissions.can_manage_team_work_time = false
    nextPermissions.can_correct_work_time = false
    nextPermissions.can_display_work_time_qr = false
    nextPermissions.can_register_work_time_without_qr = false
    nextPermissions.can_manage_work_time_qr_terminals = false
  }

  if (
    permissionKey === 'can_manage_team_work_time' &&
    !nextPermissions.can_manage_team_work_time
  ) {
    nextPermissions.can_correct_work_time = false
  }

  return normalizePermissionDependencies(nextPermissions)
}
