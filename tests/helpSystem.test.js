import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import {
  ACCESS_PRINCIPALS
} from '../src/utils/accessControl.js'
import {
  canAccessHelpTopic,
  createHelpCatalog,
  filterHelpTopics,
  highlightHelpText,
  parseHelpMarkdown,
  resolveHelpArticleAccess,
  sanitizeHelpLink,
  searchHelpTopics
} from '../src/utils/helpSystem.js'
import {
  consumeHelpScrollPosition,
  readHelpListState,
  rememberHelpListState,
  resetHelpListState
} from '../src/help/helpNavigation.js'

const topicSource = ({
  id = 'test-topic',
  title = 'Żółty grafik',
  category = 'Grafik',
  order = 10,
  access = 'can_manage_schedule',
  body = '# Eksport\n\nPełne godziny i kolejność pracowników.'
} = {}) => `---
id: ${id}
title: ${title}
category: ${category}
order: ${order}
access: ${access}
---
${body}`

const context = ({ principal = ACCESS_PRINCIPALS.EMPLOYEE, permissions = {} } = {}) => ({
  principal,
  permissions
})

test('katalog waliduje metadane, identyfikatory i znaczniki dostępu z nazwą pliku', () => {
  assert.throws(() => createHelpCatalog({
    './topics/bad.md': topicSource({ access: 'unknown_permission' })
  }), /bad\.md.*nieznany dostęp/u)

  assert.throws(() => createHelpCatalog({
    './topics/one.md': topicSource({ id: 'duplicate' }),
    './topics/two.md': topicSource({ id: 'duplicate' })
  }), /two\.md.*powielone id/u)

  assert.throws(() => createHelpCatalog({
    './topics/no-title.md': topicSource().replace('title: Żółty grafik\n', '')
  }), /no-title\.md.*title/u)
})

test('wyszukiwanie nadaje priorytet tytułowi i znajduje treść bez polskich znaków', () => {
  const topics = createHelpCatalog({
    './topics/title.md': topicSource({
      id: 'title-match',
      title: 'Żółty grafik',
      body: 'Krótka instrukcja.'
    }),
    './topics/content.md': topicSource({
      id: 'content-match',
      title: 'Eksport PDF',
      order: 1,
      body: 'W raporcie znajdziesz żółty znacznik ostrzeżenia.'
    })
  })
  const results = searchHelpTopics(topics, 'zolty')

  assert.deepEqual(results.map(result => result.topic.id), [
    'title-match',
    'content-match'
  ])
  assert.equal(results[1].snippets.length, 1)
  assert.match(results[1].snippets[0], /żółty/u)
})

test('podświetlenie zachowuje oryginalne polskie znaki dla zapytania bez znaków', () => {
  const segments = highlightHelpText('Wybierz żółty znacznik.', 'zolty')
  const highlighted = segments.filter(segment => segment.highlighted)

  assert.deepEqual(highlighted, [{ text: 'żółty', highlighted: true }])

  const phrase = highlightHelpText(
    'Kolejność pracowników pozostaje zapisana.',
    'kolejnosc pracownikow'
  )
  assert.deepEqual(phrase.filter(segment => segment.highlighted), [{
    text: 'Kolejność pracowników',
    highlighted: true
  }])
})

test('wynik treści zwraca najwyżej trzy kontekstowe fragmenty', () => {
  const topic = createHelpCatalog({
    './topics/long.md': topicSource({
      body: [
        'Eksport zawiera grafik.',
        '',
        'Drugi eksport dotyczy grup.',
        '',
        'Trzeci eksport zachowuje kolejność.',
        '',
        'Czwarty eksport nie powinien być pokazany.'
      ].join('\n')
    })
  })
  const [result] = searchHelpTopics(topic, 'eksport')

  assert.equal(result.snippets.length, 3)
})

test('filtrowanie tematów respektuje dowolne wymagane uprawnienie i właściciela', () => {
  const topics = createHelpCatalog({
    './topics/general.md': topicSource({
      id: 'general',
      access: 'authenticated'
    }),
    './topics/orders.md': topicSource({
      id: 'orders',
      access: 'can_create_orders, can_edit_products'
    }),
    './topics/schedule.md': topicSource({
      id: 'schedule',
      access: 'can_manage_schedule',
      body: 'Poufny generator grafiku.'
    })
  })
  const employeeTopics = filterHelpTopics(topics, context({
    permissions: { can_edit_products: true }
  }))
  const ownerTopics = filterHelpTopics(topics, context({
    principal: ACCESS_PRINCIPALS.OWNER
  }))

  assert.deepEqual(employeeTopics.map(topic => topic.id), ['general', 'orders'])
  assert.equal(ownerTopics.length, 3)
  assert.equal(canAccessHelpTopic(topics[2], context()), false)
  assert.equal(searchHelpTopics(employeeTopics, 'poufny').length, 0)
})

test('bezpośrednia trasa artykułu odmawia dostępu po odebraniu uprawnienia', () => {
  const [topic] = createHelpCatalog({
    './topics/schedule.md': topicSource({ access: 'can_manage_schedule' })
  })

  assert.equal(resolveHelpArticleAccess({
    topic,
    context: context({ permissions: { can_manage_schedule: true } })
  }), 'allowed')
  assert.equal(resolveHelpArticleAccess({ topic, context: context() }), 'denied')
  assert.equal(resolveHelpArticleAccess({ topic: null, context: context() }), 'not-found')
})

test('stan listy przywraca zapytanie i pozycję przewinięcia tylko raz', () => {
  resetHelpListState()
  rememberHelpListState({ query: 'grafik pdf', scrollY: 418 })

  assert.deepEqual(readHelpListState(), {
    query: 'grafik pdf',
    scrollY: 418,
    shouldRestoreScroll: true
  })
  assert.equal(consumeHelpScrollPosition(), 418)
  assert.equal(consumeHelpScrollPosition(), null)
})

