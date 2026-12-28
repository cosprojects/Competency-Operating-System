# Competency Operating System (COS)

AI-native платформа компетенций: карта профессий, компетенции, знания/навыки и учебные материалы.
MVP — слой сборки компетенций и ресурсной базы; диагностика и ИИ в runtime — следующий слой.

## Beta 1 — карта компетенций дизайнера

- Публикуется **13 профессий** (UX/UI, Product, Motion, Graphic, 3D, Интерьеры, Веб, Презентации,
  UX-исследования, Арт-дирекшн, Приложения, **AI native дизайнер**, **Гейм-дизайнер**). AI-слой публикуется как ядро только в
  AI native дизайнере (`publication.coreProfessionIds`, ADR-015); в остальных профессиях — `deferred-post-beta`.
- Гейм-дизайнер `it.game`: 5 разделов, 46 компетенций (30 общих + 16 игровых), 43 связи в публикации;
  игровой и жанровый слои добавлены 2026-11-13 (16 блоков, 96 тегов, 23 источника, 19 материалов), покрытие Beta — 93%.
- В модели **161 компетенция**, в публикации **157**, связей «профессия–компетенция» — **514**.
- Ресурсная база: **310 источников** (273 active; из них 112 — мониторинговые ссылки на AI-инструменты и обучающие ресурсы), **124 материала** в каталоге; в публичной сборке — 171 источник.
- Content gate: 514/616 связей опубликовано, 157/157 компетенций, 0 пробелов. `release:validate` — PASS. AI native дизайнер — 16 секций, 67 компетенций; гейм-дизайнер — 8 секций, 57 компетенций; у всех дизайнерских профессий — слои «Продуктовые и профессиональные навыки», «Общепрофессиональные навыки» и «Лидерство и развитие».
- Source review — AI-assisted (1 387 решений); человеческий spot-check основателя проведён 2026-11-09, остались некритичные расхождения. Манифест — `ready`.
- **«План»** — матрица компетенций и самооценка по грейдам для всех 13 профессий: выбор профессии и грейда, уровни 0–4, сильные стороны и разрывы, связь с «Изучаю». Это самооценка, не аттестация; LLM, цели и лид-режим не входят. `npm run matrix:validate` — проверка контента.
- **Рынок P0** — частота упоминаний требований в открытых вакансиях как контекст матрицы: свёрнутый блок в рейле профессии и строки в разрывах. Три сигнала без единого балла; СНГ, 3 профессии, 37 компетенций. См. `COS-REL-018`; реальный сбор только после legal-approved источников.

## Основной инструмент: агрегация по профессиям

`npm run aggregate` — единая точка входа, которая собирает ресурсную базу профессии и доводит её
до проверенного релизного контента:

```bash
# план без изменений
npm run aggregate -- --profession all

# применить, используя сохранённые журналы прогона (Brave не тратится)
npm run aggregate -- --profession all --write

# заново сходить в Brave и сразу записать
npm run aggregate -- --profession motion,uxui --fetch --write

# только источники для одной профессии, без release-сборки
npm run aggregate -- --profession motion --write --no-release
```

Что происходит по шагам:

1. `sources:expand` — официальные провайдеры (Brave Search, Wikipedia, GitHub; YouTube — API/RSS),
   скоринг кандидатов, LLM-ревью (`accept`/`confirm`/`reject`) и запись в `learning-sources/registry.json`.
2. `sources:repair` — blocked-источники отвязываются, `professionIds` расширяются по связям.
3. `model:sync` — связи «компетенция–источник» мержатся в `competency/model/competencies.json`.
4. `reviews:decide` — AI-assisted source review для публикационного gate.
5. `learning:map` / `learning:aggregate` — покрытие и открытые источники по профессиям.
6. `release:validate` / `release:build:draft` — gate и черновая сборка контента.

Журналы прогонов: `data/learning-sources/expansion-<profession>-<date>.json`; отчёт агрегации —
`data/aggregation/aggregate-<scope>-<date>.json`.

