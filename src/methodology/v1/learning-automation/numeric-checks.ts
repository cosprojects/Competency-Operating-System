/** DS-09.4 · Детерминированные числовые проверки для проектных кейсов пилота. */

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export function hexToRgb(hex: string): Rgb | null {
  const normalized = hex.trim().replace(/^#/, "");
  if (!/^[0-9a-f]{6}$/i.test(normalized)) return null;
  return {
    r: parseInt(normalized.slice(0, 2), 16),
    g: parseInt(normalized.slice(2, 4), 16),
    b: parseInt(normalized.slice(4, 6), 16),
  };
}

function channel(value: number): number {
  const srgb = value / 255;
  return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(hex: string): number | null {
  const rgb = hexToRgb(hex);
  if (!rgb) return null;
  return 0.2126 * channel(rgb.r) + 0.7152 * channel(rgb.g) + 0.0722 * channel(rgb.b);
}

export function contrastRatio(foreground: string, background: string): number | null {
  const fg = relativeLuminance(foreground);
  const bg = relativeLuminance(background);
  if (fg === null || bg === null) return null;
  const lighter = Math.max(fg, bg);
  const darker = Math.min(fg, bg);
  return (lighter + 0.05) / (darker + 0.05);
}

export interface ContrastEvaluation {
  ratio: number | null;
  threshold: number;
  passes: boolean;
  errors: string[];
}

export function evaluateTextContrast(params: {
  foreground: string;
  background: string;
  textType: "normal" | "large";
  reportedThreshold?: number;
  reportedRatio?: number;
}): ContrastEvaluation {
  const ratio = contrastRatio(params.foreground, params.background);
  const threshold = params.textType === "large" ? 3 : 4.5;
  const errors: string[] = [];
  if (ratio === null) {
    errors.push("Некорректный hex-цвет");
  }
  if (params.reportedThreshold !== undefined && Math.abs(params.reportedThreshold - threshold) > 1e-9) {
    errors.push(`Порог ${params.reportedThreshold}:1 не подходит для ${params.textType === "large" ? "крупного" : "обычного"} текста`);
  }
  if (ratio !== null && params.reportedRatio !== undefined && Math.abs(params.reportedRatio - ratio) > 0.02) {
    errors.push(`Указан неверный коэффициент контраста: ${params.reportedRatio}`);
  }
  return {
    ratio,
    threshold,
    passes: ratio !== null && ratio >= threshold && errors.length === 0,
    errors,
  };
}

export interface CompletionEvaluation {
  rawStarts: number;
  uniqueStarts: number;
  completed: number;
  uniqueRate: number;
  rawRate: number;
  percentageUnique: number;
  ruleStatus: "project_rule";
  errors: string[];
}

/**
 * Числовой кейс исследований: знаменатель — уникальные старты, а не сырые строки
 * и не причины ухода. Правило помечено project_rule, пока нет подтверждённого
 * разрешённого фрагмента источника.
 */
export function evaluateResearchCompletion(params: {
  rawStarts: number;
  uniqueStarts: number;
  completed: number;
  reportedAnswer?: string;
  reportedPercentage?: number;
  usesCauseAsNumerator?: boolean;
}): CompletionEvaluation {
  const errors: string[] = [];
  if (params.rawStarts <= 0 || params.uniqueStarts <= 0) errors.push("Нужны положительные значения стартов");
  if (params.uniqueStarts > params.rawStarts) errors.push("Уникальных стартов не может быть больше сырых");
  if (params.completed > params.uniqueStarts) errors.push("Завершений не может быть больше уникальных стартов");
  if (params.usesCauseAsNumerator) errors.push("Причина ухода не входит в числитель");
  const uniqueRate = params.uniqueStarts > 0 ? params.completed / params.uniqueStarts : 0;
  const rawRate = params.rawStarts > 0 ? params.completed / params.rawStarts : 0;
  const expectedPercentage = Math.round(uniqueRate * 1000) / 10;
  if (params.reportedPercentage !== undefined && Math.abs(params.reportedPercentage - expectedPercentage) > 0.05) {
    errors.push(`Верный процент ${expectedPercentage}, указан ${params.reportedPercentage}`);
  }
  if (params.reportedAnswer !== undefined) {
    const normalized = params.reportedAnswer.replace(/\s+/g, "");
    if (!normalized.includes(`${params.completed}/${params.uniqueStarts}`)) {
      errors.push(`В ответе нужна дробь ${params.completed}/${params.uniqueStarts}`);
    }
    if (normalized.includes(`${params.completed}/${params.rawStarts}`)) {
      errors.push("Сырые старты не являются знаменателем");
    }
  }
  return {
    rawStarts: params.rawStarts,
    uniqueStarts: params.uniqueStarts,
    completed: params.completed,
    uniqueRate,
    rawRate,
    percentageUnique: expectedPercentage,
    ruleStatus: "project_rule",
    errors,
  };
}
