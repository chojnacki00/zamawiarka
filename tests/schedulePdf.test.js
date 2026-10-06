import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import {
  SCHEDULE_PDF_LAYOUT,
  buildSchedulePdfModel,
  fitSchedulePdfText,
  getSchedulePdfDateChunkSize,
  paginateSchedulePdf,
  resolveSchedulePdfTimeFontSize,
  validateSchedulePdfRange
} from '../src/utils/schedulePdf.js'

const schedule = (overrides = {}) => ({
  id: 'schedule-1',
  name: 'Grafik październikowy',
  dateFrom: '2026-10-01',
  dateTo: '2026-10-31',
  employeeOrder: ['employee-2', 'employee-1'],
  publicationStatus: 'draft',
  workingRevision: 7,
  ...overrides
})

const employees = [
  {
    id: 'employee-1',
    fullNameSnapshot: 'Anna Żółć',
    aktywny: true,
    positionAssignments: [{ positionId: 'cook', competencyStars: 5 }]
  },
  {
    id: 'employee-2',
    fullNameSnapshot: 'Łukasz Ćma',
    aktywny: true,
    positionAssignments: [{ positionId: 'waiter', competencyStars: 5 }]
  }
]

const positions = [
  { id: 'cook', nazwa: 'Kucharz prowadzący', scheduleColor: '#86EFAC' },
  { id: 'waiter', nazwa: 'Kelner', scheduleColor: '#93C5FD' }
]

const shift = (overrides = {}) => ({
  id: 'shift-1',
  positionId: 'cook',
  positionNameSnapshot: 'Kucharz prowadzący',
  positionColorSnapshot: '#86EFAC',
  from: '09:00',
  to: '17:00',
  employeeId: 'employee-1',
  employeeNameSnapshot: 'Anna Żółć',
  assignmentSource: 'MANUAL',
  warnings: [],
  ...overrides
})

const day = (date, shifts = []) => ({
  id: date,
  date,
  scheduleId: 'schedule-1',
  workingShifts: shifts,
  publishedShifts: []
})

const fixedMeasure = (text, { fontSize = 10 } = {}) => (
  [...String(text)].reduce((width, character) => (
    width + (character === 'W' ? 1.1 : character === 'i' ? 0.3 : 0.62)
  ), 0) * fontSize
)

test('waliduje kolejność i granice zakresu eksportu', () => {
  assert.equal(validateSchedulePdfRange({
    schedule: schedule(),
    dateFrom: '2026-10-01',
    dateTo: '2026-10-31'
  }), '')
  assert.match(validateSchedulePdfRange({
    schedule: schedule(),
    dateFrom: '2026-10-20',
    dateTo: '2026-10-10'
  }), /późniejsza/)
  assert.match(validateSchedulePdfRange({
    schedule: schedule(),
    dateFrom: '2026-09-30',
    dateTo: '2026-10-10'
  }), /mieścić się/)
})

test('eksportuje zapisane workingShifts i zachowuje employeeOrder', () => {
  const model = buildSchedulePdfModel({
    schedule: schedule(),
    days: [
      day('2026-10-01', [
        shift({ employeeId: 'employee-1' }),
        shift({
          id: 'waiter-1',
          employeeId: 'employee-2',
          employeeNameSnapshot: 'Łukasz Ćma',
          positionId: 'waiter',
          positionNameSnapshot: 'Kelner',
          positionColorSnapshot: '#93C5FD'
        })
      ])
    ],
    employees,
    positions,
    dateFrom: '2026-10-01',
    dateTo: '2026-10-01'
  })

  assert.deepEqual(
    model.employeeRows.map(row => row.id),
    ['employee-2', 'employee-1']
  )
  assert.equal(
    model.employeeRows[0].cells['2026-10-01'][0].positionName,
    'Kelner'
  )
  assert.equal(
    model.employeeRows[1].cells['2026-10-01'][0].timeLabel,
    '09:00–17:00'
  )
})

test('zawężony zakres nie zawiera dni spoza wyboru', () => {
  const model = buildSchedulePdfModel({
    schedule: schedule(),
    days: [
      day('2026-10-01'),
      day('2026-10-02'),
      day('2026-10-03')
    ],
    employees,
    positions,
    dateFrom: '2026-10-02',
    dateTo: '2026-10-03'
  })
  assert.deepEqual(model.days.map(item => item.date), [
    '2026-10-02',
    '2026-10-03'
  ])
})

