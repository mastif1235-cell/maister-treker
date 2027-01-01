# Storage ownership

This registry documents ownership; it does not migrate, clear, or rename existing data.

| Storage | Key / database | Owner | Purpose | Retention | Secret |
|---|---|---|---|---|---|
| localStorage | `settings` | settings-core | Preferences and device integration settings | Persistent | No plaintext `tgBotToken`/`syncHmacSecret` since v91.28: secrets live in the IndexedDB vault (settings-secrets-vault). Legacy plaintext fallback remains only while IndexedDB/WebCrypto are unavailable, until migration completes on a later start |
| localStorage | `shifts` | storage-orchestration | Shift presentation cache | Persistent | No |
| localStorage | `deletedTickets` | tickets-domain | Recoverable ticket trash | Persistent | No |
| localStorage | `naryadQueue` | storage-orchestration | Dispatcher draft orders | Persistent | May contain personal data |
| localStorage | `ticketDraft` | ticket-editor-domain | Unsaved ticket draft | Temporary | Personal data |
| IndexedDB masterTrackerTickets/tickets | `ticketDraftRescueV1` | ticket-editor-domain | Emergency draft or tombstone when localStorage is unavailable; newest snapshot is read for recovery and full backup | Temporary | Personal data |
| localStorage | `dailyMastersDefault` | ticket-editor-domain | Daily crew choice | Daily | No |
| localStorage | `pendingTicketsFallback` | ticket-state-storage | Emergency copy after IndexedDB write failure | Until successful durable write | Personal data |
| localStorage | `pendingShiftsFallback` | storage-orchestration | Emergency copy of shifts after a localStorage write failure | Until successful durable write | No |
| localStorage | `mtSavedDiagnosticsV1` | tools-domain | Saved diagnostics | Persistent | Personal/network data |
| localStorage | `mtNetworkPointsV1` | tools-domain | Network points and local photo references | Persistent | Personal/network data |
| localStorage | `mtToolsCalculatorDraftV1` | tools-domain | Tools diagnostic draft | Temporary | Personal data |
| localStorage | `mtOfflineAreasV1` / `mtOfflineAreaBoundsV1` | tools-domain | Offline area UI metadata / legacy read compatibility | Persistent | No |
| localStorage | `mtOfflineMapMetaV1` / `mtOfflineMapModeV1` | offline-map-storage | Active PMTiles slot metadata and mode | Persistent | No |
| localStorage | `mtOfflineMapDownloadV1` | offline-map-storage / offline-map-downloader | Flushed byte checkpoint, inactive slot, map/object identity/version/hash/HTTP validators; no file bytes, signed URLs or auth tokens | Until completion/deletion | No |
| localStorage | `mt-maptiler-key-v1` | maptiler-local-config | Device-local MapTiler BYOK key | Persistent | Yes; excluded from exports |
| localStorage | `mt-map-layer-v1` | maptiler-local-config | Selected online layer | Persistent | No |
| localStorage | `mt-single-writer-lease-v1` | single-writer-lock | Expiring fallback writer lease | Temporary lease | No |
| localStorage | `appLockThrottleV1` | security-lock | Failed-unlock throttling | Security state | No password |
| localStorage | `dailyBackupIndex`, `externalDailyBackupDate` | backup | Backup index and reminder date | Persistent/daily | No |
| localStorage | `cleanupReminderMonth`, `tgMonthlyReportMonth` | orchestration/Telegram | Monthly idempotency markers | Monthly | No |
| IndexedDB | `masterTrackerTickets` / `tickets` / `all` | ticket-storage | Canonical tickets | Persistent | Personal data |
| IndexedDB | `masterTrackerPhotos` / `photos` | photo-storage | Local photo bytes | Persistent | Personal data |
| IndexedDB | `masterTrackerBackups` / `daily` | backup-storage | Daily snapshots, non-extractable backup-password vault records (`__backupPasswordKeyV1`/`__backupPasswordSecretV1`) and settings-secrets vault records (`__settingsSecretsKeyV1`/`__settingsSecretsV1`, owner: settings-secrets-vault) | Persistent/rotating | Yes (encrypted) |
| IndexedDB | `maisterTrackerSync` / `journal` / `state-v1` | sync-journal-storage | Durable sync mutations and conflicts | Persistent | Personal data |
| OPFS | `master-tracker-offline-maps/map-a.pmtiles`, `map-b.pmtiles` | offline-map-storage | A/B-installed offline map | Persistent | No |

