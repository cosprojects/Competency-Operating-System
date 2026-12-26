---
id: COS-REL-007
title: Реестр документации перед Beta 1
version: 2.0.0
status: Draft
owner: Product Team
last_updated: 2026-12-08
references:
  - COS-REL-000
  - COS-REL-008
  - COS_Foundation_Book_v0.3
  - COS-ARCH-000
  - COS-EAR-002
  - COS-EAR-009
  - COS-EAR-012
  - COS-BP-005
  - COS-BP-007
  - COS-BP-003
  - COS-BP-004
  - COS-BP-009
  - COS-COM-001
  - COS-LEG-001
  - COS-LEG-002
  - COS-EAR-013
  - COS-EAR-014
  - COS-EAR-015
  - COS-EAR-017
  - COS-EAR-018
  - COS-RES-033
  - COS-RES-034
  - COS-RES-035
  - COS-RES-036
  - COS-RES-037
---

# COS-REL-007 — Реестр документации перед Beta 1

## 1. Как читать

Реестр фиксирует, какие документы описывают целевую архитектуру, какие — текущий продукт, и что нужно сделать до/после Beta. Он не заменяет сами документы и не переписывает книги целиком.

Состояния:
- **Актуален** — можно использовать без правок для Beta.
- **Уточнить** — нужна небольшая правка формулировок.
- **Синхронизировать** — описывает другой продукт/состояние, нужна правка.
- **Архитектурное решение** — требует решения до правки.
- **Будущий этап** — сохранить как target, не менять ради Beta.

Приоритеты:
- **До Beta** — блокирует запуск или публичную коммуникацию.
- **После Beta** — важно, но не блокирует.
- **Стратегический** — горизонт 6–24 месяцев.

## 2. Реестр

