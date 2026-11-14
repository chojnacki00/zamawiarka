---
id: kopia-danych-aplikacji
title: Kopia danych aplikacji
category: Ustawienia
order: 90
access: owner
---
# Co obejmuje kopia

Kopia zapisuje dane Zamawiarki, rejestr zamówień oraz dane potrzebne do działania Grafiku. Obejmuje między innymi towary, ustawienia zamawiania, pracowników, profile uprawnień i ich przypisania, profile zatrudnienia, modele zapotrzebowania, dyspozycje oraz grafiki robocze i opublikowane.

Kopia nie obejmuje bieżącego koszyka, Rentowności menu, kont logowania, PIN-ów, zatwierdzonych urządzeń, sesji, zaproszeń ani powiadomień. Nie jest pełną kopią usług Firebase.

# Tworzenie kopii

Przejdź do **Ustawienia aplikacji → Kopia danych aplikacji** i wybierz **Utwórz kopię**. Potwierdź hasło właściciela. Zapisz pobrany plik w bezpiecznym miejscu.

# Przywracanie

Wybierz **Wybierz plik do przywrócenia** i potwierdź hasło właściciela. Aplikacja najpierw sprawdzi cały plik i wszystkie powiązania.

Podsumowanie pokazuje, co zostanie dodane, zmienione lub usunięte. Moduły, których nie ma w pliku, pozostają bez zmian. Usunięcia wymagają osobnego potwierdzenia.

Przywrócenie odtwarza pokazane dane Zamawiarki i Grafiku. Jeśli plik zawiera pracowników, przywraca także profile uprawnień i ich przypisania oraz usuwa z tych modułów rekordy nieobecne w kopii.

Kopia przywraca dane pracowników, profile uprawnień i ich przypisania. Dostęp pracowników zostaje unieważniony. Po sprawdzeniu ich uprawnień wyślij nowe zaproszenia.

Konta logowania i hasła nie są usuwane ani odtwarzane. Dostęp właściciela pozostaje zachowany. Kopia nie przywraca członkostw, PIN-ów, urządzeń, sesji, zaproszeń ani powiadomień.

Przed rozpoczęciem zostanie pobrana dodatkowa kopia aktualnych danych. Ten plik pozwala odtworzyć dane, ale nie przywraca ważności dawnych sesji ani zatwierdzonych urządzeń. Podczas przywracania nie edytuj Zamawiarki ani Grafiku na innym urządzeniu.

# Przerwana operacja

Każde przywracanie ma własny numer. Jeśli operacja zostanie przerwana, aplikacja pokaże jej stan i przycisk odzyskania danych sprzed rozpoczęcia. Jeżeli unieważnianie dostępu pracowników już się rozpoczęło, cofnięcie danych nie przywróci starych sesji ani urządzeń. Pracownicy nadal będą potrzebowali nowych zaproszeń. Nie rozpoczynaj kolejnego przywracania, dopóki poprzednia operacja nie zostanie zakończona lub cofnięta.

W nowym środowisku osobno przygotuj konta logowania i urządzenia. Odtworzone przypisania profili nie przyznają dostępu bez nowego zaproszenia i aktywacji urządzenia.
