"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { IconAddSquare, IconCloseCircle, IconSquareArrowUpRight } from "@/components/icons";
import { sphereForSlug } from "@/lib/spheres";
import { listMatrixDrafts } from "@/lib/matrix-draft";
import { ProfessionChooser } from "./ProfessionChooser";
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

/**
 * Ряд профессий над панелью прогресса. Хранит только UI-предпочтение ряда:
 * какие роли показывать рядом с активной. Скрытие из ряда не трогает матрицы
 * и историю; повторный выбор роли через chooser возвращает её в ряд.
 */
export function ProfessionSwitcher({ data }: { data: DashboardData }) {
  const router = useRouter();
  const [visible, setVisible] = useState<string[]>([data.profession.slug]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const activeRef = useRef<HTMLDivElement>(null);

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
  }, [data]);

  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [visible, data.profession.slug]);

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
      {error ? (
        <p className="hp-roles-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