test('nieobsadzone wakaty pozostają oddzielnym podsumowaniem, nie pracownikiem', () => {
  const model = buildSchedulePdfModel({
    schedule: schedule(),
    days: [day('2026-10-01', [shift({
      employeeId: null,
      employeeNameSnapshot: null,
      assignmentSource: null
    })])],
    employees,
    positions,
    dateFrom: '2026-10-01',
    dateTo: '2026-10-01'
  })

  assert.equal(model.employeeRows.some(row => row.id === 'unfilled-vacancies'), false)
  assert.equal(model.hasVacancies, true)
  assert.equal(model.vacancyRow.cells['2026-10-01'].length, 1)
})

test('pusty grafik tworzy prawidłową pustą stronę', () => {
  const model = buildSchedulePdfModel({
    schedule: schedule({ employeeOrder: [] }),
    days: [day('2026-10-01')],
    employees: [],
    positions,
    dateFrom: '2026-10-01',
    dateTo: '2026-10-01'
  })
  const pages = paginateSchedulePdf({ model, measureText: fixedMeasure })

  assert.equal(model.employeeRows.length, 0)
  assert.equal(pages.length, 1)
  assert.equal(pages[0].isEmpty, true)
  assert.equal(pages[0].dates[0].dateLabel, '01.10')
})

test('układ mieści 16 dni z pełnymi godzinami, a 31 dni dzieli na 16 i 15', () => {
  const days = Array.from({ length: 31 }, (_, index) => day(
    `2026-10-${String(index + 1).padStart(2, '0')}`,
    [shift({
      id: `shift-${index}`,
      from: '09:30',
      to: '22:15'
    })]
  ))
  const model = buildSchedulePdfModel({
    schedule: schedule(),
    days,
    employees,
    positions,
    dateFrom: '2026-10-01',
    dateTo: '2026-10-31'
  })
  const pages = paginateSchedulePdf({ model, measureText: fixedMeasure })
  const chunks = []
  pages.forEach(page => {
    const key = page.dates.map(date => date.date).join(',')
    if (!chunks.includes(key)) chunks.push(key)
  })

  assert.equal(getSchedulePdfDateChunkSize(), 16)
  assert.deepEqual(chunks.map(chunk => chunk.split(',').length), [16, 15])
  assert.equal(
    pages[0].rows.find(row => row.id.startsWith('employee-1'))
      .cells['2026-10-01'][0].timeLabel,
    '09:30–22:15'
  )
  assert.ok(pages[0].timeFontSize > 7.2)
  assert.ok(pages.every(page => (
    page.timeFontSize === pages[0].timeFontSize
  )))
})

test('rozmiar godzin wynika z pomiaru najdłuższego zakresu i jest wspólny dla dokumentu', () => {
  const exportDays = Array.from({ length: 31 }, (_, index) => day(
    `2026-10-${String(index + 1).padStart(2, '0')}`,
    [shift({
      id: `measured-${index}`,
      from: index === 20 ? '09:30' : '09:00',
      to: index === 20 ? '22:15' : '17:00'
    })]
  ))
  const model = buildSchedulePdfModel({
    schedule: schedule(),
    days: exportDays,
    employees,
    positions,
    dateFrom: '2026-10-01',
    dateTo: '2026-10-31'
  })
  const dateChunks = [model.days.slice(0, 16), model.days.slice(16)]
  const fontSize = resolveSchedulePdfTimeFontSize({
    model,
    dateChunks,
    measureText: fixedMeasure
  })
  const pages = paginateSchedulePdf({ model, measureText: fixedMeasure })
  const dayColumnWidth = (
    SCHEDULE_PDF_LAYOUT.pageWidth -
    (SCHEDULE_PDF_LAYOUT.pagePadding * 2) -
    SCHEDULE_PDF_LAYOUT.nameColumnWidth
  ) / 16
  const availableWidth = dayColumnWidth -
    (SCHEDULE_PDF_LAYOUT.dayCellHorizontalPadding * 2) -
    (SCHEDULE_PDF_LAYOUT.shiftHorizontalPadding * 2) -
    SCHEDULE_PDF_LAYOUT.shiftAccentWidth -
    SCHEDULE_PDF_LAYOUT.timeTextSafetyMargin

  assert.equal(fontSize, pages[0].timeFontSize)
  assert.ok(fixedMeasure('09:30–22:15', {
    fontSize,
    fontWeight: 700
  }) <= availableWidth)
  assert.ok(fixedMeasure('09:30–22:15', {
    fontSize: fontSize + 0.1,
    fontWeight: 700
  }) > availableWidth)
})

