import Link from "next/link";
import { Eyebrow } from "@/components/ui/Eyebrow";
import { LearningRunButton } from "@/components/admin/LearningAdminActions";
import { LearningSettingsForm } from "@/components/admin/LearningSettingsForm";
import styles from "@/components/admin/Learning.module.css";
import { can, requireCapability } from "@/lib/access";
import { createLearningStore } from "@/lib/learning-server";
import { buildCostReport } from "../../../../../../src/methodology/v1/learning-automation/budget.ts";
import { nextScheduledAt } from "../../../../../../src/methodology/v1/learning-automation/engine.ts";
import { parseSettings } from "../../../../../../src/methodology/v1/learning-automation/store.ts";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Обучение → Агенты — AXIONA admin",
};

function fmt(value: string | null | undefined): string {
  return value ? value.slice(0, 16).replace("T", " ") : "—";
}

function money(value: number, currency: string | null): string {
  return `${value.toFixed(4)} ${currency ?? "(валюта не задана)"}`;
}

function verdictLabel(verdict: string | null | undefined): string {
  if (verdict === "accept_pilot") return "принять в пилот";
  if (verdict === "revise") return "вернуть на доработку";
  if (verdict === "reject") return "отклонить";
  if (verdict === "send_to_human") return "передать человеку";
  return "ожидает проверки";
}

function statusLabel(status: string): string {
  if (status === "COMPLETED") return "завершён";
  if (status === "AWAITING_REVIEW") return "ждёт решения";
  if (status === "PAUSED") return "на паузе";
  if (status === "STOPPED") return "остановлен";
  if (status === "BLOCKED") return "заблокирован";
  if (status === "FAILED") return "ошибка";
  if (status === "SKIPPED_DUPLICATE") return "повтор пропущен";
  return status.toLowerCase();
}

