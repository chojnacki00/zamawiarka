const polishCollator = new Intl.Collator('pl', {
  sensitivity: 'base',
  usage: 'sort'
})

const normalizeText = value => String(value || '').trim()

export const normalizeEmployeeSearchText = value => normalizeText(value)
  .toLocaleLowerCase('pl')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/ł/g, 'l')

export const getEmployeeSelectPresentation = employee => {
  const firstName = normalizeText(employee?.imie)
  const lastName = normalizeText(employee?.nazwisko)
  const fallbackLabel = normalizeText(
    employee?.displayName || employee?.fullName || employee?.name
  )
  const label = [lastName, firstName].filter(Boolean).join(' ') || fallbackLabel

  return {
    firstName,
    label,
    lastName,
    searchTerms: [firstName, lastName, label].filter(Boolean)
  }
}

export const compareEmployeeSelectItems = (first, second) => {
  const firstPresentation = getEmployeeSelectPresentation(first)
  const secondPresentation = getEmployeeSelectPresentation(second)
  const lastNameComparison = polishCollator.compare(
    firstPresentation.lastName || firstPresentation.label,
    secondPresentation.lastName || secondPresentation.label
  )
  if (lastNameComparison) return lastNameComparison

  const firstNameComparison = polishCollator.compare(
    firstPresentation.firstName,
    secondPresentation.firstName
  )
  if (firstNameComparison) return firstNameComparison

  return normalizeText(first?.id).localeCompare(normalizeText(second?.id))
}

export const buildEmployeeSelectOptions = (employees = []) => (
  (Array.isArray(employees) ? employees : [])
    .filter(employee => normalizeText(employee?.id))
    .slice()
    .sort(compareEmployeeSelectItems)
    .map(employee => {
      const presentation = getEmployeeSelectPresentation(employee)
      return {
        value: employee.id,
        label: presentation.label,
        searchTerms: presentation.searchTerms
      }
    })
)

export const filterEmployeeSelectOptions = (options = [], query = '') => {
  const normalizedQuery = normalizeEmployeeSearchText(query)
  if (!normalizedQuery) return Array.isArray(options) ? options : []

  return (Array.isArray(options) ? options : []).filter(option => {
    const searchText = [
      option?.label,
      ...(Array.isArray(option?.searchTerms) ? option.searchTerms : [])
    ].map(normalizeEmployeeSearchText).join(' ')
    return searchText.includes(normalizedQuery)
  })
}
