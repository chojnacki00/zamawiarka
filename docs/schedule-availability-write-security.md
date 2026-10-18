# Bezpieczny zapis dyspozycji pracownika

## Przepływ zapisu

Pracownik zapisuje dyspozycję przez callable Function
`saveEmployeeAvailability`. Funkcja ponownie sprawdza uwierzytelnienie,
aktywne członkostwo, powiązany profil pracownika, zatwierdzoną sesję
urządzenia i otwarty dzień dyspozycji. Identyfikator pracownika wynika z
członkostwa, a nie z danych przesłanych przez klienta.

W jednej transakcji funkcja odczytuje aktualne dyspozycje, zapisany model
zapotrzebowania i wersję dnia. Następnie sprawdza wpływ całego żądania na
obsadę i zapisuje wszystkie wskazane dni albo nie zapisuje żadnego. Reguły
Firestore nie pozwalają pracownikowi zapisywać tych dokumentów bezpośrednio.
Manager zachowuje istniejący zapis z ostrzeżeniem i możliwością świadomego
pominięcia ograniczenia.

## Koszt i ograniczenia

Funkcja ma `minInstances: 0`, `maxInstances: 2`, współbieżność `4`, pamięć
256 MiB i limit 30 sekund. Jedno wywołanie obejmuje maksymalnie 31 dni.
Każdy zapis czyta profil dostępu, sesję urządzenia, aktywnych pracowników,
dokumenty dni, wersje i dyspozycje dla wybranych dat. Transakcja może zostać
automatycznie ponowiona przy konflikcie równoległych zapisów, więc liczba
odczytów może wzrosnąć. Te ograniczenia zmniejszają ryzyko kosztowe, ale nie
gwarantują zerowego rachunku.

Funkcja nie tworzy dokumentów, które uruchamiałyby ją ponownie, nie ma
włączonych automatycznych ponowień zdarzeń i nie zawiera pętli triggerów.

## Kolejność przyszłego wdrożenia do projektu testowego

Nie używać domyślnego aliasu projektu. Po zakończeniu testów lokalnych:

1. Wdrożyć callable Function:

   `firebase deploy --only functions:saveEmployeeAvailability --project gasteomanager---test`

2. Wdrożyć klienta testowego korzystającego z funkcji:

   `firebase deploy --only hosting --project gasteomanager---test`

3. Po sprawdzeniu nowego klienta wdrożyć reguły blokujące bezpośredni zapis:

   `firebase deploy --only firestore:rules --project gasteomanager---test`

Po wdrożeniu reguł starsza wersja PWA nie ominie kontroli. Jej bezpośredni
zapis zostanie odrzucony; użytkownik musi odświeżyć lub ponownie otworzyć
aplikację, aby korzystać z nowej funkcji. Wdrożenia Functions, Hostingu i
reguł są osobnymi operacjami. Nie wymagają wdrożenia indeksów ani Storage.
