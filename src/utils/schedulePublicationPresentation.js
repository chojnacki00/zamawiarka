const isPolishFew = value => {
  const absolute = Math.abs(Number(value) || 0)
  const lastTwo = absolute % 100
  const last = absolute % 10
  return last >= 2 && last <= 4 && !(lastTwo >= 12 && lastTwo <= 14)
}

export const formatUnfilledVacancies = count => {
  const value = Math.max(0, Number(count) || 0)
  if (value === 1) return '1 nieobsadzony wakat'
  if (isPolishFew(value)) return `${value} nieobsadzone wakaty`
  return `${value} nieobsadzonych wakatów`
}

export const formatPartiallyAssignedRequirements = count => {
  const value = Math.max(0, Number(count) || 0)
  if (value === 1) return '1 wymagana zmiana obsadzona tylko częściowo'
  if (isPolishFew(value)) {
    return `${value} wymagane zmiany obsadzone tylko częściowo`
  }
  return `${value} wymaganych zmian obsadzonych tylko częściowo`
}

export const buildPublicationVacanciesMessage = ({
  unfilledCount = 0,
  partiallyAssignedCount = 0
} = {}) => {
  const parts = []
  if (Number(unfilledCount) > 0) {
    parts.push(formatUnfilledVacancies(unfilledCount))
  }
  if (Number(partiallyAssignedCount) > 0) {
    parts.push(formatPartiallyAssignedRequirements(partiallyAssignedCount))
  }
  if (!parts.length) return ''

  return `W publikowanym zakresie: ${parts.join(' oraz ')}. Pracownicy zobaczą tylko przypisane zmiany.`
}
