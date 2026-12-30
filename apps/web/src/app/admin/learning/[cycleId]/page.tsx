import Link from "next/link";
import { notFound } from "next/navigation";
import { Eyebrow } from "@/components/ui/Eyebrow";
import { LearningCycleControls } from "@/components/admin/LearningAdminActions";
import styles from "@/components/admin/Learning.module.css";
import { can, requireCapability } from "@/lib/access";
import { createLearningStore } from "@/lib/learning-server";
import { buildCostReport } from "../../../../../../../src/methodology/v1/learning-automation/budget.ts";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Карточка запуска — AXIONA admin",
};

function fmt(value: string | null | undefined): string {
  return value ? value.slice(0, 16).replace("T", " ") : "—";
}

function verdictLabel(verdict: string | null | undefined): string {
  if (verdict === "accept_pilot") return "принять в пилот";
  if (verdict === "revise") return "вернуть на доработку";
  if (verdict === "reject") return "отклонить";
  if (verdict === "send_to_human") return "передать человеку";
  return "—";
}

function money(value: number, currency: string | null): string {
  return `${value.toFixed(4)} ${currency ?? "(валюта не задана)"}`;
}

export default async function AdminLearningCyclePage({
  params,
}: {
  params: Promise<{ cycleId: string }>;
}) {
  const admin = await requireCapability("learning:read", "/admin/learning");
  const { cycleId } = await params;
  const store = createLearningStore();
  const cycle = await store.getCycle(cycleId);
  if (!cycle) notFound();

  const [steps, allObjectives, allVersions, usage, settingsRecord] = await Promise.all([
    store.listSteps(cycleId),
    store.listObjectives(cycleId),
    store.listAllTaskVersions(),
    store.listUsage({ cycleId }),
    store.getSettings(),
  ]);
  const input = JSON.parse(cycle.inputJson) as {
    scope?: { professionId?: string; competencyIds?: string[]; descriptorPart?: string; descriptorLevels?: number[] };
    entities?: { competency?: { descriptorL2?: string; descriptorPart?: string } };
    allowedSources?: Array<{
      sourceId: string;
      url: string;
      title?: string;
      status: string;
      disappearanceOnly?: boolean;
      discoveryOnly?: boolean;
      reviewDecision: string;
      rights?: { state?: string };
      fragment?: { quote?: string | null; locator?: string | null; retrievedAt?: string | null; supports?: string | null };
    }>;
  };
  const objective = allObjectives[0] ?? null;
  const versions = allVersions.filter((item) => item.cycleId === cycleId).sort((a, b) => b.version - a.version);
  const taskIds = [...new Set(versions.map((item) => item.taskId))];
  const reviews = (
    await Promise.all(taskIds.map((taskId) => store.listReviews(taskId)))
  ).flat();
  const publications = (
    await Promise.all(taskIds.map((taskId) => store.listPublications(taskId)))
  ).flat();
  const audit = await store.listAudit();
  const cost = buildCostReport({
    usage,
    acceptedTaskId: versions[0]?.taskId ?? null,
    acceptedVersion: versions[0]?.version ?? null,
    timezone: settingsRecord.timezone,
    now: new Date(),
    currency: settingsRecord.currency,
  });
  const latestVersion = versions[0] ?? null;
  const latestReview = latestVersion
    ? [...reviews].reverse().find(
        (item) => item.taskId === latestVersion.taskId && item.taskVersion === latestVersion.version,
      )
    : null;
  const objectiveBlockers = objective
    ? ((JSON.parse(objective.payloadJson) as { blockingReasons?: string[] }).blockingReasons ?? [])
    : [];
  const reviewBlockers = latestReview ? (JSON.parse(latestReview.blockingReasonsJson) as string[]) : [];
  const blockers = [...new Set([...objectiveBlockers, ...reviewBlockers])];
  const canRun = can(admin, "learning:run");
  const canReview = can(admin, "learning:review");
  const canPublish = can(admin, "learning:publish");
  const activePublication = publications.find((item) => item.active) ?? null;

  return (
    <>
      <div className="page-head">
        <Eyebrow as="div">Обучение → Агенты</Eyebrow>
        <h1>Запуск {cycle.runId}</h1>
        <p>
          Карточка запуска: путь от источника к версии задания, шаги, решения методолога, расходы и журнал.
          Действия ниже меняют только fixture-цикл и не пишут в настоящий каталог.
        </p>
        <div className="actions" style={{ marginTop: 14 }}>
          <Link className="button secondary small" href="/admin/learning">
            К списку агентов
          </Link>
        </div>
      </div>

      <div className={styles.stack}>
        <section className={styles.section} aria-label="Параметры запуска">
          <div className={styles.statusGrid}>
            <div className={styles.statusCell}>
              <span className={styles.statusLabel}>Статус</span>
              <span className={styles.statusValue}>{cycle.status}</span>
            </div>
            <div className={styles.statusCell}>
              <span className={styles.statusLabel}>Триггер и режим</span>
              <span className={styles.statusValue}>
                {cycle.trigger} · {cycle.mode}
              </span>
            </div>
            <div className={styles.statusCell}>
              <span className={styles.statusLabel}>Автор запуска</span>
              <span className={styles.statusValue}>{cycle.requestedBy}</span>
            </div>
            <div className={styles.statusCell}>
              <span className={styles.statusLabel}>Ошибка шага</span>
              <span className={styles.statusValue}>
                {cycle.lastErrorCode ? `${cycle.lastErrorCode}: ${cycle.lastErrorMessage ?? ""}` : "нет"}
              </span>
            </div>
            <div className={styles.statusCell}>
              <span className={styles.statusLabel}>Активная симуляция</span>
              <span className={styles.statusValue}>
                {activePublication
                  ? `v${activePublication.version} · ${activePublication.target}`
                  : "нет: реальная публикация заблокирована"}
              </span>
            </div>
            <div className={styles.statusCell}>
              <span className={styles.statusLabel}>Публичный каталог</span>
              <span className={styles.statusValue}>не изменяется; автопубликация выключена</span>
            </div>
          </div>
        </section>

        <section className={styles.section} aria-label="Путь от источника к версии">
          <div className={styles.sectionHead}>
            <h2>Источник → цель → задание → версия</h2>
            <p className={styles.note}>Блокеры не скрываются: публикация проверяет их до выпуска.</p>
          </div>
          <div className={styles.chainGrid}>
            <div className={styles.chainBox}>
              <h3>Источник</h3>
              {(input.allowedSources ?? []).length === 0 ? (
                <p className={styles.muted}>Разрешённых источников нет: запрос на поиск.</p>
              ) : (
                (input.allowedSources ?? []).map((source) => (
                  <div key={source.sourceId}>
                    <p>
                      <strong>{source.title ?? source.sourceId}</strong>
                    </p>
                    <p className={styles.mono}>{source.url}</p>
                    <p className={styles.note}>
                      {source.sourceId} · {source.status} · права: {source.rights?.state ?? "не указаны"} · review:{" "}
                      {source.reviewDecision}
                    </p>
                    <p className={styles.note}>
                      Фрагмент: {source.fragment?.locator ?? "нет"} · {source.fragment?.retrievedAt ?? "дата не указана"}
                    </p>
                    {source.fragment?.quote ? (
                      <p className={styles.note}>«{source.fragment.quote}»</p>
                    ) : null}
                  </div>
                ))
              )}
            </div>
            <div className={styles.chainBox}>
              <h3>Цель</h3>
              {objective ? (
                <>
                  <p className={styles.mono}>
                    {objective.objectiveId} · {objective.idStatus}
                  </p>
                  <p>
                    {objective.competencyId} · L{objective.descriptorLevel} · {objective.descriptorPart}
                  </p>
                  <p className={styles.note}>{input.entities?.competency?.descriptorL2 ?? ""}</p>
                  <p className={styles.note}>Профессия: {objective.professionId} · контекст: {objective.contextId}</p>
                </>
              ) : (
                <p className={styles.muted}>Цель не создана: цикл остановился до генерации.</p>
              )}
            </div>
            <div className={styles.chainBox}>
              <h3>Задание</h3>
              {versions.length === 0 ? (
                <p className={styles.muted}>Версий задания пока нет.</p>
              ) : (
                <ul>
                  {versions.map((version) => (
                    <li key={version.id}>
                      <span className={styles.mono}>
                        {version.taskId}@v{version.version}
                      </span>{" "}
                      · {version.status} · {version.authorType}
                      {version.changeReason ? ` · ${version.changeReason}` : ""}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className={styles.chainBox}>
              <h3>Версия и блокеры</h3>
              {latestVersion ? (
                <>
                  <p className={styles.mono}>
                    {latestVersion.taskId}@v{latestVersion.version}
                  </p>
                  <p>Вердикт: {verdictLabel(latestReview?.verdict)}</p>
                  <p className={styles.note}>
                    Автор: {latestVersion.authorId ?? latestVersion.authorType}
                    {latestVersion.changeReason ? ` · причина: ${latestVersion.changeReason}` : ""}
                  </p>
                </>
              ) : (
                <p className={styles.muted}>Нет версии для проверки.</p>
              )}
              {blockers.length > 0 ? (
                <ul className={styles.blockerList}>
                  {blockers.map((reason) => (
                    <li key={reason} className={styles.blocker}>
                      {reason}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className={styles.note}>Блокеров нет.</p>
              )}
            </div>
          </div>
        </section>

        <section className={styles.section} aria-label="Управление">
          <div className={styles.sectionHead}>
            <h2>Управление запуском</h2>
            <p className={styles.note}>
              Права разделены: настройка, запуск, ревью и публикация проверяются отдельно.
            </p>
          </div>
          <LearningCycleControls
            cycleId={cycle.id}
            status={cycle.status}
            taskId={latestVersion?.taskId ?? null}
            versions={versions.map((version) => ({
              version: version.version,
              status: version.status,
              authorType: version.authorType,
              authorId: version.authorId,
              changeReason: version.changeReason,
            }))}
            publications={publications.map((item) => ({
              version: item.version,
              status: item.status,
              active: item.active,
              simulation: item.simulation,
              rolledBackBy: item.rolledBackBy,
              rollbackReason: item.rollbackReason,
            }))}
            canRun={canRun}
            canReview={canReview}
            canPublish={canPublish}
          />
        </section>

        <section className={styles.section} aria-label="Шаги цикла">
          <div className={styles.sectionHead}>
            <h2>Шаги и попытки</h2>
            <p className={styles.note}>Журнал хранит резерв до вызова, usage и статус ошибки.</p>
          </div>
          {steps.length === 0 ? (
            <div className="empty">
              <h2>Шагов ещё нет</h2>
              <p>Запуск создаст шаги источника, генератора и независимого методолога.</p>
            </div>
          ) : (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Шаг</th>
                    <th>Агент</th>
                    <th>Статус</th>
                    <th>Попытки</th>
                    <th>Ошибка</th>
                    <th>Завершён</th>
                  </tr>
                </thead>
                <tbody>
                  {steps.map((step) => (
                    <tr key={step.id}>
                      <td className={styles.monoCell}>{step.step}</td>
                      <td>{step.agent}</td>
                      <td>{step.status}</td>
                      <td>{step.attempt}</td>
                      <td className={styles.monoCell}>{step.errorCode ? `${step.errorCode}: ${step.errorMessage ?? ""}` : "—"}</td>
                      <td>{fmt(step.finishedAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className={styles.section} aria-label="Решения методолога">
          <div className={styles.sectionHead}>
            <h2>Независимое ревью</h2>
            <p className={styles.note}>Каждый критерий получает вердикт и основание; спорная трактовка уходит человеку.</p>
          </div>
          {reviews.length === 0 ? (
            <div className="empty">
              <h2>Ревью ещё нет</h2>
              <p>После генерации версии методолог сначала решает задачу сам, затем сверяет с эталоном.</p>
            </div>
          ) : (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Версия</th>
                    <th>Вердикт</th>
                    <th>Критерии</th>
                    <th>Что изменить</th>
                    <th>Спорная трактовка</th>
                    <th>Дата</th>
                  </tr>
                </thead>
                <tbody>
                  {[...reviews]
                    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
                    .map((review) => {
                      const criteria = JSON.parse(review.perCriterionJson) as Array<{ code: string; verdict: string; reason: string }>;
                      const changes = JSON.parse(review.requiredChangesJson) as string[];
                      return (
                        <tr key={review.id}>
                          <td className={styles.monoCell}>
                            {review.taskId}@v{review.taskVersion}
                          </td>
                          <td>{verdictLabel(review.verdict)}</td>
                          <td className={styles.monoCell}>
                            {criteria.map((item) => `${item.code}:${item.verdict}`).join(", ")}
                          </td>
                          <td className={styles.monoCell}>{changes.length > 0 ? changes.join("; ") : "—"}</td>
                          <td className={styles.monoCell}>{review.disputedInterpretation ?? "—"}</td>
                          <td>{fmt(review.createdAt)}</td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className={styles.section} aria-label="Расходы запуска">
          <div className={styles.sectionHead}>
            <h2>Расходы запуска</h2>
            <p className={styles.note}>
              Всего известно: {money(cost.cycleTotal.known, cost.currency)}; неизвестных попыток:{" "}
              {cost.cycleTotal.unknownAttempts}; неудачных: {cost.cycleTotal.failedAttempts}; повторов:{" "}
              {cost.cycleTotal.retries}. Валюта и тариф: {cost.currency ?? "не заданы"} /{" "}
              {settingsRecord.tariffVersion ?? "не задан"}.
            </p>
          </div>
          {usage.length === 0 ? (
            <div className="empty">
              <h2>Вызовов ещё нет</h2>
              <p>Журнал заполнится после fixture-вызовов генератора и методолога.</p>
            </div>
          ) : (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Шаг</th>
                    <th>Модель и инструкция</th>
                    <th>Токены</th>
                    <th>Тариф и валюта</th>
                    <th>Стоимость</th>
                    <th>Статус</th>
                    <th>Ошибка</th>
                  </tr>
                </thead>
                <tbody>
                  {usage.map((record) => (
                    <tr key={record.id}>
                      <td className={styles.monoCell}>
                        {record.step} · попытка {record.attempt}
                      </td>
                      <td className={styles.monoCell}>
                        {record.model} · {record.promptVersion}
                      </td>
                      <td>
                        вх. {record.cacheHitTokens ?? "?"}+{record.cacheMissTokens ?? "?"} / вых.{" "}
                        {record.outputTokens ?? "?"}
                      </td>
                      <td>
                        {record.tariffVersion ?? "нет тарифа"} · {record.currency ?? "нет валюты"} ·{" "}
                        {record.tariffDate ?? "нет даты"}
                      </td>
                      <td>
                        {record.costAmount === null || record.costBasis === "unknown"
                          ? `неизвестно (${record.costBasis})`
                          : `${record.costAmount.toFixed(6)} · ${record.costBasis}`}
                      </td>
                      <td>{record.status}</td>
                      <td className={styles.monoCell}>
                        {record.errorCode ? `${record.errorCode}: ${record.errorMessage ?? ""}` : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className={styles.section} aria-label="Симулированный тестовый каталог">
          <div className={styles.sectionHead}>
            <h2>Симулированный тестовый каталог</h2>
            <p className={styles.note}>Отдельное состояние от публичной матрицы; записи помечены simulation.</p>
          </div>
          {publications.length === 0 ? (
            <div className="empty">
              <h2>Публикаций нет</h2>
              <p>Симуляция появится после вердикта «принять в пилот» и действия «Симулировать публикацию».</p>
            </div>
          ) : (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Версия</th>
                    <th>Цель</th>
                    <th>Статус</th>
                    <th>Активна</th>
                    <th>Опубликовал</th>
                    <th>Откат</th>
                  </tr>
                </thead>
                <tbody>
                  {publications.map((item) => (
                    <tr key={item.id}>
                      <td>v{item.version}</td>
                      <td className={styles.monoCell}>
                        {item.target} {item.simulation ? "(симуляция)" : ""}
                      </td>
                      <td>{item.status}</td>
                      <td>{item.active ? "да" : "нет"}</td>
                      <td>{item.publishedBy}</td>
                      <td className={styles.monoCell}>
                        {item.rolledBackAt
                          ? `${item.rolledBackBy ?? "—"} · ${item.rollbackReason ?? "—"} · ${fmt(item.rolledBackAt)}`
                          : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className={styles.section} aria-label="Аудит">
          <div className={styles.sectionHead}>
            <h2>Аудит</h2>
            <p className={styles.note}>Записи с автором, причиной и временем; последние сверху.</p>
          </div>
          {audit.length === 0 ? (
            <div className="empty">
              <h2>Записей аудита нет</h2>
              <p>Действия запуска, паузы, редактуры и симуляции появятся здесь.</p>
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