| Документ | Роль | Состояние | Зависимости | Затронутые документы | Следующее действие | Приоритет |
|---|---|---|---|---|---|---|
| `docs/00-foundation/COS_Foundation_Book_v0.3.md` | Фундаментальное видение COS | Актуален + статус-раздел | North Star, Product Vision | Experience, Business | Добавить короткий раздел «Что реализовано в Beta 1» со ссылкой на `COS-REL-000`; не переписывать видение | До Beta |
| `docs/04-experience-architecture/COS-EAR-002-Mental-Model.md` | Целевая ментальная модель | Уточнить | Foundation | Navigation, Journeys | **Сделано 2026-10-28:** добавлен раздел 1.1 — текущая Beta это карта, а не навигатор с диагностикой | До Beta |
| `docs/04-experience-architecture/COS-EAR-001…011` (кроме `COS-EAR-009`) | Целевая архитектура опыта | Будущий этап | `COS-EAR-012` | Design, Engineering | **Сделано 2026-10-28:** в каждом документе есть раздел «Состояние и место в дорожной карте» с границей Beta 1, этапами `COS-BP-005` и планом года 1 `COS-BP-009`; не переписывать до этапов VII–IX | После Beta |
| `docs/04-experience-architecture/COS-EAR-009-User-Scenarios-Design-MVP.md` | Сценарий диагностики — следующий слой | Будущий этап | `COS-RES-005`, `COS-RES-008` | Legal, Communication | Не менять как target; **сделано 2026-10-28:** раздел 1.1 отделяет поток S0–S4 от Beta 1 и ссылается на `COS-EAR-012` | До Beta |
| `docs/04-experience-architecture/COS-EAR-012-Implemented-User-Flows-Beta-1.md` | Реализованные сценарии Beta 1 | Актуален | `COS-REL-000`, `COS-REL-001`, `COS-REL-003`, `COS-REL-004`, `COS-EAR-009` | Design, Engineering | Обновлять при каждом изменении продукта; §13 связывает сценарии с этапами `COS-BP-005`, шагами `COS-BP-007` §7.1 и месяцами `COS-BP-009` | До Beta |
| `docs/04-experience-architecture/COS-EAR-013-Account-Modal-Cabinet-and-Material-States.md` | Спека аккаунт-модалки, кабинета и состояний материалов | Draft-спека (актуальна) | `COS-ARCH-173`, `COS-COM-010`, `COS-REL-009`, `COS-EAR-012` | Design, Web | Дизайн и реализация по решениям §11 спеки; Figma `UfuaPpLJA31DeBSObX5xNJ` | До Beta |
| `docs/04-experience-architecture/COS-EAR-014-Owner-Console.md` | Спека кабинета владельца: материалы, метрики, email-база | Draft-спека (актуальна) | `COS-ARCH-173`, `COS-REL-004`, `COS-REL-009`, `T-040` | Design, Infra, Web | Предусловие — `T-040`; дизайн-концепт «Аудит приёмки» в Figma | До Beta |
| `docs/04-experience-architecture/COS-EAR-015-Registration-by-Email.md` | Спека публичной регистрации по email: экраны, согласие, состояния, критерии | Draft-спека (актуальна) | `COS-EAR-012`, `COS-REL-008`, `COS-COM-010`, `COS-LEG-001/002` | Design, Web | Реализация по `COS-EAR-015` и ADR-022; публичное открытие — за gate ADR-004 | До Beta |
| `docs/09-research/COS-RES-033-Fit-Matrix-and-Design-Core.md` | Fit-матрица компетенций и ядро дизайнера для MVP «План» | Draft-исследование (актуально) | `COS-RES-032`, `COS-EAR-018` | Research, Methodologist | Fit 13 профессий; все 13 матриц и грейдов готовы (волна 1 — цифровые, волна 2 — остальные) | После Beta |
| `docs/09-research/COS-RES-034-User-Testing-Program.md` | Программа пользовательского тестирования Beta: цели, гипотезы, критерии, выборка, форматы | Draft (актуально) | `COS-RES-035`, `COS-RES-036`, `COS-RES-037`, `T-012` | Research, Product | Провести 10–12 сессий по `T-012`/`T-057`; обновлять по итогам волн | До Beta |
| `docs/09-research/COS-RES-035-User-Testing-Script.md` | Сценарий сессии: 8 заданий, правила подсказок, дебрифинг, асинхронный формат | Draft (актуально) | `COS-RES-034`, `COS-RES-037` | Research, Product | Вести пилот `T-056`, править формулировки по фактическим затруднениям | До Beta |
| `docs/09-research/COS-RES-036-User-Recruitment-and-Consent.md` | Рекрутинг: каналы, сообщения, скрининг, согласие, хранение данных | Draft (актуально) | `COS-RES-034`, `COS-LEG-004`, `COS-LEG-006` | Research | Собрать пул по `T-012`; согласие проверить у юриста в `T-005` | До Beta |
| `docs/09-research/COS-RES-037-User-Testing-Observations.md` | Наблюдения и синтез: теги, rubric, 7-дневный возврат, отчёт | Draft (актуально) | `COS-RES-034`, `COS-REL-004`, `COS-REL-006` | Research | Использовать после каждой волны; отчёт по `T-058` питает `T-014` | До Beta |
| `docs/12-release/reports/market-p0-stand-2026-12-09.md` | Стенд P0: демо-пайплайн, скриншоты, проверки и замечания | Draft | `COS-REL-018`, `COS-RES-038` | Product, QA | Обновлять после каждой итерации стенда; реальные данные — после legal | P0 |
| `docs/12-release/COS-REL-018-Market-P0-Scope.md` | P0 «Рынок в матрице»: рамки, источники, профессии, метрики, конфликт-чек | Draft (актуально) | `COS-REL-001/008/012/017`, `COS-EAR-018`, `COS-RES-038`, `COS-LEG-007` | Product, Research, Legal | Не расширять до P1 без usefulness gate; синхронизировать при изменении источников/порогов | P0 |
| `docs/09-research/COS-RES-038-Market-Vacancy-Method.md` | Метод рыночного слоя P0: вакансии → требования → компетенции | Draft (актуально) | `COS-REL-018`, `COS-RES-010/033`, `COS-LEG-007` | Research | Обновлять при изменении словаря, порогов, источников и золотого набора | P0 |
| `docs/10-legal/COS-LEG-007-Market-Data-Sources.md` | Рыночный слой: источники, доступ, публикация производных данных | Draft | `COS-REL-018`, `COS-LEG-001/002`, `COS-RES-038` | Legal, Product | Блокирующий документ для реальных источников; public только после проверки | P0 |
| `agents/AGENTS-market-collector.md` | Контракт агента сбора вакансий | Draft | `COS-RES-038`, `COS-LEG-007` | Engineering | Не собирать без legal-approved источника | P0 |
| `agents/AGENTS-market-mapper.md` | Контракт агента сопоставления требований | Draft | `COS-RES-038`, `COS-REL-018` | Engineering | P0-пул 37; модель не расширять | P0 |
| `agents/AGENTS-market-publisher.md` | Контракт агента публикации снимка | Draft | `COS-RES-038`, `COS-REL-018` | Engineering | Гейты и откат обязательны | P0 |
| `agents/AGENTS-design-lead.md` | Контракт дизайн-лида: иерархия, композиция, плотность, состояния, планка качества UI | Draft | `AGENTS.md`, `COS-COM-010` | Design, Product | Подключать к любой задаче проектирования/правки UI; не переписывать авторские тексты | Постоянно |
| `agents/AGENTS-market-pipeline.md` | Оркестрация P0-контура рынка | Draft | `COS-RES-038`, `COS-REL-018` | Engineering | Демо vs реальный сбор; стоп на первом провале | P0 |
| `docs/04-experience-architecture/COS-EAR-018-Competency-Matrix-and-Plan.md` | Спека «План»: матрица компетенций, самооценка, связь с «Изучаю» | Draft-спека (актуальна) | `COS-RES-033`, `COS-EAR-017`, `COS-REL-008`, `COS-LEG-001/002` | Design, Web | Реализованы все 13 профессий и редизайн 2.0 (шаги, профессии, грейды, табы, результат); лид-режим, цели и паспорт — следующие слои | После Beta |
| `docs/02-architecture/COS-ARCH-000-Enterprise-Architecture-Overview.md` | Архитектурный обзор | Уточнить | Foundation, DDD | ADE, Experience | Добавить current-state note: Beta использует JSON-модель + тонкое приложение | До Beta |
| `docs/02-architecture/COS-ARCH-001-Development-Workflow.md` | Процесс развития | Уточнить | Foundation | Engineering Standard | Разделить архитектурную стадию и Beta release track; последовательность не менять | После Beta |
| `docs/01-ddd/COS-DDD-SUMMARY-Domain-Driven-Design-Summary.md` | Сводка домена | Уточнить | DDD-001…010 | Model, Architecture | Добавить таблицу текущих объектов Beta (Profession, Competency, LearningSource, Favorite, StudyStatus, Feedback); не вводить новые bounded contexts | После Beta |
| `docs/03-adaptive-development-engine/*` | Целевой ADE | Будущий этап | Foundation | Experience, Business | Не менять; явно не обещать в Beta | Стратегический |
| `docs/04-experience-architecture/COS-EAR-000-Experience-Architecture-Summary.md` | Целевой опыт (сводная книга) | Будущий этап | `COS-EAR-001`…`COS-EAR-012` | Communication | **Сделано 2026-10-28:** присвоен `COS-EAR-000`, добавлены граница Beta 1, место в дорожной карте и ссылка на `COS-EAR-012`; содержание книги не переписывалось | После Beta |
| `docs/05-business-architecture/COS-BUS-Business-Book.md` | Бизнес-модель | Уточнить | Business Foundation | BP-003 | Добавить Beta-addendum: гипотезы map-продукта, диагностика post-Beta | После Beta |
| `docs/06-communication/COS-COM-001-Product-Communication.md` | Публичные сообщения | Синхронизировать | Foundation, Beta scope | Website docs | Привести описание к map-продукту; убрать diagnostics-first обещания | До Beta |
| `docs/06-communication/COS-COM-011-Audiovisual-Prompt-Kit.md` | Ролик AXIONA: визуальный язык, сценарий, промпты кадров и видео | Draft (рабочий) | `COS-COM-006`, `COS-COM-010`, `globals.css`, `public/brand` | Landing, соцсети, презентации | Использовать как единый источник промптов; обновлять при изменении токенов, голоса или UI Beta | До Beta |
| `docs/07-website/COS-WEB-000-Website-Book.md` | Архитектура сайта | Уточнить | COM-001 | Landing, Investors | Добавить продукт `axiona.world` и корпоративный `axiona.biz`; обновить roles | До Beta |
| `docs/07-website/COS-WEB-001-Landing-page.md` | Контент лендинга | Синхронизировать | COM-001 | Website Book | Убрать pre-development и неподтверждённые показатели; добавить CTA в Beta | До Beta |
| `docs/07-website/COS-WEB-002-For-Investors.md` | Инвесторский контент | Синхронизировать | BP-003, Beta data | Pitch Deck | Не обещать диагностику как текущую функцию; обновить после Beta | После Beta |
| `docs/07-website/COS-WEB-005-SEO-and-Indexing.md` | SEO и индексация: контур `app.axiona.world`, canonical, sitemap, панели вебмастеров | Актуален | COS-REL-005, COS-WEB-000 | REL-005, landing | Обновлять при смене домена, маршрутов и правил sitemap/noindex; P1 — чистые адреса компетенций | До Beta |
| `docs/08-business-plan/COS-BP-003-Business-Plan.md` | Бизнес-план | Синхронизировать | RES-005/008 | BP-004, Investors | Beta-addendum; диагностическая воронка — следующий слой, не текущий прогноз | После Beta |
| `docs/08-business-plan/COS-BP-004-Product-Roadmap-MVP.md` | Предыдущая roadmap MVP | Historical | BP-003 | Experience, ADE | Сохранять как историю; актуальная последовательность — `COS-BP-005` | Стратегический |
| `docs/08-business-plan/COS-BP-005-Product-Roadmap-AXIONA-COS.md` | Стратегическая дорожная карта AXIONA/COS | Актуален (рабочая версия) | Foundation, ADE, Business | BP-003, REL-000 | Поддерживать этапы и критерии перехода; не превращать в календарный план | Стратегический |
| `docs/08-business-plan/COS-BP-007-Beta-Addendum.md` | Beta-addendum: текущий продукт, воронка, монетизация | Синхронизировать | BP-003, BP-009 | BP-008, T-043 | Обновить цифры 12/131/292 и воронку после поля `COS-BP-010` | До Beta |
| `docs/08-business-plan/COS-BP-008-Financial-Model-24-Months.md` | Финансовая модель 24 мес. | Draft (предварительно) | BP-007, BP-010 | BP-009, investors | Пересобрать после данных `COS-BP-010`; до этого не использовать как обещание | После Beta |
| `docs/08-business-plan/COS-BP-009-First-Year-Plan.md` | План первого года | Draft (актуализируется) | BP-005, BP-010 | BP-007/008 | Синхронизировать календарь/ворота после `COS-BP-010` | До Beta |
| `docs/08-business-plan/COS-BP-010-Business-Validation.md` | Бизнес-валидация: рынок, ICP, цена, GTM, воронка | Draft (desk) | BP-007/008/009 | BP-003, WEB-001/002, deck | Завершить полевую часть (интервью/опрос/лендинг/пилот) и обновить выводы | До Beta |
| `docs/08-business-plan/COS-BP-011-Multi-Vertical-Expansion-Strategy.md` | Стратегия расширения профессий и прогноз 36 мес. | Draft | BP-005/009/010 | BP-007/008, deck | Утвердить первую волну IT-профессий и learning MVP; обновить прогноз после пилота | До Beta |
| `docs/08-business-plan/COS-BP-012-Two-Track-AI-and-Non-Digital.md` | Два трека: AI-генерация и нецифровые профессии | Draft | BP-011 | BP-010, контент, learning | Утвердить 2+2 профессии пилота и карточку профессии; провести 90-дневный ресерч | До Beta |
| `docs/08-business-plan/COS-BP-013-Reskilling-Displaced-IT-AI.md` | Альтернативные траектории для сокращённых IT/AI-специалистов | Draft | BP-012 | BP-011, контент, GTM | Проверить 15–20 интервью и лендингом; пилот 10–20 человек | До Beta |
| `docs/09-research/COS-RES-005-User-Assessment-Scenario.md` | Сценарий диагностики | Будущий этап | RES-008 | EAR-009, Legal | Оставить как следующий слой; не использовать в коммуникации текущего MVP | До Beta |
| `docs/09-research/COS-RES-008-Design-Competency-Graph-and-MVP-Blueprint.md` | Блюпринт диагностики | Будущий этап | RES-005 | BP-004, Legal | Сохранить как следующий слой; не выдавать за текущий MVP | До Beta |
| `docs/10-legal/COS-LEG-001-Terms-of-Service.md` | Условия | Актуален для Beta 1 (draft 1.1.0) | Beta scope | Privacy, Consent | Реквизиты НПД/адрес/телефон/email внесены; проверить юристом, затем `draft: false` | До Beta |
| `docs/10-legal/COS-LEG-002-Privacy-Policy.md` | Политика ПДн | Актуален для Beta 1 (draft 1.1.0) | Beta data flow | Terms, Cookie, LEG-005 | Реквизиты и Resend/Proton раскрыты; проверить юристом, подать уведомление РКН и трансграничное | До Beta |
| `docs/11-scenarios/*` | Сценарии диагностики | Будущий этап | RES-005 | EAR-009 | Не менять; не публиковать как текущий продукт | Стратегический |
| `docs/10-legal/COS-LEG-003-Cookie-Notice.md` | Cookie и аналитика | Актуален для Beta 1 (draft 1.1.0) | Privacy | Terms | Проверить юристом; синхронизировать с consent-баннером | До Beta |
| `docs/10-legal/COS-LEG-006-Transborder-Notification-Draft.md` | Черновик уведомления о трансграничной передаче (Resend/Proton) | Draft | `COS-LEG-002/005`, ADR-027 | `COS-REL-005`, T-005 | Получить DPA, проверить страны, подать после реестра основного уведомления | До Beta |
| `docs/10-legal/COS-LEG-005-RKN-Notification-Draft.md` | Черновик уведомления РКН: оператор, цели, данные, обработчики, трансграничная передача | Draft | `COS-LEG-001/002`, `COS-LEG-004`, ADR-026/027 | `COS-REL-005`, T-005 | Заполнить индекс/паспорт/СНИЛС в форме, проверить юристом, подать через ЕСИА | До Beta |
| `docs/10-legal/COS-LEG-004-Consent-Evidence.md` | Согласия: фиксация, отзыв и предоставление доказательств | Актуален (draft) | `COS-LEG-002/003`, `COS-REL-005`, T-005 | `reports/legal-gaps-*` | Держать в синхроне с кодом (`/api/consent`, выгрузка CSV); проверить у юриста сроки хранения | До Beta |
| `docs/12-release/COS-REL-012-Delivery-Plan-and-Versioning.md` | План реализации, версии, канбан | Актуален (draft) | COS-BP-005, REL-000/001/002 | tasks/, Project | Поддерживать бэклог и версии; синхронизировать с Project | До Beta |
| `docs/12-release/reports/project-status-2026-11-28.md` | Оценка проекта, матрица, инвесторский пакет | Draft | COS-REL-017, BP-014/018/019/023, T-005/T-009/T-012/T-043/T-044 | `tasks/`, `COS-REL-017` | Использовать как срез 2026-11-28; обновить после Beta/инвестора | До Beta |
| `docs/12-release/COS-REL-017-Master-Plan-2026-11-17.md` | Master plan: закрытая Beta, v0.2.0, запуск из РБ | Approved | `COS-REL-000/005/008/016`, T-002/T-005/T-009/T-012/T-013 | `tasks/`, roadmap | Поддерживать как верхнеуровневый план; сверять с задачами | До Beta |
| `docs/12-release/COS-REL-016-Email-Plan-B-RF.md` | Plan B: Yandex SMTP вместо Resend | Draft | `COS-LEG-002/005/006`, T-005/T-007 | `COS-REL-005`, T-007 | Включить при отказе РКН/Resend; обновить политику/уведомление | До Beta |
| `docs/12-release/COS-REL-015-Production-QA-Checklist.md` | Production QA checklist Public Beta (T-009) | Актуален | `COS-REL-005`, `COS-REL-014`, `COS-LEG-001/002/003` | `reports/production-qa-*` | Поддерживать при изменении сценариев и перед каждым релизом | До Beta |
| `docs/02-architecture/access/roles.json` | Machine-readable роли, capabilities, видимость | Approved | ARCH-173 | Auth, Admin, Org | Источник правды для реализации; менять вместе с ARCH-173 и кодом | До Beta |
| `docs/02-architecture/COS-ARCH-173-Access-Control-and-Roles.md` | Роли, capabilities и видимость данных | Approved | ARCH-100/120, REL-003/004 | Auth, Admin, Org | Поддерживать матрицу при добавлении функций; не вводить роли без capability | До Beta |
| `docs/12-release/reports/vds-2026-11-10.md` | VDS-контур app.axiona.world | Approved | REL-005/014 | Engineering | Обновлять при изменении сервера/деплоя | До Beta |
| `docs/12-release/reports/qa-2026-11-10.md` | QA локального контура: профиль, admin, audit | Approved | REL-014, ARCH-173, EAR-013/014 | Engineering | Поддерживать при QA-прогонах | До Beta |
| `docs/12-release/reports/demo-2026-11-09.md` | Demo-сборка и ограничения | Approved | REL-014, REL-005 | Engineering | Поддерживать при каждом demo-релизе | До Beta |
| `docs/12-release/reports/ui-copy-audit-2026-11-20.md` | Аудит интерфейсных текстов: голос, анти-слоп, правки «до → после», открытые вопросы | Актуален | `COS-COM-010`, `AGENTS.md`, ADR-032 | Product, Web, UX | Перепроверять при изменении голоса; `npm run copy:check` — на каждую правку текста | До Beta |
| `docs/12-release/COS-REL-014-Project-Audit-2026-11-09.md` | Аудит состояния проекта и документации | Draft | REL-000/001/002/005/012/013 | Все | Пересматривать перед публичным запуском; обновлять после закрытия P0 | До Beta |
| `docs/12-release/COS-REL-013-Beta-Backlog-Review.md` | Детализация Beta-backlog на апрув | Approved | REL-012, BP-005 | tasks/ | Поддерживать решения и зависимости; обновлять при изменении scope | До Beta |
| `README.md` | Вход в репозиторий | Актуален для Beta 1 | Beta scope | Все | Поддерживать статус и команды | До Beta |

