import { useEmployeeGroupsStore } from '../stores/employeeGroupsStore.js'
import { useEmployeesStore } from '../stores/employeesStore.js'
import { useScheduleEmployeesStore } from '../stores/scheduleEmployeesStore.js'
import { usePermissionProfilesStore } from '../stores/permissionProfilesStore.js'
import { usePublishedScheduleCalendarStore } from '../stores/publishedScheduleCalendarStore.js'
import { useScheduleAvailabilityPeriodsStore } from '../stores/scheduleAvailabilityPeriodsStore.js'
import { useScheduleDemandModelsStore } from '../stores/scheduleDemandModelsStore.js'
import { useScheduleDraftsStore } from '../stores/scheduleDraftsStore.js'
import { useScheduleEmploymentProfilesStore } from '../stores/scheduleEmploymentProfilesStore.js'
import { useScheduleGeneratorSettingsStore } from '../stores/scheduleGeneratorSettingsStore.js'
import { useSchedulePositionsStore } from '../stores/schedulePositionsStore.js'
import { useWorkTimeStore } from '../stores/workTimeStore.js'

export const clearPiniaBusinessSessionData = () => {
  useEmployeesStore().clearSensitiveData()
  useScheduleEmployeesStore().clearSensitiveData()
  useSchedulePositionsStore().clearSensitiveData()
  useEmployeeGroupsStore().clearSensitiveData()
  usePermissionProfilesStore().clearSensitiveData()
  useScheduleDemandModelsStore().clearSensitiveData()
  useScheduleEmploymentProfilesStore().clearSensitiveData()
  useScheduleGeneratorSettingsStore().clearSensitiveData()
  useScheduleDraftsStore().clearSensitiveData()
  useScheduleAvailabilityPeriodsStore().clearSensitiveData()
  usePublishedScheduleCalendarStore().reset()
  useWorkTimeStore().clearSensitiveData()
}

export const clearBusinessDataForPermissionChange = permissions => {
  const current = permissions && typeof permissions === 'object'
    ? permissions
    : {}
  const canManageEmployees = current.can_manage_employees === true
  const canManageSchedule = current.can_manage_schedule === true
  const canUseWorkTime = current.can_use_work_time === true
  const canManageTeamWorkTime =
    canUseWorkTime && current.can_manage_team_work_time === true
  const canViewOpenTeamWorkTime =
    canUseWorkTime && (
      current.can_manage_team_work_time === true ||
      current.can_correct_work_time === true
    )

  if (!canUseWorkTime) {
    useWorkTimeStore().clearSensitiveData()
  } else {
    if (!canManageTeamWorkTime) {
      useWorkTimeStore().clearTeamData()
    }
    if (!canViewOpenTeamWorkTime) {
      useWorkTimeStore().clearOpenTeamData()
    }
  }

  if (!canManageEmployees) {
    useEmployeesStore().clearSensitiveData()
  }

  if (!canManageEmployees && !canManageSchedule) {
    useScheduleEmployeesStore().clearSensitiveData()
    useEmployeeGroupsStore().clearSensitiveData()
    useScheduleEmploymentProfilesStore().clearSensitiveData()
  }

  if (!canManageSchedule) {
    useScheduleDemandModelsStore().clearSensitiveData()
    useScheduleGeneratorSettingsStore().clearSensitiveData()
    useScheduleDraftsStore().clearSensitiveData()
    useScheduleAvailabilityPeriodsStore().clearSensitiveData()
  }
}
