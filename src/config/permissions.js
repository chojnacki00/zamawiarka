

export const PERMISSIONS_DICTIONARY = [
  {
    module: 'Zamawiarka',
    permissions: [
      { key: 'can_view_zamawiarka', label: 'Dostęp do Zamawiarki (podgląd towarów)' },
      { key: 'can_create_orders', label: 'Składanie zamówień (koszyk i PDF)' },
      { key: 'can_edit_products', label: 'Zarządzanie bazą towarów i ustawieniami' }
    ]
  },
  {
    module: 'Rentowność (Food Cost)',
    permissions: [
      { key: 'can_view_foodcost', label: 'Dostęp do Rentowności (podgląd)' },
      { key: 'can_edit_menu', label: 'Zarządzanie menu, cenami i recepturami' }
    ]
  },
  {
  module: 'Grafik',
  permissions: [
    {
      key: 'can_view_schedule',
      label: 'Dostęp do grafiku i własnej dyspozycyjności'
    },
    {
      key: 'can_manage_schedule',
      label: 'Zarządzanie grafikiem i dyspozycyjnością pracowników'
    }
  ]
 },

  {
    module: 'Zarządzanie Aplikacją',
    permissions: [
      {
        key: 'can_manage_roles',
        label: 'Zarządzanie uprawnieniami (tworzenie stanowisk)',
        description: 'Pozwala tworzyć i edytować profile w zakresie własnych uprawnień. Nie pozwala zmieniać własnego profilu.'
      },
      { key: 'can_manage_employees', label: 'Zarządzanie zespołem (konta i PIN)' }
    ]
  }
];

export const PERMISSION_KEYS = Object.freeze(
  PERMISSIONS_DICTIONARY.flatMap(module => (
    module.permissions.map(permission => permission.key)
  ))
)