test('krótszy zakres nie jest uzupełniany pustymi dniami', () => {
  const model = buildSchedulePdfModel({
    schedule: schedule({ dateTo: '2026-10-06' }),
    days: Array.from({ length: 6 }, (_, index) => day(
      `2026-10-${String(index + 1).padStart(2, '0')}`
    )),
    employees,
    positions,
    dateFrom: '2026-10-01',
    dateTo: '2026-10-06'
  })
  const pages = paginateSchedulePdf({ model, measureText: fixedMeasure })

  assert.equal(pages.length, 1)
  assert.equal(pages[0].dates.length, 6)
})

test('długi zakres i długa lista dzielą strony: daty, potem grupy pracowników', () => {
  const longEmployees = Array.from({ length: 44 }, (_, index) => ({
    id: `employee-${String(index + 1).padStart(2, '0')}`,
    fullNameSnapshot: `Pracownik ${String(index + 1).padStart(2, '0')} BardzoDługieNazwisko`,
    aktywny: true,
    positionAssignments: [{ positionId: 'cook', competencyStars: 5 }]
  }))
  const longDays = Array.from({ length: 21 }, (_, index) => {
    const date = `2026-10-${String(index + 1).padStart(2, '0')}`
    return day(date, longEmployees.map((employee, employeeIndex) => shift({
      id: `${date}-${employee.id}`,
      employeeId: employee.id,
      employeeNameSnapshot: employee.fullNameSnapshot,
      from: employeeIndex % 2 ? '10:00' : '09:00',
      to: employeeIndex % 2 ? '22:00' : '17:00'
    })))
  })
  const model = buildSchedulePdfModel({
    schedule: schedule({
      name: 'Niezwykle długi tytuł grafiku '.repeat(9),
      dateTo: '2026-10-21',
      employeeOrder: longEmployees.map(employee => employee.id)
    }),
    days: longDays,
    employees: longEmployees,
    positions,
    dateFrom: '2026-10-01',
    dateTo: '2026-10-21'
  })
  const pages = paginateSchedulePdf({ model, measureText: fixedMeasure })
  const firstDateChunk = pages[0].dates.map(item => item.date)
  const firstDifferentChunkIndex = pages.findIndex(page => (
    page.dates[0]?.date !== firstDateChunk[0]
  ))

  assert.ok(pages.length > 3)
  assert.ok(firstDifferentChunkIndex > 1)
  assert.ok(pages.slice(0, firstDifferentChunkIndex).every(page => (
    page.dates.map(item => item.date).join(',') === firstDateChunk.join(',')
  )))
  assert.ok(pages.every(page => page.title.endsWith('…')))
  assert.deepEqual(
    pages.map(page => page.pageNumber),
    Array.from({ length: pages.length }, (_, index) => index + 1)
  )
  assert.ok(pages.every(page => page.pagesCount === pages.length))
})

test('kilka zmian w jednej komórce zwiększa wiersz i nie usuwa wpisów', () => {
  const manyShifts = Array.from({ length: 4 }, (_, index) => shift({
    id: `multi-${index}`,
    from: `${String(8 + (index * 3)).padStart(2, '0')}:00`,
    to: `${String(11 + (index * 3)).padStart(2, '0')}:00`
  }))
  const model = buildSchedulePdfModel({
    schedule: schedule(),
    days: [day('2026-10-01', manyShifts)],
    employees,
    positions,
    dateFrom: '2026-10-01',
    dateTo: '2026-10-01'
  })
  const pages = paginateSchedulePdf({ model, measureText: fixedMeasure })
  const employeeRow = pages[0].rows.find(row => row.id.startsWith('employee-1'))

  assert.equal(employeeRow.cells['2026-10-01'].length, 4)
  assert.ok(employeeRow.height > SCHEDULE_PDF_LAYOUT.minimumRowHeight)
})

