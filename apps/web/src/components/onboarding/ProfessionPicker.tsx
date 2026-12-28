"use client";

import Link from "next/link";
import { useId, useLayoutEffect, useRef, useState, useEffect } from "react";
import {
  IconArrowRight,
  IconCheck,
  IconChevronRight,
  IconCloseCircle,
  IconSearch,
} from "@/components/icons";
import { PrimaryCta } from "@/components/ui/PrimaryCta";
import {
  buildProfessionConfirmCopy,
  type OnboardingProfessionPreview,
} from "@/lib/onboarding";
import { compactSearchText, matchesSearchTokens } from "@/lib/search-index";
import { ProfessionPreviewMap } from "./ProfessionPreviewMap";
import styles from "./ProfessionPicker.module.css";

export interface PickerProfession extends OnboardingProfessionPreview {
  searchText: string;
}

function PreviewCard({
  profession,
  variant,
  busy,
  error,
  onConfirm,
}: {
  profession: PickerProfession;
  variant: "desktop" | "inline";
  busy: boolean;
  error: string | null;
  onConfirm: (slug: string) => Promise<void>;
}) {
  const titleId = useId().replaceAll(":", "");
  const confirmCopy = buildProfessionConfirmCopy(profession);
  return (
    <section
      className={`${styles.card}${variant === "desktop" ? ` ${styles.desktopCard}` : ` ${styles.inlineCard}`}`}
      aria-labelledby={variant === "desktop" ? titleId : undefined}
      aria-label={variant === "inline" ? `Предпросмотр профессии «${profession.title}»` : undefined}
      aria-busy={busy || undefined}
    >
      {variant === "desktop" ? (
        <h2 className={styles.previewTitle} id={titleId}>
          {profession.title}
        </h2>
      ) : null}
      <p className={styles.previewDesc}>{profession.previewDescription}</p>
      <div className={styles.mapBlock}>
        <ProfessionPreviewMap graph={profession.graph} />
      </div>
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      <div className={styles.actions}>
        <PrimaryCta
          className={styles.confirm}
          type="button"
          disabled={busy}
          ariaBusy={busy}
          ariaLabel={busy ? "Сохраняю выбор профессии" : confirmCopy.ariaLabel}
          onClick={() => void onConfirm(profession.slug)}
        >
          {busy ? "Сохраняю…" : <span className={styles.confirmLabel}>{confirmCopy.label}</span>}
          {busy ? null : <IconArrowRight />}
        </PrimaryCta>
        {/* Обычная ссылка, а не клиентский переход: возврат из полной схемы
            должен открыть выбор с тем же ?profession=…, а не с кэшем RSC. */}
        <a className={styles.schemaLink} href={`/professions/${profession.slug}`}>
          Открыть всю схему
        </a>
      </div>
    </section>
  );
}

/**
 * Выбор профессии для первого визита.
 *
 * Строка слева только меняет предпросмотр. На компьютере он стоит справа,
 * на телефоне раскрывается сразу под активной строкой. Подтверждение — это
 * единственное действие, которое сохраняет профессию и открывает главную.
 */
