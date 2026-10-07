# Dodawanie tematów pomocy

Każdy temat jest osobnym plikiem Markdown w `src/help/topics/`. Aplikacja
odnajduje pliki automatycznie — nie dopisuj importu ani pozycji w rejestrze.

## Szablon do skopiowania

```md
---
id: krotki-staly-identyfikator
title: Tytuł widoczny dla użytkownika
category: Zamawiarka
order: 10
access: can_view_zamawiarka
---
# Nagłówek artykułu

Krótki opis z **ważnym fragmentem**.

- Pierwszy krok.
- Drugi krok.
```

`id` zapisuj małymi literami, cyframi i myślnikami. Nie zmieniaj go po
opublikowaniu linków do artykułu. `order` ustala kolejność w kategorii.

Dozwolone kategorie:

- `Pierwsze kroki`
- `Zamawiarka`
- `Grafik`
- `Zespół i dostęp`
- `Ustawienia`

Dozwolone znaczniki `access`:

- `authenticated` — każdy zalogowany użytkownik;
- `can_view_zamawiarka` — przeglądanie i wyszukiwanie produktów;
- `can_create_orders` — koszyk, składanie zamówień i PDF zamówienia;
- `can_edit_products` — baza towarów i ustawienia Zamawiarki;
- `can_view_foodcost`, `can_edit_menu`;
- `can_view_schedule`, `can_manage_schedule`;
- `can_manage_roles`, `can_manage_employees`.

Kilka uprawnień rozdziel przecinkami. Temat będzie dostępny osobie mającej
co najmniej jedno z nich. Nieznany znacznik zatrzymuje build i nie publikuje
tematu jako ogólnodostępnego.

Markdown obsługuje nagłówki, akapity, listy, pogrubienie oraz bezpieczne linki
HTTP/HTTPS, `mailto:` i wewnętrzne ścieżki aplikacji. Surowy HTML oraz skrypty
nie są wykonywane.

Po dodaniu albo zmianie pliku trzeba uruchomić testy i zbudować aplikację.
Tematy są częścią klienta, dlatego stają się dostępne dopiero po zwykłym
wdrożeniu nowej wersji aplikacji. Nie wymagają Firebase, backendu ani zmian
reguł Firestore.
