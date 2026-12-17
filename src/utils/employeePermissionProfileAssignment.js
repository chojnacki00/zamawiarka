const normalizeId = value => String(value || '').trim()

export const changeEmployeePermissionProfileAssignment = async ({
  employeeId,
  nextProfileId,
  cancelPendingInvitations,
  updatePermissionProfile
} = {}) => {
  const normalizedEmployeeId = normalizeId(employeeId)
  const normalizedProfileId = normalizeId(nextProfileId)
  if (!normalizedEmployeeId || !normalizedProfileId) {
    throw new Error('Wybierz pracownika i nowy profil uprawnień.')
  }
  if (
    typeof cancelPendingInvitations !== 'function' ||
    typeof updatePermissionProfile !== 'function'
  ) {
    throw new Error('Nie udało się przygotować bezpiecznej zmiany profilu.')
  }

  const cancelledInvitations = await cancelPendingInvitations(
    normalizedEmployeeId
  )
  await updatePermissionProfile(normalizedEmployeeId, normalizedProfileId)

  return {
    cancelledInvitations: Number(cancelledInvitations) || 0,
    employeeId: normalizedEmployeeId,
    permissionProfileId: normalizedProfileId
  }
}