export function ProfessionPicker({
  professions,
  availabilityLabel,
  availabilityCompactLabel,
  initialSlug,
}: {
  professions: PickerProfession[];
  availabilityLabel: string;
  availabilityCompactLabel: string;
  initialSlug: string | null;
}) {
  const [query, setQuery] = useState("");
  const [activeSlug, setActiveSlug] = useState(
    initialSlug && professions.some((profession) => profession.slug === initialSlug)
      ? initialSlug
      : (professions[0]?.slug ?? ""),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const rowRefs = useRef(new Map<string, HTMLButtonElement>());
  const anchorRef = useRef<{ slug: string; top: number } | null>(null);
  const baseId = useId().replaceAll(":", "");
  const desktopPanelId = `${baseId}-desktop`;
  const inlinePanelIdBase = `${baseId}-inline`;

  const normalizedQuery = compactSearchText(query);
  const visible = professions.filter((profession) =>
    matchesSearchTokens(profession.searchText, normalizedQuery),
  );
  const active =
    visible.find((profession) => profession.slug === activeSlug) ?? null;
  const isEmpty = visible.length === 0;

  useEffect(() => {
    if (!activeSlug) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get("profession") === activeSlug) return;
    url.searchParams.set("profession", activeSlug);
    window.history.replaceState(
      window.history.state,
      "",
      `${url.pathname}?${url.searchParams.toString()}${url.hash}`,
    );
  }, [activeSlug]);

  // Смена активной строки меняет высоту списка: на телефоне старый
  // предпросмотр исчезает выше новой строки. Возвращаем строку на её место,
  // чтобы страница не прыгала.
  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    anchorRef.current = null;
    if (!anchor) return;
    const row = rowRefs.current.get(anchor.slug);
    if (!row) return;
    const delta = row.getBoundingClientRect().top - anchor.top;
    if (Math.abs(delta) > 0.5) window.scrollBy(0, delta);
  }, [activeSlug]);

  function updateQuery(next: string): void {
    setQuery(next);
    setError(null);
    const normalized = compactSearchText(next);
    const nextVisible = professions.filter((profession) =>
      matchesSearchTokens(profession.searchText, normalized),
    );
    if (
      nextVisible.length > 0 &&
      !nextVisible.some((profession) => profession.slug === activeSlug)
    ) {
      setActiveSlug(nextVisible[0]!.slug);
    }
  }

  function resetSearch(): void {
    updateQuery("");
    window.requestAnimationFrame(() => searchRef.current?.focus({ preventScroll: true }));
  }

  function selectProfession(slug: string, button: HTMLButtonElement): void {
    if (busy || slug === activeSlug) return;
    if (window.matchMedia("(max-width: 1199px)").matches) {
      anchorRef.current = { slug, top: button.getBoundingClientRect().top };
    }
    setError(null);
    setActiveSlug(slug);
  }

  function moveRowFocus(event: React.KeyboardEvent<HTMLUListElement>): void {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    const buttons = visible
      .map((profession) => rowRefs.current.get(profession.slug))
      .filter((button): button is HTMLButtonElement => Boolean(button));
    if (buttons.length === 0) return;
    const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (current < 0) return;
    event.preventDefault();
    let next = current;
    if (event.key === "ArrowDown") next = Math.min(buttons.length - 1, current + 1);
    if (event.key === "ArrowUp") next = Math.max(0, current - 1);
    if (event.key === "Home") next = 0;
    if (event.key === "End") next = buttons.length - 1;
    buttons[next]?.focus();
  }

  async function confirm(slug: string): Promise<void> {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/focus", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ professionSlug: slug }),
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(
          payload?.error ??
            "Профессия не выбралась: сервис не подтвердил выбор. Попробуй ещё раз. Предпросмотр остался на месте.",
        );
      }
      setBusy(false);
      window.location.assign("/");
    } catch (cause) {
      const technical =
        cause instanceof Error && /failed to fetch|networkerror|load failed/i.test(cause.message);
      setError(
        technical
          ? "Профессия не выбралась. Проверь соединение и попробуй ещё раз. Предпросмотр остался на месте."
          : cause instanceof Error
            ? cause.message
            : "Профессия не выбралась. Попробуй ещё раз. Предпросмотр остался на месте.",
      );
      setBusy(false);
    }
  }

  return (
    <div className={styles.picker}>
      <header className={styles.head}>
        <h1>Выбери профессию</h1>
        <p>
          <span className={styles.availabilityFull}>{availabilityLabel}</span>
          <span className={styles.availabilityCompact}>{availabilityCompactLabel}</span>
        </p>
      </header>

      <div className={`${styles.columns}${isEmpty ? ` ${styles.columnsEmpty}` : ""}`}>
        <div className={styles.left}>
          <div className={styles.search} role="search">
            <IconSearch className={styles.searchIcon} />
            <input
              ref={searchRef}
              className={styles.searchInput}
              type="search"
              value={query}
              onChange={(event) => updateQuery(event.target.value)}
              placeholder="Поиск по профессиям"
              aria-label="Поиск по профессиям"
              autoComplete="off"
              spellCheck={false}
              disabled={busy}
            />
            {query ? (
              <button
                className={styles.clear}
                type="button"
                onClick={resetSearch}
                aria-label="Очистить поиск"
                disabled={busy}
              >
                <IconCloseCircle />
              </button>
            ) : null}
          </div>

          <div className={styles.listWrap}>
            {isEmpty ? (
              <div className={styles.empty}>
                <h2>Ничего не нашли</h2>
                <p>
                  {query.trim()
                    ? `По запросу «${query.trim()}» нет профессии. Попробуй другое название или посмотри полный каталог.`
                    : "Профессии пока не добавлены. Загляни в полный каталог."}
                </p>
                {query ? (
                  <button className={styles.reset} type="button" onClick={resetSearch} disabled={busy}>
                    Сбросить поиск
                  </button>
                ) : null}
              </div>
            ) : (
              <ul
                className={styles.list}
                aria-label="Доступные профессии"
                onKeyDown={moveRowFocus}
              >
                {visible.map((profession) => {
                  const isActive = profession.slug === active?.slug;
                  const inlinePanelId = `${inlinePanelIdBase}-${profession.slug}`;
                  return (
                    <li
                      className={`${styles.item}${isActive ? ` ${styles.itemActive}` : ""}`}
                      key={profession.slug}
                    >
                      <button
                        className={`${styles.row}${isActive ? ` ${styles.rowActive}` : ""}`}
                        type="button"
                        aria-expanded={isActive}
                        aria-controls={
                          isActive ? `${desktopPanelId} ${inlinePanelId}` : undefined
                        }
                        disabled={busy}
                        onClick={(event) =>
                          selectProfession(profession.slug, event.currentTarget)
                        }
                        ref={(element) => {
                          if (element) rowRefs.current.set(profession.slug, element);
                          else rowRefs.current.delete(profession.slug);
                        }}
                      >
                        <span>{profession.title}</span>
                        {isActive ? (
                          <IconCheck className={styles.rowCheck} />
                        ) : (
                          <IconChevronRight className={styles.rowChevron} />
                        )}
                      </button>

                      {isActive ? (
                        <div className={styles.inlinePreview} id={inlinePanelId}>
                          <PreviewCard
                            profession={profession}
                            variant="inline"
                            busy={busy}
                            error={error}
                            onConfirm={confirm}
                          />
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <Link className={styles.catalog} href="/professions">
            Посмотреть каталог профессий
          </Link>
        </div>

        <aside className={styles.aside} id={desktopPanelId} aria-label="Предпросмотр профессии">
          {active ? (
            <PreviewCard
              profession={active}
              variant="desktop"
              busy={busy}
              error={error}
              onConfirm={confirm}
            />
          ) : null}
        </aside>
      </div>
    </div>
  );
}