### Quality gate источников

- записываются только `accept` с `confidence ≥ 0.75`, заголовки-мусор (курсовые, дипломы, новости,
  вакансии) отсекаются;
- `--audit` проверяет HTTP-доступность; `planned`/`blocked` в публикацию не идут;
- домен, уже бывший в реестре, не дублируется — новый материал связывается с компетенцией;
- ручные операции: `sources:remove`, `sources:access`, `sources:provider-test`.

### Материалы в каталоге

Каталожные материалы (`catalog.materials`) проходят отдельный контур:

```bash
npm run materials:agent:queue -- --domain it --profession motion --per-competency 1 --classify
npm run materials:agent:review -- --domain it --profession motion
npm run materials:verify -- --domain it --profession motion --journal data/materials-agent/it-motion-queue.json
npm run materials:accept -- --journal data/materials-agent/it-motion-verified.json --min-relevance 0.7 --write
npm run materials:coverage -- --profession motion --report
npm run reviews:export
```

Неподтверждённые материалы показываются с бейджем «Подтвердить»: залогиненный пользователь
подтверждает или блокирует через модалку; пороги — доля от активных залогиненных (5% / 10%).
Правила приёмки — [`COS-REL-009`](docs/12-release/COS-REL-009-Materials-Review-and-Confirmation.md).

### Ежедневный добор материалов

Автоматизация добавляет **один материал в день** в самый дефицитный формат компетенции
(цель 2–5 на формат). По умолчанию — dry-run:

```bash
npm run materials:daily                 # план дня, сеть не тратится
npm run materials:daily -- --write      # один поиск + Pass E + приёмка одного материала
```

Алгоритм, ротация источников, cooldown и корнер-кейсы — [`COS-REL-010`](docs/12-release/COS-REL-010-Daily-Materials-Automation.md).
Ежедневный GitHub Actions выключен по умолчанию: включи переменную `MATERIALS_DAILY_ENABLED=true`
и секрет `DEEPSEEK_API_KEY`.

### Описания профессий и карточек

`npm run descriptions:agent` собирает информативные описания профессий, компетенций, знаний и навыков
из контекста блоков и источников, проверяет их валидатором и пишет в источники правды.
Входит в `npm run aggregate --write`; проверка без LLM — `npm run descriptions:validate`.
Подробности — [`COS-REL-011`](docs/12-release/COS-REL-011-Descriptions-Agent.md).

### Разборы знаний и навыков

`npm run guides:agent` ищет по каждому знанию и навыку источник в Brave (RU, EN — как запасной путь)
и пишет по нему подробный разбор из 3–5 разделов: что это, зачем в работе, как применять, пример,
на что обратить внимание. Разборы складываются в отдельный кластер
`src/methodology/v1/guides/content/it.json`, а `release:build` отдаёт его в `generated/guides.json`
и через `GET /api/guide` — в модалку знания/навыка.

```bash
npm run guides:agent -- --profession uxui --limit 2 --concurrency 2 --out data/guides/dry-run  # проверка ключей и качества
npm run guides:agent -- --profession all --all --skip-existing --concurrency 5                 # все профессии
npm run guides:agent -- --profession all --retry-no-data --concurrency 5                       # второй проход по no_data
npm run guides:audit                                                                           # привязка разбора к источнику
npm run guides:review -- --sample 0.2 --concurrency 4                                          # фактчек выборки разборов
```

Нужны `BRAVE_API_KEY` и `DEEPSEEK_API_KEY` в корневом `.env.local`; прогон кеширует поиск,
страницы и ответы LLM в `data/guides/.cache`, поэтому повторный запуск почти бесплатный.
Контракт и планка качества — [`AGENTS-guides-writer`](agents/AGENTS-guides-writer.md).

## Рынок вакансий P0

