"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import {
  IconAddSquare,
  IconChevronDown,
  IconCloseCircle,
  IconSquareArrowUpRight,
} from "@/components/icons";
import { sphereForSlug } from "@/lib/spheres";
import { listMatrixDrafts } from "@/lib/matrix-draft";
import { focusDashboardAfterProfessionChange, ProfessionChooser } from "./ProfessionChooser";
import styles from "./ProfessionSwitcher.module.css";
import type { DashboardData } from "@/lib/home-server";

function storageKey(userId: string | null): string {
  return `axiona.dashboard.roles.v1:${userId ?? "guest"}`;
}

function readStored(userId: string | null): string[] {
  try {
    const raw = window.localStorage.getItem(storageKey(userId));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === "string");
  } catch {
    return [];
  }
}

function store(userId: string | null, slugs: string[]): void {
  try {
    window.localStorage.setItem(storageKey(userId), JSON.stringify(slugs));
  } catch {
    // Предпочтение ряда — не критичные данные: история оценок остаётся в аккаунте/браузере.
  }
}

function hasOpenModal(): boolean {
  return document.querySelector('[role="dialog"][aria-modal="true"]') !== null;
}

export interface ProfessionSwitcherController {
  visible: string[];
  busy: string | null;
  error: string | null;
  ready: boolean;
  switchTo: (slug: string) => Promise<void>;
  hideFromRow: (slug: string) => void;
}

/**
 * Общее состояние ряда профессий: какие роли показывать рядом с активной,
 * переключение через /api/focus и скрытие из ряда. Скрытие не трогает матрицы
 * и историю; повторный выбор роли через chooser возвращает её в ряд.
 */
export function useProfessionSwitcher(data: DashboardData): ProfessionSwitcherController {
  const router = useRouter();
  const [visible, setVisible] = useState<string[]>([data.profession.slug]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const valid = new Set(data.chooser.map((item) => item.slug));
    const stored = readStored(data.userId);
    const history = data.history.map((run) => run.professionSlug);
    if (!data.userId) {
      try {
        history.push(...listMatrixDrafts().map((draft) => draft.professionSlug));
      } catch {
        // История черновиков недоступна — ряд соберётся из активной и сохранённых.
      }
    }
    const seed = stored.length > 0
      ? stored
      : [data.profession.slug, ...history];
    const next = [...new Set(seed)].filter((slug) => valid.has(slug));
    // Порядок ряда — пользовательский: активную добавляем только в конец,
    // если её ещё нет, и никогда не переставляем при переключении.
    if (!next.includes(data.profession.slug)) next.push(data.profession.slug);
    setVisible(next);
    store(data.userId, next);
    setReady(true);
  }, [data]);

  async function switchTo(slug: string): Promise<void> {
    if (busy !== null || slug === data.profession.slug) return;
    setBusy(slug);
    setError(null);
    try {
      const response = await fetch("/api/focus", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ professionSlug: slug }),
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(payload?.error ?? "Профессия не выбралась");
      }
      // Прошлая роль остаётся в ряду и в истории: порядок не меняем.
      const valid = new Set(data.chooser.map((item) => item.slug));
      const next = [...visible];
      if (!next.includes(slug)) next.push(slug);
      if (!next.includes(data.profession.slug)) next.push(data.profession.slug);
      store(data.userId, next.filter((item) => valid.has(item)));
      router.push("/");
      router.refresh();
      focusDashboardAfterProfessionChange(slug, null);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Профессия не выбралась. Проверь соединение и попробуй ещё раз.",
      );
    } finally {
      setBusy(null);
    }
  }

  function hideFromRow(slug: string): void {
    if (slug === data.profession.slug) return;
    const next = visible.filter((item) => item !== slug);
    setVisible(next);
    store(data.userId, next);
  }

  return { visible, busy, error, ready, switchTo, hideFromRow };
}

/**
 * Ряд профессий для прежних состояний главной (матрица, черновик, оценка).
 * Для первого экрана без оценки используется компактный переключатель ниже.
 */
