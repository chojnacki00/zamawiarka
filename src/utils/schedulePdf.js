import {
  isExtraShift
} from './scheduleAssignments.js'
import {
  sortScheduleEmployees
} from './scheduleEmployeeOrder.js'
import {
  normalizeSchedulePositionColor
} from './schedulePositionColors.js'

export const SCHEDULE_PDF_LAYOUT = Object.freeze({
  pageWidth: 1123,
  pageHeight: 794,
  pagePadding: 24,
  titleFontSize: 15,
  metaFontSize: 8,
  headerFontSize: 8,
  employeeFontSize: 10,
  positionFontSize: 8.2,
  timeFontSize: 11,
  nameColumnWidth: 94,
  headerHeight: 76,
  dayHeaderHeight: 34,
  footerHeight: 20,
  minimumRowHeight: 34,
  rowPadding: 4,
  shiftGap: 2,
  shiftBlockHeight: 30,
  dayCellHorizontalPadding: 1,
  shiftHorizontalPadding: 1,
  shiftAccentWidth: 2,
  timeTextSafetyMargin: 2,
  minimumDayColumnWidth: 60,
  maximumDaysPerPage: 16
})

const normalizeId = value => String(value || '').trim()

const parseDateKey = value => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''))
  if (!match) return null

  const date = new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
    12
  )

  return Number.isNaN(date.getTime()) ? null : date
}

export const formatSchedulePdfDate = (dateKey, options = {}) => {
  const date = parseDateKey(dateKey)
  if (!date) return String(dateKey || '')

  return new Intl.DateTimeFormat('pl-PL', {
    day: '2-digit',
    month: '2-digit',
    ...(options.withYear === false ? {} : { year: 'numeric' })
  }).format(date)
}

export const formatSchedulePdfWeekday = dateKey => {
  const date = parseDateKey(dateKey)
  if (!date) return ''

  return new Intl.DateTimeFormat('pl-PL', { weekday: 'short' })
    .format(date)
    .replace('.', '')
}

export const isSchedulePdfWeekend = dateKey => {
  const day = parseDateKey(dateKey)?.getDay()
  return day === 0 || day === 6
}

export const validateSchedulePdfRange = ({ schedule, dateFrom, dateTo }) => {
  const scheduleFrom = String(schedule?.dateFrom || '')
  const scheduleTo = String(schedule?.dateTo || '')
  const from = String(dateFrom || '')
  const to = String(dateTo || '')

  if (!parseDateKey(from) || !parseDateKey(to)) {
    return 'Wybierz prawidłowy zakres dat.'
  }
  if (from > to) {
    return 'Data początkowa nie może być późniejsza niż końcowa.'
  }
  if (from < scheduleFrom || to > scheduleTo) {
    return 'Wybrany zakres musi mieścić się w datach grafiku.'
  }

  return ''
}

const getEmployeeName = employee => (
  String(
    employee?.displayName ||
    employee?.fullNameSnapshot ||
    `${employee?.imie || ''} ${employee?.nazwisko || ''}`
  ).trim() || 'Pracownik bez nazwy'
)

const getEmployeeNameParts = employee => {
  const firstName = String(employee?.imie || '').trim()
  const lastName = String(employee?.nazwisko || '').trim()
  if (firstName || lastName) {
    return {
      firstName: firstName || lastName,
      lastName: firstName ? lastName : ''
    }
  }

  const displayName = getEmployeeName(employee)
  const [fallbackFirstName = '', ...fallbackLastNameParts] =
    displayName.split(/\s+/).filter(Boolean)
  return {
    firstName: fallbackFirstName || 'Pracownik',
    lastName: fallbackLastNameParts.join(' ')
  }
}

const getEmployeeGroupIds = employee => [
  ...new Set(
    (Array.isArray(employee?.employeeGroupIds)
      ? employee.employeeGroupIds
      : [])
      .map(normalizeId)
      .filter(Boolean)
  )
]

const getPositionName = (shift, positionsById) => {
  const position = positionsById.get(normalizeId(shift?.positionId))
  return String(
    shift?.positionNameSnapshot ||
    position?.nazwa ||
    position?.name ||
    ''
  ).trim() || 'Nieznane stanowisko'
}

const getPositionColor = (shift, positionsById) => {
  const position = positionsById.get(normalizeId(shift?.positionId))
  return normalizeSchedulePositionColor(
    shift?.positionColorSnapshot ||
    position?.scheduleColor ||
    position?.kolor ||
    position?.color
  ) || '#E5E7EB'
}

const makeShiftEntry = (shift, positionsById) => ({
  id: normalizeId(shift?.id),
  positionName: getPositionName(shift, positionsById),
  positionColor: getPositionColor(shift, positionsById),
  timeLabel: `${String(shift?.from || '')}–${String(shift?.to || '')}`,
  isExtra: isExtraShift(shift)
})

