---
id: COS-005
title: Domain Glossary
version: 1.1.0
status: Draft
owner: Product Team

references:
  - COS-001
  - COS-002
  - COS-003
---

# Domain Glossary

The Domain Glossary defines the common business vocabulary of the Competency Operating System. It provides high-level definitions shared across all project disciplines. Detailed domain semantics are defined in the DDD Ubiquitous Language.

Domain Glossary определяет общий бизнес-словарь Competency Operating System. Документ содержит высокоуровневые определения терминов, используемых всеми участниками проекта. Детальная семантика предметной области определяется в документе DDD Ubiquitous Language.

Every architectural document, API specification, UX flow and database model MUST use the definitions provided here.

---

# 🇬🇧 English

## Development

**Definition**

A managed process of transitioning from a current state to a desired state through measurable progress.

Development is the primary concept of COS.

Learning is only one possible mechanism of development.

---

## Development Methodology

A formal description of how a person or a group reaches a desired state.

A methodology defines:

- goals;
- requirements;
- dependencies;
- assessment methods;
- evidence;
- progression rules.

A methodology is independent from educational content.

---

## Current State

The objectively measured state of a person, team or organization at a specific moment.

---

## Target State

The desired state that should be achieved.

Target States are defined by Development Methodologies.

---

## Development Path

An ordered sequence of development activities generated for a specific user.

Unlike traditional learning paths, Development Paths are adaptive.

---

## Development Graph

A graph representing all possible development routes within a methodology.

The graph consists of interconnected development nodes.

The Adaptive Development Engine dynamically selects the optimal route.

---

## Competency

A demonstrable ability to successfully perform activities within a specific domain.

Competencies are measurable and supported by evidence.

---

## Skill

A specific practical ability that contributes to one or more competencies.

Skills are the smallest measurable capabilities within the competency model.

---

## Knowledge

Information and theoretical understanding required to perform activities.

Knowledge alone does not imply competency.

---

## Capability

An organizational ability to achieve strategic outcomes.

Capabilities are built through combinations of competencies.

---

## Assessment

Any process that evaluates development progress.

Examples:

- tests;
- interviews;
- simulations;
- practical tasks;
- peer review;
- AI evaluation.

---

## Evidence

Objective proof confirming achievement of development requirements.

Evidence may include:

- completed projects;
- certificates;
- portfolio;
- supervisor validation;
- practical assessments;
- examination results.

---

## Adaptive Development Engine

The intelligent core of COS.

Responsible for:

- gap analysis;
- adaptive routing;
- recommendations;
- progression management;
- predictive analytics.

---

## Learning Object

The smallest reusable educational resource.

Examples:

- article;
- lesson;
- video;
- exercise;
- simulation;
- document.

Learning Objects support development but do not define it.

---

## Development Profile

The digital representation of an individual's development history.

Includes:

- competencies;
- skills;
- assessments;
- evidence;
- achievements;
- recommendations;
- development history.

---

## Learning Material Confirmation

A community action that confirms a learning resource is on-topic and accessible, or blocks it as irrelevant or unreliable.

Confirmations and blocks are stored in `SourceReview` and exported to the content pipeline, so community decisions survive rebuilds.

---

## Material Review (Pass E)

An LLM pass that ranks a discovered learning material and returns a verdict `accept | confirm | reject` with confidence, usefulness, reason and `whyUseful`.

The review may accept a material; structural decisions about competencies, levels and priorities remain human-owned.

---

## Coverage Target

The target number of learning materials per competency and format: minimum 2, target 3 (foundation — 5), maximum 5.

A gap is recorded as `insufficient` only after the search-round limit is exhausted, not silently.

---


## Competency Level

A 0–4 self-assessment scale for a competency: 0 — no command, 1 — awareness, 2 — skill, 3 — expertise, 4 — leadership.

A level describes the ability to solve tasks, not a person's value, intelligence or personality. In the MVP it is a self-assessment, not a verified assessment.

---

## Grade Profile

A profession-scoped set of requirements: which competencies are required, at what target level, and what scope of responsibility the grade implies.

The grade structure is shared, but requirements, target levels and names are defined per profession. A grade is a reference point, not a formal employer grade or a promotion promise.

---

## Competency Matrix

A snapshot of a person's self-assessed levels against a grade profile: strengths, gaps and next steps.

A matrix is not a diagnostic passport and does not confirm a level.

---

## Fit

The applicability of a competency to a profession: `core`, `recommended`, `specific`, `optional` or `none`.