`sessionStorage` currently has no production-owned keys. Unknown or legacy browser-storage keys are deliberately preserved. There is no namespace-wide `clear()` operation or automatic cleanup migration.

The automatic offline-map downloader writes directly to the inactive A/B slot
in a dedicated browser worker. `mt-offline-map-write-v1` is an exclusive Web Lock
shared with manual import and map deletion, not a ticket/DB lock. The journal is
written only after OPFS `flush()`. On resume, bytes after the last journalled
checkpoint are truncated; the active slot is never truncated. Only a completely
verified file is published by one `mtOfflineMapMetaV1` write. Failed downloads
and failed integrity checks retain the old active map. Archives/journal are not
part of ticket backup or sync; the shell caches code, never PMTiles. See
[offline map setup and Android checks](OFFLINE_MAP_DOWNLOAD.md).

### Аварійна копія заявок
Власник — js/ticket-state-storage.js. Після підтвердженого читання pendingTicketsFallback v2 містить rows, changes (попередня версія лише для змінених ID, null для створення) і необов’язковий intentId. Старі масиви читаються без припущень про видалення. За розбіжності можна вибрати версію або відкласти рішення до наступного запуску. Після успішної транзакції завершується відповідний запис журналу, потім прибирається копія. Відновлення не створює повторної відправки.

### Межа повної копії
Ліміт включно становить 120 МіБ для JSON у UTF-8 до шифрування разом із фото. Перевищення зупиняє експорт до передавання. Дата й файл останньої підтвердженої копії лишаються незмінними. Це окрема перевірка від обмежень одного фото та розміру файлу.

У v92.45+ обмеження 120 МіБ стосується JSON v1. [Велика копія MTB2](LARGE-BACKUP.md) використовує зашифровані тимчасові файли OPFS mt-backup-v2/local.mtbackup і drive.mtbackup. Власник — js/backup-system.js. Окремий запис __monthlyPrivateDriveBackupV1 у masterTrackerBackups містить зашифрований стан передавання і відкладеного очищення трьох останніх підтверджених автоматичних місяців (v92.46); ручні й старі непозначені резервні копії зберігаються. Дані відновлення в журналі охоплюють попередні кошик, наряди, обидві чернетки та перелік доданих ключів фото. Номер схеми IndexedDB не змінюється.

### Незавершені мітки кабелю
Опціональний масив заявки `cablePendingMeasurements` зберігає ID, початкову мітку, тип, кількість волокон (якщо відомо), час. Немає метражу або оплати. Під час завершення запис переноситься в `cableMeasurements` з тим самим ID. Чернетка, повний JSON заявки та зашифрована копія зберігають обидва масиви; порожній масив передається після завершення або видалення.

Самостійна початкова мітка (без заявки) — `settings.cableMeterPendingHistory`: ID, start, kind, fiberCount, recordedAt; без метражу та оплати, у резервних копіях налаштувань. Завершення одночасно прибирає незавершений запис і додає замір з тим самим ID у `settings.cableMeterHistory`.

Мова лічильника кабелю: `settings.cableMeterVoiceLanguage` (ru-RU/uk-UA, default ru-RU), звичайне налаштування у повній копії. Пакети офлайн-розпізнавання лишаються в окремому кеші.

### Паспорт багатоквартирного будинку

