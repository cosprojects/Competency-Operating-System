/**
 * Общие помощники для удержания фокуса в модальном диалоге.
 *
 * Пока используются точечно в диалоге выбора профессии. Логика цикла Tab
 * вынесена отдельно, чтобы её можно было проверить без браузера.
 */

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type=\"hidden\"])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "summary",
  "[tabindex]:not([tabindex=\"-1\"])",
].join(",");

export type FocusTrapTarget = "first" | "last" | null;

/**
 * Куда перевести фокус при Tab/Shift+Tab.
 *
 * `activeIndex` — позиция активного элемента среди доступных фокусируемых
 * элементов диалога или -1, если фокус вне их списка. `null` означает, что
 * браузер должен выполнить обычный переход.
 */
export function resolveFocusTrapTarget(input: {
  activeIndex: number;
  count: number;
  shiftKey: boolean;
}): FocusTrapTarget {
  const { activeIndex, count, shiftKey } = input;
  if (count <= 0) return null;
  if (activeIndex < 0 || activeIndex >= count) return shiftKey ? "last" : "first";
  if (shiftKey && activeIndex === 0) return "last";
  if (!shiftKey && activeIndex === count - 1) return "first";
  return null;
}

/**
 * Видимые и доступные для клавиатуры элементы внутри диалога.
 * Скрытые, недоступные, inert- и disabled-элементы исключаются.
 */
export function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (element) => {
      if (element.hasAttribute("disabled")) return false;
      if (element.getAttribute("aria-hidden") === "true") return false;
      if (element.closest("[inert]")) return false;
      if (element.tabIndex < 0) return false;
      if (element.getClientRects().length === 0) return false;
      const style = window.getComputedStyle(element);
      return (
        style.display !== "none" &&
        style.visibility !== "hidden" &&
        style.visibility !== "collapse"
      );
    },
  );
}