export function ProfessionSwitcher({ data }: { data: DashboardData }) {
  const { visible, busy, error, switchTo, hideFromRow } = useProfessionSwitcher(data);
  const activeRef = useRef<HTMLDivElement>(null);
  const compactRef = useRef<HTMLDivElement>(null);
  const compactTriggerRef = useRef<HTMLButtonElement>(null);
  const [compactOpen, setCompactOpen] = useState(false);
  const compactPanelId = useId().replaceAll(":", "");

  useEffect(() => {
    const active = activeRef.current;
    if (active && active.offsetParent !== null) {
      active.scrollIntoView({ block: "nearest", inline: "center" });
    }
  }, [visible, data.profession.slug]);

  useEffect(() => {
    if (!compactOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || hasOpenModal()) return;
      event.preventDefault();
      setCompactOpen(false);
      compactTriggerRef.current?.focus({ preventScroll: true });
    };
    const onPointerDown = (event: PointerEvent) => {
      if (compactRef.current?.contains(event.target as Node) || hasOpenModal()) return;
      setCompactOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [compactOpen]);

  return (
    <div className="hp-roles-wrap">
      <div className="hp-roles" role="group" aria-label="Профессии на главной">
        {visible.map((slug) => {
          const profession = data.chooser.find((item) => item.slug === slug);
          if (!profession) return null;
          const active = slug === data.profession.slug;
          const color = active
            ? data.profession.sphereColor
            : sphereForSlug(slug).color;
          return (
            <div
              className={`hp-rolegroup${active ? " is-active" : ""}`}
              key={slug}
              ref={active ? activeRef : undefined}
            >
              <button
                className="hp-role"
                type="button"
                data-profession-slug={slug}
                aria-pressed={active}
                disabled={busy !== null}
                onClick={() => void switchTo(slug)}
              >
                <span
                  className="hp-role-dot"
                  style={{ backgroundColor: color }}
                  aria-hidden="true"
                />
                <span className="hp-role-name">{profession.title}</span>
              </button>
              <span className="hp-role-divider" aria-hidden="true" />
              <Link className="hp-role-schema" href={`/professions/${slug}`}>
                <span>Схема</span>
                <IconSquareArrowUpRight />
              </Link>
              {!active ? (
                <button
                  className="hp-role-hide"
                  type="button"
                  onClick={() => hideFromRow(slug)}
                  aria-label={`Скрыть ${profession.title} из ряда`}
                  title="Скрыть из ряда"
                >
                  <IconCloseCircle />
                </button>
              ) : null}
            </div>
          );
        })}
        <ProfessionChooser
          professions={data.chooser}
          currentSlug={data.profession.slug}
          triggerLabel="Профессия"
          triggerIcon={<IconAddSquare />}
          triggerAriaLabel="Добавить профессию"
          triggerClassName="hp-role-add"
          dialogTitle="Добавить профессию"
          hideLead
        />
      </div>
      <div className={`${styles.compact} ${styles.compactWide}`} ref={compactRef}>
        <button
          className={styles.compactTrigger}
          type="button"
          ref={compactTriggerRef}
          aria-expanded={compactOpen}
          aria-controls={compactPanelId}
          aria-label={`Профессии: ${visible.length}. Открыть переключатель`}
          onClick={() => setCompactOpen((value) => !value)}
        >
          <span className={styles.compactLabel}>{data.profession.title}</span>
          {visible.length > 1 ? (
            <span className={styles.compactCount} aria-hidden="true">
              {visible.length}
            </span>
          ) : null}
          <IconChevronDown />
        </button>
        {compactOpen ? (
          <div
            className={styles.compactPanel}
            id={compactPanelId}
            role="group"
            aria-label="Профессии на главной"
          >
            {visible.map((slug) => (
              <RoleControls
                key={slug}
                data={data}
                slug={slug}
                busy={busy}
                switchTo={switchTo}
                hideFromRow={hideFromRow}
                variant="panel"
                onAfter={() => setCompactOpen(false)}
              />
            ))}
            <ProfessionChooser
              professions={data.chooser}
              currentSlug={data.profession.slug}
              triggerLabel="Добавить профессию"
              triggerIcon={<IconAddSquare />}
              triggerAriaLabel="Добавить профессию"
              triggerClassName={styles.addButton}
              dialogTitle="Добавить профессию"
              hideLead
            />
          </div>
        ) : null}
      </div>
      {error ? (
        <p className="hp-roles-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function roleColor(data: DashboardData, slug: string): string {
  return slug === data.profession.slug
    ? data.profession.sphereColor
    : sphereForSlug(slug).color;
}

function RoleControls({
  data,
  slug,
  busy,
  switchTo,
  hideFromRow,
  onAfter,
  variant,
}: {
  data: DashboardData;
  slug: string;
  busy: string | null;
  switchTo: (slug: string) => Promise<void>;
  hideFromRow: (slug: string) => void;
  onAfter?: () => void;
  variant: "row" | "panel";
}) {
  const profession = data.chooser.find((item) => item.slug === slug);
  if (!profession) return null;
  const active = slug === data.profession.slug;
  return (
    <div
      className={`${styles.roleGroup} ${variant === "panel" ? styles.roleGroupPanel : ""}${active ? ` ${styles.roleGroupActive}` : ""}`}
    >
      <button
        className={styles.roleButton}
        type="button"
        data-profession-slug={slug}
        aria-pressed={active}
        disabled={busy !== null}
        onClick={() => {
          if (active) {
            onAfter?.();
            return;
          }
          onAfter?.();
          void switchTo(slug);
        }}
      >
        <span
          className={styles.roleDot}
          style={{ backgroundColor: roleColor(data, slug) }}
          aria-hidden="true"
        />
        <span className={styles.roleName}>{profession.title}</span>
      </button>
      <Link
        className={styles.roleSchema}
        href={`/professions/${slug}`}
        aria-label={`Схема профессии «${profession.title}»`}
      >
        <span aria-hidden="true">Схема</span>
        <IconSquareArrowUpRight />
      </Link>
      {!active ? (
        <button
          className={styles.roleHide}
          type="button"
          onClick={() => hideFromRow(slug)}
          aria-label={`Скрыть ${profession.title} из ряда`}
          title="Скрыть из ряда"
        >
          <IconCloseCircle />
        </button>
      ) : null}
    </div>
  );
}

/**
 * Компактный переключатель нескольких профессий для первого экрана.
 * На широком экране — строка плашек, на телефоне — доступная кнопка-панель:
 * Tab/Escape/клик вне закрывают список и возвращают фокус на кнопку.
 */
export function DiscoveryProfessionBar({
  data,
  controller,
}: {
  data: DashboardData;
  controller: ProfessionSwitcherController;
}) {
  const { visible, busy, ready, switchTo, hideFromRow } = controller;
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelId = useId().replaceAll(":", "");

  useEffect(() => {
    const row = rowRef.current;
    const active = row?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!row || !active || row.offsetParent === null) return;
    const activeRect = active.getBoundingClientRect();
    const rowRect = row.getBoundingClientRect();
    if (activeRect.left < rowRect.left) {
      row.scrollLeft -= rowRect.left - activeRect.left + 12;
    } else if (activeRect.right > rowRect.right) {
      row.scrollLeft += activeRect.right - rowRect.right + 12;
    }
  }, [visible, data.profession.slug]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || hasOpenModal()) return;
      event.preventDefault();
      setOpen(false);
      triggerRef.current?.focus({ preventScroll: true });
    };
    const onPointerDown = (event: PointerEvent) => {
      if (rootRef.current?.contains(event.target as Node) || hasOpenModal()) return;
      setOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open]);

  if (!ready || visible.length <= 1) return null;

  return (
    <div className={styles.bar} ref={rootRef}>
      <div
        className={styles.row}
        role="group"
        aria-label="Профессии на главной"
        ref={rowRef}
      >
        {visible.map((slug) => (
          <RoleControls
            key={slug}
            data={data}
            slug={slug}
            busy={busy}
            switchTo={switchTo}
            hideFromRow={hideFromRow}
            variant="row"
          />
        ))}
      </div>

      <div className={styles.compact}>
        <button
          className={styles.compactTrigger}
          type="button"
          ref={triggerRef}
          aria-expanded={open}
          aria-controls={panelId}
          aria-label={`Профессии: ${visible.length}. Открыть переключатель`}
          onClick={() => setOpen((value) => !value)}
        >
          <span>Профессии</span>
          <span className={styles.compactCount} aria-hidden="true">
            {visible.length}
          </span>
          <IconChevronDown />
        </button>
        {open ? (
          <div
            className={styles.compactPanel}
            id={panelId}
            role="group"
            aria-label="Профессии на главной"
          >
            {visible.map((slug) => (
              <RoleControls
                key={slug}
                data={data}
                slug={slug}
                busy={busy}
                switchTo={switchTo}
                hideFromRow={hideFromRow}
                variant="panel"
                onAfter={() => setOpen(false)}
              />
            ))}
          </div>
        ) : null}
      </div>

      {controller.error ? (
        <p className={styles.error} role="alert">
          {controller.error}
        </p>
      ) : null}
    </div>
  );
}