export default async function AdminLearningPage() {
  const admin = await requireCapability("learning:read", "/admin/learning");
  const store = createLearningStore();
  const [cycles, settingsRecord, agentRecords, objectives, versions, reviews, usage, audit] = await Promise.all([
    store.listCycles(),
    store.getSettings(),
    store.listAgentConfigs(),
    store.listObjectives(),
    store.listAllTaskVersions(),
    store.listAllReviews(),
    store.listUsage(),
    store.listAudit(),
  ]);

  const orderedCycles = [...cycles].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const latestCycle = orderedCycles[0] ?? null;
  const parsedSettings = parseSettings(settingsRecord);
  const lastScheduled = orderedCycles
    .filter((cycle) => cycle.trigger === "schedule")
    .map((cycle) => cycle.createdAt)
    .sort()
    .at(-1);
  const nextRun = nextScheduledAt({
    settings: parsedSettings,
    lastScheduledRunAt: lastScheduled ? new Date(lastScheduled) : null,
    now: new Date(),
  });
  const latestVersion = [...versions].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null;
  const acceptedVersion =
    [...versions]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .find((item) => item.status === "simulated_published" || item.status === "accepted_pilot") ?? latestVersion;
  const cost = buildCostReport({
    usage,
    acceptedTaskId: acceptedVersion?.taskId ?? null,
    acceptedVersion: acceptedVersion?.version ?? null,
    timezone: parsedSettings.timezone,
    now: new Date(),
    currency: parsedSettings.currency,
  });
  const latestUsage = latestCycle ? usage.filter((item) => item.cycleId === latestCycle.id) : [];
  const latestCost = buildCostReport({
    usage: latestUsage,
    acceptedTaskId: null,
    acceptedVersion: null,
    timezone: parsedSettings.timezone,
    now: new Date(),
    currency: parsedSettings.currency,
  });
  const maxRevisions = parsedSettings.maxRevisionsPerTask;
  const canRun = can(admin, "learning:run");
  const canSettings = can(admin, "learning:settings");

  const chainRows = orderedCycles.slice(0, 20).map((cycle) => {
    const cycleObjectives = objectives.filter((item) => item.cycleId === cycle.id);
    const objective = cycleObjectives[0] ?? null;
    const cycleVersions = versions.filter((item) => item.cycleId === cycle.id).sort((a, b) => b.version - a.version);
    const version = cycleVersions[0] ?? null;
    const review = version
      ? [...reviews].reverse().find((item) => item.taskId === version.taskId && item.taskVersion === version.version)
      : null;
    const input = JSON.parse(cycle.inputJson) as {
      allowedSources?: Array<{ sourceId: string }>;
    };
    const blockers = new Set<string>(review ? (JSON.parse(review.blockingReasonsJson) as string[]) : []);
    if (version) {
      const payload = JSON.parse(version.payloadJson) as { objective?: { blockingReasons?: string[] } };
      for (const reason of payload.objective?.blockingReasons ?? []) blockers.add(reason);
    }
    return {
      cycle,
      sourceIds: (input.allowedSources ?? []).map((source) => source.sourceId),
      objectiveId: objective?.objectiveId ?? null,
      taskId: version?.taskId ?? null,
      version: version?.version ?? null,
      verdict: review?.verdict ?? null,
      blockers: [...blockers],
    };
  });

  const recentReviews = [...reviews].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 12);

  return (
    <>
      <div className="page-head">
        <Eyebrow as="div">Обучение</Eyebrow>
        <h1>Агенты</h1>
        <p>
          Цикл проверяет одну цель по видимому фокусу формы. В этой копии работают fixture-прогоны: сеть,
          тестовый и публичный каталог заблокированы.
        </p>
        <div className="actions" style={{ marginTop: 14 }}>
          <LearningRunButton disabled={!canRun} />
          {latestCycle ? (
            <Link className="button secondary small" href={`/admin/learning/${latestCycle.id}`}>
              Открыть последний запуск
            </Link>
          ) : null}
          <Link className="button secondary small" href="/admin/materials">
            Материалы
          </Link>
        </div>
      </div>

      <div className={styles.stack}>
        <section className={styles.section} aria-label="Состояние цикла">
          <div className={styles.statusGrid}>
            <div className={styles.statusCell}>
              <span className={styles.statusLabel}>Режим</span>
              <span className={styles.statusValue}>fixture / dry-run</span>
            </div>
            <div className={styles.statusCell}>
              <span className={styles.statusLabel}>Живые вызовы</span>
              <span className={styles.statusValue}>заблокированы: ключ не передан, сеть запрещена</span>
            </div>
            <div className={styles.statusCell}>
              <span className={styles.statusLabel}>Расписание</span>
              <span className={styles.statusValue}>
                {parsedSettings.scheduleEnabled
                  ? `включено, каждые ${parsedSettings.scheduleFrequencyMinutes ?? "—"} мин (${parsedSettings.timezone})`
                  : "выключено по умолчанию"}
              </span>
            </div>
            <div className={styles.statusCell}>
              <span className={styles.statusLabel}>Тестовая публикация</span>
              <span className={styles.statusValue}>заблокирована в настоящий каталог; доступна изолированная симуляция</span>
            </div>
            <div className={styles.statusCell}>
              <span className={styles.statusLabel}>Публичный выпуск</span>
              <span className={styles.statusValue}>автопубликация выключена</span>
            </div>
            <div className={styles.statusCell}>
              <span className={styles.statusLabel}>Последний и следующий запуск</span>
              <span className={styles.statusValue}>
                {latestCycle ? `${fmt(latestCycle.createdAt)} · ${statusLabel(latestCycle.status)}` : "запусков ещё нет"}
                {" · "}
                {nextRun ? `следующий ${fmt(nextRun.toISOString())}` : "следующий не назначен"}
              </span>
            </div>
          </div>
        </section>

        <section className={styles.section} aria-label="Цепочка запусков">
          <div className={styles.sectionHead}>
            <h2>Цепочка «источник → цель → задание → версия»</h2>
            <p className={styles.note}>От карточки запуска открывается путь к версии и решениям методолога.</p>
          </div>
          {chainRows.length === 0 ? (
            <div className="empty">
              <h2>Циклов ещё нет</h2>
              <p>Нажми «Запустить цикл»: первый fixture-прогон создаст цель, версию задания и решение методолога.</p>
            </div>
          ) : (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Запуск</th>
                    <th>Источник</th>
                    <th>Цель</th>
                    <th>Задание и версия</th>
                    <th>Цикл</th>
                    <th>Методолог</th>
                    <th>Блокеры</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {chainRows.map((row) => (
                    <tr key={row.cycle.id}>
                      <td>
                        <span className={styles.mono}>{row.cycle.runId}</span>
                        <div className="small muted">
                          {row.cycle.trigger} · {row.cycle.mode} · {fmt(row.cycle.createdAt)}
                        </div>
                      </td>
                      <td className={styles.monoCell}>{row.sourceIds.join(", ") || "—"}</td>
                      <td className={styles.monoCell}>{row.objectiveId ?? "—"}</td>
                      <td className={styles.monoCell}>
                        {row.taskId ? `${row.taskId}@v${row.version}` : "версия не создана"}
                      </td>
                      <td>{statusLabel(row.cycle.status)}</td>
                      <td>{verdictLabel(row.verdict)}</td>
                      <td>
                        {row.blockers.length === 0 ? (
                          "—"
                        ) : (
                          <ul className={styles.blockerList}>
                            {row.blockers.slice(0, 4).map((reason) => (
                              <li key={reason} className={styles.blocker}>
                                {reason}
                              </li>
                            ))}
                          </ul>
                        )}
                      </td>
                      <td>
                        <Link className="button secondary small" href={`/admin/learning/${row.cycle.id}`}>
                          Открыть
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className={styles.section} aria-label="Решения методолога">
          <div className={styles.sectionHead}>
            <h2>Решения методолога</h2>
            <p className={styles.note}>Отдельный вызов: сначала собственное решение, затем сверка с эталоном.</p>
          </div>
          {recentReviews.length === 0 ? (
            <div className="empty">
              <h2>Решений пока нет</h2>
              <p>Когда генератор создаст версию задания, независимый методолог вынесет вердикт по каждому критерию.</p>
            </div>
          ) : (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Дата</th>
                    <th>Задание</th>
                    <th>Вердикт</th>
                    <th>Что изменить</th>
                    <th>Блокеры</th>
                  </tr>
                </thead>
                <tbody>
                  {recentReviews.map((review) => {
                    const changes = JSON.parse(review.requiredChangesJson) as string[];
                    const blockers = JSON.parse(review.blockingReasonsJson) as string[];
                    return (
                      <tr key={review.id}>
                        <td>{fmt(review.createdAt)}</td>
                        <td className={styles.monoCell}>
                          {review.taskId}@v{review.taskVersion}
                        </td>
                        <td>{verdictLabel(review.verdict)}</td>
                        <td className={styles.monoCell}>{changes.length > 0 ? changes.join("; ") : "—"}</td>
                        <td>
                          {blockers.length > 0 ? (
                            <ul className={styles.blockerList}>
                              {blockers.slice(0, 4).map((reason) => (
                                <li key={reason} className={styles.blocker}>
                                  {reason}
                                </li>
                              ))}
                            </ul>
                          ) : (
                            "—"
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className={styles.section} aria-label="Расходы и лимиты">
          <div className={styles.sectionHead}>
            <h2>Расходы и лимиты</h2>
            <p className={styles.note}>
              Тариф: {parsedSettings.tariffVersion ?? "не задан"}; валюта: {parsedSettings.currency ?? "не задана"}.
              Неизвестная стоимость не считается нулём.
            </p>
          </div>
          <div className={styles.statusGrid}>
            <div className={styles.statusCell}>
              <span className={styles.statusLabel}>Последний запуск</span>
              <span className={styles.statusValue}>
                {money(latestCost.cycleTotal.known, cost.currency)}
                {latestCost.cycleTotal.unknownAttempts > 0
                  ? ` · неизвестных попыток: ${latestCost.cycleTotal.unknownAttempts}`
                  : ""}
              </span>
              <span className={styles.statusLabel}>
                лимит запуска: {parsedSettings.limitRunAmount === null ? "не задан" : money(parsedSettings.limitRunAmount, cost.currency)}
              </span>
            </div>
            <div className={styles.statusCell}>
              <span className={styles.statusLabel}>Сутки</span>
              <span className={styles.statusValue}>
                {money(cost.periods.day, cost.currency)}
                {cost.periods.unknownDay > 0 ? ` · неизвестных: ${cost.periods.unknownDay}` : ""}
              </span>
              <span className={styles.statusLabel}>
                лимит суток: {parsedSettings.limitDayAmount === null ? "не задан" : money(parsedSettings.limitDayAmount, cost.currency)}
              </span>
            </div>
            <div className={styles.statusCell}>
              <span className={styles.statusLabel}>Месяц</span>
              <span className={styles.statusValue}>
                {money(cost.periods.month, cost.currency)}
                {cost.periods.unknownMonth > 0 ? ` · неизвестных: ${cost.periods.unknownMonth}` : ""}
              </span>
              <span className={styles.statusLabel}>
                лимит месяца: {parsedSettings.limitMonthAmount === null ? "не задан" : money(parsedSettings.limitMonthAmount, cost.currency)}
              </span>
            </div>
          </div>
          {cost.byStep.length === 0 ? (
            <div className="empty">
              <h2>Журнал вызовов пуст</h2>
              <p>После fixture-прогона здесь появятся шаги генератора и методолога с токенами, тарифом и статусом.</p>
            </div>
          ) : (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Шаг</th>
                    <th>Попыток</th>
                    <th>Известная стоимость</th>
                    <th>Неизвестных</th>
                  </tr>
                </thead>
                <tbody>
                  {cost.byStep.map((step) => (
                    <tr key={step.step}>
                      <td className={styles.monoCell}>{step.step}</td>
                      <td>{step.attempts}</td>
                      <td>{money(step.known, cost.currency)}</td>
                      <td>{step.unknownAttempts}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className={styles.note}>
            Стоимость всех попыток цикла: {money(cost.cycleTotal.known, cost.currency)}.
            Стоимость одной принятой версии: {money(cost.acceptedVersion.known, cost.currency)}.
            Неудачных попыток: {cost.cycleTotal.failedAttempts}; повторов: {cost.cycleTotal.retries}.
            Доступных доработок на задание: {maxRevisions}.
          </p>
        </section>

        <section className={styles.section} aria-label="Настройки">
          <LearningSettingsForm
            settings={{
              scheduleEnabled: parsedSettings.scheduleEnabled,
              timezone: parsedSettings.timezone,
              scheduleFrequencyMinutes: parsedSettings.scheduleFrequencyMinutes,
              maxRevisionsPerTask: parsedSettings.maxRevisionsPerTask,
              maxRetryAttempts: parsedSettings.maxRetryAttempts,
              timeoutMs: parsedSettings.timeoutMs,
              parallelism: parsedSettings.parallelism,
              batchSize: parsedSettings.batchSize,
              maxCallsPerRun: parsedSettings.maxCallsPerRun,
              limitRunAmount: parsedSettings.limitRunAmount,
              limitDayAmount: parsedSettings.limitDayAmount,
              limitMonthAmount: parsedSettings.limitMonthAmount,
              currency: parsedSettings.currency,
              tariffVersion: parsedSettings.tariffVersion,
              liveCallsEnabled: parsedSettings.liveCallsEnabled,
              publicAutopublishEnabled: parsedSettings.publicAutopublishEnabled,
              updatedBy: settingsRecord.updatedBy,
              updatedAt: settingsRecord.updatedAt,
            }}
            agents={agentRecords.map((agent) => ({
              agent: agent.agent,
              name: agent.name,
              model: agent.model,
              promptVersion: agent.promptVersion,
              enabled: agent.enabled,
              order: agent.order,
              dependsOn: JSON.parse(agent.dependsOnJson) as string[],
            }))}
            canSettings={canSettings}
          />
        </section>

        <section className={styles.section} aria-label="Аудит">
          <div className={styles.sectionHead}>
            <h2>Аудит действий</h2>
            <p className={styles.note}>Автор, причина и цель действия сохраняются в журнале.</p>
          </div>
          {audit.length === 0 ? (
            <div className="empty">
              <h2>Записей аудита нет</h2>
              <p>Запуск, пауза, редактура, публикация-симуляция и откат появятся здесь с автором и причиной.</p>
            </div>
          ) : (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Дата</th>
                    <th>Действие</th>
                    <th>Автор</th>
                    <th>Цель</th>
                    <th>Причина</th>
                  </tr>
                </thead>
                <tbody>
                  {audit.slice(0, 20).map((item) => (
                    <tr key={item.id}>
                      <td>{fmt(item.createdAt)}</td>
                      <td className={styles.monoCell}>{item.action}</td>
                      <td>{item.actorEmail}</td>
                      <td className={styles.monoCell}>{item.targetId ?? "—"}</td>
                      <td className={styles.monoCell}>{item.reason ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </>
  );
}
