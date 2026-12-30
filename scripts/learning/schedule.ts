/**
 * DS-09.4 · Внешний планировщик (cron/CLI), не зависящий от открытой вкладки.
 *
 * В этой сессии разрешены только fixture/dry-run прогоны: живые вызовы
 * провайдера и ключи не читаются. Расписание по умолчанию выключено в
 * настройках; без явного включения скрипт возвращает SCHEDULE_DISABLED.
 *
 * Запуск (после подготовки локальной тестовой БД):
 *   npm run learning:schedule -- --mode fixture
 */
import { PrismaClient } from "@prisma/client";
import {
  LearningEngine,
  isScheduleDue,
  scheduleSlotKey,
} from "../../src/methodology/v1/learning-automation/engine.ts";
import {
  FixtureLearningTransport,
  HardBlockedLiveTransport,
} from "../../src/methodology/v1/learning-automation/transport.ts";
import { PrismaLearningStore } from "../../src/methodology/v1/learning-automation/prisma-store.ts";
import { parseSettings } from "../../src/methodology/v1/learning-automation/store.ts";
import {
  syntheticAcceptReviewRaw,
  syntheticFocusDraft,
  syntheticFocusInput,
  syntheticOwnSolution,
} from "../../src/methodology/v1/learning-automation/fixtures.ts";
import { loadSourceAuthority, loadTrackedSnapshot } from "../../src/methodology/v1/learning-automation/tracked.ts";

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

const mode = arg("--mode") ?? "fixture";
if (mode !== "fixture" && mode !== "dry_run") {
  console.error(
    JSON.stringify({
      ok: false,
      status: "blocked",
      blockingReasons: ["SIMULATION_ONLY"],
      message: "Внешний планировщик в этой сессии работает только в fixture/dry-run; живые вызовы запрещены",
    }),
  );
  process.exit(2);
}

const root = process.cwd();
const [tracked, authority] = await Promise.all([loadTrackedSnapshot(root), loadSourceAuthority(root)]);
const db = new PrismaClient();
const store = new PrismaLearningStore(db);

try {
  const settings = parseSettings(await store.getSettings());
  const now = new Date();
  const cycles = await store.listCycles();
  const lastScheduledRunAt =
    cycles
      .filter((cycle) => cycle.trigger === "schedule" && cycle.status !== "SKIPPED_DUPLICATE")
      .map((cycle) => new Date(cycle.createdAt))
      .sort((a, b) => b.getTime() - a.getTime())[0] ?? null;

  if (!settings.scheduleEnabled) {
    console.log(
      JSON.stringify(
        {
          ok: true,
          mode,
          status: "skipped",
          skipped: "SCHEDULE_DISABLED",
          blockingReasons: ["SCHEDULE_DISABLED"],
          issues: ["Расписание выключено по умолчанию"],
        },
        null,
        2,
      ),
    );
  } else if (!isScheduleDue({ settings, lastScheduledRunAt, now })) {
    console.log(
      JSON.stringify(
        {
          ok: true,
          mode,
          status: "skipped",
          skipped: "NOT_DUE",
          blockingReasons: [],
          issues: ["Следующий запуск ещё не наступил"],
        },
        null,
        2,
      ),
    );
  } else {
    const slotKey = scheduleSlotKey(now, settings.timezone);
    const input = syntheticFocusInput(tracked, {
      runId: `SCHEDULE-${slotKey}`,
      runKey: slotKey,
    });
    input.cycle.trigger = "schedule";
    input.cycle.mode = mode === "dry_run" ? "dry_run" : "fixture";
    input.cycle.requestedBy = "external-scheduler";
    const transport =
      mode === "dry_run"
        ? new HardBlockedLiveTransport()
        : new FixtureLearningTransport([
            JSON.stringify(syntheticFocusDraft(input)),
            JSON.stringify(syntheticOwnSolution()),
            JSON.stringify(syntheticAcceptReviewRaw()),
          ]);
    const engine = new LearningEngine({ store, transport, authority, tracked });
    const result = await engine.runCycle(input, {
      simulationPolicy: { actorEmail: "external-scheduler" },
    });
    console.log(
      JSON.stringify(
        {
          ok: true,
          mode,
          status: result.status,
          skipped: result.skipped,
          blockingReasons: result.blockingReasons,
          cycleId: result.cycleId,
          verdict: result.verdict,
          issues: result.issues,
        },
        null,
        2,
      ),
    );
  }
} finally {
  await db.$disconnect();
}