P0 проверяет рыночный слой внутри матрицы, а не отдельным разделом: блок в левом рейле
профессии и строки «В вакансиях» в разрывах. Отдельных страниц, навигации и SEO нет.
Границы и гейты — [`COS-REL-018`](docs/12-release/COS-REL-018-Market-P0-Scope.md),
метод — [`COS-RES-038`](docs/09-research/COS-RES-038-Market-Vacancy-Method.md).

```bash
npm run market:doctor                         # источники, legal, запросы, P0-пул
npm run market:fixtures                       # синтетические вакансии стенда
npm run market:demo                           # настоящий пайплайн по «рыбным» данным
npm run market:benchmark                      # precision на золотом наборе
npm run market:validate                       # инварианты latest/demo
npm run market:pipeline -- --demo             # demo + validate + benchmark
```

Стенд:

```bash
MARKET_DEMO=1 npm --workspace apps/web run dev -- -p 3101
# http://localhost:3101/professions/uxui — блок в рейле
# http://localhost:3101/plan/result — строки рынка (черновик матрицы в localStorage)
```

### hh.ru

API одобрен, доступ — OAuth `authorization_code`. Секрет и токены живут только в
`.env.local` (gitignored), не в репозитории:

```bash
npm run market:hh-auth                         # ссылка авторизации
npm run market:hh-token -- --code <code>       # обмен code → HH_ACCESS_TOKEN
npm run market:hh-token -- --refresh           # продлить токен
npm run market:collect -- --source hh --profession uxui,product,graphic
```

Реальный сбор (`market:collect`, `market:map`, `market:aggregate --write`) требует
источника с `legalReview: "approved"`; до этого он останавливается. hh.ru не парсится
сайтом — только официальный API с токеном. Adzuna в P0 не используется.
Публикация снимка автоматическая после гейтов: схема, PII/цитаты, версия матрицы,
покрытие, golden precision, выборка и diff-guard. При провале остаётся предыдущий
`latest.json`, пишется отчёт.

## Быстрый старт

```bash
npm install
npm run db:local            # SQLite data/local.db + локальный Prisma client
cp apps/web/.env.example apps/web/.env.local
npm run release:build:draft
npm run web:dev
```

Проверки перед «готово»:

```bash
npm run typecheck
npm run test
npm run release:validate -- --release beta-1   # строгий gate
npm run web:build                              # то, что собирает Vercel
```

## Web-интерфейс (Beta 1)

Собран по макетам `AXIONA — mvp` (Figma, project 6) и макетам `AXIONA-Design-01`; основные состояния продукта:

- `/` — первый визит: короткое приветствие и переход к выбору профессии; после выбора — персональная главная;
- `/choose-profession` — выбор профессии: поиск, предпросмотр, фрагмент схемы и подтверждение роли;
- `/about` — подробный рассказ о продукте (прежняя главная);
- `/professions` — полный каталог: поиск по названию и навыкам;
- `/plan/start` — отдельный вход в матрицу через выбор профессии;
- `/professions/<slug>` — канвас профессии: разделы/компетенции, схема с поиском и масштабом,
  карточка компетенции (знания, «в профессии», навыки, материалы).

Общие элементы: `nav-rail`, модалка обратной связи (сохраняется в БД и уходит на `FEEDBACK_EMAIL`),
редиректы со старых адресов `/canvas`, `/competencies/<id>`, `/feedback`. Материалы разбиты по форматам,
карточки подтягивают обложку/аннотацию через `/api/link-preview` (og:image / og:description, кэш на сутки,
SSRF-защита). Схема канваса считается детерминированно из разделов профессии (`apps/web/src/lib/graph-layout.ts`).

## Данные и модель

- `src/methodology/v1/competency/canonical/uxui.json` — каноническая карта UX/UI.
- `src/methodology/v1/competency/model/competencies.json` — единый массив **132** компетенций.
- `model/professions/views/<profession>.json` — разделы и приоритеты 12 profession view.
- `model/learning-source-links.json` — связи «компетенция → источник», мержатся при `model:sync`.
- `learning-sources/registry.json` — реестр источников; `catalog/it.json` — 161 блок, 851 тег,
  124 материала.