test('wyjątkowo wysoki wiersz otrzymuje kontynuację bez utraty zmian', () => {
  const manyShifts = Array.from({ length: 40 }, (_, index) => shift({
    id: `overflow-${index}`,
    from: '09:00',
    to: '10:00'
  }))
  const model = buildSchedulePdfModel({
    schedule: schedule(),
    days: [day('2026-10-01', manyShifts)],
    employees,
    positions,
    dateFrom: '2026-10-01',
    dateTo: '2026-10-01'
  })
  const pages = paginateSchedulePdf({ model, measureText: fixedMeasure })
  const employeeParts = pages.flatMap(page => page.rows).filter(row => (
    row.id.startsWith('employee-1__part_')
  ))

  assert.ok(employeeParts.length > 1)
  assert.match(employeeParts[1].name, /ciąg dalszy/)
  assert.equal(employeeParts.reduce((sum, row) => (
    sum + row.cells['2026-10-01'].length
  ), 0), 40)
})

test('długie stanowisko jest mierzone i skracane, a godziny pozostają pełne', () => {
  const exportDays = Array.from({ length: 7 }, (_, index) => {
    const date = `2026-10-${String(index + 1).padStart(2, '0')}`
    return day(date, index === 0 ? [shift({
      positionNameSnapshot:
        'Stanowisko o niezwykle długiej nazwie wymagającej skrócenia',
      from: '10:00',
      to: '00:00'
    })] : [])
  })
  const model = buildSchedulePdfModel({
    schedule: schedule({ dateTo: '2026-10-07' }),
    days: exportDays,
    employees,
    positions,
    dateFrom: '2026-10-01',
    dateTo: '2026-10-07'
  })
  const pages = paginateSchedulePdf({ model, measureText: fixedMeasure })
  const entry = pages[0].rows
    .find(row => row.id.startsWith('employee-1'))
    .cells['2026-10-01'][0]

  assert.ok(entry.displayPositionName.endsWith('…'))
  assert.equal(entry.timeLabel, '10:00–00:00')
})

test('imię i nazwisko mają osobne mierzone linie z przewidywalnym fallbackiem', () => {
  const model = buildSchedulePdfModel({
    schedule: schedule({ employeeOrder: ['employee-1', 'employee-3'] }),
    days: [day('2026-10-01', [
      shift(),
      shift({
        id: 'employee-3-shift',
        employeeId: 'employee-3',
        employeeNameSnapshot: 'Aleksandra BardzoDługieNazwisko'
      })
    ])],
    employees: [
      {
        ...employees[0],
        imie: 'AnnaMariaAleksandra',
        nazwisko: 'Żółć-Kowalska-BardzoDługa'
      }
    ],
    positions,
    dateFrom: '2026-10-01',
    dateTo: '2026-10-01'
  })
  const pages = paginateSchedulePdf({ model, measureText: fixedMeasure })
  const anna = pages[0].rows.find(row => row.id.startsWith('employee-1'))
  const historical = pages[0].rows.find(row => row.id.startsWith('employee-3'))

  assert.ok(anna.displayFirstName.endsWith('…'))
  assert.ok(anna.displayLastName.endsWith('…'))
  assert.equal(historical.firstName, 'Aleksandra')
  assert.equal(historical.lastName, 'BardzoDługieNazwisko')
})

test('filtr jednej i kilku grup zachowuje employeeOrder i usuwa duplikaty', () => {
  const groupEmployees = [
    { ...employees[0], employeeGroupIds: ['kitchen'] },
    { ...employees[1], employeeGroupIds: ['kitchen', 'floor'] },
    {
      id: 'employee-3',
      imie: 'Bez',
      nazwisko: 'Grupy',
      aktywny: true,
      employeeGroupIds: []
    }
  ]
  const groups = [
    { id: 'kitchen', name: 'Kuchnia' },
    { id: 'floor', name: 'Sala' }
  ]
  const common = {
    schedule: schedule({
      employeeOrder: ['employee-2', 'employee-1', 'employee-3']
    }),
    days: [day('2026-10-01')],
    employees: groupEmployees,
    positions,
    groups,
    dateFrom: '2026-10-01',
    dateTo: '2026-10-01',
    includeAllGroups: false
  }
  const kitchen = buildSchedulePdfModel({
    ...common,
    selectedGroupIds: ['kitchen']
  })
  const overlap = buildSchedulePdfModel({
    ...common,
    selectedGroupIds: ['kitchen', 'floor']
  })
  const all = buildSchedulePdfModel({
    ...common,
    includeAllGroups: true,
    selectedGroupIds: []
  })

  assert.deepEqual(kitchen.employeeRows.map(row => row.id), [
    'employee-2',
    'employee-1'
  ])
  assert.deepEqual(overlap.employeeRows.map(row => row.id), [
    'employee-2',
    'employee-1'
  ])
  assert.deepEqual(all.employeeRows.map(row => row.id), [
    'employee-2',
    'employee-1',
    'employee-3'
  ])
  assert.equal(overlap.selectedGroupsLabel, 'Kuchnia, Sala')
})

