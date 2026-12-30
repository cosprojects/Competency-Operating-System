import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiCapability } from "@/lib/access";
import type { Capability } from "@/lib/access-core";
import { sameOrigin } from "@/lib/auth";
import { recordAdminAction } from "@/lib/audit";
import { LearningEngine } from "../../../../../../../src/methodology/v1/learning-automation/engine.ts";
import {
  createFixtureEngine,
  createLearningStore,
  fixtureTransportForCycle,
  fixtureTransportForInput,
  learningContext,
  methodologistReviewTransport,
} from "@/lib/learning-server";

export const dynamic = "force-dynamic";

const bodySchema = z
  .object({
    action: z.enum([
      "run_fixture",
      "pause",
      "stop",
      "resume",
      "retry",
      "edit_draft",
      "review_version",
      "simulate_publish",
      "rollback",
      "publish_test_catalog",
      "publish_public",
      "save_settings",
      "update_agent",
      "compare_versions",
    ]),
    cycleId: z.string().trim().min(1).max(200).optional(),
    taskId: z.string().trim().min(1).max(200).optional(),
    version: z.number().int().min(1).optional(),
    baseVersion: z.number().int().min(1).optional(),
    taskVersion: z.number().int().min(1).optional(),
    targetVersion: z.number().int().min(1).optional(),
    leftVersion: z.number().int().min(1).optional(),
    rightVersion: z.number().int().min(1).optional(),
    edits: z.record(z.unknown()).optional(),
    patch: z.record(z.unknown()).optional(),
    config: z.record(z.unknown()).optional(),
    reason: z.string().trim().max(1200).optional(),
  })
  .strict();

const ACTION_CAPABILITY: Record<z.infer<typeof bodySchema>["action"], Capability> = {
  run_fixture: "learning:run",
  pause: "learning:run",
  stop: "learning:run",
  resume: "learning:run",
  retry: "learning:run",
  edit_draft: "learning:run",
  review_version: "learning:review",
  simulate_publish: "learning:publish",
  rollback: "learning:publish",
  publish_test_catalog: "learning:publish",
  publish_public: "learning:publish",
  save_settings: "learning:settings",
  update_agent: "learning:settings",
  compare_versions: "learning:read",
};