`settings.homePassports` — масив окремих приватних карток (місто, вулиця, номер будинку, entrances, access, point, entry, note, updatedAt, необов’язкові geoLat/geoLng, photoKeys (до 6 фото в IndexedDB)); квартир, заявок і фінансів не змінює. Довідник «Будинки» у Компасі та Інструментах (місто → вулиця → будинок; прямий пошук; однозначні назви з довідника) містить адреси з принаймні однією явно вказаною квартирою за заявками або наявним паспортом. Квартири за заявками не підтверджують поточний стан підключення; окремо позначається лише наявність заявки підключення. Спільний для всіх квартир; точна нормалізована адреса або однозначний явний аліас довідника; неоднозначні відповідності не об’єднуються. Картка паспорта, її приватні примітки й фото зберігаються локально та входять до повних зашифрованих копій. Окремо діє автозаповнення координат. Позначка «З адреси» означає, що точка могла перейти з паспорта будинку або попередніх заявок. Якщо залишити її у формі, після збереження це геолокація заявки. Вона може потрапити в особисту Google Sheets, приватний Telegram-архів, прямий MCP та повний текстовий експорт. Щоб не передавати точку, видаліть геолокацію у формі перед збереженням. Сам паспорт до диспетчерського звіту не додається. Не зберігати секретні коди та паролі. Старі копії без поля його не перезаписують.

### Зв’язок адреси з вузлом

`settings.addressNodeLinks` — локальні явні зв’язки адрес із ID наявного об’єкта типу «Вузол» (див. `docs/NODE-DIRECTORY.md`), також у повній зашифрованій копії. Нові заявки вузла мають необов’язкові nodeWorkPointId/nodeWorkLabel та поточний networkPointIds; тип «Інше» сумісний зі звітами.

Карта: один маркер багатоквартирного будинку за однозначною ідентичністю довідника; явна точка паспорта має пріоритет над історичними координатами квартир, які залишаються незмінними. Маркер відкриває квартири паспорта. Фото паспорта входять до повного зашифрованого архіву; щоденні файли без фото містять лише посилання. Скасування редагування не видаляє старі фотографії.

У кандидата чернетка містить необов’язковий orderId. Локальна черга резервує pendingTicketId перед записом заявки. Після підтвердження локального запису або повного читання на старті той самий ID переходить у ticketId. Повтор перевіряє наявність заявки. Відмова від форми очищає допоміжну чернетку діагностики.

## v92.67 · Відновлення після збою

- Зміни кошика проходять через одну чергу. Спочатку фіксується копія з trashId і trashPending, потім робочий список і журнал синхронізації. Під час повного читання writer звіряє намір з активним записом і чергою. Непідтверджені видалення не підлягають очищенню за строком. Під час відновлення новий UUID отримує restoredFromTrashId. Час старого запису придатний лише для однозначного пошуку.
- Читач із застарілим станом має заново завантажити дані перед записом. Локальна фіксація і підтвердження віддаленого сервісу незалежні.
- Додавання зображення оновлює чернетку після запису фото. За невідомого власника фізичне видалення відкладається. Пошкоджений JSON чернетки зберігається у localStorage під mtDraftQuarantine: з часовим суфіксом. Карантин може містити персональні дані. Не публікувати його, не очищати автоматично. Якщо копіювання неможливе, зберегти оригінал.
- Під час міграції autoBackupSlots ключ legacy-<час> отримує суфікс за колізії. Перед видаленням джерела потрібні читання результату та публікація індексу. Відновлення каталогу читає лише ключі формату дат, legacy і pre-restore. Перед заміною даних перевіряється знімок відкату.

## v92.68 · Збережені суми та ставки

- Для закритої заявки джерелом обороту є `sum`. Базова ціна виклику `baseCallFee` та фактично нарахована `callFee` різні. Редактор порівнює фінансові поля з початковим записом, зберігає суму й ціни при зміні примітки. Поріг ремонту для нового розрахунку порівнюється в копійках.
- Для нових рядків гроші мають до двох знаків, кількість і метри до трьох. Межа вводу й суми заявки 100 000 000. Сума рядка в копійках дорівнює цілій частині від (тисячні кількості × копійки ціни + 500) / 1000. Підсумок складається з округлених рядків. Збережені значення в JSON лишаються в гривнях.
- `equipment[].qty` є кількістю для розрахунку, `consumption_qty` описує фізичну витрату. Явна `priceBasis: "batch"` означає одну ціну за партію. Без відомої ціни історичну суму зберігаємо, новий розрахунок вимагає підтвердженої ціни. У підключенні ONU включена у вартість. Фізичні заміри `cableMeasurements` не додаються до платних позицій `cables`.
- Ручний імпорт без відомої суми має `amountUnknown: true` та `sum: null`. Він позначений у звіті й виключений з грошового підсумку. Прапорець передається у `fullDataJson`. Таблиця Д відхиляє таку проєкцію до уточнення. Для змішаної оплати потрібен відомий розподіл, для безкоштовної роботи явний нуль.
- У JSON ідентичні копії одного String(id) згортаються. Розбіжності потребують явного рішення перед заміною локальної бази. Якщо записи описують одну роботу, скасуйте імпорт і звірте оригінал. Підтвердження окремого обліку створює окремі ідентифікатори. Кошик відновлює зв’язки `ticketIds` і `ticketId` у записі заявки з новим ID.
- Нові локальні зміни містять `hourlyRate` у гривнях за годину. Ставка нуль є відомою. Рядок без ставки показує оцінку за поточним налаштуванням. Місячна оплата округлюється один раз після сумування добутків, окремі рядки округлюються для показу. Для двох півгодин по 100,03 грн рядки показують по 50,02 грн, місяць 100,03 грн. Схема Sheets не передає ставку, локальну ставку того самого ID зберігаємо.
- Запуск не переписує давні заявки та зміни. Неповні архіви звіряти з первинними документами. Перевірки є в `tests/finance-9288.test.js` і `e2e/finance-9288.spec.js`.

