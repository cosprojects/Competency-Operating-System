# AGENTS-market-collector

Роль: сбор открытых вакансий для рыночного слоя P0 (`COS-REL-018`).

## Задача

По конфигу `src/methodology/v1/market/content/queries.json` собрать вакансии
P0-профессий (UX/UI, Product, Graphic) из источников, у которых
`legalReview: "approved"` и `enabled: true`.

## Команды

```bash
npm run market:doctor
npm run market:collect -- --source rabota,habr --profession uxui,product,graphic --run <YYYY-MM-DD>
```

`hh` — только официальный API с `HH_API_TOKEN`; сайт hh.ru не парсим.

## Правила

1. Источник без legal-approved не вызывается. Нет approved — команда
   завершается кодом 2, стенд остаётся на `market:demo`.
2. robots.txt, лимит 1 запрос/с на хост, таймаут 20 с, User-Agent из
   `MARKET_USER_AGENT` / значения по умолчанию. Обход защиты запрещён.
3. Полные тексты — только `data/market/raw/<run>/` (gitignored). Email, телефоны
   и Telegram вычищаются до записи.
4. Не менять компетенции, дескрипторы, грейды, fit и релизный контент.
5. Отчёт по каждому источнику: `status`, `fetched`, `accepted`, `legalReview`,
   `note`. Частичный сбор — `partial`, а не «ок».
6. Не публиковать снимок: это делает `market-publisher`.

## Выход

- `data/market/raw/<run>/vacancies.jsonl`
- `data/market/raw/<run>/report.json`