## 3. Документы Beta 1

Новые документы `docs/12-release/`:
- `COS-REL-000` — программа.
- `COS-REL-001` — состав и quality bar.
- `COS-REL-002` — контентная работа.
- `COS-REL-003` — архитектура.
- `COS-REL-004` — аналитика и отзывы.
- `COS-REL-005` — запуск.
- `COS-REL-006` — отчёт.
- `COS-REL-007` — этот реестр.
- `COS-REL-008` — decision log.

## 4. Порядок правок

1. Сначала `COS-REL-008` и `COS-REL-000` — фиксируют рамку.
2. Затем `COS-REL-001`/`002` — контентный gate.
3. Затем `COS-REL-003`/`004`/`005` — продукт и запуск.
4. Юридические документы — после подтверждения data flow.
5. Публичная коммуникация — после юридических документов.
6. Foundation/DDD/Business/Investment — после Beta, по данным.

Не переписывать книги целиком; каждая правка — отдельный артефакт с записью в истории документа.

## 5. История изменений

| Версия | Дата | Что изменилось |
|---|---|---|
| 1.0.0 | 2026-10-28 | Первая редакция: состояния документов, приоритеты, порядок правок |
| 1.1.0 | 2026-10-28 | Синхронизация с актуализацией `04-experience-architecture`: добавлены `COS-EAR-012` и группа `COS-EAR-001…011`; обновлены строки `COS-EAR-002`, `COS-EAR-009` и книги (`COS-EAR-000`); добавлены ссылки на `COS-BP-005` и `COS-BP-007` |
| 1.2.0 | 2026-11-05 | Добавлены спеки `COS-EAR-013` и `COS-EAR-014`; актуализирован `COS-EAR-012` (дополнение 1.1) |
| 1.3.0 | 2026-11-05 | Добавлена спека `COS-EAR-015` (публичная регистрация по email) и ссылка на ADR-022 |
| 1.6.0 | 2026-11-18 | Добавлены `COS-RES-033` (fit-матрица) и `COS-EAR-018` (MVP «План»); обновлены ADR-031, глоссарий, legal |
| 1.7.0 | 2026-11-19 | Редизайн «Плана»: шаги, профессии с фильтрами, выбор грейда, табы самооценки, новый результат |
| 1.8.0 | 2026-11-20 | Голос и анти-слоп: `COS-COM-010` 2.1.0, `COS-COM-008/009` 1.1.0, `AGENTS.md`, ADR-032, отчёт `ui-copy-audit-2026-11-20`, `npm run copy:check` |
| 1.5.0 | 2026-11-11 | Legal 1.1.0: реквизиты НПД, Resend/Proton, `COS-LEG-005` (РКН), VDS/Resend отчёты |
| 1.5.1 | 2026-11-12 | Добавлен `COS-COM-011` — промпт-кит ролика (визуальный язык, сценарий, раскадровка, видео-промпты) |
| 1.9.0 | 2026-12-08 | Добавлен контур пользовательского тестирования: `COS-RES-034…037`, шаблоны в `docs/09-research/testing`, задачи `T-055…T-058` |
| 2.0.0 | 2026-12-08 | P0 «Рынок в матрице»: `COS-REL-018`, `COS-RES-038`, `COS-LEG-007`, контракты `AGENTS-market-*`; обновлены `COS-EAR-018`, `COS-REL-008` (ADR-035), задачи `T-059…T-066` |
