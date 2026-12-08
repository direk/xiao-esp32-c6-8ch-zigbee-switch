# Zigbee OTA — wspólny firmware 2.4.0

Wydanie **2.4.0** zawiera jeden firmware i kontenery do bezpośredniej
aktualizacji obu wariantów 2.3.1. Pliki są załącznikami wydania na GitHubie;
publiczny indeks OTA dobiera odpowiedni nagłówek według imageType klienta.

## Jeden obraz, ustawienie anteny na urządzeniu

`xiao-8ch-v2.4.0.zigbee` zawiera wspólną aplikację dla anteny wewnętrznej
oraz zewnętrznej. O wyborze decyduje NVS `xiao_rf/selected`, nie nazwa obrazu.
Przy braku ustawienia wspólny firmware wybiera i zapisuje wewnętrzną.
Opcja Z2M `antenna` oraz komendy UART/USB `ANTENNA INTERNAL` i
`ANTENNA EXTERNAL` zapisują wybór i planują restart po 2 s. Zmiana anteny
nie zmienia imageType i nie wymaga innej binarki. Podczas OTA wybór anteny
jest blokowany; po zaplanowaniu restartu nie rozpoczyna się nowy transfer OTA.

## Bezpośrednie OTA z obu wariantów 2.3.1

Każdy stary klient sprawdza imageType, dlatego udostępniamy kontenery
zgodności z jego dotychczasowym typem. **Wszystkie zawierają tę samą aplikację
2.4.0**; nie ma mostu, drugiego transferu ani zachowania starego wyboru anteny.

| Klient przed aktualizacją | Kontener | Typ w nagłówku OTA |
|---|---|---|
| 2.3.1 wewnętrzny | `xiao-8ch-v2.4.0-from-internal.zigbee` | 0xC600 |
| 2.3.1 zewnętrzny | `xiao-8ch-v2.4.0-from-external.zigbee` | 0xC601 |
| Wspólny firmware | `xiao-8ch-v2.4.0.zigbee` | 0xC602 |

Nazwy from-internal/from-external opisują **klienta przed aktualizacją**,
a nie antenę wybraną po niej. Wersja we wszystkich plikach to **0x02040000**.
Po starcie aplikacja ma wersję 2.4.0 i reklamuje uniwersalny imageType C602.
Zwykły 2.3.1 nie ma zapisanego ustawienia anteny, więc po aktualizacji
urządzenie wybierze **wewnętrzną**, niezależnie od starego wariantu.
Sieć, bindingi i ustawienia kanałów nie są kasowane. Jeśli wewnętrzna nie
zapewni zasięgu, wybierz zewnętrzną lokalnie przez UART/USB: `ANTENNA EXTERNAL`.
Przy dalszych restartach i aktualizacjach stosowany jest już zapisany wybór 2.4.0.

Po aktualizacji podmień konwerter na **0.2.1**, zrestartuj Z2M i wykonaj
**Reconfigure**. Stary 2.3.1 nie obsługuje nowych atrybutów anteny. Dla 2.3.x
endpointy 1–24 i klaster klienta OTA na EP1 pozostają bez zmian, więc nie trzeba
usuwać urządzenia ani ponownie go parować. Już zainstalowana wersja 2.4.0
nie przyjmie ponownie 2.4.0 — klient akceptuje tylko nowszą wersję.

## Lokalny test bez publikacji

Zbuduj i spakuj obrazy:

```sh
python scripts/package_release.py --idf-path "$IDF_PATH" --sync-repository-ota
```

W `dist/` znajdziesz wszystkie trzy pliki z tabeli. Dla klienta 2.3.1 wybierz
w Z2M właściwy `*-from-internal.zigbee` lub `*-from-external.zigbee` i uruchom
**jedną aktualizację**. Nie wskazuj mu kontenera C602, bo stary klient go odrzuci.
Sam plik `.bin` nie jest aktualizacją Zigbee.

Możesz też użyć `dist/ota-index-local.json`: wpisy zawierają nazwy plików
zamiast przyszłych adresów GitHuba. Umieść wszystkie trzy obrazy w katalogu
rozwiązywanym przez Twoją konfigurację Z2M i wskaż ten indeks. Ścieżki dotyczą
maszyny/kontenera, na którym działa Z2M. Wszystkie wpisy oferują 2.4.0;
imageType dobiera tylko nagłówek. Po przejściu na wspólny firmware dalsze
aktualizacje korzystają z typu C602, niezależnie od wybranej anteny.

## Indeks aktualizacji

Docelowa konfiguracja pozostaje taka sama:

```yaml
ota:
  zigbee_ota_override_index_location: https://raw.githubusercontent.com/direk/xiao-esp32-c6-8ch-zigbee-switch/main/ota/index.json
```

