import { getDb } from "./db";
import { LearningEngine } from "../../../../src/methodology/v1/learning-automation/engine.ts";
import {
  FixtureLearningTransport,
  HardBlockedLiveTransport,
  type LearningTransport,
} from "../../../../src/methodology/v1/learning-automation/transport.ts";
import { PrismaLearningStore } from "../../../../src/methodology/v1/learning-automation/prisma-store.ts";
import {
  syntheticAcceptReviewRaw,
  syntheticFocusDraft,
  syntheticFocusInput,
  syntheticOwnSolution,
} from "../../../../src/methodology/v1/learning-automation/fixtures.ts";
import {
  loadSourceAuthority,
  loadTrackedSnapshot,
} from "../../../../src/methodology/v1/learning-automation/tracked.ts";
import type { LearningInput } from "../../../../src/methodology/v1/learning-automation/schemas.ts";
import type { LearningStore } from "../../../../src/methodology/v1/learning-automation/store.ts";

export const UI_FIXTURE_RUN_ID = "UI-FIXTURE-FOCUS-01";
export const UI_FIXTURE_RUN_KEY = "manual:ui-fixture:it.uxui:ui-accessibility:focus";

export function createLearningStore(): PrismaLearningStore {
  return new PrismaLearningStore(getDb());
}

export async function learningContext() {
  const root = process.cwd();
  const [tracked, authority] = await Promise.all([loadTrackedSnapshot(root), loadSourceAuthority(root)]);
  return { root, tracked, authority };
}

export async function fixtureInputForUi(): Promise<LearningInput> {
  const { tracked } = await learningContext();
  const input = syntheticFocusInput(tracked, {
    runId: UI_FIXTURE_RUN_ID,
    runKey: UI_FIXTURE_RUN_KEY,
  });
  return input;
}

export function fixtureTransportForInput(input: LearningInput): LearningTransport {
  return new FixtureLearningTransport([
    JSON.stringify(syntheticFocusDraft(input)),
    JSON.stringify(syntheticOwnSolution()),
    JSON.stringify(syntheticAcceptReviewRaw()),
  ]);
}

export function methodologistReviewTransport(): LearningTransport {
  return new FixtureLearningTransport([
    JSON.stringify(syntheticOwnSolution()),
    JSON.stringify(syntheticAcceptReviewRaw()),
  ]);
}

/**
 * Подбирает оставшиеся fixture-ответы для продолжения/повтора цикла:
 * генератор нужен только если версии ещё нет, методолог — если нет ревью.
 */
export async function fixtureTransportForCycle(
  store: LearningStore,
  cycleId: string,
): Promise<LearningTransport> {
  const cycle = await store.getCycle(cycleId);
  if (!cycle) return new HardBlockedLiveTransport();
  const input = JSON.parse(cycle.inputJson) as LearningInput;
  const versions = (await store.listAllTaskVersions()).filter((item) => item.cycleId === cycleId);
  const queue: Array<string | { content: string }> = [];
  if (versions.length === 0) {
    queue.push(JSON.stringify(syntheticFocusDraft(input)));
  }
  const latest = versions.at(-1);
  const reviews = latest ? await store.listReviews(latest.taskId) : [];
  const hasReviewForLatest = latest ? reviews.some((review) => review.taskVersion === latest.version) : false;
  if (latest && !hasReviewForLatest) {
    queue.push(JSON.stringify(syntheticOwnSolution()));
    queue.push(JSON.stringify(syntheticAcceptReviewRaw()));
  }
  return new FixtureLearningTransport(queue);
}

export async function createFixtureEngine(transport?: LearningTransport) {
  const store = createLearningStore();
  const { tracked, authority } = await learningContext();
  const input = await fixtureInputForUi();
  const engine = new LearningEngine({
    store,
    transport: transport ?? fixtureTransportForInput(input),
    authority,
    tracked,
  });
  return { engine, store, input, tracked, authority };
}

/**
 * Админка в этой сессии работает только как fixture/dry-run. Живой транспорт
 * возвращается лишь явной фабрикой с ключом вне этой сессии; здесь — блокировка.
 */
export function serverTransportForUi(): LearningTransport {
  return new HardBlockedLiveTransport();
}