export const buildSchedulePdfModel = ({
  schedule,
  days = [],
  employees = [],
  positions = [],
  groups = [],
  dateFrom,
  dateTo,
  includeAllGroups = true,
  selectedGroupIds = []
} = {}) => {
  const rangeError = validateSchedulePdfRange({
    schedule,
    dateFrom,
    dateTo
  })
  if (rangeError) throw new Error(rangeError)

  const selectedDays = [...days]
    .filter(day => day?.date >= dateFrom && day?.date <= dateTo)
    .sort((first, second) => first.date.localeCompare(second.date))
  const positionsById = new Map(positions.map(position => [
    normalizeId(position?.id || position?.positionId),
    position
  ]).filter(([positionId]) => positionId))
  const employeesById = new Map(
    employees
      .filter(employee => normalizeId(employee?.id || employee?.employeeId))
      .map(employee => [
        normalizeId(employee?.id || employee?.employeeId),
        employee
      ])
  )
  const workspaceEmployees = new Map(
    employees
      .filter(employee => employee?.aktywny !== false)
      .map(employee => [
        normalizeId(employee?.id || employee?.employeeId),
        employee
      ])
  )

  selectedDays.forEach(day => {
    ;(Array.isArray(day?.workingShifts) ? day.workingShifts : [])
      .forEach(shift => {
        const employeeId = normalizeId(shift?.employeeId)
        if (!employeeId || workspaceEmployees.has(employeeId)) return

        const current = employeesById.get(employeeId)
        workspaceEmployees.set(employeeId, current || {
          id: employeeId,
          employeeId,
          fullNameSnapshot:
            String(shift?.employeeNameSnapshot || '').trim() ||
            'Usunięty pracownik',
          aktywny: false
        })
      })
  })

  const normalizedSelectedGroupIds = [
    ...new Set(selectedGroupIds.map(normalizeId).filter(Boolean))
  ]
  const selectedGroupIdSet = new Set(normalizedSelectedGroupIds)
  const groupsById = new Map(groups.map(group => [
    normalizeId(group?.id),
    group
  ]).filter(([groupId]) => groupId))
  const isFilteredByGroups = includeAllGroups !== true
  const orderedEmployees = sortScheduleEmployees({
    employeeOrder: schedule?.employeeOrder,
    employees: [...workspaceEmployees.values()],
    positions
  }).filter(employee => (
    !isFilteredByGroups || getEmployeeGroupIds(employee).some(
      groupId => selectedGroupIdSet.has(groupId)
    )
  ))

  const employeeRows = orderedEmployees.map(employee => {
    const employeeId = normalizeId(employee?.id || employee?.employeeId)
    const nameParts = getEmployeeNameParts(employee)
    return {
      kind: 'employee',
      id: employeeId,
      name: getEmployeeName(employee),
      firstName: nameParts.firstName,
      lastName: nameParts.lastName,
      cells: Object.fromEntries(selectedDays.map(day => [
        day.date,
        (Array.isArray(day?.workingShifts) ? day.workingShifts : [])
          .filter(shift => normalizeId(shift?.employeeId) === employeeId)
          .map(shift => makeShiftEntry(shift, positionsById))
      ]))
    }
  })

  const vacancyRow = {
    kind: 'vacancies',
    id: 'unfilled-vacancies',
    name: 'Nieobsadzone wakaty',
    firstName: 'Nieobsadzone',
    lastName: 'wakaty',
    cells: Object.fromEntries(selectedDays.map(day => [
      day.date,
      (Array.isArray(day?.workingShifts) ? day.workingShifts : [])
        .filter(shift => !shift?.employeeId && !isExtraShift(shift))
        .map(shift => makeShiftEntry(shift, positionsById))
    ]))
  }

  return {
    scheduleId: normalizeId(schedule?.id),
    title: String(schedule?.name || '').trim() || 'Grafik bez nazwy',
    dateFrom,
    dateTo,
    includeAllGroups: !isFilteredByGroups,
    selectedGroupIds: normalizedSelectedGroupIds,
    selectedGroupsLabel: isFilteredByGroups
      ? normalizedSelectedGroupIds
          .map(groupId => String(groupsById.get(groupId)?.name || '').trim())
          .filter(Boolean)
          .join(', ') || 'Brak wybranych grup'
      : 'Wszyscy',
    days: selectedDays.map(day => ({
      date: day.date,
      dateLabel: formatSchedulePdfDate(day.date, { withYear: false }),
      weekdayLabel: formatSchedulePdfWeekday(day.date),
      isWeekend: isSchedulePdfWeekend(day.date),
      isClosed: day?.isClosed === true
    })),
    employeeRows,
    vacancyRow,
    hasVacancies: !isFilteredByGroups && Object.values(vacancyRow.cells)
      .some(entries => entries.length)
  }
}

