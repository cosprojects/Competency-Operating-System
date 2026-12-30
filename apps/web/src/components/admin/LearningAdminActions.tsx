"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ConfirmPrompt } from "@/components/ui/ConfirmPrompt";
import { showToast } from "@/components/ui/Toast";
import styles from "./Learning.module.css";

async function postAction(payload: Record<string, unknown>): Promise<Record<string, any>> {
  const response = await fetch("/api/admin/learning", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = (await response.json().catch(() => ({}))) as Record<string, any>;
  if (!response.ok) {
    throw new Error(typeof data.error === "string" ? data.error : "Сервис вернул ошибку");
  }
  return data;
}

function verdictText(verdict: string | null | undefined): string {
  if (verdict === "accept_pilot") return "принять в пилот";
  if (verdict === "revise") return "вернуть на доработку";
  if (verdict === "reject") return "отклонить";
  if (verdict === "send_to_human") return "передать человеку";
  return "без вердикта";
}

function errorToast(error: unknown, title = "Действие не выполнено") {
  showToast({
    title,
    text: error instanceof Error ? error.message : "Сервис вернул ошибку. Данные сохранены.",
    duration: 5000,
  });
}

export function LearningRunButton({ disabled = false }: { disabled?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function run() {
    setBusy(true);
    try {
      const data = await postAction({ action: "run_fixture" });
      const result = data.result as Record<string, any>;
      if (result.status === "skipped") {
        showToast({
          title: "Повтор пропущен",
          text: "Цикл с этим ключом уже записан. Новые дубли не созданы.",
          duration: 4500,
        });
      } else if (result.verdict) {
        showToast({
          title: "Цикл завершён",
          text: `Вердикт методолога: ${verdictText(result.verdict)}. Дальше — карточка цикла.`,
          duration: 5000,
        });
      } else {
        showToast({
          title: "Цикл остановлен",
          text: Array.isArray(result.issues) && result.issues[0] ? String(result.issues[0]) : "Проверь блокеры в карточке цикла.",
          duration: 5000,
        });
      }
      router.refresh();
    } catch (error) {
      errorToast(error, "Цикл не запустился");
    } finally {
      setBusy(false);
    }
  }

  return (
    <button className="button" type="button" disabled={disabled || busy} onClick={() => void run()}>
      {busy ? "Запускаю" : "Запустить цикл"}
    </button>
  );
}

export interface VersionView {
  version: number;
  status: string;
  authorType: string;
  authorId: string | null;
  changeReason: string | null;
}

export interface PublicationView {
  version: number;
  status: string;
  active: boolean;
  simulation: boolean;
  rolledBackBy: string | null;
  rollbackReason: string | null;
}

export function LearningCycleControls({
  cycleId,
  status,
  taskId,
  versions,
  publications,
  canRun,
  canReview,
  canPublish,
}: {
  cycleId: string;
  status: string;
  taskId: string | null;
  versions: VersionView[];
  publications: PublicationView[];
  canRun: boolean;
  canReview: boolean;
  canPublish: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<null | "pause" | "stop" | "resume" | "retry" | "publish" | "rollback">(null);
  const [editVersion, setEditVersion] = useState(String(versions.at(-1)?.version ?? 1));
  const [editCondition, setEditCondition] = useState("");
  const [editFeedback, setEditFeedback] = useState("");
  const [editReason, setEditReason] = useState("");
  const [reviewVersion, setReviewVersion] = useState(String(versions.at(-1)?.version ?? 1));
  const [leftVersion, setLeftVersion] = useState(String(versions[0]?.version ?? 1));
  const [rightVersion, setRightVersion] = useState(String(versions.at(-1)?.version ?? 1));
  const [publishVersion, setPublishVersion] = useState(String(versions.at(-1)?.version ?? 1));
  const [rollbackVersion, setRollbackVersion] = useState(
    String(publications.find((item) => !item.active)?.version ?? versions[0]?.version ?? 1),
  );
  const [comparison, setComparison] = useState<Record<string, any> | null>(null);

  async function send(payload: Record<string, unknown>, title: string, text: string) {
    setBusy(true);
    try {
      await postAction({ ...payload, cycleId });
      showToast({ title, text, duration: 4500 });
      router.refresh();
    } catch (error) {
      errorToast(error);
    } finally {
      setBusy(false);
    }
  }

  async function editDraft() {
    if (!taskId) return;
    const edits: Record<string, unknown> = {};
    const taskEdits: Record<string, unknown> = {};
    if (editCondition.trim()) taskEdits.conditionPublic = editCondition.trim();
    if (editFeedback.trim()) taskEdits.feedback = editFeedback.trim();
    if (Object.keys(taskEdits).length > 0) edits.task = taskEdits;
    if (Object.keys(edits).length === 0 || !editReason.trim()) {
      showToast({ title: "Нужны правки и причина", text: "Заполни поле правки и причину изменения.", duration: 4000 });
      return;
    }
    setBusy(true);
    try {
      await postAction({
        action: "edit_draft",
        taskId,
        baseVersion: Number(editVersion),
        edits,
        reason: editReason.trim(),
      });
      showToast({
        title: "Версия создана",
        text: "Новая версия ждёт повторной проверки методолога. Старые версии сохранены.",
        duration: 4500,
      });
      setEditCondition("");
      setEditFeedback("");
      setEditReason("");
      router.refresh();
    } catch (error) {
      errorToast(error, "Версия не создана");
    } finally {
      setBusy(false);
    }
  }

  async function runReview() {
    if (!taskId) return;
    setBusy(true);
    try {
      const data = await postAction({ action: "review_version", taskId, taskVersion: Number(reviewVersion) });
      const result = data.result as Record<string, any>;
      showToast({
        title: "Проверка завершена",
        text: `Вердикт методолога: ${verdictText(result.verdict)}.`,
        duration: 4500,
      });
      router.refresh();
    } catch (error) {
      errorToast(error, "Проверка не завершилась");
    } finally {
      setBusy(false);
    }
  }

  async function compare() {
    if (!taskId) return;
    setBusy(true);
    try {
      const data = await postAction({
        action: "compare_versions",
        taskId,
        leftVersion: Number(leftVersion),
        rightVersion: Number(rightVersion),
      });
      setComparison(data.comparison as Record<string, any>);
    } catch (error) {
      errorToast(error, "Сравнение не выполнено");
    } finally {
      setBusy(false);
    }
  }

  const versionOptions = versions.map((item) => (
    <option key={item.version} value={item.version}>
      v{item.version} · {item.status}
    </option>
  ));

  return (
    <div className={styles.controlsGrid}>
      <section className={styles.controlBox}>
        <h3>Управление циклом</h3>
        <p>Пауза останавливает новые вызовы. Остановка не удаляет версии и журнал.</p>
        <div className={styles.actionsRow}>
          {status === "PAUSED" ? (
            <button className="button small" type="button" disabled={!canRun || busy} onClick={() => setDialog("resume")}>
              Продолжить
            </button>
          ) : (
            <button className="button secondary small" type="button" disabled={!canRun || busy} onClick={() => setDialog("pause")}>
              Пауза
            </button>
          )}
          <button className="button secondary small" type="button" disabled={!canRun || busy} onClick={() => setDialog("stop")}>
            Остановить
          </button>
          {status === "PAUSED" || status === "BLOCKED" || status === "FAILED" ? (
            <button className="button secondary small" type="button" disabled={!canRun || busy} onClick={() => setDialog("retry")}>
              Повторить
            </button>
          ) : null}
        </div>
        <ConfirmPrompt
          open={dialog === "pause"}
          title="Поставить цикл на паузу?"
          description="Новые вызовы не стартуют. Продолжишь с сохранённого шага."
          inputLabel="Причина паузы"
          defaultValue="пауза из админки"
          confirmLabel="Поставить на паузу"
          onClose={() => setDialog(null)}
          onConfirm={(reason) => {
            setDialog(null);
            void send({ action: "pause", reason }, "Цикл на паузе", "Новые вызовы остановлены до продолжения.");
          }}
        />
        <ConfirmPrompt
          open={dialog === "stop"}
          title="Остановить новые вызовы?"
          description="Версии, журнал и активная симуляция сохранятся."
          inputLabel="Причина остановки"
          defaultValue="остановка из админки"
          confirmLabel="Остановить"
          danger
          onClose={() => setDialog(null)}
          onConfirm={(reason) => {
            setDialog(null);
            void send({ action: "stop", reason }, "Вызовы остановлены", "История цикла сохранена.");
          }}
        />
        <ConfirmPrompt
          open={dialog === "resume"}
          title="Продолжить цикл?"
          description="Запуск идёт с сохранённого шага, без нового дубля версии."
          inputLabel="Причина продолжения"
          defaultValue="продолжение с сохранённого шага"
          confirmLabel="Продолжить"
          onClose={() => setDialog(null)}
          onConfirm={(reason) => {
            setDialog(null);
            void send({ action: "resume", reason }, "Цикл идёт дальше", "Запуск идёт с сохранённого шага.");
          }}
        />
        <ConfirmPrompt
          open={dialog === "retry"}
          title="Повторить шаг?"
          description="Повтор идёт с сохранённого шага и пишет новую попытку в журнал."
          inputLabel="Причина повтора"
          defaultValue="повтор после ошибки"
          confirmLabel="Повторить"
          onClose={() => setDialog(null)}
          onConfirm={(reason) => {
            setDialog(null);
            void send({ action: "retry", reason }, "Шаг повторён", "Журнал попыток обновлён.");
          }}
        />
      </section>

      <section className={styles.controlBox}>
        <h3>Редактура черновика</h3>
        <p>Правка создаёт новую версию, пишет автора и причину и отправляет её на повторную проверку.</p>
        <div className={styles.inlineFields}>
          <label className="field">
            <span className="field-label">Версия</span>
            <select className="select" value={editVersion} onChange={(event) => setEditVersion(event.target.value)} disabled={!canRun || busy}>
              {versionOptions}
            </select>
          </label>
          <label className="field">
            <span className="field-label">Новое условие</span>
            <input className="input" value={editCondition} onChange={(event) => setEditCondition(event.target.value)} disabled={!canRun || busy} placeholder="оставь пустым без правки" />
          </label>
          <label className="field">
            <span className="field-label">Новая обратная связь</span>
            <input className="input" value={editFeedback} onChange={(event) => setEditFeedback(event.target.value)} disabled={!canRun || busy} placeholder="оставь пустым без правки" />
          </label>
        </div>
        <div className={styles.inlineFields}>
          <label className="field">
            <span className="field-label">Причина изменения</span>
            <input className="input" value={editReason} onChange={(event) => setEditReason(event.target.value)} disabled={!canRun || busy} />
          </label>
          <button className="button small" type="button" disabled={!canRun || busy} onClick={() => void editDraft()}>
            Создать версию
          </button>
        </div>
      </section>

      <section className={styles.controlBox}>
        <h3>Проверка и сравнение</h3>
        <p>Методолог работает отдельным вызовом: сначала решает задачу сам, затем сверяет с эталоном.</p>
        <div className={styles.inlineFields}>
          <label className="field">
            <span className="field-label">Версия для проверки</span>
            <select className="select" value={reviewVersion} onChange={(event) => setReviewVersion(event.target.value)} disabled={!canReview || busy}>
              {versionOptions}
            </select>
          </label>
          <button className="button small" type="button" disabled={!canReview || busy} onClick={() => void runReview()}>
            Проверить версию
          </button>
        </div>
        <div className={styles.inlineFields}>
          <label className="field">
            <span className="field-label">Было</span>
            <select className="select" value={leftVersion} onChange={(event) => setLeftVersion(event.target.value)}>
              {versionOptions}
            </select>
          </label>
          <label className="field">
            <span className="field-label">Стало</span>
            <select className="select" value={rightVersion} onChange={(event) => setRightVersion(event.target.value)}>
              {versionOptions}
            </select>
          </label>
          <button className="button secondary small" type="button" disabled={busy} onClick={() => void compare()}>
            Сравнить
          </button>
        </div>
        {comparison ? (
          <p className={styles.note}>
            {Array.isArray(comparison.changedFields) && comparison.changedFields.length > 0
              ? `Поля: ${comparison.changedFields.join(", ")}.${comparison.answerKeyChanged ? " Эталон изменён." : ""}`
              : "Публичные поля совпадают; изменились метаданные версии."}
          </p>
        ) : null}
      </section>

      <section className={styles.controlBox}>
        <h3>Симуляция публикации и откат</h3>
        <p>Реальный тестовый и публичный каталог заблокированы. Доступна только изолированная fixture-симуляция без записи в каталог.</p>
        <div className={styles.inlineFields}>
          <label className="field">
            <span className="field-label">Версия</span>
            <select className="select" value={publishVersion} onChange={(event) => setPublishVersion(event.target.value)} disabled={!canPublish || busy}>
              {versionOptions}
            </select>
          </label>
          <button className="button small" type="button" disabled={!canPublish || busy || !taskId} onClick={() => setDialog("publish")}>
            Симулировать публикацию
          </button>
        </div>
        <div className={styles.inlineFields}>
          <label className="field">
            <span className="field-label">Откатить к версии</span>
            <select className="select" value={rollbackVersion} onChange={(event) => setRollbackVersion(event.target.value)} disabled={!canPublish || busy}>
              {publications.map((item) => (
                <option key={item.version} value={item.version}>
                  v{item.version} · {item.active ? "активна" : item.status}
                </option>
              ))}
              {publications.length === 0 ? <option value={versions[0]?.version ?? 1}>нет симуляций</option> : null}
            </select>
          </label>
          <button className="button secondary small" type="button" disabled={!canPublish || busy || publications.length === 0} onClick={() => setDialog("rollback")}>
            Откатить
          </button>
        </div>
        <p className={styles.note}>
          {publications.length > 0
            ? `Симуляций в истории: ${publications.length}; активна версия ${publications.find((item) => item.active)?.version ?? "нет"}.`
            : "Симуляций ещё нет. Сначала нужен вердикт методолога «принять в пилот»."}
        </p>
        <ConfirmPrompt
          open={dialog === "publish"}
          title="Симулировать тестовую публикацию?"
          description="Запись останется в изолированном fixture-каталоге и журнале аудита. Настоящий каталог не меняется."
          inputLabel="Причина публикации"
          defaultValue="симуляция на синтетической фикстуре"
          confirmLabel="Симулировать"
          onClose={() => setDialog(null)}
          onConfirm={(reason) => {
            setDialog(null);
            if (!taskId) return;
            void send(
              { action: "simulate_publish", taskId, version: Number(publishVersion), reason },
              "Симуляция записана",
              "Настоящий тестовый и публичный каталог не изменялись.",
            );
          }}
        />
        <ConfirmPrompt
          open={dialog === "rollback"}
          title="Откатить активную версию?"
          description="Активной станет выбранная версия. История версий и попыток сохранится."
          inputLabel="Причина отката"
          defaultValue="откат после замечания"
          confirmLabel="Откатить"
          danger
          onClose={() => setDialog(null)}
          onConfirm={(reason) => {
            setDialog(null);
            if (!taskId) return;
            void send(
              { action: "rollback", taskId, targetVersion: Number(rollbackVersion), reason },
              "Откат выполнен",
              "Выбранная версия снова активна, запись сохранена в аудите.",
            );
          }}
        />
      </section>
    </div>
  );
}
