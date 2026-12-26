# Навыки и команды проекта

> Сгенерировано из `~/dev/dsh-skills` — не редактируй вручную.
> Обновить: `~/dev/dsh-skills/render-index.mjs --project /Users/kirillnevzorov/Competency-Operating-System`.

## Доступные агентские навыки

| Команда | Что делает | Пример запроса |
|---|---|---|
| `/ba-analyze` | Проанализировать проект или его часть как бизнес-аналитик — карта домена, сценарии, пробелы в требованиях, риски и вопросы; отчёт пишется в существующую структуру docs/ проекта. | Разбери docs/05-business-architecture и напиши, каких требований не хватает |
| `/ba-docs-review` | Аудит документации проекта — полнота, противоречия, устаревшие ссылки, дубли, термины вне глоссария, несоответствие коду; отчёт с приоритетами и безопасные правки. | Проверь docs/ перед релизом: противоречия, устаревшие ссылки, термины |
| `/ba-spec` | Написать спеку фичи как бизнес-аналитик — user stories, критерии приёмки Given/When/Then, функциональные и нефункциональные требования, edge cases, out of scope; файл пишется в docs/ проекта по его конвенциям. | Напиши спеку на онбординг новичка в продукт |
| `/changelog` | Собрать лог изменений за рабочую сессию с момента последнего логирования и обновить блок «Лог обновлений» на главной — дата, общее название и описание ровно из трёх предложений. | Составь лог за день |
| `/figma-context` | Основной пайплайн Figma → код: снимок дизайна в файлы репозитория через REST API по PAT, реализация и сверка по локальным файлам вместо живых вызовов официального MCP с его дневной квотой. | Сними контекст экрана онбординга из Figma в docs/design/figma и опиши структуру |
| `/ux-copy` | Написать или переписать интерфейсный текст — подписи, кнопки, ошибки, пустые состояния, онбординг, прогресс, подтверждения — по голосу продукта, с тремя вариантами и обоснованием выбора. | Перепиши текст ошибки для экрана сохранения профиля |
| `/ux-copy-review` | Отредактировать и оценить готовые тексты по рубрике — вердикт, 8 критериев, правки «до → после», без похвалы и без переписывания смысла. | Отревью 10 строк из FeedbackForm перед релизом |
| `/ux-strings` | Инвентаризация пользовательских строк проекта — где живут, длины, дубли, расхождения терминов и нарушения анти-слоп; отчёт с приоритетами и планом правок. | Собери инвентаризацию строк в apps/web и покажи топ проблем |
| `/ux-voice` | Собрать или обновить голос продукта (voice & tone) и правила текста из существующих документов, кода и решений — чтобы все тексты писались в одном стиле. | Собери голос продукта из docs/06-communication и зафиксируй в гайде |

## Команды проекта (`package.json`)

