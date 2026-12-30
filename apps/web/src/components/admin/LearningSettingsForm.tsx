"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { showToast } from "@/components/ui/Toast";
import styles from "./Learning.module.css";

export interface SettingsView {
  scheduleEnabled: boolean;
  timezone: string;
  scheduleFrequencyMinutes: number | null;
  maxRevisionsPerTask: number;
  maxRetryAttempts: number;
  timeoutMs: number;
  parallelism: number;
  batchSize: number;
  maxCallsPerRun: number;
  limitRunAmount: number | null;
  limitDayAmount: number | null;
  limitMonthAmount: number | null;
  currency: string | null;
  tariffVersion: string | null;
  liveCallsEnabled: boolean;
  publicAutopublishEnabled: boolean;
  updatedBy: string | null;
  updatedAt: string;
}

export interface AgentView {
  agent: string;
  name: string;
  model: string | null;
  promptVersion: string;
  enabled: boolean;
  order: number;
  dependsOn: string[];
}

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

function toNumber(value: string): number | null {
  if (value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function AgentRow({
  agent,
  canSettings,
}: {
  agent: AgentView;
  canSettings: boolean;
}) {
  const router = useRouter();
  const [model, setModel] = useState(agent.model ?? "");
  const [promptVersion, setPromptVersion] = useState(agent.promptVersion);
  const [enabled, setEnabled] = useState(agent.enabled);
  const [order, setOrder] = useState(String(agent.order));
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  async function save() {
    if (!reason.trim()) {
      showToast({ title: "Нужна причина", text: "Укажи причину изменения настроек агента.", duration: 4000 });
      return;
    }
    setBusy(true);
    try {
      await postAction({
        action: "update_agent",
        config: {
          agent: agent.agent,
          name: agent.name,
          model: model.trim() ? model.trim() : null,
          promptVersion: promptVersion.trim(),
          enabled,
          order: Number(order),
          dependsOn: agent.dependsOn,
        },
        reason: reason.trim(),
      });
      showToast({ title: "Агент сохранён", text: "Настройки и причина записаны в аудит.", duration: 4000 });
      setReason("");
      router.refresh();
    } catch (error) {
      showToast({
        title: "Агент не сохранён",
        text: error instanceof Error ? error.message : "Сервис вернул ошибку. Прежние значения сохранены.",
        duration: 5000,
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.controlBox}>
      <h3>
        {agent.name} <span className={`${styles.badge} ${styles.badgeMuted}`}>{agent.agent}</span>
      </h3>
      <p>
        {agent.dependsOn.length > 0
          ? `Зависит от: ${agent.dependsOn.join(", ")}. Порядок: ${agent.order}.`
          : `Первый в цепочке. Порядок: ${agent.order}.`}
      </p>
      <div className={styles.inlineFields}>
        <label className="field">
          <span className="field-label">Модель</span>
          <input
            className="input"
            value={model}
            onChange={(event) => setModel(event.target.value)}
            placeholder="не задана: платный вызов закрыт"
            disabled={!canSettings || busy}
          />
        </label>
        <label className="field">
          <span className="field-label">Версия инструкции</span>
          <input
            className="input"
            value={promptVersion}
            onChange={(event) => setPromptVersion(event.target.value)}
            disabled={!canSettings || busy}
          />
        </label>
        <label className="field">
          <span className="field-label">Порядок</span>
          <input
            className="input"
            type="number"
            min={1}
            max={10}
            value={order}
            onChange={(event) => setOrder(event.target.value)}
            disabled={!canSettings || busy}
          />
        </label>
        <label className={styles.checkField}>
          <input
            type="checkbox"
            checked={enabled}
            onChange={(event) => setEnabled(event.target.checked)}
            disabled={!canSettings || busy}
          />
          Включён
        </label>
      </div>
      <div className={styles.inlineFields}>
        <label className="field">
          <span className="field-label">Причина изменения</span>
          <input
            className="input"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            disabled={!canSettings || busy}
          />
        </label>
        <button className="button small" type="button" disabled={!canSettings || busy} onClick={() => void save()}>
          Сохранить агента
        </button>
      </div>
    </div>
  );
}

export function LearningSettingsForm({
  settings,
  agents,
  canSettings,
}: {
  settings: SettingsView;
  agents: AgentView[];
  canSettings: boolean;
}) {
  const router = useRouter();
  const [scheduleEnabled, setScheduleEnabled] = useState(settings.scheduleEnabled);
  const [timezone, setTimezone] = useState(settings.timezone);
  const [frequency, setFrequency] = useState(settings.scheduleFrequencyMinutes === null ? "" : String(settings.scheduleFrequencyMinutes));
  const [maxRevisions, setMaxRevisions] = useState(String(settings.maxRevisionsPerTask));
  const [maxRetries, setMaxRetries] = useState(String(settings.maxRetryAttempts));
  const [timeoutMs, setTimeoutMs] = useState(String(settings.timeoutMs));
  const [parallelism, setParallelism] = useState(String(settings.parallelism));
  const [batchSize, setBatchSize] = useState(String(settings.batchSize));
  const [maxCalls, setMaxCalls] = useState(String(settings.maxCallsPerRun));
  const [limitRun, setLimitRun] = useState(settings.limitRunAmount === null ? "" : String(settings.limitRunAmount));
  const [limitDay, setLimitDay] = useState(settings.limitDayAmount === null ? "" : String(settings.limitDayAmount));
  const [limitMonth, setLimitMonth] = useState(settings.limitMonthAmount === null ? "" : String(settings.limitMonthAmount));
  const [currency, setCurrency] = useState(settings.currency ?? "");
  const [tariffVersion, setTariffVersion] = useState(settings.tariffVersion ?? "");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  async function save() {
    if (!reason.trim()) {
      showToast({ title: "Нужна причина", text: "Укажи причину изменения настроек.", duration: 4000 });
      return;
    }
    setBusy(true);
    try {
      await postAction({
        action: "save_settings",
        patch: {
          scheduleEnabled,
          timezone: timezone.trim(),
          scheduleFrequencyMinutes: toNumber(frequency),
          maxRevisionsPerTask: Number(maxRevisions),
          maxRetryAttempts: Number(maxRetries),
          timeoutMs: Number(timeoutMs),
          parallelism: Number(parallelism),
          batchSize: Number(batchSize),
          maxCallsPerRun: Number(maxCalls),
          limitRunAmount: toNumber(limitRun),
          limitDayAmount: toNumber(limitDay),
          limitMonthAmount: toNumber(limitMonth),
          currency: currency.trim() ? currency.trim().toUpperCase() : null,
          tariffVersion: tariffVersion.trim() ? tariffVersion.trim() : null,
        },
        reason: reason.trim(),
      });
      showToast({
        title: "Настройки сохранены",
        text: "Частота расписания и число доработок хранятся раздельно. Причина записана в аудит.",
        duration: 4500,
      });
      setReason("");
      router.refresh();
    } catch (error) {
      showToast({
        title: "Настройки не сохранены",
        text: error instanceof Error ? error.message : "Сервис вернул ошибку. Прежние значения сохранены.",
        duration: 5000,
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.stack}>
      <div className={styles.section}>
        <div className={styles.sectionHead}>
          <h2>Оркестрация и лимиты</h2>
          {!canSettings ? <p className={styles.note}>Изменение настроек недоступно: нет права настройки.</p> : null}
        </div>
        <div className={styles.formGrid}>
          <label className={styles.checkField}>
            <input
              type="checkbox"
              checked={scheduleEnabled}
              onChange={(event) => setScheduleEnabled(event.target.checked)}
              disabled={!canSettings || busy}
            />
            Запуск по расписанию
          </label>
          <label className="field">
            <span className="field-label">Часовой пояс</span>
            <input className="input" value={timezone} onChange={(event) => setTimezone(event.target.value)} disabled={!canSettings || busy} placeholder="UTC" />
          </label>
          <label className="field">
            <span className="field-label">Частота, минут</span>
            <input className="input" type="number" min={5} value={frequency} onChange={(event) => setFrequency(event.target.value)} disabled={!canSettings || busy} placeholder="выключено" />
          </label>
          <label className="field">
            <span className="field-label">Доработок на задание</span>
            <input className="input" type="number" min={0} max={10} value={maxRevisions} onChange={(event) => setMaxRevisions(event.target.value)} disabled={!canSettings || busy} />
          </label>
          <label className="field">
            <span className="field-label">Повторов при ошибке</span>
            <input className="input" type="number" min={0} max={5} value={maxRetries} onChange={(event) => setMaxRetries(event.target.value)} disabled={!canSettings || busy} />
          </label>
          <label className="field">
            <span className="field-label">Таймаут вызова, мс</span>
            <input className="input" type="number" min={1000} value={timeoutMs} onChange={(event) => setTimeoutMs(event.target.value)} disabled={!canSettings || busy} />
          </label>
          <label className="field">
            <span className="field-label">Параллельность</span>
            <input className="input" type="number" min={1} max={8} value={parallelism} onChange={(event) => setParallelism(event.target.value)} disabled={!canSettings || busy} />
          </label>
          <label className="field">
            <span className="field-label">Размер пакета</span>
            <input className="input" type="number" min={1} max={50} value={batchSize} onChange={(event) => setBatchSize(event.target.value)} disabled={!canSettings || busy} />
          </label>
          <label className="field">
            <span className="field-label">Вызовов на запуск</span>
            <input className="input" type="number" min={1} max={100} value={maxCalls} onChange={(event) => setMaxCalls(event.target.value)} disabled={!canSettings || busy} />
          </label>
          <label className="field">
            <span className="field-label">Лимит запуска</span>
            <input className="input" type="number" min={0} step="0.01" value={limitRun} onChange={(event) => setLimitRun(event.target.value)} disabled={!canSettings || busy} placeholder="не задан" />
          </label>
          <label className="field">
            <span className="field-label">Лимит суток</span>
            <input className="input" type="number" min={0} step="0.01" value={limitDay} onChange={(event) => setLimitDay(event.target.value)} disabled={!canSettings || busy} placeholder="не задан" />
          </label>
          <label className="field">
            <span className="field-label">Лимит месяца</span>
            <input className="input" type="number" min={0} step="0.01" value={limitMonth} onChange={(event) => setLimitMonth(event.target.value)} disabled={!canSettings || busy} placeholder="не задан" />
          </label>
          <label className="field">
            <span className="field-label">Валюта</span>
            <input className="input" maxLength={3} value={currency} onChange={(event) => setCurrency(event.target.value)} disabled={!canSettings || busy} placeholder="не задана" />
          </label>
          <label className="field">
            <span className="field-label">Версия тарифа</span>
            <input className="input" value={tariffVersion} onChange={(event) => setTariffVersion(event.target.value)} disabled={!canSettings || busy} placeholder="тариф не задан" />
          </label>
          <label className={styles.checkField}>
            <input type="checkbox" checked={settings.liveCallsEnabled} disabled readOnly />
            Живые вызовы провайдера
          </label>
          <label className={styles.checkField}>
            <input type="checkbox" checked={false} disabled readOnly />
            Публичная автопубликация
          </label>
        </div>
        <p className={styles.note}>
          Живые вызовы в этой копии заблокированы: ключ не передаётся, сеть запрещена. Публичная автопубликация выключена по умолчанию и требует отдельного решения владельца.
        </p>
        <div className={styles.inlineFields}>
          <label className="field">
            <span className="field-label">Причина изменения</span>
            <input className="input" value={reason} onChange={(event) => setReason(event.target.value)} disabled={!canSettings || busy} />
          </label>
          <button className="button small" type="button" disabled={!canSettings || busy} onClick={() => void save()}>
            Сохранить настройки
          </button>
        </div>
      </div>

      <div className={styles.section}>
        <div className={styles.sectionHead}>
          <h2>Агенты</h2>
          <p className={styles.note}>Цепочка: генератор → независимый методолог. Методолог зависит от генератора.</p>
        </div>
        <div className={styles.controlsGrid}>
          {agents.map((agent) => (
            <AgentRow key={agent.agent} agent={agent} canSettings={canSettings} />
          ))}
        </div>
      </div>
    </div>
  );
}
