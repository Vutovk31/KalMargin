# KalMargin

Статический калькулятор маржинальности. Продолжение существующего PR [#2](https://github.com/Vutovk31/KalMargin/pull/2); состояние выпуска — **кандидат, выпуск заблокирован**. См. [инженерный отчёт](docs/PRODUCTION_STABILIZATION.md).

Для разработки: Node.js 24, npm, Python 3. Для независимой проверки частной реальной выгрузки дополнительно openpyxl 3.1.5 (`python3 -m pip install openpyxl==3.1.5`).

```sh
npm ci
npm run lint
npm test
npm run build
npx playwright install --with-deps chromium
npm run test:e2e
npm start
```

На машине с установленным Chromium можно задать `PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/chromium`. E2E сами запускают собранный `dist/` на порту 8765; занятый порт — ошибка, чужой сервер не переиспользуется. `npm start` обслуживает исходники на порту 8000. Для развёртывания нужен весь `dist/`, а не один index.html; модульный Worker требует HTTP(S), не file://. В production используйте HTTPS и защитные HTTP-заголовки. Сборка ничего не публикует.

Частную реальную XLSX-выгрузку проверяют отдельно:

```sh
KALMARGIN_REAL_SAMPLE=/absolute/path/to/private-sample.xlsx npm run test:e2e
```

Без этой переменной три частных acceptance-теста явно пропускаются. Публичная CI выполняет синтетические тесты, а не приёмку двух реальных файлов. Частные файлы, трассы и отчёты с коммерческими суммами не коммитить и не загружать в публичные CI-артефакты. В репозитории только явно синтетические XLS/XLSX-фикстуры; `npm run fixtures` создаёт их заново.

Правила: целевая маржинальность по умолчанию **15%**, после сброса также 15%. Пользовательское значение сохраняется при выборе файла. Расчёт использует точные десятичные значения с максимум 6 знаками после запятой; лишняя точность отклоняется, не округляется. Поддерживаются запятая и пробелы-разделители. Цены/закупка ≤ 10¹², количество ≤ 10⁶; итоговые цены — числовые целые рубли ≥ 1 и ≤ floor(исходной цены). Цена ниже рубля блокирует весь рабочий экспорт. Закупка не округляется. Суммы и прибыль считаются точно с максимум 12 десятичными знаками и сохраняются в сводной XLSX как точные десятичные **текстовые** значения; конечная маржа отображается приблизительно (до 4 знаков), решение о достижимости цели принимает точное ядро. Уже утраченную Excel/IEEE-754 точность исходного числа восстановить невозможно.

Импорт: XLS/XLSX ≤ 5 МБ, ≤ 20 листов, ≤ 100 колонок и ≤ 10 000 строк данных; заголовок в первых 25 абсолютных строках. Выбор листа явный, если подходящих листов несколько. Формулы в обязательных данных/заголовках отклоняются даже при наличии кешированного значения; внешние ссылки не вычисляются. Пустая закупка не равна нулю. Дубли SKU предупреждают, не объединяются. Итоговые строки с кодом «Итого/Всего/Total» и пустым количеством исключаются с предупреждением. Непустые строки без кода блокируют экспорт. Числовой SKU с Excel-форматом `00000` сохраняет ведущие нули; утерянные в источнике нули восстановить нельзя.

Отклонения и ошибки можно искать по номеру/коду/причине. Результат ищется по SKU и фильтруется по недостижимой цели. Таблица показывает до 500 найденных позиций, экспорт — все проверенные позиции, достигающие своего порога маржи. Сводка и сравнение до/после считаются по этому же набору. Версия интерфейса 0.1.1: итоговая цена = max(1, ceil(закупка / (1 − цель/100))) + 1 ₽. Если цена с запасом превышает исходную цену, строка исключается. Позиции ниже порога или без запаса исключаются из XLSX/CSV/копирования без ручного подтверждения. Excel автоматически скачивается после успешного расчёта (можно отключить); кнопки Excel и буфера доступны сверху. Дубли и иные нетривиальные предупреждения требуют подтверждения; исключённые итоговые строки не блокируют экспорт. Расходы доставки/ТК, отсутствующие в исходной закупке, не учитываются. Изменение файла, цели или листа отменяет предыдущую обработку и аннулирует результат.

Диагностика JSON по умолчанию содержит версию/правила/время, количества, номера строк и коды ошибок без SKU, сумм и имени файла. Коммерческие данные и имя файла включаются отдельными флажками. Диагностика не заменяет рабочий экспорт. В CSV/TSV опасные префиксы SKU нейтрализуются апострофом, табуляция и переводы строк заменяются пробелами; в XLSX SKU остаётся строковой ячейкой без формулы. Это защитное преобразование следует учитывать при обратном импорте SKU из CSV/буфера.

Известные риски и обязательное обновление локального Excel-парсера: [vendor/README.md](vendor/README.md). Не вливать в main до выполнения оставшихся критериев.

Правила маржи (обновление 4 ноября 2026): для GIGANT и INFORCE используется максимум из пользовательской цели и 20%. Бренд определяется без учёта регистра по отдельному слову в «Название товара»/«Наименование» или колонке «Бренд»/«Торговая марка»/«Производитель». В файле должны присутствовать название или бренд: по одному SKU бренд восстановить нельзя. Цель для остальных товаров остаётся пользовательской (по умолчанию 15%). Невыполнимые позиции видны в таблице со статусом исключения; при отсутствии допустимых позиций кнопки рабочего экспорта отключены. Порог проверяется точной арифметикой, а не округлённым процентом в таблице. Копейки закупки сохраняются, итоговые единичные цены — только целые рубли.

Настройки экспорта: два независимых постоянных переключателя (автоскачивание по умолчанию включено, автоподтверждение предупреждений выключено). Сохраняются через localStorage данного браузера, не сбрасываются при новом расчёте. При отключении автоподтверждения для предупреждений доступно разовое согласие. Ошибки, недостижимая маржа и отсутствие защитного рубля не обходятся. При недоступности localStorage настройки работают только до перезагрузки.

Версия 0.1.2: режим компенсации расхождения с корпоративной системой. В интерфейсе по умолчанию запас 0,5 п.п. поверх индивидуального порога (до 99,99% суммарно) и прежний +1 ₽. Ядро без явно переданного запаса сохраняет прежний контракт. Запас настраивается 0–5 п.п. и сохраняется локально. Режим «Для импорта» по умолчанию выдаёт только код и целую цену, один лист без маржи и сводки; его можно отключить для прежнего формата. Причина пересчёта ERP и достаточность запаса не подтверждены без реального файла до/после; это контролируемая гипотеза, не гарантия. Запрет повышения цены и исключение непроходящих позиций сохранены.

Версия 0.1.3: совместимость корпоративного браузера. Версионированы связанные JS-модули и URL Worker; ошибки и этапы обработки видны рядом с кнопкой. При недоступности Worker файлы до 1 МБ читаются тем же валидатором в основном потоке (возможна краткая задержка интерфейса). Ошибки данных и тайм-аут Worker не обходятся; файлы больше 1 МБ требуют рабочего Worker. Добавлен FileReader fallback при отсутствии File.arrayBuffer. Формулы, запас и формат экспорта не изменены. Реальный корпоративный браузер/исходный файл в среде проверки недоступны.

## Действующие правила v0.1.4 (заменяют исторические правила +1 ₽ и запаса)
Цена = max(1, ceil(закупка / (1 − индивидуальная цель/100))). Ровно целая цена не увеличивается. Дополнительный рубль и запас в п.п. удалены. Запрет повышения исходной цены и минимумы 20% GIGANT/INFORCE сохранены; при невозможности обеих проверок строка исключается, в таблице показана требуемая цена. Восстановлен исходный Excel из двух листов, три колонки на первом; переключатель формата удалён. Старые сохранённые настройки запаса/формата игнорируются. Два переключателя автоматики сохранены. Новый фон на CSS, учитывает prefers-reduced-motion. Неизвестные расходы ТК и пересчёт ERP не гарантируются.

## v0.1.5: поправка базы маржи
В штатной выгрузке при нулевых скидках база = «Цена без скидки», поправка = «Цена со скидкой» − база. При уже применённой скидке допускается база = цена без скидки − скидка руб/ед., только при подтверждении исходной колонкой «Маржа товара» (допуск 0,01 п.п.). Неоднозначные строки блокируют экспорт, как другие ошибки данных. Новая целая цена = ceil(закупка/(1−цель/100)+поправка), с положительной базой и без повышения исходной цены. При отсутствии «Цена без скидки» сохраняется legacy-модель, видна доля строк с проверенной базой. Сводка маржи и прибыли считается без поправки, оборот — с поправкой. Это наблюдаемая модель, не утверждение о назначении сбора или неизменности правила ERP. Стандартный формат Excel, минимумы брендов, автоматика, локальность сохранены. Реальные коммерческие данные не включены в публичный репозиторий.

## v0.1.6 — обратная совместимость экспорта
Формула 0.1.5 сохранена. XLSX «Сводка» строго содержит исторические восемь строк; состав и порядок явно зафиксированы. priceOffsetTotal остаётся в расчёте, UI и диагностике, не выгружается в XLSX. Добавлен регрессионный тест структуры. Совместимость с корпоративным импортом подлежит практической проверке владельцем.

## v0.1.7 — восстановление исторического экспортера и ручной повторный импорт
Используется тело экспортера из коммита 1014502c5a95ff367c4406e674d0d85269fec3a3 с явно зафиксированной исторической сводкой. Обычная выгрузка не меняет формулу, состав допустимых строк и формат №75–79. При частичной выгрузке дополнительно доступен ручной Excel со всеми исходными строками в том же формате: исключённые позиции сохраняют исходную целую цену и фактическую маржу, в том числе ниже порога. Нельзя использовать этот режим при дробной исходной цене исключённой строки или разных ценах одного кода. Автоскачивание всегда обычное. Гипотеза о необходимости полного списка не подтверждена корпоративным импортом; реальные данные не публикуются.

## v0.2.0 candidate — History & Recovery
Separate branch, owner acceptance required. Calculation and standard XLSX contract unchanged from stable/v0.1.7 (only version/cache identifiers changed). Optional local IndexedDB history, off by default, 20 entries / 7 days / estimated 2 MiB payload cap; pruning on open/use/focus, not a background timer. Stores minimum normalized source fields including confidential unit costs and SKU; not raw workbooks or product names. Order number extracted from filename only. Disable purges saved entries; browser data clearing or shared-device access can affect history, no encryption at rest or cross-device sync. Recalculates and validates on restore; no automatic download, warnings require review as usual. Target remembered locally, reset restores 15%. Discount amount uses exact totals on exported rows. No network dependencies added. Storage errors isolated from ordinary export.

## v0.3.0 Workspace candidate
Separate experimental branch. New responsive branded interface; whole-order discount and margin estimate (excluded rows keep original prices); 2–5 scenario targets, explicit apply, manual export; batch 1–10 files processed sequentially, max 5 MiB/file and 20 MiB total, independent errors and per-file warning review, one XLSX per order. Batch multi-sheet files need single-order mode. Batch results live in memory until cleared/reload, opt-in history remains as in v0.2.0. No sales confirmation or remote analytics. No new network dependencies. Core and XLSX exporter only version changes. Fixed legacy browser test selectors to target diagnosis explicitly. Candidate requires full CI and owner field testing before production merge.

History overview totals saved calculations (including repeats), never confirmed sales. Batch inputs are locked while processing and can be cleared/cancelled. History warnings are regenerated on restore rather than stored.

## v0.3.1 candidate — Classic refinement
Restored the exact stable header and main-screen arrangement, retained classic red/white financial summary and refined light background, focus, buttons and supplementary cards. No dashboard navigation or dark summary. Minimum user-selectable target is 5% across single order, history recovery, batch and scenarios; GIGANT/INFORCE floor remains 20%. Core algorithm intentionally retains its historical input range for backward compatibility and tests; workspace policy is enforced before calculation. Scenario presets use 5 percentage point increments, editable, with relative whole-order price delta. No changes to XLSX writer except cache/version references. CI publishes a static test artifact after passing; requires a local HTTP server for running the multi-file build. Main and stable remain unchanged.

## v0.3.2 candidate — Classic red/white motion
Minimum ordinary target 10%, VMT GIGANT/INFORCE 20%, scenario increment stays 5 percentage points. Classic main layout and lower financial panel retained. Replace warm yellow/red gradient with white/light-grey background, subtle red diagonal accents and one slow transform-only CSS animation; respects reduced-motion. Duplicate Excel and clipboard actions at bottom share the same authorization, output and disabled state as top. Core/export logic unchanged apart from version/cache. Candidate only; corporate field acceptance still required.

## v0.3.3 — Visual Polish
Visual-only update: warm yellow, coral, pink and violet aurora gradients, two slow transform animations with reduced-motion support, opaque white cards and refined buttons, table and financial summary. No remote assets. HTML structure, calculation rules, 10%/20% floors, history, scenario comparison and export unchanged. Version/cache identifiers refreshed. No performance benchmark on corporate hardware or owner visual acceptance yet.

## v0.3.4 — Soft Aurora
Lightened base gradient and reduced opacity of five colored animated background accents by approximately 47–49%. White cards, visual layout, animation timing, functional logic and export preserved; version/cache identifiers refreshed.

## v0.3.5 — Section Navigation
Three glass navigation buttons: single discount, mass discounts, local history. Desktop sticky sidebar and responsive horizontal mobile navigation. Only one view visible at a time, initial view single, switches do not reset state or trigger exports. History opens automatically; restoring a calculation returns to the single view. The aurora background, calculations, export contracts and commercial-data storage policy are unchanged. Added browser navigation regression and adjusted existing history/batch tests to navigate explicitly.

## v0.3.6 — Order export names
Excel and CSV outputs use KalMargin_<order number> based on a unique order number in the source filename (NNNN-NNNNNN-NNNNN). Full-order export adds _все_строки. No unique order number: KalMargin_Заявка_0001, etc. A local counter is stored without commercial data; if storage fails, a timestamp-based identifier is used. Naming applies to single, automatic, bottom, batch and history exports. Workbook content unchanged.

## v0.3.7 — Protected brand floors
20% minimum for GIGANT, INFORCE, KENDO, GRIZZLY, AEG, RYOBI, KEYANG (KIANG), ATLET, VOLTFACE, and explicit VseInstrumenti.ru brand; recognized Cyrillic variants and confirmed KENDO SKU 33174768. Standard export retains whole-ruble ceiling and no increase. Manual full export blocks excluded protected brands. History rule version bumped: old records remain visible but require original source reimport because old history omitted ordinary brand/name data. Public brand membership is not a guarantee of corporate policy; no automatic expansion to other exclusive import brands. Corporate repricing remains unverified without original and applied XLSX.

## v0.3.8 — Batch parity and verified shortened price recovery
Full per-order batch result tables, financial metrics, scenario comparisons, Excel/CSV/clipboard. Same shared core and row presentation. For inconsistent original-price fields, recover only when independently reported margin confirms one unambiguous candidate. Unknown/ambiguous bases remain blocked. Old history needs source reimport due to rule change. Actual three reported XLS files unavailable.

Standalone HTML: KalMargin.html embeds the exact application and local XLSX library, plus a Blob worker. Open directly or via Pages. Local browser security policies may restrict workers/clipboard/storage; existing small-file fallback applies.

Online download: a dedicated Local version block beneath the sidebar navigation downloads KalMargin.html (one self-contained file); the offline page instead displays its local-version status.

## v0.3.9 — Offline boot recovery and batch export controls
Batch independent export switches, all-order download and grouped clipboard; per-order export format unchanged. Shortened filename with missing reported margin calculates with an explicitly assumed basis; standard exports still reject inconsistent price basis. Manual confirmation for the assumed basis is required even if ordinary warning auto-approval is enabled. No corporate margin guarantee without source margin. Rule-version change requires old history reimport.

Standalone is generated from the current modules on every `npm run build` (dist/KalMargin.html). The XLSX library is a base64 data script, not raw HTML script text; worker payload encoded, Blob created lazily. Both hosted and file:// offline browser regression are mandatory. Download via the sidebar link.

## v0.3.10 — Published offline file and first-open export hint
The committed root KalMargin.html is byte-checked against generated dist/KalMargin.html, because GitHub Pages serves the root branch, not CI dist. Versioned download URL. First-open export hint with dismiss and focus action; no automatic preference change. No calculation rule changes.

## v0.3.11 — Compact desktop visual revision
Widen desktop shell to 1560px, reduce header, card, input, dropzone, button and vertical whitespace. No global zoom; mobile layout remains unchanged. Display version 0.3.11; calculation engine/cache modules remain 0.3.10 unchanged. Offline HTML uses identical new markup/CSS and the original hashed scripts; CI asserts exact regenerated equality. Added 1662×900 viewport regression.