| Скрипт | Что запускает |
|---|---|
| `npm run typecheck` | `tsc --noEmit` |
| `npm run test` | `node --experimental-strip-types --test tests/*.test.ts` |
| `npm run qa:smoke` | `node scripts/qa/production-smoke.mjs` |
| `npm run qa:browser` | `node scripts/qa/browser-a11y.mjs` |
| `npm run changelog:collect` | `node --experimental-strip-types scripts/changelog/collect.ts` |
| `npm run changelog:apply` | `node --experimental-strip-types scripts/changelog/apply.ts` |
| `npm run changelog:check` | `node --experimental-strip-types scripts/changelog/apply.ts -- --check` |
| `npm run agents:check` | `sh scripts/check-agent-assets.sh` |
| `npm run doctor:scan` | `node --experimental-strip-types scripts/code-doctor/cli.ts scan` |
| `npm run doctor:apply` | `node --experimental-strip-types scripts/code-doctor/cli.ts apply` |
| `npm run doctor:rollback` | `node --experimental-strip-types scripts/code-doctor/cli.ts rollback` |
| `npm run doctor:report` | `node --experimental-strip-types scripts/code-doctor/cli.ts report` |
| `npm run doctor:state` | `node --experimental-strip-types scripts/code-doctor/cli.ts state` |
| `npm run copy:check` | `node scripts/web/copy-check.mjs` |
| `npm run og:build` | `node scripts/web/build-og-image.mjs` |
| `npm run seo:verify` | `node scripts/seo/verify.mjs` |
| `npm run figma:compare` | `node scripts/web/figma-compare.mjs` |
| `npm run deck:build` | `node scripts/deck/build.mjs` |
| `npm run deck:verify` | `node scripts/deck/verify.mjs` |
| `npm run deck:maps` | `node scripts/deck/maps.mjs` |
| `npm run deck:audit` | `node scripts/deck/audit.mjs` |
| `npm run qa:motion` | `node scripts/web/motion-check.mjs` |
| `npm run db:generate` | `prisma generate` |
| `npm run db:migrate` | `prisma migrate dev` |
| `npm run catalog:validate` | `node --experimental-strip-types src/methodology/v1/competency/cli/catalog.ts` |
| `npm run canonical:validate` | `node --experimental-strip-types src/methodology/v1/competency/cli/canonical-validate.ts` |
| `npm run canonical:report` | `node --experimental-strip-types src/methodology/v1/competency/cli/canonical-validate.ts -- --report` |
| `npm run materials:agent:queue` | `node --experimental-strip-types src/methodology/v1/materials-agent/cli/queue.ts` |
| `npm run model:sync` | `node --experimental-strip-types src/methodology/v1/competency/model/cli/sync.ts` |
| `npm run model:validate` | `node --experimental-strip-types src/methodology/v1/competency/model/cli/validate.ts` |
| `npm run model:views` | `node --experimental-strip-types src/methodology/v1/competency/model/cli/views.ts` |
| `npm run materials:agent:review` | `node --experimental-strip-types src/methodology/v1/materials-agent/cli/review.ts` |
| `npm run learning:validate` | `node --experimental-strip-types src/methodology/v1/learning-sources/cli/validate.ts` |
| `npm run learning:audit` | `node --experimental-strip-types src/methodology/v1/learning-sources/cli/audit.ts` |
| `npm run learning:map` | `node --experimental-strip-types src/methodology/v1/learning-sources/cli/map.ts` |
| `npm run learning:topics` | `node --experimental-strip-types src/methodology/v1/learning-sources/cli/topics.ts` |
| `npm run release:report` | `node --experimental-strip-types scripts/release/validate.ts -- --release beta-1 --report --allow-draft` |
| `npm run release:validate` | `node --experimental-strip-types scripts/release/validate.ts -- --release beta-1` |
| `npm run release:validate:draft` | `node --experimental-strip-types scripts/release/validate.ts -- --release beta-1 --allow-draft` |
| `npm run release:build` | `node --experimental-strip-types scripts/release/build.ts -- --release beta-1` |
| `npm run release:build:draft` | `node --experimental-strip-types scripts/release/build.ts -- --release beta-1 --allow-draft` |
| `npm run web:dev` | `npm --workspace apps/web run dev` |
| `npm run web:build` | `npm run release:build:draft && npm --workspace apps/web run build` |
| `npm run web:build:release` | `npm run release:validate && npm run release:build && npm --workspace apps/web run build` |
| `npm run web:start` | `npm --workspace apps/web run start` |
| `npm run web:typecheck` | `npm run release:build:draft && npm --workspace apps/web run typecheck` |
| `npm run db:deploy` | `prisma migrate deploy` |
| `npm run metrics:report` | `node --experimental-strip-types scripts/metrics/report.ts` |
| `npm run finance:model` | `node --experimental-strip-types scripts/business-model/financial-model.ts` |
| `npm run finance:expansion` | `node --experimental-strip-types scripts/business-model/expansion-model.ts` |
| `npm run db:local:prepare` | `node --experimental-strip-types scripts/dev/local-schema.ts` |
| `npm run db:local:push` | `prisma db push --schema prisma/schema.local.prisma --skip-generate` |
| `npm run db:local:generate` | `prisma generate --schema prisma/schema.local.prisma` |
| `npm run db:local` | `npm run db:local:prepare && npm run db:local:push && npm run db:local:generate` |
| `npm run learning:aggregate` | `node --experimental-strip-types src/methodology/v1/learning-sources/cli/aggregate.ts` |
| `npm run sources:expand` | `node --experimental-strip-types src/methodology/v1/learning-sources/cli/expand.ts` |
| `npm run sources:provider-test` | `node --experimental-strip-types src/methodology/v1/learning-sources/cli/provider-test.ts` |
| `npm run materials:accept` | `node --experimental-strip-types src/methodology/v1/materials-agent/cli/accept.ts` |
| `npm run materials:verify` | `node --experimental-strip-types src/methodology/v1/materials-agent/cli/verify.ts` |
| `npm run materials:coverage` | `node --experimental-strip-types src/methodology/v1/materials-agent/cli/coverage.ts` |
| `npm run reviews:export` | `node --experimental-strip-types scripts/reviews/export.ts` |
| `npm run reviews:decide` | `node --experimental-strip-types scripts/reviews/decide.ts` |
| `npm run sources:remove` | `node --experimental-strip-types src/methodology/v1/learning-sources/cli/remove.ts` |
| `npm run sources:access` | `node --experimental-strip-types src/methodology/v1/learning-sources/cli/access.ts` |
| `npm run sources:repair` | `node --experimental-strip-types src/methodology/v1/learning-sources/cli/repair.ts` |
| `npm run aggregate` | `node --experimental-strip-types scripts/aggregate/index.ts` |
| `npm run materials:daily` | `node --experimental-strip-types src/methodology/v1/materials-agent/cli/daily.ts` |
| `npm run descriptions:agent` | `node --experimental-strip-types src/methodology/v1/competency/cli/descriptions-agent.ts` |
| `npm run descriptions:validate` | `node --experimental-strip-types src/methodology/v1/competency/cli/descriptions-validate.ts` |
| `npm run tasks:list` | `node --experimental-strip-types scripts/tasks/cli.ts list` |
| `npm run tasks:add` | `node --experimental-strip-types scripts/tasks/cli.ts add` |
| `npm run tasks:sync` | `node --experimental-strip-types scripts/tasks/cli.ts sync` |
| `npm run tasks:doctor` | `node --experimental-strip-types scripts/tasks/cli.ts doctor` |
| `npm run contracts:validate` | `node --experimental-strip-types src/methodology/v1/contracts/cli/validate.ts` |
| `npm run run:cli` | `node --experimental-strip-types src/methodology/v1/workflow/cli/run.ts` |
| `npm run review:shadow` | `node --experimental-strip-types src/methodology/v1/review/cli/shadow.ts` |
| `npm run tasks:project` | `node --experimental-strip-types scripts/tasks/project.ts` |
| `npm run materials:import-ledger` | `node --experimental-strip-types scripts/materials/import-ledger.ts` |
| `npm run release:promote` | `node --experimental-strip-types scripts/release/promote.ts` |
| `npm run release:publications` | `node --experimental-strip-types scripts/release/publications.ts` |
| `npm run guides:agent` | `node --env-file-if-exists=.env.local --experimental-strip-types src/methodology/v1/guides/cli/pilot.ts` |
| `npm run guides:audit` | `node --experimental-strip-types src/methodology/v1/guides/cli/audit.ts` |
| `npm run guides:review` | `node --env-file-if-exists=.env.local --experimental-strip-types src/methodology/v1/guides/cli/review.ts` |
| `npm run matrix:validate` | `node --experimental-strip-types src/methodology/v1/matrix/cli/validate.ts` |
| `npm run matrix:report` | `node --experimental-strip-types src/methodology/v1/matrix/cli/validate.ts` |
| `npm run market:fixtures` | `node --experimental-strip-types scripts/market/make-demo-fixtures.ts` |
| `npm run market:demo` | `node --experimental-strip-types src/methodology/v1/market/cli/demo.ts` |
| `npm run market:validate` | `node --experimental-strip-types src/methodology/v1/market/cli/validate.ts` |
| `npm run market:benchmark` | `node --experimental-strip-types src/methodology/v1/market/cli/benchmark.ts` |
| `npm run market:doctor` | `node --experimental-strip-types src/methodology/v1/market/cli/doctor.ts` |
| `npm run market:collect` | `node --env-file-if-exists=.env.local --experimental-strip-types src/methodology/v1/market/cli/collect.ts` |
| `npm run market:map` | `node --experimental-strip-types src/methodology/v1/market/cli/map.ts` |
| `npm run market:aggregate` | `node --experimental-strip-types src/methodology/v1/market/cli/aggregate.ts` |
| `npm run market:pipeline` | `node --experimental-strip-types src/methodology/v1/market/cli/pipeline.ts` |
| `npm run market:rollback` | `node --experimental-strip-types src/methodology/v1/market/cli/rollback.ts` |
| `npm run market:publish` | `node --experimental-strip-types src/methodology/v1/market/cli/pipeline.ts` |
| `npm run market:hh-auth` | `node --env-file-if-exists=.env.local scripts/market/hh-auth.mjs` |
| `npm run market:hh-token` | `node --env-file-if-exists=.env.local scripts/market/hh-token.mjs` |

## Как пользоваться

- В сообщении: `/имя-навыка` — например `/ux-copy` или `/ba-spec`.
- Или словами: «перепиши этот текст», «проверь документацию» — агент загрузит подходящий навык сам.
- Полный реестр всех ролей: `~/dev/dsh-skills/INDEX.md`.
