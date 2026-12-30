"use server";

import { evaluateAttempt } from "../../../../../../src/methodology/v1/learning-components/attempts.ts";
import { syntheticTaskById } from "../../../../../../src/methodology/v1/learning-components/fixtures.ts";
import type {
  AttemptEvaluation,
  PublicResponseEnvelope,
} from "../../../../../../src/methodology/v1/learning-components/types.ts";

function ensureStandEnabled() {
  if (process.env.NODE_ENV === "production" || process.env.LEARNING_STAND !== "1") {
    throw new Error("Локальный стенд отключён");
  }
}

/**
 * Приём ответа на локальном стенде: синтетическая задача и эталон остаются
 * на сервере, клиент получает только результат проверки без ключа ответа.
 */
export async function submitStandAttempt(
  envelope: PublicResponseEnvelope,
): Promise<AttemptEvaluation> {
  ensureStandEnabled();
  const task = syntheticTaskById(envelope?.taskId);
  if (!task) {
    return {
      resultVersion: "ds09.5-attempt-result/1",
      taskId: String(envelope?.taskId ?? "unknown"),
      taskVersion: Number(envelope?.taskVersion ?? 1),
      taskFormat: envelope?.format ?? "quiz",
      componentId: envelope?.componentId ?? "learning-quiz",
      componentVersion: Number(envelope?.componentVersion ?? 0),
      paramsVersion: String(envelope?.paramsVersion ?? ""),
      responseVersion: String(envelope?.responseVersion ?? ""),
      attemptNumber: 1,
      hintsUsed: Number(envelope?.hintsUsed ?? 0),
      supportLevel: "independent",
      checkPolicy: "deterministic_auto",
      status: "invalid_response",
      checks: [],
      manualCriteria: [],
      feedbackTitle: "Ответ не отправлен",
      feedbackText: "Задание не найдено. Вернись на стенд и выбери пример снова.",
      issues: ["Задание не найдено"],
      retryAllowed: true,
    };
  }
  return evaluateAttempt({ task, rawResponse: envelope });
}