Indeks wydania zawiera trzy kontenery tej samej wersji 2.4.0. Z2M dobiera
właściwy po imageType klienta. Jeśli masz własny indeks, połącz wpisy;
po zmianie konfiguracji zrestartuj Z2M. Przy przygotowywaniu przyszłych wydań
najpierw opublikuj załączniki, a następnie zaktualizuj indeks na głównej gałęzi.

Standardowe żądania MQTT:

```text
zigbee2mqtt/bridge/request/device/ota_update/check
{"id":"nazwa_xiao"}

zigbee2mqtt/bridge/request/device/ota_update/update
{"id":"nazwa_xiao"}
```

## USB: pierwsza instalacja lub starszy firmware 2.1.x

2.1.x nie ma OTA; wymaga bootloadera, nowej tablicy partycji, aplikacji i danych
wyboru slotu. Zrób lokalną kopię całej pamięci (zawiera prywatne dane sieci):

```sh
python -m esptool --chip esp32c6 --port PORT read_flash 0x0 0x400000 xiao-backup.bin
```

Do bezpośredniej instalacji USB użyj wspólnej aplikacji:

```sh
python -m esptool --chip esp32c6 --port PORT write_flash 0x0 bootloader.bin 0x8000 partition-table.bin 0x10000 application.bin 0x196000 ota-data-initial.bin
```

Na starym urządzeniu bez ustawienia anteny aplikacja wybierze wewnętrzną.
Potem możesz zmienić ją przez UART/USB/Z2M. Zachowany wybór zapisany już
przez nowy firmware ma pierwszeństwo przy kolejnych restartach/aktualizacjach.

**Nie wykonuj erase_flash na skonfigurowanym urządzeniu.** Osobne segmenty
nie nadpisują NVS i danych Zigbee. `firmware-factory.bin` jest do czystej
instalacji; nie używaj go do zachowującej dane migracji. Zestaw USB wybiera
slot ota_0; sam zapis aplikacji pod 0x10000 nie wystarczy, gdy aktywny jest ota_1.
Po wgrywaniu w trybie BOOT naciśnij sam RESET, jeśli program nie ruszył.

| Partycja | Adres | Rozmiar |
|---|---|---|
| NVS | 0x9000 | 24 KB |
| ota_0 | 0x10000 | 1536 KB |
| zb_storage | 0x190000 | 16 KB |
| zb_fct | 0x194000 | 4 KB |
| otadata | 0x196000 | 8 KB |
| ota_1 | 0x1a0000 | 1536 KB |

## Tożsamość OTA i zabezpieczenia

Producent **0x131B**, hardware version **1**, uniwersalny imageType **0xC602**.
Firmware akceptuje tylko nowszą wersję zgodnego producenta/typu/sprzętu;
nie obsługuje downgrade. Wersja kodowana jest major.minor.patch.0.
Kontenery zgodności C600/C601 zawierają dokładnie ten sam payload 2.4.0 co
kontener C602. Ich stare typy są wyłącznie sposobem dostarczenia aplikacji do
starych klientów; po uruchomieniu aplikacja korzysta już z C602.

OTA zapisuje nieaktywny slot bez zmiany bootloadera i partycji. ESP-IDF
sprawdza integralność aplikacji, a klient dodatkowo jej project_name i wersję.
Niekompletne obrazy, dodatkowe bajty i nieobsługiwane elementy są odrzucane.
Przerwanie transferu nie wybiera niedokończonego obrazu; bezczynność przez trzy
minuty przerywa zapis. Przed restartem zapisuje się konfiguracja i wysyłane są
Stop dla aktywnej regulacji. Transfer może trwać kilkadziesiąt minut;
przyciski działają podczas pobierania, podczas restartu występuje przerwa.

Bootloader ma rollback. Aplikacja potwierdza rozruch po 10 sekundach działania
lokalnej pętli Zigbee, także bez dostępnego koordynatora. Nie jest to pełny test
łączności radiowej ani funkcji; awaria przed potwierdzeniem pozwala wrócić do
poprzedniego slotu. Wybór anteny pozostaje zapisany przy rollbacku.

`INFO` przez USB/UART pokazuje wersję, protokół 4, antenę aktywną/zapisaną,
restart_pending oraz stan, slot i postęp OTA. `LOG 1` włącza logi danego portu;
domyślnie są wyłączone. Jeśli po wyborze anteny zniknie zasięg, użyj lokalnie
`ANTENNA INTERNAL` albo podłącz właściwą antenę zewnętrzną. RESET sieci i BOOT
nie kasują ustawienia anteny; pełne erase_flash je usuwa.

Źródła: [Z2M OTA](https://www.zigbee2mqtt.io/guide/usage/ota_updates.html),
[klient SDK 1.x](https://github.com/espressif/esp-zigbee-sdk/tree/release/v1.0/examples/esp_zigbee_ota/ota_client),
[ESP-IDF OTA](https://docs.espressif.com/projects/esp-idf/en/v5.4.2/esp32c6/api-reference/system/ota.html).
