# Eksport grafiku do PDF

Eksport korzysta z aktualnie zapisanej wersji roboczej grafiku i odbywa się
lokalnie w przeglądarce. Plik PDF nie jest przechowywany w Firebase.

## Pracownicy, grupy i kolejność

- Grupy są odczytywane według bieżącego przypisania pracowników w chwili
  eksportu.
- Wybór kilku grup tworzy jedną wspólną listę pracowników bez duplikatów.
- Kolejność pracowników pochodzi z kolejności zapisanej w konkretnym grafiku.
- Eksport opcji „Wszyscy” zawiera również wiersz „Nieobsadzone wakaty”.
- Eksport ograniczony do jednej lub kilku grup pomija nieobsadzone wakaty,
  ponieważ wakaty nie mają jednoznacznego przypisania do grup pracowniczych.

Filtr grup dotyczy pracowników, a nie stanowisk. Każdy pracownik ujęty w
eksporcie zachowuje wszystkie swoje zmiany z wybranego zakresu dat.

## Pobieranie i udostępnianie na iOS

Eksport grafiku wywołuje zapis pliku przez `jsPDF.save()`. Kod aplikacji nie
uruchamia dla tego eksportu Web Share API, nie dodaje tekstu ani adresu strony
do udostępniania. Bezpośrednie użycie systemowej akcji udostępniania z podglądu
Safari może dołączyć adres aktualnej strony obok pliku. Zapisanie PDF w aplikacji
Pliki i udostępnienie samego pliku omija to zachowanie systemowego podglądu.

Ostatnia korekta szerokości pól daty w modalu eksportu została sprawdzona
automatycznie przy szerokościach 320 i 375 px. Nadal wymaga potwierdzenia na
rzeczywistym iPhonie w Safari.