function requireReason(value: string | undefined): string | null {
  return value && value.trim() ? value.trim() : null;
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) {
    return NextResponse.json({ error: "Некорректный источник запроса" }, { status: 403 });
  }
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "Нужен JSON-запрос" }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json({ error: "Проверь поля запроса" }, { status: 400 });
  }
  const body = parsed.data;
  const capability = ACTION_CAPABILITY[body.action];
  const admin = await requireApiCapability(capability);
  if (!admin) {
    return NextResponse.json({ error: "Нет права на это действие" }, { status: 403 });
  }

  try {
    if (body.action === "run_fixture") {
      const { engine, input } = await createFixtureEngine();
      const result = await engine.runCycle(input, {
        simulationPolicy: { actorId: admin.id, actorEmail: admin.email },
      });
      return NextResponse.json({ ok: true, result });
    }

    if (body.action === "pause" || body.action === "stop") {
      const reason = requireReason(body.reason);
      if (!body.cycleId || !reason) {
        return NextResponse.json({ error: "Нужны цикл и причина" }, { status: 400 });
      }
      const { engine } = await createFixtureEngine();
      const cycle =
        body.action === "pause"
          ? await engine.pauseCycle(body.cycleId, admin, reason)
          : await engine.stopCycle(body.cycleId, admin, reason);
      return NextResponse.json({ ok: true, cycle });
    }

    if (body.action === "resume" || body.action === "retry") {
      const reason = requireReason(body.reason);
      if (!body.cycleId || !reason) {
        return NextResponse.json({ error: "Нужны цикл и причина" }, { status: 400 });
      }
      const store = createLearningStore();
      const { tracked, authority } = await learningContext();
      const transport = await fixtureTransportForCycle(store, body.cycleId);
      const engine = new LearningEngine({ store, transport, authority, tracked });
      const result =
        body.action === "resume"
          ? await engine.resumeCycle(body.cycleId, admin)
          : await engine.retryFailedStep(body.cycleId, admin);
      return NextResponse.json({ ok: true, result });
    }

    if (body.action === "edit_draft") {
      const reason = requireReason(body.reason);
      if (!body.taskId || !body.baseVersion || !body.edits || !reason) {
        return NextResponse.json({ error: "Нужны версия, правки и причина" }, { status: 400 });
      }
      const { engine } = await createFixtureEngine();
      const result = await engine.editDraftVersion({
        taskId: body.taskId,
        baseVersion: body.baseVersion,
        edits: body.edits,
        author: admin,
        reason,
      });
      if (!result.ok) {
        return NextResponse.json(
          {
            ok: false,
            error: `Версия не создана: ${result.issues.join("; ") || result.blockingReasons.join(", ")}. Старые версии сохранены.`,
            blockingReasons: result.blockingReasons,
          },
          { status: 409 },
        );
      }
      return NextResponse.json({ ok: true, version: result.version, blockingReasons: result.blockingReasons });
    }

    if (body.action === "review_version") {
      if (!body.taskId || !body.taskVersion) {
        return NextResponse.json({ error: "Нужны задание и версия" }, { status: 400 });
      }
      const store = createLearningStore();
      const { tracked, authority } = await learningContext();
      const engine = new LearningEngine({
        store,
        transport: methodologistReviewTransport(),
        authority,
        tracked,
      });
      const result = await engine.reviewVersion({
        taskId: body.taskId,
        taskVersion: body.taskVersion,
      });
      return NextResponse.json({ ok: true, result });
    }

    if (body.action === "simulate_publish") {
      const reason = requireReason(body.reason);
      if (!body.taskId || !body.version || !reason) {
        return NextResponse.json({ error: "Нужны задание, версия и причина" }, { status: 400 });
      }
      const { engine } = await createFixtureEngine();
      const result = await engine.simulateTestPublication({
        taskId: body.taskId,
        version: body.version,
        actor: admin,
        reason,
        allowProjectPlaceholders: true,
      });
      if (!result.ok) {
        return NextResponse.json(
          {
            ok: false,
            error: `Симуляция не прошла: ${result.blockingReasons.join(", ")}. Настоящий каталог не изменён.`,
            blockingReasons: result.blockingReasons,
          },
          { status: 409 },
        );
      }
      return NextResponse.json({ ok: true, publication: result.publication, blockingReasons: result.blockingReasons });
    }

    if (body.action === "rollback") {
      const reason = requireReason(body.reason);
      if (!body.taskId || !body.targetVersion || !reason) {
        return NextResponse.json({ error: "Нужны задание, версия и причина" }, { status: 400 });
      }
      const { engine } = await createFixtureEngine();
      const result = await engine.rollbackPublication({
        taskId: body.taskId,
        targetVersion: body.targetVersion,
        actor: admin,
        reason,
      });
      if (!result.ok) {
        return NextResponse.json(
          {
            ok: false,
            error: `Откат не выполнен: ${result.issues.join("; ")}. Активная версия сохранена.`,
            blockingReasons: result.blockingReasons,
          },
          { status: 409 },
        );
      }
      return NextResponse.json({ ok: true, publication: result.publication });
    }

    if (body.action === "publish_test_catalog" || body.action === "publish_public") {
      const { engine } = await createFixtureEngine();
      const result =
        body.action === "publish_test_catalog"
          ? await engine.publishToTestCatalog()
          : await engine.attemptPublicAutopublish();
      await recordAdminAction({
        actorId: admin.id,
        actorEmail: admin.email,
        action: "learning.publication.blocked",
        targetType: "LearningTask",
        targetId: body.taskId ?? null,
        meta: { action: body.action, blockingReasons: result.blockingReasons },
      });
      return NextResponse.json(
        {
          ok: false,
          error: `${result.issues.join(". ")}.`,
          blockingReasons: result.blockingReasons,
        },
        { status: 409 },
      );
    }

    if (body.action === "save_settings") {
      const reason = requireReason(body.reason);
      if (!body.patch || !reason) {
        return NextResponse.json({ error: "Нужны настройки и причина" }, { status: 400 });
      }
      const { engine } = await createFixtureEngine();
      const result = await engine.updateSettings({ patch: body.patch, actor: admin, reason });
      if (!result.ok) {
        return NextResponse.json(
          { ok: false, error: `Настройки не сохранены: ${result.issues.join("; ")}. Прежние значения сохранены.` },
          { status: 400 },
        );
      }
      return NextResponse.json({ ok: true, settings: result.settings });
    }

    if (body.action === "update_agent") {
      const reason = requireReason(body.reason);
      if (!body.config || !reason) {
        return NextResponse.json({ error: "Нужны настройки агента и причина" }, { status: 400 });
      }
      const { engine } = await createFixtureEngine();
      const result = await engine.updateAgentConfig({ config: body.config, actor: admin, reason });
      if (!result.ok) {
        return NextResponse.json(
          { ok: false, error: `Агент не сохранён: ${result.issues.join("; ")}. Прежние значения сохранены.` },
          { status: 400 },
        );
      }
      return NextResponse.json({ ok: true, config: result.config });
    }

    if (body.action === "compare_versions") {
      if (!body.taskId || !body.leftVersion || !body.rightVersion) {
        return NextResponse.json({ error: "Нужны задание и две версии" }, { status: 400 });
      }
      const { engine } = await createFixtureEngine();
      const comparison = await engine.compareVersions({
        taskId: body.taskId,
        leftVersion: body.leftVersion,
        rightVersion: body.rightVersion,
      });
      return NextResponse.json({ ok: true, comparison });
    }

    return NextResponse.json({ error: "Неизвестное действие" }, { status: 400 });
  } catch (error) {
    return NextResponse.json(
      {
        error: `Действие не выполнилось: ${error instanceof Error ? error.message : "неизвестная ошибка"}. Состояние сохранено.`,
      },
      { status: 500 },
    );
  }
}
