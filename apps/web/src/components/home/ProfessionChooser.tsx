"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { IconArrowRight, IconCloseCircle, IconSearch } from "@/components/icons";

export interface ChooserProfession {
  slug: string;
  title: string;
  description: string;
}

function normalize(value: string): string {
  return value.trim().toLowerCase().replaceAll("ё", "е");
}

/**
 * Явный выбор профессии для персональной главной.
 *
 * Просмотр схемы фокус не меняет — его меняет только это действие. После
 * сохранения открывается главная выбранной роли; прежние оценки и черновики
 * не удаляются.
 */
export function ProfessionChooser({
  professions,
  currentSlug,
  triggerLabel = "Выбрать профессию",
  triggerClassName = "button",
  triggerIcon,
  triggerAriaLabel,
  dialogTitle = "Выбери профессию",
  hideLead = false,
}: {
  professions: ChooserProfession[];
  currentSlug?: string;
  triggerLabel?: string;
  triggerClassName?: string;
  triggerIcon?: ReactNode;
  triggerAriaLabel?: string;
  dialogTitle?: string;
  hideLead?: boolean;
}) {
  const router = useRouter();
  const titleId = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    setQuery("");
    setError(null);
    const timer = window.setTimeout(() => searchRef.current?.focus(), 30);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previous;
    };
  }, [open]);

  function close() {
    setOpen(false);
    window.setTimeout(() => triggerRef.current?.focus(), 0);
  }

  async function choose(slug: string): Promise<void> {
    if (busy) return;
    setBusy(slug);
    setError(null);
    try {
      const response = await fetch("/api/focus", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ professionSlug: slug }),
      });
      if (!response.ok) {
        const data = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(data?.error ?? "Профессия не выбралась");
      }
      setOpen(false);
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

  const normalized = normalize(query);
  const filtered = professions.filter((profession) => {
    if (normalized === "") return true;
    return (
      normalize(profession.title).includes(normalized) ||
      normalize(profession.description).includes(normalized)
    );
  });

  return (
    <>
      <button
        className={triggerClassName}
        type="button"
        ref={triggerRef}
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-label={triggerAriaLabel}
      >
        {triggerIcon}
        {triggerLabel}
      </button>
      {open && typeof document !== "undefined"
        ? createPortal(
            <div
              className="modal-backdrop"
              role="presentation"
              onMouseDown={(event) => {
                if (event.target === event.currentTarget) close();
              }}
            >
              <section
                className="focus-dialog"
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
              >
                <div className="focus-dialog-head">
                  <div>
                    <p className="eyebrow">Главная</p>
                    <h2 id={titleId}>{dialogTitle}</h2>
                    {hideLead ? null : (
                      <p className="focus-dialog-lead">
                        Она станет твоей главной. Прежние оценки останутся в истории.
                      </p>
                    )}
                  </div>
                  <button
                    className="account-close"
                    type="button"
                    onClick={close}
                    aria-label="Закрыть"
                  >
                    <IconCloseCircle />
                  </button>
                </div>

                <label className="focus-dialog-search">
                  <IconSearch />
                  <input
                    ref={searchRef}
                    type="search"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Найти профессию"
                    aria-label="Найти профессию"
                  />
                </label>

                <div className="focus-dialog-list">
                  {filtered.map((profession) => (
                    <button
                      className={`focus-dialog-item${profession.slug === currentSlug ? " is-current" : ""}`}
                      type="button"
                      key={profession.slug}
                      disabled={busy !== null}
                      aria-busy={busy === profession.slug}
                      onClick={() => void choose(profession.slug)}
                    >
                      <span className="focus-dialog-item-main">
                        <strong>{profession.title}</strong>
                        <small>{profession.description}</small>
                      </span>
                      {profession.slug === currentSlug ? (
                        <span className="focus-dialog-current">Твоя профессия</span>
                      ) : (
                        <IconArrowRight />
                      )}
                    </button>
                  ))}
                </div>

                {filtered.length === 0 ? (
                  <p className="focus-dialog-empty">
                    Такой профессии пока нет. Попробуй другое название.
                  </p>
                ) : null}
                {error ? (
                  <p className="focus-dialog-error" role="alert">
                    {error}
                  </p>
                ) : null}
              </section>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