export const getSchedulePdfDateChunkSize = ({
  layout = SCHEDULE_PDF_LAYOUT
} = {}) => {
  const availableWidth = layout.pageWidth -
    (layout.pagePadding * 2) -
    layout.nameColumnWidth
  return Math.max(1, Math.min(
    layout.maximumDaysPerPage,
    Math.floor(availableWidth / layout.minimumDayColumnWidth)
  ))
}

const getSchedulePdfDayColumnWidth = ({ datesCount, layout }) => (
  datesCount > 0
    ? (layout.pageWidth - (layout.pagePadding * 2) -
        layout.nameColumnWidth) / datesCount
    : layout.pageWidth - (layout.pagePadding * 2) -
        layout.nameColumnWidth
)

const getSchedulePdfTimeTextWidth = ({ dayColumnWidth, layout }) => (
  dayColumnWidth -
  (layout.dayCellHorizontalPadding * 2) -
  (layout.shiftHorizontalPadding * 2) -
  layout.shiftAccentWidth -
  layout.timeTextSafetyMargin
)

export const resolveSchedulePdfTimeFontSize = ({
  model,
  dateChunks,
  measureText,
  layout = SCHEDULE_PDF_LAYOUT
}) => {
  const labels = [
    ...model.employeeRows,
    ...(model.hasVacancies ? [model.vacancyRow] : [])
  ].flatMap(row => Object.values(row.cells || {}).flatMap(entries => (
    entries.map(entry => entry.timeLabel).filter(Boolean)
  )))
  if (!labels.length) return layout.timeFontSize

  const narrowestDayColumnWidth = Math.min(
    ...dateChunks
      .filter(chunk => chunk.length)
      .map(chunk => getSchedulePdfDayColumnWidth({
        datesCount: chunk.length,
        layout
      }))
  )
  const availableWidth = getSchedulePdfTimeTextWidth({
    dayColumnWidth: narrowestDayColumnWidth,
    layout
  })
  const fits = fontSize => labels.every(label => (
    measureText(label, { fontSize, fontWeight: 700 }) <= availableWidth
  ))
  if (fits(layout.timeFontSize)) return layout.timeFontSize

  let lower = 1
  let upper = layout.timeFontSize
  for (let iteration = 0; iteration < 16; iteration += 1) {
    const middle = (lower + upper) / 2
    if (fits(middle)) lower = middle
    else upper = middle
  }

  return Math.floor(lower * 10) / 10
}

export const fitSchedulePdfText = ({
  text,
  maxWidth,
  measureText
}) => {
  const normalized = String(text || '')
  if (!normalized || measureText(normalized) <= maxWidth) return normalized

  const ellipsis = '…'
  let lower = 0
  let upper = normalized.length

  while (lower < upper) {
    const middle = Math.ceil((lower + upper) / 2)
    if (measureText(`${normalized.slice(0, middle)}${ellipsis}`) <= maxWidth) {
      lower = middle
    } else {
      upper = middle - 1
    }
  }

  return `${normalized.slice(0, lower).trimEnd()}${ellipsis}`
}

const getRowHeight = ({ row, dates, layout }) => {
  const maxEntries = Math.max(
    1,
    ...dates.map(date => row.cells?.[date.date]?.length || 0)
  )
  return Math.max(
    layout.minimumRowHeight,
    layout.rowPadding + (maxEntries * layout.shiftBlockHeight) +
      ((maxEntries - 1) * layout.shiftGap)
  )
}

const splitOversizeRow = ({ row, dates, maxHeight, layout }) => {
  const entriesPerPart = Math.max(
    1,
    Math.floor(
      (maxHeight - layout.rowPadding + layout.shiftGap) /
      (layout.shiftBlockHeight + layout.shiftGap)
    )
  )
  const partCount = Math.max(
    1,
    ...dates.map(date => Math.ceil(
      (row.cells?.[date.date]?.length || 0) / entriesPerPart
    ))
  )

  return Array.from({ length: partCount }, (_, partIndex) => ({
    ...row,
    id: `${row.id}__part_${partIndex + 1}`,
    name: partIndex === 0 ? row.name : `${row.name} (ciąg dalszy)`,
    firstName: partIndex === 0
      ? row.firstName
      : `${row.firstName} (ciąg dalszy)`,
    lastName: partIndex === 0 ? row.lastName : '',
    isContinuation: partIndex > 0,
    continues: partIndex < partCount - 1,
    cells: Object.fromEntries(dates.map(date => [
      date.date,
      (row.cells?.[date.date] || []).slice(
        partIndex * entriesPerPart,
        (partIndex + 1) * entriesPerPart
      )
    ]))
  }))
}