Fit prevents product/interface competencies from being mechanically copied to 3D, interior, motion, game and other design professions.

---

## Self-Assessment

A person's own mark of a level against observable criteria. It is planning input, not an attestation, and does not automatically change from learning marks.

---

# 🇷🇺 Русский

## Развитие (Development)

Управляемый процесс перехода от текущего состояния к целевому состоянию посредством измеримого прогресса.

Развитие является центральным понятием COS.

Обучение — лишь один из способов развития.

---

## Методология развития (Development Methodology)

Формализованное описание процесса достижения целевого состояния.

Методология определяет:

- цели;
- требования;
- зависимости;
- способы оценки;
- доказательства достижения;
- правила переходов.

Методология существует независимо от образовательного контента.

---

## Текущее состояние (Current State)

Объективно измеримое состояние человека, команды или организации в конкретный момент времени.

---

## Целевое состояние (Target State)

Состояние, которого необходимо достичь.

Определяется методологией развития.

---

## Маршрут развития (Development Path)

Последовательность действий, сформированная системой для конкретного пользователя.

Маршрут является адаптивным и может изменяться по мере прохождения.

---

## Граф развития (Development Graph)

Графовая модель методологии развития.

Содержит возможные маршруты, зависимости и альтернативные пути достижения цели.

---

## Компетенция (Competency)

Подтверждаемая способность успешно выполнять деятельность в определенной предметной области.

Компетенция всегда должна иметь измеримые критерии и подтверждаться доказательствами.

---

## Навык (Skill)

Конкретное практическое умение, формирующее одну или несколько компетенций.

Навык является минимальной измеримой единицей практической деятельности.

---

## Знание (Knowledge)

Теоретическая информация, необходимая для выполнения деятельности.

Наличие знаний само по себе не означает наличие компетенции.

---

## Возможность организации (Capability)

Способность организации достигать стратегических целей.

Формируется за счет развития компетенций сотрудников и команд.

---

## Оценка (Assessment)

Любой процесс подтверждения уровня развития.

Примеры:

- тестирование;
- интервью;
- симуляция;
- практическое задание;
- экспертная оценка;
- оценка ИИ.

---

## Доказательство (Evidence)

Объективное подтверждение достижения требований развития.

Примеры:

- выполненный проект;
- сертификат;
- портфолио;
- подтверждение руководителя;
- экзамен;
- результаты практики.

---

## Adaptive Development Engine

Интеллектуальное ядро платформы.

Отвечает за:

- анализ разрывов;
- построение маршрутов;
- адаптацию развития;
- рекомендации;
- прогнозирование.

---

## Learning Object

Минимальная переиспользуемая образовательная единица.

Например:

- статья;
- урок;
- видео;
- упражнение;
- симуляция;
- документ.

Learning Object поддерживает развитие, но не определяет его.

---

## Development Profile

Цифровое представление истории развития пользователя.

Включает:

- компетенции;
- навыки;
- оценки;
- доказательства;
- достижения;
- рекомендации;
- историю развития.

Related Documents

COS-DDD-004 Ubiquitous Language

---

## Подтверждение материала (Material Confirmation)

Действие сообщества: подтвердить, что учебный ресурс по теме и доступен, или заблокировать его как нерелевантный или недостоверный.

Голоса хранятся в `SourceReview` и выгружаются в пайплайн, чтобы решения переживали пересборку контента.

---

## Ревью материала (Material Review, Pass E)

LLM-пасс, который ранжирует найденный материал и возвращает вердикт `accept | confirm | reject` с уверенностью, полезностью, причиной и `whyUseful`.

Пасс может принять материал; структурные решения о компетенциях, уровнях и приоритетах остаются за человеком.

---

## Целевое покрытие формата (Coverage Target)

Целевое число учебных материалов на компетенцию и формат: минимум 2, цель 3 (foundation — 5), максимум 5.

Пробел фиксируется как `insufficient` только после исчерпания лимита раундов поиска, а не молча.

---


## Уровень компетенции (Competency Level)

Шкала самооценки 0–4: 0 — не владею, 1 — осведомлённость, 2 — умение, 3 — экспертиза, 4 — лидерство.

Уровень описывает способность решать задачи, а не ценность человека, интеллект или личность. В MVP это самооценка, а не подтверждённая оценка.

---

## Профиль грейда (Grade Profile)

Набор требований профессии: какие компетенции нужны, на каком целевом уровне и какой объём ответственности предполагает грейд.

Структура грейдов общая, но требования, целевые уровни и названия задаются профессией. Грейд — ориентир, а не формальный грейд работодателя и не обещание повышения.

