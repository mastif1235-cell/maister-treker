# Майстер-Трекер — робочі правила для агентів

Особистий offline-first PWA для монтажника. Працюй лише в цьому репозиторії; не змішуй його з тестовими копіями чи іншими застосунками. Перед змінами перевір гілку, стан Git і відкривай тільки файли, потрібні для завдання.

## Карта коду
- `README.md` — запуск і загальні правила; `docs/ARCHITECTURE.md` — архітектура і межі; `docs/STORAGE.md` — власники сховищ і формати даних. Для деталей звертайся до цих документів, не перечитуй увесь репозиторій.
- `index.html`, `styles.css` — інтерфейс; `app.js` — основний стан, навігація й оркестрація; `js/` — модулі функцій. Порядок classic scripts є частиною контракту.
- Масова аварія: `js/ticket-form-domain.js` (модель), `js/ticket-editor-domain.js` (редактор). Сумісний запис «Інше» з додатковим `massIncident`; звичайне «Інше» незмінне.
- Заявки: `js/ticket-editor-domain.js` (чернетки, автозбереження при згортанні), `js/tickets-bindings.js`; диктування: `js/ticket-voice.js` (локальні правила й безпечне уточнення — `docs/VOICE-DICTATION.md`); адресний довідник: `docs/STAGE2_ADDRESSBOOK.md`.
- Зміни, наряди й локальне збереження: `js/storage-orchestration.js`, `js/ticket-state-storage.js` (аварійна копія і звірка при запуску); синхронізація: `js/sync-transport.js`, `js/sync-journal-storage.js`, `js/sync-full-push.js`.
- Великі файли MTB2 — `js/backup-blocks.js`, `js/backup-writer.js`, `js/backup-system.js`, `js/monthly-drive-backup.js`, `drive-backup-worker/`. Автоочищення підтверджених щомісячних копій — /retention у Worker, правила безпеки й формат, перевірки та локальний пакет для телефона — `docs/LARGE-BACKUP.md`.
- Бекапи: `js/backup-storage.js`, реєстр у `docs/STORAGE.md`; секрети: `js/settings-secrets-vault.js`.
- Карти: `js/map-marker-renderer.js`, `js/offline-map-storage.js`, `js/offline-map-download-core.js`, `docs/OFFLINE_MAP_DOWNLOAD.md`; зберігай MapLibre та Leaflet fallback.
- AI: `mcp/`, `docs/AI-PROVIDERS.md`; зовнішні інтеграції — опційні, звичайна робота не залежить від AI чи мережі.
- PWA: `sw.js`, `manifest.json`, `runtime-proof.json`; зміни runtime повинні узгоджувати shell, кеш, хеші й версію. `tests/`, `package.json`, `scripts/run-unit-tests.cjs` — локальні перевірки.

## Обмеження та перевірки
- Зберігай заявки, зміни, фото, точки, черги, чернетки, резервні копії та сумісність старих форматів. Не змінюй PIN/біометрію без окремого завдання.
- Не чіпай реальні Google Sheets, GAS, Telegram, Drive, R2, секрети чи production для тестів. Використовуй вигадані дані й чистий локальний профіль; не публікуй особисті дані чи токени.
- Не запускай GitHub Actions/віддалений CI, не зливай і не публікуй реліз без окремого дозволу власника. Не підвищуй версію заради документації. Не змінюй тести так, щоб приховати реальний дефект.
- Локальні тести і збірка — Node.js 22. Після зміни runtime онови версію й виконай `node scripts/build-startup.cjs`, перевір `node scripts/build-startup.cjs --check`. Починай з мінімального `git diff --check`, локальних цільових тестів і синтаксису змінених JS. Повна перевірка за потреби: `npm run test:unit`, `npm run test:e2e`; браузерні перевірки — локально. Android/Ulefone перевіряй окремо, не видавай симуляцію за реальний пристрій.

## Документація
Після кожної правки перевір цю карту. Якщо змінилися файл, шлях, відповідальність модуля, команди, формат даних або інтеграція, онови `AGENTS.md` та відповідні `README.md`/`docs/` у тому самому наборі змін. Не дублюй докладні специфікації; залишай короткі актуальні посилання. У підсумку повідом, що реально перевірено і що залишилось неперевіреним.
