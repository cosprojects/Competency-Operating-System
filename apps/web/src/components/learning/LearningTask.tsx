"use client";

import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import type { AttemptEvaluation, PublicLearningTask, PublicResponseEnvelope } from "../../../../../src/methodology/v1/learning-components/types.ts";
import { FORMAT_LABELS } from "../../../../../src/methodology/v1/learning-components/constants.ts";
import styles from "./LearningTask.module.css";

export interface LearningTaskProps {
  task: PublicLearningTask;
  initialAttemptNumber?: number;
  onSubmit: (envelope: PublicResponseEnvelope) => Promise<AttemptEvaluation>;
}

function formatLabel(task: PublicLearningTask): string {
  return FORMAT_LABELS[task.format];
}

function feedbackTone(status: AttemptEvaluation["status"]): string {
  if (status === "passed") return styles.resultPass ?? "";
  if (status === "failed") return styles.resultFail ?? "";
  if (status === "pending_expert" || status === "pending_review") return styles.resultPending ?? "";
  return styles.resultError ?? "";
}

export function LearningTask({ task, initialAttemptNumber = 1, onSubmit }: LearningTaskProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const idBase = `learning-task-${uid}`;
  const [attemptNumber, setAttemptNumber] = useState(initialAttemptNumber);
  const [hintLevel, setHintLevel] = useState(0);
  const [busy, setBusy] = useState(false);
  const [evaluation, setEvaluation] = useState<AttemptEvaluation | null>(null);
  const [validationIssues, setValidationIssues] = useState<string[]>([]);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");

  const [quizSelected, setQuizSelected] = useState<string[]>([]);
  const [comparisonSelected, setComparisonSelected] = useState<string | null>(null);
  const [errorSelected, setErrorSelected] = useState<string[]>([]);
  const [fixSelected, setFixSelected] = useState<string | null>(null);
  const [openText, setOpenText] = useState("");
  const initialSequence =
    task.format === "sequence" ? task.params.items.map((item) => item.id) : [];
  const [sequenceOrder, setSequenceOrder] = useState<string[]>(initialSequence);
  const [pendingFocus, setPendingFocus] = useState<{ id: string; direction: "up" | "down" } | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);

  const errorRef = useRef<HTMLDivElement | null>(null);
  const resultRef = useRef<HTMLElement | null>(null);
  const formRef = useRef<HTMLDivElement | null>(null);
  const sequenceRef = useRef<HTMLOListElement | null>(null);
  const focusFirstAfterRetry = useRef(false);

  const sequenceItems = useMemo(() => {
    if (task.format !== "sequence") return [];
    const byId = new Map(task.params.items.map((item) => [item.id, item]));
    return sequenceOrder
      .map((id) => byId.get(id))
      .filter((item): item is NonNullable<typeof item> => Boolean(item));
  }, [task, sequenceOrder]);

  useEffect(() => {
    if (validationIssues.length > 0 || submitError) {
      errorRef.current?.focus();
    }
  }, [validationIssues, submitError]);

  useEffect(() => {
    if (evaluation) {
      resultRef.current?.focus();
    }
  }, [evaluation]);

  useEffect(() => {
    if (!pendingFocus) return;
    let node = sequenceRef.current?.querySelector<HTMLButtonElement>(
      `[data-move="${pendingFocus.direction}"][data-item="${pendingFocus.id}"]`,
    );
    if (node?.disabled) {
      const otherDirection = pendingFocus.direction === "up" ? "down" : "up";
      node = sequenceRef.current?.querySelector<HTMLButtonElement>(
        `[data-move="${otherDirection}"][data-item="${pendingFocus.id}"]`,
      );
    }
    node?.focus();
    setPendingFocus(null);
  }, [pendingFocus, sequenceOrder]);

  useEffect(() => {
    if (!focusFirstAfterRetry.current) return;
    focusFirstAfterRetry.current = false;
    const node = formRef.current?.querySelector<HTMLElement>("input, textarea, button");
    node?.focus();
  }, [attemptNumber, evaluation]);

  function buildEnvelope(): PublicResponseEnvelope {
    const base = {
      taskId: task.taskId,
      taskVersion: task.taskVersion,
      componentId: task.componentId,
      componentVersion: task.componentVersion,
      paramsVersion: task.params.paramsVersion,
      responseVersion: task.responseVersion,
      hintsUsed: hintLevel,
    };
    if (task.format === "quiz") {
      return { ...base, format: "quiz", response: { selectedOptionIds: quizSelected } };
    }
    if (task.format === "comparison") {
      return {
        ...base,
        format: "comparison",
        response: { selectedOptionId: comparisonSelected ?? "" },
      };
    }
    if (task.format === "error_finding") {
      return {
        ...base,
        format: "error_finding",
        response: { errorItemIds: errorSelected, fixId: fixSelected ?? "" },
      };
    }
    if (task.format === "sequence") {
      return { ...base, format: "sequence", response: { orderedIds: sequenceOrder } };
    }
    return { ...base, format: "open_solution", response: { text: openText } };
  }

  async function submit() {
    if (busy) return;
    setBusy(true);
    setSubmitError(null);
    setValidationIssues([]);
    try {
      const result = await onSubmit(buildEnvelope());
      if (result.status === "invalid_response") {
        setEvaluation(null);
        setValidationIssues(
          result.issues.length > 0 ? result.issues : ["Проверь ответ и отправь снова."],
        );
      } else {
        setEvaluation(result);
      }
    } catch {
      setEvaluation(null);
      setSubmitError("Ответ не отправлен. Сервис вернул ошибку; выбранный ответ сохранён.");
    } finally {
      setBusy(false);
    }
  }

  function retry() {
    setAttemptNumber((value) => value + 1);
    setEvaluation(null);
    setValidationIssues([]);
    setSubmitError(null);
    setHintLevel(0);
    if (task.format === "sequence") {
      setSequenceOrder(task.params.items.map((item) => item.id));
    } else if (task.format === "open_solution") {
      // Для открытого решения оставляем текст, чтобы его можно было исправить.
    } else if (task.format === "quiz") {
      setQuizSelected([]);
    } else if (task.format === "comparison") {
      setComparisonSelected(null);
    } else {
      setErrorSelected([]);
      setFixSelected(null);
    }
    focusFirstAfterRetry.current = true;
  }

  function showNextHint() {
    setHintLevel((value) => Math.min(value + 1, task.hints.length));
  }

  function toggleQuizOption(optionId: string, checked: boolean) {
    if (task.format !== "quiz") return;
    if (task.params.selectionMode === "single") {
      setQuizSelected([optionId]);
      return;
    }
    setQuizSelected((current) =>
      checked ? [...current, optionId] : current.filter((item) => item !== optionId),
    );
  }

  function toggleErrorItem(itemId: string, checked: boolean) {
    if (task.format !== "error_finding") return;
    if (!task.params.allowMultipleErrors) {
      setErrorSelected([itemId]);
      return;
    }
    setErrorSelected((current) =>
      checked ? [...current, itemId] : current.filter((item) => item !== itemId),
    );
  }

  function moveSequence(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= sequenceOrder.length) return;
    const next = [...sequenceOrder];
    const moved = next[index];
    const replaced = next[target];
    if (!moved || !replaced) return;
    next[index] = replaced;
    next[target] = moved;
    setSequenceOrder(next);
    const item = task.format === "sequence" ? task.params.items.find((entry) => entry.id === moved) : null;
    setAnnouncement(`${item?.label ?? "Шаг"} теперь на позиции ${target + 1} из ${next.length}.`);
    setPendingFocus({ id: moved, direction: delta === -1 ? "up" : "down" });
  }

  function dropOn(targetId: string) {
    if (task.format !== "sequence" || !dragId || dragId === targetId) return;
    const from = sequenceOrder.indexOf(dragId);
    const to = sequenceOrder.indexOf(targetId);
    if (from < 0 || to < 0) return;
    const next = [...sequenceOrder];
    const [moved] = next.splice(from, 1);
    if (!moved) return;
    next.splice(to, 0, moved);
    setSequenceOrder(next);
    const item = task.params.items.find((entry) => entry.id === moved);
    setAnnouncement(`${item?.label ?? "Шаг"} теперь на позиции ${to + 1} из ${next.length}.`);
    setDragId(null);
  }

  function renderHints(): ReactNode {
    if (hintLevel === 0) return null;
    return (
      <div className={styles.hints} id={`${idBase}-hints`} aria-live="polite">
        <p className={styles.hintsTitle}>
          Подсказки: открыто {hintLevel} из {task.hints.length}
        </p>
        <ol className={styles.hintList}>
          {task.hints.slice(0, hintLevel).map((hint, index) => (
            <li key={`${idBase}-hint-${index}`} className={styles.hintItem}>
              <span className={styles.hintNumber}>Подсказка {index + 1}</span>
              <span>{hint}</span>
            </li>
          ))}
        </ol>
      </div>
    );
  }

  function renderQuiz(task: Extract<PublicLearningTask, { format: "quiz" }>): ReactNode {
    const inputType = task.params.selectionMode === "single" ? "radio" : "checkbox";
    return (
      <fieldset className={styles.fieldset}>
        <legend className={styles.legend}>{task.params.question}</legend>
        <div className={styles.optionList}>
          {task.params.options.map((option) => {
            const checked = quizSelected.includes(option.id);
            return (
              <label
                key={option.id}
                className={`${styles.option} ${checked ? styles.optionChecked : ""}`}
              >
                <input
                  type={inputType}
                  name={`${idBase}-quiz`}
                  value={option.id}
                  checked={checked}
                  onChange={(event) => toggleQuizOption(option.id, event.target.checked)}
                  disabled={busy}
                />
                <span>{option.label}</span>
              </label>
            );
          })}
        </div>
      </fieldset>
    );
  }

  function renderComparison(task: Extract<PublicLearningTask, { format: "comparison" }>): ReactNode {
    return (
      <>
        <div
          className={styles.tableWrap}
          role="region"
          aria-label="Сравнение вариантов по критериям"
          tabIndex={0}
        >
          <table className={styles.compareTable}>
            <caption className={styles.caption}>Сравнение вариантов по критериям</caption>
            <thead>
              <tr>
                <th scope="col">Критерий</th>
                {task.params.options.map((option) => (
                  <th key={option.id} scope="col">
                    <span>{option.label}</span>
                    {option.summary ? (
                      <span className={styles.optionSummary}>{option.summary}</span>
                    ) : null}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {task.params.criteria.map((criterion) => (
                <tr key={criterion.id}>
                  <th scope="row">{criterion.label}</th>
                  {task.params.options.map((option) => (
                    <td key={`${criterion.id}-${option.id}`}>
                      {criterion.optionValues[option.id]}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className={styles.scrollHint}>Таблицу можно прокрутить по горизонтали.</p>
        <fieldset className={styles.fieldset}>
          <legend className={styles.legend}>{task.params.prompt}</legend>
          <div className={styles.optionList}>
            {task.params.options.map((option) => {
              const checked = comparisonSelected === option.id;
              return (
                <label
                  key={option.id}
                  className={`${styles.option} ${checked ? styles.optionChecked : ""}`}
                >
                  <input
                    type="radio"
                    name={`${idBase}-comparison`}
                    value={option.id}
                    checked={checked}
                    onChange={() => setComparisonSelected(option.id)}
                    disabled={busy}
                  />
                  <span>{option.label}</span>
                </label>
              );
            })}
          </div>
        </fieldset>
      </>
    );
  }

  function renderErrorFinding(
    task: Extract<PublicLearningTask, { format: "error_finding" }>,
  ): ReactNode {
    const itemType = task.params.allowMultipleErrors ? "checkbox" : "radio";
    return (
      <>
        <fieldset className={styles.fieldset}>
          <legend className={styles.legend}>{task.params.artifactTitle}</legend>
          <div className={styles.optionList}>
            {task.params.items.map((item) => {
              const checked = errorSelected.includes(item.id);
              return (
                <label
                  key={item.id}
                  className={`${styles.option} ${checked ? styles.optionChecked : ""}`}
                >
                  <input
                    type={itemType}
                    name={`${idBase}-error-item`}
                    value={item.id}
                    checked={checked}
                    onChange={(event) => toggleErrorItem(item.id, event.target.checked)}
                    disabled={busy}
                  />
                  <span className={styles.optionBody}>
                    <span>{item.label}</span>
                    {item.detail ? <span className={styles.optionDetail}>{item.detail}</span> : null}
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>
        <fieldset className={styles.fieldset}>
          <legend className={styles.legend}>Исправление</legend>
          <div className={styles.optionList}>
            {task.params.fixes.map((fix) => {
              const checked = fixSelected === fix.id;
              return (
                <label
                  key={fix.id}
                  className={`${styles.option} ${checked ? styles.optionChecked : ""}`}
                >
                  <input
                    type="radio"
                    name={`${idBase}-fix`}
                    value={fix.id}
                    checked={checked}
                    onChange={() => setFixSelected(fix.id)}
                    disabled={busy}
                  />
                  <span>{fix.label}</span>
                </label>
              );
            })}
          </div>
        </fieldset>
      </>
    );
  }

  function renderSequence(task: Extract<PublicLearningTask, { format: "sequence" }>): ReactNode {
    return (
      <div className={styles.fieldset}>
        <p className={styles.legend} id={`${idBase}-sequence-legend`}>
          {task.params.prompt}
        </p>
        <p className={styles.note} id={`${idBase}-sequence-note`}>
          Порядок меняется кнопками «Поднять» и «Опустить». На компьютере шаг можно перетащить за маркер.
        </p>
        <ol
          className={styles.sequenceList}
          ref={sequenceRef}
          tabIndex={-1}
          aria-labelledby={`${idBase}-sequence-legend`}
          aria-describedby={`${idBase}-sequence-note`}
        >
          {sequenceItems.map((item, index) => (
            <li
              key={item.id}
              className={styles.sequenceItem}
              onDragOver={(event) => {
                if (dragId) event.preventDefault();
              }}
              onDrop={(event) => {
                event.preventDefault();
                dropOn(item.id);
              }}
            >
              <span className={styles.sequencePosition} aria-hidden="true">
                {index + 1}
              </span>
              <span
                className={styles.dragHandle}
                draggable
                aria-hidden="true"
                title="Перетащить шаг"
                onDragStart={(event) => {
                  setDragId(item.id);
                  event.dataTransfer.effectAllowed = "move";
                  event.dataTransfer.setData("text/plain", item.id);
                }}
                onDragEnd={() => setDragId(null)}
              >
                ⋮⋮
              </span>
              <span className={styles.sequenceBody}>
                <span>{item.label}</span>
                {item.detail ? <span className={styles.optionDetail}>{item.detail}</span> : null}
              </span>
              <span className={styles.moveButtons}>
                <button
                  className="button secondary small"
                  type="button"
                  data-move="up"
                  data-item={item.id}
                  disabled={busy || index === 0}
                  aria-label={`Поднять шаг: ${item.label}`}
                  onClick={() => moveSequence(index, -1)}
                >
                  Поднять
                </button>
                <button
                  className="button secondary small"
                  type="button"
                  data-move="down"
                  data-item={item.id}
                  disabled={busy || index === sequenceItems.length - 1}
                  aria-label={`Опустить шаг: ${item.label}`}
                  onClick={() => moveSequence(index, 1)}
                >
                  Опустить
                </button>
              </span>
            </li>
          ))}
        </ol>
        <p className={styles.srOnly} role="status" aria-live="polite">
          {announcement}
        </p>
      </div>
    );
  }

  function renderOpenSolution(
    task: Extract<PublicLearningTask, { format: "open_solution" }>,
  ): ReactNode {
    const length = openText.trim().length;
    return (
      <>
        <div className={styles.rubricBlock}>
          <h3 className={styles.subheading}>Рубрика эксперта</h3>
          <ul className={styles.rubricList}>
            {task.params.rubric.map((item) => (
              <li key={item.code}>
                <span className={styles.rubricCode}>{item.code}</span>
                <span>
                  {item.statement}
                  {item.guidance ? <span className={styles.optionDetail}>{item.guidance}</span> : null}
                </span>
              </li>
            ))}
          </ul>
        </div>
        <div className={styles.fieldset}>
          <label className={styles.legend} htmlFor={`${idBase}-open`}>
            {task.params.prompt}
          </label>
          <textarea
            id={`${idBase}-open`}
            className={styles.textarea}
            value={openText}
            onChange={(event) => setOpenText(event.target.value)}
            aria-describedby={`${idBase}-open-help`}
            rows={task.params.responseKind === "long" ? 7 : 4}
            disabled={busy}
          />
          <p className={styles.note} id={`${idBase}-open-help`}>
            Напиши ответ от {task.params.minLength} до {task.params.maxLength} символов. Сейчас{" "}
            {length}.
          </p>
        </div>
      </>
    );
  }

  function renderControls(): ReactNode {
    if (task.format === "quiz") return renderQuiz(task);
    if (task.format === "comparison") return renderComparison(task);
    if (task.format === "error_finding") return renderErrorFinding(task);
    if (task.format === "sequence") return renderSequence(task);
    return renderOpenSolution(task);
  }

  function renderResult(result: AttemptEvaluation): ReactNode {
    const retryLabel =
      result.status === "pending_expert"
        ? "Изменить ответ"
        : result.status === "passed"
          ? "Решить снова"
          : "Попробовать снова";
    return (
      <section
        ref={resultRef}
        className={`${styles.result} ${feedbackTone(result.status)}`}
        aria-labelledby={`${idBase}-result-title`}
        aria-live="polite"
        tabIndex={-1}
        data-result-status={result.status}
      >
        <h3 id={`${idBase}-result-title`} className={styles.resultTitle}>
          {result.feedbackTitle}
        </h3>
        <p className={styles.resultText}>{result.feedbackText}</p>
        {result.status === "failed" ? <p className={styles.note}>{task.feedback}</p> : null}
        {result.reviewRouting ? (
          <div className={styles.rubricBlock}>
            <h4 className={styles.subheading}>
              {result.reviewRouting.reviewer === "expert" ? "Рубрика эксперта" : "Рубрика проверки"}
            </h4>
            <ul className={styles.rubricList}>
              {result.reviewRouting.rubric.map((item) => (
                <li key={item.code}>
                  <span className={styles.rubricCode}>{item.code}</span>
                  <span>
                    {item.statement}
                    {item.guidance ? (
                      <span className={styles.optionDetail}>{item.guidance}</span>
                    ) : null}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {result.checks.length > 0 ? (
          <ul className={styles.checkList}>
            {result.checks.map((check) => {
              const label =
                check.verdict === "pass"
                  ? "Пройден"
                  : check.verdict === "fail"
                    ? "Не пройден"
                    : check.checkModes.includes("expert")
                      ? "Проверит эксперт"
                      : "Проверит человек";
              const tone =
                check.verdict === "pass"
                  ? styles.checkPass
                  : check.verdict === "fail"
                    ? styles.checkFail
                    : styles.checkManual;
              return (
                <li key={check.code} className={styles.checkItem}>
                  <span className={`${styles.checkBadge} ${tone}`}>{label}</span>
                  <span>
                    <span className={styles.checkCode}>{check.code}</span> {check.statement}
                  </span>
                </li>
              );
            })}
          </ul>
        ) : null}
        <div className={styles.actions}>
          <button className="button secondary" type="button" onClick={retry}>
            {retryLabel}
          </button>
        </div>
      </section>
    );
  }

  const submitLabel = task.format === "open_solution" ? "Отправить эксперту" : "Проверить ответ";
  const busyLabel = task.format === "open_solution" ? "Отправляю" : "Проверяю";
  const formattedIssues = validationIssues
    .map((issue) => (issue.endsWith(".") ? issue : `${issue}.`))
    .join(" ");
  const errorText = submitError
    ? submitError
    : validationIssues.length > 0
      ? `${formattedIssues} Выбранный ответ остался в форме.`
      : null;

  return (
    <article
      className={styles.task}
      aria-labelledby={`${idBase}-heading`}
      data-task-id={task.taskId}
      data-format={task.format}
      data-component-id={task.componentId}
    >
      <header className={styles.header}>
        <div className={styles.headerMain}>
          <span className={styles.formatBadge}>{formatLabel(task)}</span>
          <span className={styles.context}>{task.context.professionLabel}</span>
        </div>
        <span className={styles.versionMeta} title={`${task.registryVersion} · ${task.params.paramsVersion}`}>
          {task.componentId} v{task.componentVersion} · попытка {attemptNumber}
        </span>
      </header>
      <h2 id={`${idBase}-heading`} className={styles.heading}>
        {task.conditionPublic}
      </h2>
      <p className={styles.contextLine}>{task.context.roleContext}</p>
      {task.materials.length > 0 ? (
        <ul className={styles.materials} aria-label="Материалы задания">
          {task.materials.map((material, index) => (
            <li key={`${idBase}-material-${index}`}>{material}</li>
          ))}
        </ul>
      ) : null}

      {evaluation ? (
        renderResult(evaluation)
      ) : (
        <div className={styles.form} ref={formRef} aria-busy={busy}>
          {renderHints()}
          {errorText ? (
            <div
              ref={errorRef}
              className={styles.errorBox}
              role="alert"
              tabIndex={-1}
            >
              <strong>Ответ не отправлен.</strong> {errorText}
            </div>
          ) : null}
          {renderControls()}
          <div className={styles.actions}>
            <button
              className="button"
              type="button"
              onClick={() => void submit()}
              disabled={busy}
            >
              {busy ? busyLabel : submitLabel}
            </button>
            {hintLevel < task.hints.length ? (
              <button
                className="button secondary"
                type="button"
                onClick={showNextHint}
                disabled={busy}
                aria-controls={`${idBase}-hints`}
                aria-expanded={hintLevel > 0}
              >
                {hintLevel === 0 ? "Показать подсказку" : "Показать ещё"}
              </button>
            ) : (
              <span className={styles.hintsDone}>
                Подсказки открыты: {task.hints.length} из {task.hints.length}
              </span>
            )}
          </div>
        </div>
      )}
    </article>
  );
}
