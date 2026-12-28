"use client";

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { IconArrowRight, IconCloseCircle, IconSearch } from "@/components/icons";
import { getFocusableElements, resolveFocusTrapTarget } from "@/lib/dialog-focus";

export interface ChooserProfession {
  slug: string;
  title: string;
  description: string;
}

function normalize(value: string): string {
  return value.trim().toLowerCase().replaceAll("ё", "е");
}

interface BackgroundAttribute {
  element: HTMLElement;
  inert: boolean;
  ariaHidden: string | null;
}

/** Фон под модальным окном не получает ни фокус, ни клики. */
function hideBackground(backdrop: HTMLElement): () => void {
  const changed: BackgroundAttribute[] = [];
  for (const child of Array.from(document.body.children)) {
    if (!(child instanceof HTMLElement) || child === backdrop) continue;
    changed.push({
      element: child,
      inert: child.hasAttribute("inert"),
      ariaHidden: child.getAttribute("aria-hidden"),
    });
    child.setAttribute("inert", "");
    child.setAttribute("aria-hidden", "true");
  }
  return () => {
    for (const item of changed) {
      if (item.inert) item.element.setAttribute("inert", "");
      else item.element.removeAttribute("inert");
      if (item.ariaHidden === null) item.element.removeAttribute("aria-hidden");
      else item.element.setAttribute("aria-hidden", item.ariaHidden);
    }
  };
}

/**
 * После успешного выбора главная может обновиться клиентским переходом.
 * Ждём, пока новая активная профессия появится в DOM, и переводим фокус
 * на заголовок страницы. Отменённый выбор сюда не попадает.
 */
export function focusDashboardAfterProfessionChange(
  slug: string,
  opener: HTMLElement | null,
): void {
  const started = Date.now();
  const timeout = 15_000;
  const tick = () => {
    if (document.querySelector(".focus-dialog")) {
      if (Date.now() - started < timeout) window.setTimeout(tick, 50);
      return;
    }
    const active = document.activeElement;
    const focusIsFree =
      !(active instanceof HTMLElement) ||
      active === document.body ||
      active === document.documentElement ||
      active === opener;
    if (!focusIsFree) return;
    if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
    // В новом первом экране активная роль не дублируется плашкой: ждём
    // заголовок именно выбранной профессии. В прежних состояниях H1 остаётся
    // «Мой прогресс», поэтому ждём появления активной роли в ряду.
    const discoveryHeading = document.querySelector<HTMLElement>(
      `[data-home-heading="${slug}"]`,
    );
    if (discoveryHeading) {
      discoveryHeading.focus({ preventScroll: true });
      return;
    }
    const activeRole = document.querySelector<HTMLElement>(
      `.hp-role[data-profession-slug="${slug}"][aria-pressed="true"]`,
    );
    const oldHeading = document.querySelector<HTMLElement>(".hp-head h1");
    if (activeRole && oldHeading) {
      oldHeading.focus({ preventScroll: true });
      return;
    }
    if (Date.now() - started < timeout) window.setTimeout(tick, 50);
  };
  window.requestAnimationFrame(tick);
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
  triggerLabel?: ReactNode;
  triggerClassName?: string;
  triggerIcon?: ReactNode;
  triggerAriaLabel?: string;
  dialogTitle?: string;
  hideLead?: boolean;
}) {
  const router = useRouter();
  const titleId = useId();
  const dialogId = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const restoreFocusRef = useRef(false);

  const closeDialog = useCallback(() => {
    restoreFocusRef.current = true;
    setOpen(false);
  }, []);

  function openDialog(): void {
    restoreFocusRef.current = true;
    const active = document.activeElement;
    openerRef.current =
      active instanceof HTMLElement &&
      active !== document.body &&
      active !== document.documentElement
        ? active
        : triggerRef.current;
    setOpen(true);
  }

  useEffect(() => {
    if (!open) return;
    const backdrop = backdropRef.current;
    const dialog = dialogRef.current;
    if (!backdrop || !dialog) return;
    const previous = document.body.style.overflow;
    const previousScroll = { x: window.scrollX, y: window.scrollY };
    document.body.style.overflow = "hidden";
    setQuery("");
    setError(null);
    let disposed = false;
    const focusInitial = () => {
      if (disposed) return;
      (searchRef.current ?? dialog).focus({ preventScroll: true });
    };
    // Сначала уводим фокус из фона, затем делаем фон inert/aria-hidden:
    // иначе браузер может отклонить скрытие контейнера с активным потомком.
    focusInitial();
    const restoreBackground = hideBackground(backdrop);
    const frame = window.requestAnimationFrame(focusInitial);

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeDialog();
        return;
      }
      if (event.key !== "Tab") return;
      const elements = getFocusableElements(dialog);
      if (elements.length === 0) {
        event.preventDefault();
        dialog.focus({ preventScroll: true });
        return;
      }
      const active = document.activeElement;
      const activeIndex = active instanceof HTMLElement ? elements.indexOf(active) : -1;
      const target = resolveFocusTrapTarget({
        activeIndex,
        count: elements.length,
        shiftKey: event.shiftKey,
      });
      if (!target) return;
      event.preventDefault();
      const element = target === "first" ? elements[0] : elements[elements.length - 1];
      element?.focus({ preventScroll: true });
    };

    const onFocusIn = (event: FocusEvent): void => {
      const target = event.target;
      if (target instanceof Node && dialog.contains(target)) return;
      focusInitial();
    };

    document.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("focusin", onFocusIn);
    return () => {
      disposed = true;
      window.cancelAnimationFrame(frame);
      document.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("focusin", onFocusIn);
      restoreBackground();
      document.body.style.overflow = previous;
      if (restoreFocusRef.current) {
        window.scrollTo(previousScroll.x, previousScroll.y);
      }
    };
  }, [closeDialog, open]);

  // Если фильтр или состояние загрузки убрали активный элемент из списка,
  // фокус не должен остаться на body.
  useEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    const active = document.activeElement;
    if (
      active instanceof HTMLElement &&
      dialog.contains(active) &&
      !active.matches(":disabled") &&
      active.getClientRects().length > 0
    ) {
      return;
    }
    (searchRef.current ?? dialog).focus({ preventScroll: true });
  }, [busy, open, query]);

  // Возвращаем фокус только после отмены. Успешный выбор уводит на главную,
  // поэтому там фокус ставится на заголовок нового экрана.
  useEffect(() => {
    if (open || !restoreFocusRef.current) return;
    restoreFocusRef.current = false;
    const opener = openerRef.current;
    if (!opener || !opener.isConnected) return;
    if (opener.closest("[inert]") || opener.matches(":disabled")) return;
    opener.focus({ preventScroll: true });
  }, [open]);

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
      restoreFocusRef.current = false;
      setOpen(false);
      router.push("/");
      router.refresh();
      focusDashboardAfterProfessionChange(slug, openerRef.current);
    } catch (cause) {
      const technical =
        cause instanceof Error ? /failed to fetch|networkerror|load failed/i.test(cause.message) : true;
      setError(
        cause instanceof Error && !technical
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
        onClick={openDialog}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? dialogId : undefined}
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
              ref={backdropRef}
              onMouseDown={(event) => {
                if (event.target === event.currentTarget) closeDialog();
              }}
            >
              <section
                className="focus-dialog"
                id={dialogId}
                ref={dialogRef}
                tabIndex={-1}
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
                aria-busy={busy !== null}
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
                    onClick={closeDialog}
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