## Знімки 9292

У js/ticket-state-storage.js після запису журналу звіряються ревізія й актуальний JSON. При відмінності первинний запис отримує свіжу копію. Знімки JSON після формування не редагувати. У js/sync-engine-core.js незмінені записи журналу спільні між станами під час attempt і ACK. Нові переходи мають копіювати дані перед зміною. За замовчуванням js/sync-engine-runtime.js скидає порядок ключів після кожного переходу. Формати IDB, відновлення та MTB2 збережено.

## Пароль абонента у 92.73

`js/subscriber-vault.js` захищає непорожнє поле `password` у заявках, кошику, чернетках (разом із rescue), pendingTicketsFallback, локальній частині журналу відновлення й внутрішніх знімках. AES-GCM-256 через Web Crypto, випадковий IV на 12 байтів, додаткові автентифіковані дані містять версію, призначення запису й ID за наявності. Ключ CryptoKey без експорту зберігається в masterTrackerTickets / tickets / __subscriberKeyV1. PIN не є ключем. Скрипти того ж походження, які мають доступ до профілю, потенційно можуть скористатися ключем. Решта бази, зокрема довільні нотатки та фото, цим механізмом не шифрується.

Під час відкриття вкладка з правом запису перевіряє зворотне розшифрування перед заміною кожного старого запису. Для IndexedDB заміна й контрольне читання відбуваються в одній транзакції. Для localStorage перевіряється серіалізований запис перед атомарним setItem. Після переривання знову відкрийте застосунок у тому самому профілі. Новий або змінений пароль записується асинхронно. Аварійне завершення до підтвердження запису може залишити попередній стан.

Перед переходом закрийте інші вкладки та перевірте окрему захищену копію з паролями. У 9292 для цього потрібен зашифрований JSON із заявками. Старий MTB2 міг пропускати паролі. Не відкривайте мігровану базу старою версією. Не очищайте дані профілю. Без ключа локальні захищені поля не відновити, потрібна окрема копія з паролями. Telegram-архів не призначений для їх відновлення. Уже надіслані файли не змінюються.

Видалення завершених замірів з історії (9301): підтверджений вибір прибирає мітки з відповідної заявки та самостійне джерело з налаштувань, не змінюючи платні рядки кабелю, суму чи саму заявку. Збереження джерела перед оновленням заявки унеможливлює повторну появу вільного запису; при незбереженій чернетці або неоднозначному власнику видалення блокується.

## v92.79

У сховищі заявок ключі `__committedReportsV1` (ID, версія, дія і ціль) та `__committedDraftV1` (ідентифікатор запису) оновлюються в транзакції з відповідним знімком. Перший очищається після передачі черзі з перевіркою версії. Другий допомагає відрізнити вже записану чернетку від нової правки. Відновлення перевіряє також ID заявки та вміст включно з фото.
Локальний `mtShiftUnsent:` позначає офлайн-звіт за місяць і чат. Значення pending в `mtShiftTelegram:` означає невідомий результат надсилання. Прив’язки Telegram не переносяться з резервної копії.