const prepareRowForPage = ({
  row,
  dates,
  dayColumnWidth,
  measureText,
  layout,
  maxHeight
}) => {
  const nameWidth = layout.nameColumnWidth - 10
  const cellTextWidth = dayColumnWidth - 8
  const rowParts = splitOversizeRow({
    row,
    dates,
    maxHeight,
    layout
  })

  return rowParts.map(part => ({
    ...part,
    displayFirstName: fitSchedulePdfText({
      text: part.firstName,
      maxWidth: nameWidth,
      measureText: text => measureText(text, {
        fontSize: layout.employeeFontSize,
        fontWeight: 700
      })
    }),
    displayLastName: fitSchedulePdfText({
      text: part.lastName,
      maxWidth: nameWidth,
      measureText: text => measureText(text, {
        fontSize: layout.employeeFontSize,
        fontWeight: 700
      })
    }),
    cells: Object.fromEntries(dates.map(date => [
      date.date,
      (part.cells?.[date.date] || []).map(entry => ({
        ...entry,
        displayPositionName: fitSchedulePdfText({
          text: entry.positionName,
          maxWidth: cellTextWidth,
          measureText: text => measureText(text, {
            fontSize: layout.positionFontSize,
            fontWeight: 700
          })
        })
      }))
    ])),
    height: getRowHeight({ row: part, dates, layout })
  }))
}

export const paginateSchedulePdf = ({
  model,
  measureText,
  layout = SCHEDULE_PDF_LAYOUT
}) => {
  if (!model || typeof measureText !== 'function') {
    throw new Error('Brak danych do przygotowania stron PDF.')
  }

  const chunkSize = getSchedulePdfDateChunkSize({ layout })
  const dateChunks = []
  for (let index = 0; index < model.days.length; index += chunkSize) {
    dateChunks.push(model.days.slice(index, index + chunkSize))
  }
  if (!dateChunks.length) dateChunks.push([])
  const timeFontSize = resolveSchedulePdfTimeFontSize({
    model,
    dateChunks,
    measureText,
    layout
  })

  const bodyHeight = layout.pageHeight - layout.headerHeight -
    layout.dayHeaderHeight - layout.footerHeight - layout.pagePadding
  const pages = []

  dateChunks.forEach(dates => {
    const dayColumnWidth = getSchedulePdfDayColumnWidth({
      datesCount: dates.length,
      layout
    })
    const sourceRows = [...model.employeeRows]
    if (model.hasVacancies) sourceRows.push(model.vacancyRow)
    const preparedRows = sourceRows.flatMap(row => prepareRowForPage({
      row,
      dates,
      dayColumnWidth,
      measureText,
      layout,
      maxHeight: bodyHeight
    }))

    if (!preparedRows.length) {
      pages.push({ dates, dayColumnWidth, rows: [], isEmpty: true })
      return
    }

    let currentPage = { dates, dayColumnWidth, rows: [], isEmpty: false }
    let usedHeight = 0

    preparedRows.forEach(row => {
      if (currentPage.rows.length && usedHeight + row.height > bodyHeight) {
        pages.push(currentPage)
        currentPage = { dates, dayColumnWidth, rows: [], isEmpty: false }
        usedHeight = 0
      }
      currentPage.rows.push(row)
      usedHeight += row.height
    })
    pages.push(currentPage)
  })

  const titleMaxWidth = layout.pageWidth - (layout.pagePadding * 2) - 330
  const displayTitle = fitSchedulePdfText({
    text: model.title,
    maxWidth: titleMaxWidth,
    measureText: text => measureText(text, {
      fontSize: layout.titleFontSize,
      fontWeight: 800
    })
  })

  return pages.map((page, index) => ({
    ...page,
    timeFontSize,
    title: displayTitle,
    scheduleRangeLabel:
      `${formatSchedulePdfDate(model.dateFrom)} – ${formatSchedulePdfDate(model.dateTo)}`,
    pageRangeLabel: page.dates.length
      ? `${formatSchedulePdfDate(page.dates[0].date)} – ${formatSchedulePdfDate(page.dates.at(-1).date)}`
      : `${formatSchedulePdfDate(model.dateFrom)} – ${formatSchedulePdfDate(model.dateTo)}`,
    selectedGroupsLabel: model.selectedGroupsLabel,
    pageNumber: index + 1,
    pagesCount: pages.length
  }))
}

export const getSchedulePdfFileName = ({ title, dateFrom, dateTo }) => {
  const safeTitle = String(title || 'grafik')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60) || 'grafik'

  return `${safeTitle}_${dateFrom}_${dateTo}.pdf`
}