test('eksport filtrowany pomija nieobsadzone wakaty i obsługuje brak osób', () => {
  const model = buildSchedulePdfModel({
    schedule: schedule(),
    days: [day('2026-10-01', [shift({ employeeId: null })])],
    employees: employees.map(employee => ({
      ...employee,
      employeeGroupIds: ['kitchen']
    })),
    positions,
    groups: [{ id: 'floor', name: 'Sala' }],
    dateFrom: '2026-10-01',
    dateTo: '2026-10-01',
    includeAllGroups: false,
    selectedGroupIds: ['floor']
  })
  const pages = paginateSchedulePdf({ model, measureText: fixedMeasure })

  assert.equal(model.employeeRows.length, 0)
  assert.equal(model.hasVacancies, false)
  assert.equal(pages.length, 1)
  assert.equal(pages[0].isEmpty, true)
})

test('dopasowanie tekstu używa pomiaru szerokości, a nie liczby znaków', () => {
  const wide = fitSchedulePdfText({
    text: 'WWWWWW',
    maxWidth: 30,
    measureText: text => fixedMeasure(text, { fontSize: 10 })
  })
  const narrow = fitSchedulePdfText({
    text: 'iiiiii',
    maxWidth: 30,
    measureText: text => fixedMeasure(text, { fontSize: 10 })
  })

  assert.ok(wide.endsWith('…'))
  assert.equal(narrow, 'iiiiii')
})

test('stan publikacji nie zmienia jednego modelu eksportu', () => {
  const states = ['draft', 'partially_published', 'published']
  const results = states.map(publicationStatus => buildSchedulePdfModel({
    schedule: schedule({ publicationStatus }),
    days: [day('2026-10-01', [shift()])],
    employees,
    positions,
    dateFrom: '2026-10-01',
    dateTo: '2026-10-01'
  }))

  assert.deepEqual(
    results.map(result => result.employeeRows[1].cells['2026-10-01']),
    [results[0], results[0], results[0]].map(result => (
      result.employeeRows[1].cells['2026-10-01']
    ))
  )
})

test('interfejs używa wspólnej ikony i nie otwiera karty po kliknięciu PDF', async () => {
  const listSource = await readFile(
    new URL('../src/views/grafik/GrafikiListaView.vue', import.meta.url),
    'utf8'
  )
  const cartSource = await readFile(
    new URL('../src/views/ZamawiarkaView.vue', import.meta.url),
    'utf8'
  )
  const dialogSource = await readFile(
    new URL('../src/components/grafik/SchedulePdfExportDialog.vue', import.meta.url),
    'utf8'
  )

  assert.match(listSource, /<PdfDocumentIcon[^>]*>/)
  assert.match(listSource, /@click\.stop="openPdfExport\(schedule\)"/)
  assert.match(listSource, /text-overflow:\s*ellipsis/)
  assert.equal((cartSource.match(/<PdfDocumentIcon\s*\/>/g) || []).length, 2)
  assert.match(dialogSource, /Czy generować PDF\?/)
  assert.doesNotMatch(dialogSource, /Pokaż godziny zmian/)
  assert.match(dialogSource, /Grupy pracowników/)
  assert.match(dialogSource, /Także pracownicy bez przypisanej grupy/)
  assert.match(dialogSource, /includeAllGroups/)
  assert.match(dialogSource, /inline-size:\s*230px/)
  assert.match(dialogSource, /max-inline-size:\s*100%/)
  assert.match(dialogSource, /-webkit-min-logical-width:\s*0/)
  assert.match(dialogSource, /background:\s*#ef4444/)
})

test('wiersz nieobsadzonych wakatów pokazuje stanowiska bez dodatkowego prefiksu', async () => {
  const serviceSource = await readFile(
    new URL('../src/services/schedulePdfExport.js', import.meta.url),
    'utf8'
  )

  assert.doesNotMatch(serviceSource, /`Wakat:\s*\$\{entry\.displayPositionName\}`/)
  assert.match(serviceSource, /appendText\([\s\S]*entry\.displayPositionName/)
})
