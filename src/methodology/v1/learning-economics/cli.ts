/**
 * DS-09.8 · Локальная команда воспроизведения расчёта на синтетическом журнале.
 *
 * Только локальный fixture/dry-run: без сети, ключей, env, БД и пользовательских записей.
 * Машиночитаемый JSON печатается в stdout. Пример:
 *   node --experimental-strip-types src/methodology/v1/learning-economics/cli.ts
 *   node --experimental-strip-types src/methodology/v1/learning-economics/cli.ts > local-axiona/DS-09/DS-09.8-example.json
 */
import { computeLearningEconomics } from "./compute.ts";
import { runDs094FixtureScenario } from "./ds094-adapter.ts";
import { syntheticEconomicsFixture } from "./fixtures.ts";

async function main(): Promise<void> {
  const fixture = syntheticEconomicsFixture();
  const journalResult = computeLearningEconomics(fixture.input);
  const ds094 = await runDs094FixtureScenario();
  const output = {
    schemaVersion: "ds09.8-example/1",
    command:
      "node --experimental-strip-types src/methodology/v1/learning-economics/cli.ts",
    deterministic: true,
    syntheticJournal: {
      fixtureLabel: journalResult.meta.label,
      compositeCaseEvaluation: fixture.compositeCaseEvaluation,
      result: journalResult,
    },
    ds094FixtureReconciliation: {
      scenario: ds094.reconciliation.scenario,
      source: ds094.reconciliation.source,
      reconciliation: ds094.reconciliation,
      result: {
        meta: ds094.result.meta,
        journal: {
          stats: ds094.result.journal.stats,
          gaps: ds094.result.journal.gaps,
          byCycle: ds094.result.journal.byCycle,
        },
        totals: {
          combined: ds094.result.totals.combined,
          model: ds094.result.totals.model,
          manual: ds094.result.totals.manual,
        },
        unitCosts: {
          acceptedObjective: ds094.result.unitCosts.acceptedObjective,
          acceptedTaskVersion: ds094.result.unitCosts.acceptedTaskVersion,
          additionalVariant: ds094.result.unitCosts.additionalVariant,
          recheck: ds094.result.unitCosts.recheck,
          manualRevision: ds094.result.unitCosts.manualRevision,
        },
        learners: ds094.result.learners,
      },
    },
    privacy: {
      answerKeysIncluded: false,
      rawAnswersIncluded: false,
      secretsIncluded: false,
      personalDataIncluded: false,
      environmentRead: false,
      databaseRead: false,
      externalRequests: false,
    },
  };
  process.stdout.write(`${JSON.stringify(output, null, 2)}\n`);
}

await main();