---

## Матрица компетенций (Competency Matrix)

Снимок самооценки уровней относительно профиля грейда: сильные стороны, разрывы и следующие шаги.

Матрица не является диагностическим паспортом и не подтверждает уровень.

---

## Fit (применимость)

Применимость компетенции к профессии: `core`, `recommended`, `specific`, `optional` или `none`.

Fit не даёт механически переносить продуктовые и интерфейсные компетенции на 3D, интерьер, motion, game и другие дизайнерские профессии.

---

## Самооценка (Self-Assessment)

Собственная отметка уровня по наблюдаемым критериям. Это вход для планирования, а не аттестация; она не меняется автоматически от отметок изучения.

---

# Термины интерфейса (UI Architecture)

> Экранные термины рабочего пространства. Нормативное описание — `COS-EAR-008`.

## Канвас (Canvas)

Рабочая поверхность под элементами интерфейса. Слегка серо-бело-голубая с паттерном точек. На старте пустая; позже несёт графы знаний с нодами и связями. Перемещение по канвасу в MVP выключено.

## Центральная секция (Context Section)

Контекстный контейнер поверх канваса. Не модальное окно: закрыть нельзя во время ответов на вопросы и разбора кейсов; можно закрыть, если она показывает содержимое, открытое с канваса. Внутри живут контент и чат — разные сущности с переключением между ними.

## Плашка ввода (Composer)

Полоса ввода внизу экрана. Состоит из трёх элементов: скрепка для прикрепления файла, текстовое поле, растущее по вертикали, и кнопка отправки с четырьмя состояниями (`invisible`, `default`, `load`, `stop`).

## Рельс навигации (Nav Rail)

Узкое вертикальное меню системной навигации слева. Только иконки, без подписей. Ведёт к загруженной документации, профилю пользователя и обратной связи.

## Паспорт компетенций (Passport Panel)

Сайдбар с паспортом человека: матрица компетенций, софт- и хард-скиллы, всё, что составляет актив. Менее динамичная структура по сравнению с навигатором развития.

## Сайдбар развития (Development Panel)

Правый сайдбар с данными по ответам и профессиональным развитием в текущей ветке. Когда идут только ответы — укороченный собранный контекст пользователя.

## Прогресс-бар (Progress Bar)

Универсальный компонент в шапке экрана. Показывает прогресс в разных смысловых паттернах: прохождение, наполнение паспорта, развитие в ветке, готовность к переходу, обработка материалов.

## Вертикальная многослойность (Vertical Layering)

Паттерн, при котором чат расположен в нижней части центральной секции и ведёт себя как слой поверх контента: свёрнут в узкую плашку, разворачивается поверх содержимого при обновлении, не сдвигая контент.
## Рыночный слой (Market Layer)

Производный слой данных из открытых вакансий. Не заменяет профессиональную модель и не оценивает человека: показывает, как часто требования встречаются в разобранных вакансиях. В P0 — СНГ, три профессии, 37 компетенций требований грейдов; см. `COS-REL-018`.

## Упоминание (Mention)

Факт, что требование встретилось в тексте вакансии. Единица наблюдения; сама по себе не говорит о важности компетенции.

## Рыночный спрос (Market Demand)

Доля разобранных вакансий, где требование встретилось хотя бы раз. Считается по выборке за период; не является оценкой значимости или уровня человека.

## Значимость компетенции (Competency Importance)

Профессиональная оценка важности компетенции. Из частоты упоминаний не выводится; в P0 не показывается. Источник — методология/эксперт, а не парсер.

## Вне матрицы (Outside Matrix)

Требование, совпавшее с компетенцией модели вне P0-пула матрицы. Идёт в отчёт для методологии, не в рекомендации пользователю.

## Инструмент (Tool)

Программный инструмент (Figma, Photoshop и т.п.). В рыночном слое не считается спросом на компетенцию; хранится отдельным бакетом.

## Покрытие разбора (Mapping Coverage)

Доля сегментов требований, для которых найдено сопоставление. Не равна качеству: высокое покрытие при плохом словаре возможно; поэтому есть золотой набор и аудит.

## Снимок рынка (Market Snapshot)

Версионированный агрегат за период: регион, профессии, доли, выборка, покрытие, источники, предупреждения. Полные тексты в снимок не входят.

## Рыночное соответствие (Market Fit)

В P1 — возможная сводка «доля частых требований, закрытых самооценкой». В P0 не используется: показываются три отдельных сигнала, без единого балла.
