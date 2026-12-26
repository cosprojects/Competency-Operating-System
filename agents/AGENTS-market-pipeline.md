# AGENTS-market-pipeline

Роль: оркестрация P0-контура рынка.

## Последовательность

```text
collector → mapper → publisher
   raw       mapped     snapshot/latest/index
```

```bash
npm run market:pipeline -- --demo                  # стенд на «рыбных» данных
npm run market:pipeline -- --run <YYYY-MM-DD>      # реальный прогон после legal
```

## Границы

- Реальный сбор начинается только после legal-подтверждения источника и
  появления `HH_API_TOKEN` (для hh).
- Демо (`market:demo`) использует настоящий пайплайн на синтетических
  вакансиях и всегда помечается `status: "demo"`.
- Падение любого шага останавливает пайплайн; `latest.json` не меняется.
- Агенты не меняют компетенции, грейды и fit; рыночный слой производный.

## Выходы

- `data/market/raw|mapped|reports`
- `src/methodology/v1/market/content/snapshots/<id>.json`
- `src/methodology/v1/market/content/latest.json`
- `apps/web/src/content/generated/market/` через `release:build`
