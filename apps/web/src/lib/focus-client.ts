/**
 * Клиентское сохранение фокуса. Ошибку не показываем: выбор профессии —
 * вспомогательное действие перед переходом, а основной экран сам подскажет,
 * если профессия не выбрана.
 */
export async function rememberFocus(professionSlug: string, gradeCode?: string): Promise<void> {
  try {
    await fetch("/api/focus", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ professionSlug, ...(gradeCode ? { gradeCode } : {}) }),
      keepalive: true,
    });
  } catch {
    // Фокус можно выбрать заново на главной или в каталоге.
  }
}