- Публичный контент — производный JSON (`apps/web/src/content/generated/beta-1.json`).

Сборка модели и проверка:

```bash
npm run model:sync -- --domain it --profession uxui --write
npm run model:validate -- --domain it --profession product --all --require-blocks
```

## Планирование задач

Задачи ведутся в [`tasks/tasks.json`](tasks/tasks.json), синхронизируются в GitHub Issues и Project «AXIONA Launch»:

```bash
npm run tasks:list
npm run tasks:add -- --title "..." --description "..." --version v0.2.0 --priority P1 --area Web --stage I --acceptance "..."
npm run tasks:sync -- --dry-run
npm run tasks:sync
```

Подробно — [`tasks/README.md`](tasks/README.md). Для sync нужен `GH_TOKEN`; commit/push с изменением `tasks/tasks.json` может запускать GitHub Action.

## Документация

- Источник правды — `docs/` с разделами `00-foundation` … `12-release`.
- Программа Beta 1, quality bar, runbook: [`docs/12-release/`](docs/12-release/).
- Решения, меняющие рамку: [`COS-REL-008`](docs/12-release/COS-REL-008-Decision-Log.md).
- Финальная сводка ресурсной базы:
  [`beta-1-sources-expansion-2026-11-03.md`](docs/12-release/reports/beta-1-sources-expansion-2026-11-03.md).
- Аудит документации и legacy-скриптов:
  [`cleanup-2026-11-03.md`](docs/12-release/reports/cleanup-2026-11-03.md).
- Стратегическая дорожная карта: [`COS-BP-005`](docs/08-business-plan/COS-BP-005-Product-Roadmap-AXIONA-COS.md).
- Термины: [`docs/00-foundation/05-domain-glossary.md`](docs/00-foundation/05-domain-glossary.md).
- Для новой сессии агрегации: [`agents/AGENTS-aggregation-session.md`](agents/AGENTS-aggregation-session.md) — промпт-контракт и порядок работы.
- Ландшафт AI-инструментов по этапам UX и материалы: [`COS-RES-029`](docs/09-research/COS-RES-029-AI-Designer-Tool-Landscape.md).
- Вайб-кодинг для дизайнера: воркфлоу, маппинг на компетенции, инструменты и обучение: [`COS-RES-030`](docs/09-research/COS-RES-030-Vibe-Coding-for-Designers.md).
- Гейм-дизайнер: игровой слой компетенций, источники, материалы и включение в публикацию: [`COS-RES-031`](docs/09-research/COS-RES-031-Game-Designer-Profession.md).
- Карта компетенций Юрия Ветрова: анализ, маппинг и слой профессиональных/общепрофессиональных/лидерских навыков: [`COS-RES-032`](docs/09-research/COS-RES-032-Jvetrau-Competency-Map.md).

## Хостинг и статус

Локальная разработка и Vercel demo (`apps/web/vercel.json`). Контуры: продукт — `app.axiona.world` на VDS в Москве (закрытая Beta), корпоративный сайт — `axiona.world` на Vercel; официальный публичный запуск — отдельно из РБ (ADR-030). Vercel demo без реальных ПДн.
Vercel demo не является продакшн-контуром персональных данных: реальные регистрации там не открываются.

✅ Beta 1: контентный gate пройден — **13 профессий, 147 опубликованных компетенций, 336 связей**, spot-check основателя проведён, манифест `beta-1` в статусе `ready`. Vercel собирает `web:build:release` (строгий `release:validate` в CI).

✅ `app.axiona.world`: VDS в Москве (закрытая Beta), PostgreSQL 16, production TLS, health `db: ok`, nightly backup + restore test. Resend активен, magic link и вход владельца работают; регистрация закрыта. Yandex SMTP — аварийный Plan B, не включён.