test('Markdown nie wykonuje HTML i odrzuca niebezpieczne odnośniki', () => {
  const blocks = parseHelpMarkdown([
    '# Tytuł',
    '',
    '<script>alert(1)</script>',
    '',
    '[Bezpieczny](https://example.com) i [zły](javascript:alert(1))'
  ].join('\n'))
  const paragraphTokens = blocks.at(-1).inline

  assert.equal(sanitizeHelpLink('javascript:alert(1)'), null)
  assert.equal(sanitizeHelpLink('https://example.com'), 'https://example.com')
  assert.equal(blocks[1].inline[0].text, '<script>alert(1)</script>')
  assert.equal(paragraphTokens.some(token => token.type === 'link'), true)
  assert.equal(paragraphTokens.some(token => token.href?.startsWith('javascript:')), false)
})

test('tematy są automatycznie odkrywane, a Pomoc znajduje się tylko w menu głównym', async () => {
  const topicsDirectory = resolve('src/help/topics')
  const files = (await readdir(topicsDirectory)).filter(file => file.endsWith('.md'))
  const modules = Object.fromEntries(await Promise.all(files.map(async file => [
    `./topics/${file}`,
    await readFile(resolve(topicsDirectory, file), 'utf8')
  ])))
  const catalogSource = await readFile(resolve('src/help/helpCatalog.js'), 'utf8')
  const homeSource = await readFile(resolve('src/views/HomeView.vue'), 'utf8')
  const zamawiarkaSource = await readFile(resolve('src/views/ZamawiarkaView.vue'), 'utf8')
  const routerSource = await readFile(resolve('src/router.js'), 'utf8')
  const topics = createHelpCatalog(modules)

  assert.equal(topics.length, 24)
  const ownerStart = topics.find(topic => (
    topic.id === 'rozpoczecie-pracy-wlasciciela'
  ))
  assert.deepEqual(ownerStart?.access, ['owner'])
  assert.match(ownerStart?.body || '', /Administrator aplikacji tworzy restaurację/iu)
  assert.match(ownerStart?.body || '', /samodzielnie ustaw hasło/iu)
  assert.match(ownerStart?.body || '', /Zablokowana restauracja/iu)
  assert.match(catalogSource, /import\.meta\.glob\('\.\/topics\/\*\.md'/u)
  assert.match(homeSource, /navigateWithEffect\('\/pomoc'\)/u)
  assert.doesNotMatch(zamawiarkaSource, /ZamawiarkaPomocView|nowyWidok.*pomoc/u)
  assert.match(routerSource, /resolveHelpArticleAccess/u)
  assert.match(routerSource, /to\.name === 'PomocArtykul'/u)
  const terminalTopic = topics.find(topic => topic.id === 'czas-pracy-terminale-qr')
  assert.deepEqual(terminalTopic?.access, ['can_manage_work_time_qr_terminals'])
  assert.match(terminalTopic?.body || '', /Zablokuj/u)
})

test('pomoc o instalacji rozdziela instrukcję pracownika i zarządzanie zaproszeniami', async () => {
  const topicsDirectory = resolve('src/help/topics')
  const files = (await readdir(topicsDirectory)).filter(file => file.endsWith('.md'))
  const modules = Object.fromEntries(await Promise.all(files.map(async file => [
    `./topics/${file}`,
    await readFile(resolve(topicsDirectory, file), 'utf8')
  ])))
  const topics = createHelpCatalog(modules)
  const employeeTopic = topics.find(topic => (
    topic.id === 'instalacja-i-aktywacja-urzadzenia'
  ))
  const managerTopic = topics.find(topic => (
    topic.id === 'zaproszenia-na-urzadzenia-pracownikow'
  ))

  assert.deepEqual(employeeTopic?.access, ['authenticated'])
  assert.equal(canAccessHelpTopic(employeeTopic, context()), true)
  assert.match(employeeTopic?.body || '', /1\. Wybierz \*\*Skopiuj link zaproszenia\*\*/u)
  assert.match(employeeTopic?.body || '', /2\. Dodaj aplikację do ekranu głównego/u)
  assert.match(employeeTopic?.body || '', /4\. Wybierz \*\*Użyj linku zaproszenia\*\* i wklej ten sam niewykorzystany link/u)
  assert.match(employeeTopic?.body || '', /Safari i aplikacja uruchomiona z ikonki przechowują dostęp, sesję i lokalny PIN osobno/u)
  assert.match(employeeTopic?.body || '', /\*\*Użyj linku zaproszenia\*\*/u)
  assert.match(employeeTopic?.body || '', /ten sam niewykorzystany link/u)
  assert.match(employeeTopic?.body || '', /Jeśli masz już konto, zaloguj się hasłem/u)
  assert.match(employeeTopic?.body || '', /\*\*Mam już konto\*\*/u)

  assert.deepEqual(managerTopic?.access, ['can_manage_employees'])
  assert.equal(canAccessHelpTopic(managerTopic, context()), false)
  assert.equal(canAccessHelpTopic(managerTopic, context({
    permissions: { can_manage_employees: true }
  })), true)
  assert.equal(canAccessHelpTopic(managerTopic, context({
    principal: ACCESS_PRINCIPALS.OWNER
  })), true)
  assert.match(managerTopic?.body || '', /przygotuj nowe zaproszenie/u)
  assert.match(managerTopic?.body || '', /Nie musisz automatycznie odłączać wcześniej zatwierdzonego urządzenia/u)
})

test('pomoc o kopii danych jest dostępna wyłącznie właścicielowi', async () => {
  const topicsDirectory = resolve('src/help/topics')
  const files = (await readdir(topicsDirectory)).filter(file => file.endsWith('.md'))
  const modules = Object.fromEntries(await Promise.all(files.map(async file => [
    `./topics/${file}`,
    await readFile(resolve(topicsDirectory, file), 'utf8')
  ])))
  const topics = createHelpCatalog(modules)
  const backupTopic = topics.find(topic => topic.id === 'kopia-danych-aplikacji')

  assert.deepEqual(backupTopic?.access, ['owner'])
  assert.equal(canAccessHelpTopic(backupTopic, context({
    principal: ACCESS_PRINCIPALS.OWNER
  })), true)
  assert.equal(canAccessHelpTopic(backupTopic, context({
    permissions: {
      can_manage_roles: true,
      can_manage_employees: true,
      can_manage_schedule: true
    }
  })), false)
  assert.match(backupTopic?.body || '', /nie obejmuje bieżącego koszyka/iu)
  assert.match(backupTopic?.body || '', /nie jest pełną kopią usług Firebase/iu)
  assert.match(backupTopic?.body || '', /pracowników, profile uprawnień i ich przypisania/iu)
  assert.match(backupTopic?.body || '', /Konta logowania i hasła nie są usuwane ani odtwarzane/iu)
  assert.match(backupTopic?.body || '', /Dostęp pracowników zostaje unieważniony/iu)
  assert.doesNotMatch(backupTopic?.body || '', /profile uprawnień[\s\S]*tylko informacją/iu)
  assert.match(backupTopic?.body || '', /W nowym środowisku osobno przygotuj konta logowania/iu)
  assert.match(backupTopic?.body || '', /numer/u)
})

test('pomoc o grupach pracowniczych opisuje dezaktywację bez sugerowania usunięcia', async () => {
  const topicsDirectory = resolve('src/help/topics')
  const files = (await readdir(topicsDirectory)).filter(file => file.endsWith('.md'))
  const modules = Object.fromEntries(await Promise.all(files.map(async file => [
    `./topics/${file}`,
    await readFile(resolve(topicsDirectory, file), 'utf8')
  ])))
  const topic = createHelpCatalog(modules).find(
    item => item.id === 'grupy-pracownicze'
  )

  assert.equal(topic?.title, 'Grupy pracownicze')
  assert.equal(topic?.category, 'Ustawienia')
  assert.deepEqual(topic?.access, ['can_manage_employees'])
  assert.match(topic?.body || '', /Ustawienia → Grupy pracownicze/u)
  assert.match(topic?.body || '', /przy zapisywaniu grafiku do PDF/u)
  assert.match(topic?.body || '', /Grupa nie jest usuwana/u)
  assert.match(topic?.body || '', /Dotychczasowe przypisania pracowników pozostają/u)
})

test('pomoc o profilach uprawnień opisuje zakres i ochronę własnego profilu', async () => {
  const topicsDirectory = resolve('src/help/topics')
  const files = (await readdir(topicsDirectory)).filter(file => file.endsWith('.md'))
  const modules = Object.fromEntries(await Promise.all(files.map(async file => [
    `./topics/${file}`,
    await readFile(resolve(topicsDirectory, file), 'utf8')
  ])))
  const topic = createHelpCatalog(modules).find(
    item => item.id === 'profile-uprawnien'
  )

  assert.equal(topic?.title, 'Profile uprawnień')
  assert.equal(topic?.category, 'Ustawienia')
  assert.deepEqual(topic?.access, [
    'can_manage_roles',
    'can_manage_employees'
  ])
  assert.match(topic?.body || '', /Jeden profil może być przypisany kilku osobom/u)
  assert.match(topic?.body || '', /Nie możesz edytować profilu przypisanego do Twojego konta/u)
  assert.match(topic?.body || '', /zarówno jego obecny, jak i nowy profil/u)
  assert.match(topic?.body || '', /Właściciel restauracji może zarządzać wszystkimi profilami/u)
  assert.match(topic?.body || '', /Przypisane osoby/u)
  assert.match(topic?.body || '', /Zmień profil/u)
  assert.match(topic?.body || '', /Aktywne konta nie wymagają ponownego zapraszania/u)
  assert.match(topic?.body || '', /Zmiana profilu osoby z oczekującym zaproszeniem unieważnia to zaproszenie/u)
})

test('pomoc Czasu pracy opisuje własną i zespołową rejestrację oraz wymaga dostępu podstawowego', async () => {
  const topicsDirectory = resolve('src/help/topics')
  const files = (await readdir(topicsDirectory)).filter(file => file.endsWith('.md'))
  const modules = Object.fromEntries(await Promise.all(files.map(async file => [
    `./topics/${file}`,
    await readFile(resolve(topicsDirectory, file), 'utf8')
  ])))
  const topic = createHelpCatalog(modules).find(item => item.id === 'czas-pracy')

  assert.equal(topic?.title, 'Czas pracy')
  assert.deepEqual(topic?.access, ['can_use_work_time'])
  assert.match(topic?.body || '', /Czas pracy → Start\/Stop/u)
  assert.match(topic?.body || '', /Wybierz \*\*START\*\*/u)
  assert.match(topic?.body || '', /Po zakończeniu wybierz \*\*STOP\*\*/u)
  assert.match(topic?.body || '', /wymaga połączenia z internetem/u)
  assert.match(topic?.body || '', /skontaktuj się z managerem/u)
  assert.match(topic?.body || '', /nie wymaga kodu QR/u)
  assert.match(topic?.body || '', /Zarządzanie obecnością zespołu/u)
  assert.match(topic?.body || '', /nie aktywowały jeszcze konta/u)
  assert.match(topic?.body || '', /kto wykonał operację i z jakiego źródła/u)
  assert.match(topic?.body || '', /Anulowany wpis pozostaje widoczny/u)
  assert.match(topic?.body || '', /nie jest wliczany do sumy godzin/u)
  assert.doesNotMatch(topic?.body || '', /Pokaż anulowane/u)
  assert.match(topic?.body || '', /nie wymagają powodu/u)

  const teamTopic = createHelpCatalog(modules).find(item => item.id === 'czas-pracy-zespol')
  assert.deepEqual(teamTopic?.access, [
    'can_manage_team_work_time',
    'can_correct_work_time'
  ])

  const qrTopic = createHelpCatalog(modules).find(item => item.id === 'czas-pracy-kod-qr')
  assert.deepEqual(qrTopic?.access, ['can_display_work_time_qr'])
  const terminalsTopic = createHelpCatalog(modules).find(item => item.id === 'czas-pracy-terminale-qr')
  assert.deepEqual(terminalsTopic?.access, ['can_manage_work_time_qr_terminals'])
  assert.match(qrTopic?.body || '', /kod jest krótkotrwały/iu)
  assert.match(qrTopic?.body || '', /nie jest niepodważalnym dowodem/iu)
  assert.match(teamTopic?.body || '', /Aktualnie w pracy/u)
  assert.match(teamTopic?.body || '', /nie gwarantuje fizycznego pobytu/u)
  assert.match(teamTopic?.body || '', /Zakończ obecność/u)
  assert.match(teamTopic?.body || '', /Edytuj obecność/u)
})

test('pomoc opisuje tworzenie, uzupełnianie i publikowanie grafiku zgodnie z interfejsem', async () => {
  const topicsDirectory = resolve('src/help/topics')
  const files = (await readdir(topicsDirectory)).filter(file => file.endsWith('.md'))
  const modules = Object.fromEntries(await Promise.all(files.map(async file => [
    `./topics/${file}`,
    await readFile(resolve(topicsDirectory, file), 'utf8')
  ])))
  const topics = createHelpCatalog(modules)
  const pdfTopic = topics.find(topic => topic.id === 'eksport-grafiku-pdf')
  const creationTopic = topics.find(topic => topic.id === 'tworzenie-grafiku')
  const fillingTopic = topics.find(
    topic => topic.id === 'uzupelnianie-i-publikowanie-grafiku'
  )
  const availabilityTopic = topics.find(
    topic => topic.id === 'wprowadzanie-dyspozycji'
  )
  const availabilityPeriodsTopic = topics.find(
    topic => topic.id === 'okresy-dyspozycji'
  )
  const demandModelsTopic = topics.find(
    topic => topic.id === 'modele-zapotrzebowania'
  )
  const generatorSettingsTopic = topics.find(
    topic => topic.id === 'ustawienia-generatora'
  )
  const employmentProfilesTopic = topics.find(
    topic => topic.id === 'profile-zatrudnienia'
  )

  assert.equal(pdfTopic?.title, 'Zapisywanie i drukowanie grafiku PDF')
  assert.deepEqual(pdfTopic?.access, ['can_manage_schedule'])
  assert.match(pdfTopic?.body || '', /jedną lub kilka grup/u)
  assert.match(pdfTopic?.body || '', /Opcja \*\*Wszyscy\*\* obejmuje także osoby bez przypisanej grupy/u)
  assert.match(pdfTopic?.body || '', /Nieobsadzone wakaty pojawiają się tylko przy opcji \*\*Wszyscy\*\*/u)
  assert.doesNotMatch(pdfTopic?.body || '', /chwili eksportu|Filtr wybiera osoby/u)
  assert.deepEqual(fillingTopic?.access, ['can_manage_schedule'])
  assert.match(
    fillingTopic?.body || '',
    /W kalendarzu zmian i kalendarzu dyspozycji możesz wyszukać pracownika/u
  )
  assert.match(
    fillingTopic?.body || '',
    /Strzałka rozwija całą listę bez otwierania klawiatury telefonu/u
  )
  assert.match(fillingTopic?.body || '', /opcja \*\*Wszyscy\*\*/u)
  assert.equal(topics.some(topic => [
    'grupy-w-eksporcie-pdf',
    'wakaty-w-eksporcie-pdf',
    'kolejnosc-i-strony-pdf'
  ].includes(topic.id)), false)

  assert.equal(creationTopic?.title, 'Tworzenie grafiku')
  assert.deepEqual(creationTopic?.access, ['can_manage_schedule'])
  assert.match(creationTopic?.body || '', /\*\*Grafik → Grafiki\*\*/u)
  assert.match(creationTopic?.body || '', /\*\*Wstrzymaj\*\*/u)
  assert.match(creationTopic?.body || '', /termin przyjmowania dyspozycji upłynie/u)
  assert.match(
    creationTopic?.body || '',
    /jednym lub kilkoma przygotowanymi okresami dyspozycji/u
  )
  assert.match(creationTopic?.body || '', /ilu pracowników, na jakich stanowiskach i w jakich godzinach/u)
  assert.match(
    creationTopic?.body || '',
    /Wybierz osobno \*\*Datę od\*\* i \*\*Datę do\*\*/u
  )
  assert.match(
    creationTopic?.body || '',
    /Nowy formularz nie podpowiada zakresu automatycznie/u
  )
  assert.match(
    creationTopic?.body || '',
    /Wyczyszczenie jednej z dat usuwa wybór zamkniętych dni/u
  )
  assert.match(creationTopic?.body || '', /\*\*Przygotuj dane generatora\*\*/u)
  assert.match(creationTopic?.body || '', /\*\*Utwórz grafik\*\*/u)
  assert.match(
    creationTopic?.body || '',
    /\/pomoc\/okresy-dyspozycji/u
  )
  assert.equal(availabilityTopic?.title, 'Wprowadzanie dyspozycji')
  assert.deepEqual(availabilityTopic?.access, ['can_view_schedule'])
  assert.match(availabilityTopic?.body || '', /Skontaktuj się z managerem|kontakt z managerem/ui)
  assert.match(
    availabilityTopic?.body || '',
    /Domyślnie każdego dnia masz ustawione „Mogę cały dzień”/u
  )
  assert.match(availabilityTopic?.body || '', /czerwonymi pasami/u)
  assert.match(availabilityTopic?.body || '', /„Prośba o wolne” nie jest blokowana/u)
  assert.match(availabilityTopic?.body || '', /Wpis managera ma pierwszeństwo/u)
  assert.match(availabilityTopic?.body || '', /„Informacjach dodatkowych”/u)
  assert.match(availabilityTopic?.body || '', /\*\*E\*\* — nadrzędna dyspozycja/u)
  assert.match(availabilityTopic?.body || '', /\*\*N\*\* — do dyspozycji dodano notatkę/u)
  assert.equal(availabilityPeriodsTopic?.title, 'Okresy dyspozycji')
  assert.deepEqual(
    availabilityPeriodsTopic?.access,
    ['can_manage_schedule']
  )
  assert.match(
    availabilityPeriodsTopic?.body || '',
    /\*\*Grafik → Dyspozycje → Okresy dyspozycji\*\*/u
  )
  assert.match(
    availabilityPeriodsTopic?.body || '',
    /\*\*Otwórz dyspozycje\*\*/u
  )
  assert.match(availabilityPeriodsTopic?.body || '', /\*\*Wstrzymaj\*\*/u)
  assert.match(
    availabilityPeriodsTopic?.body || '',
    /\*\*Zapisz i wstrzymaj\*\*/u
  )
  assert.match(
    availabilityPeriodsTopic?.body || '',
    /Nie musisz usuwać ani ponownie otwierać okresu po zmianie zespołu/u
  )
  assert.match(
    availabilityPeriodsTopic?.body || '',
    /Nowy\s+pracownik po otrzymaniu dostępu widzi otwarty okres/u
  )
  assert.match(
    availabilityPeriodsTopic?.body || '',
    /\*\*Usuń dyspozycje managera\*\*/u
  )
  assert.match(
    availabilityPeriodsTopic?.body || '',
    /Własne dyspozycje pracownika[\s\S]*ponownie zaczynają obowiązywać/u
  )
  assert.match(
    availabilityPeriodsTopic?.body || '',
    /Dodanie pracownikowi stanowiska nie usuwa jego wcześniejszych dyspozycji/u
  )
  assert.match(
    availabilityPeriodsTopic?.body || '',
    /Grafiki utworzone wcześniej pozostają bez\s+zmian/u
  )
  assert.match(
    availabilityPeriodsTopic?.body || '',
    /Listę \*\*Dni wyłączonych z dyspozycji\*\* możesz zmienić w szkicu, podczas\s+otwartego okresu i po jego wstrzymaniu/u
  )
  assert.match(
    availabilityPeriodsTopic?.body || '',
    /Dotychczasowe wpisy pracowników i managera pozostają zachowane/u
  )
  assert.match(
    availabilityPeriodsTopic?.body || '',
    /nie oznacza, że lokal jest nieczynny/u
  )
  assert.match(
    availabilityPeriodsTopic?.body || '',
    /Po pierwszym otwarciu nazwa, model zapotrzebowania oraz daty \*\*od–do\*\* są\s+zablokowane/u
  )
  assert.match(
    availabilityPeriodsTopic?.body || '',
    /W selektorze dni wybierz \*\*Zapisz\*\*, aby przenieść wybór do formularza/u
  )
  assert.match(
    availabilityPeriodsTopic?.body || '',
    /\*\*Wyjdź\*\* zamyka formularz\s+bez zapisywania/u
  )
  assert.match(
    availabilityPeriodsTopic?.body || '',
    /\*\*Zapisz i otwórz ponownie\*\*/u
  )
  assert.match(
    availabilityPeriodsTopic?.body || '',
    /\*\*Otwórz mimo nieobsadzonych\*\*/u
  )
  assert.match(
    availabilityPeriodsTopic?.body || '',
    /Szablon modelu zapotrzebowania pozostaje/u
  )
  assert.match(
    availabilityPeriodsTopic?.body || '',
    /Nie usuwa przypisanego\s+zapotrzebowania/u
  )
  assert.match(
    availabilityPeriodsTopic?.body || '',
    /\/pomoc\/wprowadzanie-dyspozycji/u
  )
  assert.doesNotMatch(
    availabilityPeriodsTopic?.body || '',
    /snapshot|backend|dokument|warstwa/ui
  )
  assert.equal(demandModelsTopic?.title, 'Modele zapotrzebowania')
  assert.deepEqual(demandModelsTopic?.access, ['can_manage_schedule'])
  assert.match(
    demandModelsTopic?.body || '',
    /\*\*Grafik → Modele zapotrzebowania\*\*/u
  )
  assert.match(demandModelsTopic?.body || '', /\*\*Utwórz pusty szablon\*\*/u)
  assert.match(demandModelsTopic?.body || '', /\*\*Powiel istniejący szablon\*\*/u)
  assert.match(demandModelsTopic?.body || '', /\*\*\+ Dodaj stanowisko\*\*/u)
  assert.match(demandModelsTopic?.body || '', /\*\*Liczbę osób\*\*/u)
  assert.match(
    demandModelsTopic?.body || '',
    /Dotychczasowe ustawienia wybranych dni zostaną wtedy zastąpione/u
  )
  assert.match(
    demandModelsTopic?.body || '',
    /nie zmienia zapotrzebowania w okresach, które zostały już\s+otwarte, ani w istniejących grafikach/u
  )
  assert.match(
    demandModelsTopic?.body || '',
    /Modelu używanego przez okres dyspozycji nie można usunąć/u
  )
  assert.match(
    demandModelsTopic?.body || '',
    /\/pomoc\/okresy-dyspozycji/u
  )
  assert.doesNotMatch(
    demandModelsTopic?.body || '',
    /snapshot|backend|dokument|kolekcja|warstwa/ui
  )
  assert.equal(generatorSettingsTopic?.title, 'Ustawienia generatora')
  assert.deepEqual(generatorSettingsTopic?.access, ['can_manage_schedule'])
  assert.match(
    generatorSettingsTopic?.body || '',
    /\*\*Grafik → Ustawienia → Reguły generatora automatycznego\*\*/u
  )
  assert.match(
    generatorSettingsTopic?.body || '',
    /\*\*Zarządzanie grafikiem i dyspozycyjnością pracowników\*\*/u
  )
  assert.match(
    generatorSettingsTopic?.body || '',
    /nie\s+daje dostępu do zarządzania zespołem ani profilami uprawnień/u
  )
  assert.match(
    generatorSettingsTopic?.body || '',
    /Do ustawień wejdziesz z menu \*\*Grafik → Ustawienia\*\*/u
  )
  assert.doesNotMatch(
    generatorSettingsTopic?.body || '',
    /Ustawienia aplikacji → Ustawienia Grafiku/u
  )
  assert.match(generatorSettingsTopic?.body || '', /\*\*Twarda zasada\*\*/u)
  assert.match(generatorSettingsTopic?.body || '', /\*\*Sugestia\*\*/u)
  assert.match(generatorSettingsTopic?.body || '', /\*\*Wyłączona\*\*/u)
  assert.match(
    generatorSettingsTopic?.body || '',
    /\*\*Uwzględniaj profile zatrudnienia\*\*/u
  )
  assert.match(generatorSettingsTopic?.body || '', /\*\*Uwzględniaj\*\*/u)
  assert.match(generatorSettingsTopic?.body || '', /\*\*Ignoruj\*\*/u)
  assert.match(generatorSettingsTopic?.body || '', /\*\*Minimum dla generatora\*\*/u)
  assert.match(
    generatorSettingsTopic?.body || '',
    /poniżej minimum nie otrzyma automatycznego przydziału[\s\S]*\*\*Ignoruj\*\*/u
  )
  assert.match(
    generatorSettingsTopic?.body || '',
    /Samo uzupełnienie celu\s+godzinowego nie jest wystarczającym powodem/u
  )
  assert.match(
    generatorSettingsTopic?.body || '',
    /nie gwarantuje najlepszego możliwego\s+układu/u
  )
  assert.match(
    generatorSettingsTopic?.body || '',
    /\/pomoc\/profile-zatrudnienia/u
  )
  assert.match(
    generatorSettingsTopic?.body || '',
    /\/pomoc\/uzupelnianie-i-publikowanie-grafiku/u
  )
  assert.doesNotMatch(
    generatorSettingsTopic?.body || '',
    /snapshot|backend|dokument|kolekcja|warstwa/ui
  )
  assert.doesNotMatch(
    generatorSettingsTopic?.body || '',
    /przerw.*generator|generator.*przerw/ui
  )

  assert.equal(employmentProfilesTopic?.title, 'Profile zatrudnienia')
  assert.deepEqual(
    employmentProfilesTopic?.access,
    ['can_manage_employees', 'can_manage_schedule']
  )
  assert.match(
    employmentProfilesTopic?.body || '',
    /\*\*Ustawienia → Profile zatrudnienia\*\*/u
  )
  assert.match(employmentProfilesTopic?.body || '', /\*\*Docelowa liczba godzin\*\*/u)
  assert.match(employmentProfilesTopic?.body || '', /\*\*Okres rozliczeniowy\*\*/u)
  assert.match(
    employmentProfilesTopic?.body || '',
    /Jeden tydzień jest liczony\s+od poniedziałku do niedzieli/u
  )
  assert.match(
    employmentProfilesTopic?.body || '',
    /jeden miesiąc obejmuje miesiąc kalendarzowy/u
  )
  assert.match(employmentProfilesTopic?.body || '', /\*\*Dopuszczalne odchylenie od celu\*\*/u)
  assert.match(employmentProfilesTopic?.body || '', /\*\*Maksymalna liczba godzin dziennie\*\*/u)
  assert.match(employmentProfilesTopic?.body || '', /\*\*Maksymalna liczba godzin tygodniowo\*\*/u)
  assert.match(employmentProfilesTopic?.body || '', /\*\*Przerwa między zmianami\*\*/u)
  assert.match(employmentProfilesTopic?.body || '', /\*\*Odpoczynek tygodniowy\*\*/u)
  assert.match(employmentProfilesTopic?.body || '', /\*\*Dni pracy z rzędu\*\*/u)
  assert.match(employmentProfilesTopic?.body || '', /\*\*Rotacja sobót i niedziel\*\*/u)
  assert.match(
    employmentProfilesTopic?.body || '',
    /przedział prawidłowej realizacji celu/u
  )
  assert.match(
    employmentProfilesTopic?.body || '',
    /łącznie z granicami, jest dla generatora równie dobrym spełnieniem celu/u
  )
  assert.doesNotMatch(
    employmentProfilesTopic?.body || '',
    /Dolna wartość jest\s+zapisywana, ale obecnie nie zmienia propozycji generatora/u
  )
  assert.match(
    employmentProfilesTopic?.body || '',
    /Przerwy są informacją organizacyjną/u
  )
  assert.match(
    employmentProfilesTopic?.body || '',
    /Nie wpływają na układanie grafiku, zliczanie\s+godzin ani ostrzeżenia/u
  )
  assert.doesNotMatch(
    employmentProfilesTopic?.body || '',
    /wliczana do czasu pracy|przyszłego rejestratora/ui
  )
  assert.match(
    employmentProfilesTopic?.body || '',
    /przelicza tylko:[\s\S]*docelową liczbę godzin[\s\S]*dopuszczalnego odchylenia[\s\S]*maksimum godzin tygodniowo/u
  )
  assert.match(
    employmentProfilesTopic?.body || '',
    /\/pomoc\/ustawienia-generatora/u
  )
  assert.doesNotMatch(
    employmentProfilesTopic?.body || '',
    /snapshot|backend|dokument|kolekcja|warstwa/ui
  )
  assert.match(
    creationTopic?.body || '',
    /\/pomoc\/uzupelnianie-i-publikowanie-grafiku/u
  )

  assert.equal(fillingTopic?.title, 'Uzupełnianie i publikowanie grafiku')
  assert.deepEqual(fillingTopic?.access, ['can_manage_schedule'])
  assert.match(fillingTopic?.body || '', /ocenę kompetencji od 1 do 5 gwiazdek/u)
  assert.match(fillingTopic?.body || '', /zielony oznacza „Mogę”/u)
  assert.match(fillingTopic?.body || '', /podzielić na 2, 3 lub 4 części/u)
  assert.match(
    fillingTopic?.body || '',
    /części są pokazane obok siebie w kolejności godzinowej/u
  )
  assert.match(fillingTopic?.body || '', /\*\*Wstaw i podziel zmianę\*\*/u)
  assert.match(
    fillingTopic?.body || '',
    /Część pasująca do pracownika zostanie mu przypisana, a pozostała część pozostanie wakatem/u
  )
  assert.match(fillingTopic?.body || '', /Wcześniejsze przypisania automatyczne zostaną przeliczone/u)
  assert.match(fillingTopic?.body || '', /\*\*Zastosuj propozycję\*\*/u)
  assert.match(fillingTopic?.body || '', /\*\*Publikacja do\*\*/u)
  assert.match(fillingTopic?.body || '', /\*\*Rozszerz publikację\*\*/u)
  assert.match(fillingTopic?.body || '', /\/pomoc\/eksport-grafiku-pdf/u)
  assert.equal(
    searchHelpTopics(topics, 'podziel zmianę')[0]?.topic.id,
    'uzupelnianie-i-publikowanie-grafiku'
  )
})

test('temat ustawień Zamawiarki opisuje słowniki i wymaga zarządzania towarami', async () => {
  const topicsDirectory = resolve('src/help/topics')
  const files = (await readdir(topicsDirectory)).filter(file => file.endsWith('.md'))
  const modules = Object.fromEntries(await Promise.all(files.map(async file => [
    `./topics/${file}`,
    await readFile(resolve(topicsDirectory, file), 'utf8')
  ])))
  const topics = createHelpCatalog(modules)
  const settingsTopic = topics.find(topic => topic.id === 'ustawienia-zamawiarki')
  const zamawiarkaSource = await readFile(resolve('src/views/ZamawiarkaView.vue'), 'utf8')

  assert.equal(settingsTopic?.title, 'Ustawienia Zamawiarki')
  assert.equal(settingsTopic?.category, 'Zamawiarka')
  assert.deepEqual(settingsTopic?.access, ['can_edit_products'])
  assert.match(settingsTopic?.body || '', /## Hurtownie/u)
  assert.match(settingsTopic?.body || '', /## Magazyny/u)
  assert.match(settingsTopic?.body || '', /## Jednostki miary \(JM\)/u)
  assert.match(settingsTopic?.body || '', /## Kiedy zamawiane/u)
  assert.match(settingsTopic?.body || '', /Każdemu towarowi możesz przypisać kilka opcji/u)
  assert.match(settingsTopic?.body || '', /## Kategorie towarów/u)
  assert.match(settingsTopic?.body || '', /Jeden towar może należeć do kilku kategorii/u)
  assert.match(settingsTopic?.body || '', /## Kto zamawia/u)
  assert.match(settingsTopic?.body || '', /nie są kontami pracowników i nie nadają uprawnień/u)
  assert.doesNotMatch(settingsTopic?.body || '', /automatycz/u)
  assert.match(
    zamawiarkaSource,
    /zamawiarkaView === 'ustawienia' && hasPerm\('can_edit_products'\)/u
  )
})

test('temat bazy towarów opisuje rzeczywiste filtry, PDF i formularz', async () => {
  const topicsDirectory = resolve('src/help/topics')
  const files = (await readdir(topicsDirectory)).filter(file => file.endsWith('.md'))
  const modules = Object.fromEntries(await Promise.all(files.map(async file => [
    `./topics/${file}`,
    await readFile(resolve(topicsDirectory, file), 'utf8')
  ])))
  const topics = createHelpCatalog(modules)
  const productsTopic = topics.find(
    topic => topic.id === 'towary-baza-i-dodawanie-towaru'
  )
  const settingsTopic = topics.find(topic => topic.id === 'ustawienia-zamawiarki')
  const zamawiarkaSource = await readFile(resolve('src/views/ZamawiarkaView.vue'), 'utf8')
  const appSource = await readFile(resolve('src/App.vue'), 'utf8')

  assert.equal(productsTopic?.title, 'Towary — baza i dodawanie towaru')
  assert.deepEqual(productsTopic?.access, ['can_edit_products'])
  assert.equal(canAccessHelpTopic(productsTopic, context({
    permissions: { can_edit_products: true }
  })), true)
  assert.equal(canAccessHelpTopic(productsTopic, context({
    permissions: { can_view_zamawiarka: true }
  })), false)
  assert.match(productsTopic?.body || '', /hurtowni, magazynu i kategorii/u)
  assert.match(productsTopic?.body || '', /aktualnie widocznych, przefiltrowanych towarów aktywnych/u)
  assert.match(productsTopic?.body || '', /nie zamówienie z koszyka/u)
  assert.match(productsTopic?.body || '', /\*\*Kiedy zamówienie\*\*/u)
  assert.match(productsTopic?.body || '', /Towar może należeć do kilku kategorii/u)
  assert.match(productsTopic?.body || '', /Brak ceny netto lub stawki VAT oznacza towar jako niekompletny/u)
  assert.match(productsTopic?.body || '', /Towary bez numeru znajdują się na końcu listy/u)
  assert.match(productsTopic?.body || '', /Jeśli kilka towarów ma ten sam numer, są ułożone alfabetycznie/u)
  assert.match(productsTopic?.body || '', /nie oblicza tej różnicy automatycznie/u)
  assert.match(
    productsTopic?.body || '',
    /\[«Ustawienia Zamawiarki»\]\(\/pomoc\/ustawienia-zamawiarki\)/u
  )
  assert.match(productsTopic?.body || '', /np\. `2,5`, aby umieścić towar między pozycjami 2 i 3/u)
  assert.ok(settingsTopic)
  assert.equal(sanitizeHelpLink('/pomoc/ustawienia-zamawiarki'), '/pomoc/ustawienia-zamawiarki')
  assert.match(zamawiarkaSource, /title="Generuj PDF"/u)
  assert.match(zamawiarkaSource, /aria-label="Dodaj towar"/u)
  assert.match(zamawiarkaSource, /Pozycja wyświetlania w zrób zamówienie/u)
  assert.match(appSource, /activeFilteredTowary = filteredTowary\.value\.filter\(item => item\.active !== false\)/u)
  assert.match(appSource, /if \(aValid && bValid\) return aOrder - bOrder/u)
})

test('tematy zamówień opisują rzeczywisty koszyk, rejestr i składanie zamówienia', async () => {
  const topicsDirectory = resolve('src/help/topics')
  const files = (await readdir(topicsDirectory)).filter(file => file.endsWith('.md'))
  const modules = Object.fromEntries(await Promise.all(files.map(async file => [
    `./topics/${file}`,
    await readFile(resolve(topicsDirectory, file), 'utf8')
  ])))
  const topics = createHelpCatalog(modules)
  const registerTopic = topics.find(topic => topic.id === 'rejestr-zamowien')
  const cartTopic = topics.find(topic => topic.id === 'koszyk')
  const orderingTopic = topics.find(topic => topic.id === 'skladanie-zamowienia')

  for (const topic of [registerTopic, cartTopic, orderingTopic]) {
    assert.deepEqual(topic?.access, ['can_create_orders'])
    assert.equal(canAccessHelpTopic(topic, context({
      permissions: { can_create_orders: true }
    })), true)
    assert.equal(canAccessHelpTopic(topic, context({
      permissions: { can_view_zamawiarka: true }
    })), false)
  }

  assert.match(registerTopic?.body || '', /zapisane podczas tworzenia PDF/u)
  assert.match(registerTopic?.body || '', /Nie tworzy przy tym drugiego wpisu/u)
  assert.doesNotMatch(registerTopic?.body || '', /przechowywan.*PDF/u)

  assert.match(cartTopic?.body || '', /ilość większą od zera/u)
  assert.match(cartTopic?.body || '', /aktualnych filtrów/u)
  assert.match(cartTopic?.body || '', /nie jest zapisywana jako stały towar/u)
  assert.match(cartTopic?.body || '', /## Wartość koszyka/u)
  assert.match(cartTopic?.body || '', /nie zwiększa żadnej z sum/u)
  assert.match(cartTopic?.body || '', /Wybierz \*\*Rozwiń\*\*/u)

  assert.match(orderingTopic?.body || '', /\*\*Zamówienia — Złóż zamówienie\*\*/u)
  assert.match(orderingTopic?.body || '', /\*\*ZRÓB ZAMÓWIENIE\*\*/u)
  assert.match(orderingTopic?.body || '', /\*\*Kiedy zamawiane\*\*/u)
  assert.match(orderingTopic?.body || '', /Aplikacja nie odejmuje automatycznie/u)
})

test('artykuł zachowuje zapytanie i wraca do wyników zamiast menu głównego', async () => {
  const articleSource = await readFile(resolve('src/views/HelpArticleView.vue'), 'utf8')
  const listSource = await readFile(resolve('src/views/HelpView.vue'), 'utf8')

  assert.match(articleSource, /query:\s*query\.value \? \{ q: query\.value \} : \{\}/u)
  assert.match(articleSource, /highlight-query="query"/u)
  assert.match(articleSource, /watch\(hasAccess/u)
  assert.match(listSource, /consumeHelpScrollPosition/u)
  assert.match(listSource, /helpScrollContainer\.value\?\.scrollTop/u)
  assert.match(listSource, /helpScrollContainer\.value\.scrollTop = scrollY/u)
})

test('topbary pomocy pozostają nad lokalnie przewijaną treścią', async () => {
  const articleSource = await readFile(resolve('src/views/HelpArticleView.vue'), 'utf8')
  const listSource = await readFile(resolve('src/views/HelpView.vue'), 'utf8')

  for (const source of [listSource, articleSource]) {
    assert.match(source, /height:\s*calc\(100dvh - 40px\)/u)
    assert.match(source, /overflow-y:\s*auto/u)
    assert.match(source, /position:\s*sticky/u)
    assert.match(source, /top:\s*0/u)
    assert.match(source, /z-index:\s*20/u)
    assert.match(source, /background:\s*#ffffff/u)
    assert.match(source, /env\(safe-area-inset-top\)/u)
  }
})
