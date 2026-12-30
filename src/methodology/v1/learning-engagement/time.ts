/**
 * DS-09.7 · Детерминированные вычисления локальных дат, недель и границ
 * в явно заданном часовом поясе IANA. Системное время и локальная зона
 * процесса не используются.
 */
import { DAY_MS, isoToMs } from "../learning-selection/utils.ts";

export interface ZonedDateParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  /** 0 = понедельник, 6 = воскресенье. */
  weekdayMondayFirst: number;
}

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function getFormatter(timeZone: string): Intl.DateTimeFormat {
  const cached = formatterCache.get(timeZone);
  if (cached) return cached;
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  formatterCache.set(timeZone, formatter);
  return formatter;
}

export function isValidTimeZone(timeZone: string): boolean {
  if (!timeZone || typeof timeZone !== "string") return false;
  // IANA-имена и UTC; смещения вида +03:00 не принимаем, чтобы не было
  // неоднозначности при переходе на летнее время.
  if (timeZone !== "UTC" && !/^[A-Za-z][A-Za-z0-9_+-]*(?:\/[A-Za-z0-9_+-]+)*$/.test(timeZone)) {
    return false;
  }
  try {
    getFormatter(timeZone).format(new Date(0));
    return true;
  } catch {
    return false;
  }
}

function weekdayMondayFirst(year: number, month: number, day: number): number {
  const utcDay = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return (utcDay + 6) % 7;
}

export function getZonedParts(instantMs: number, timeZone: string): ZonedDateParts {
  if (!Number.isFinite(instantMs)) throw new Error("DS-09.7: некорректный момент времени");
  const parts = getFormatter(timeZone).formatToParts(new Date(instantMs));
  const values: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== "literal") values[part.type] = part.value;
  }
  const year = Number(values.year);
  const month = Number(values.month);
  const day = Number(values.day);
  const hour = Number(values.hour);
  const minute = Number(values.minute);
  const second = Number(values.second);
  if (
    !Number.isFinite(year) ||
    !Number.isFinite(month) ||
    !Number.isFinite(day) ||
    !Number.isFinite(hour) ||
    !Number.isFinite(minute) ||
    !Number.isFinite(second)
  ) {
    throw new Error(`DS-09.7: не удалось разобрать локальное время для ${timeZone}`);
  }
  return {
    year,
    month,
    day,
    hour: hour === 24 ? 0 : hour,
    minute,
    second,
    weekdayMondayFirst: weekdayMondayFirst(year, month, day),
  };
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function pad4(value: number): string {
  return String(value).padStart(4, "0");
}

export function formatLocalDateKey(year: number, month: number, day: number): string {
  return `${pad4(year)}-${pad2(month)}-${pad2(day)}`;
}

export function parseLocalDateKey(dateKey: string): { year: number; month: number; day: number } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) throw new Error(`DS-09.7: некорректная локальная дата ${dateKey}`);
  return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
}

/** Локальная календарная дата события в его часовом поясе. */
export function localDateKey(instant: string | number, timeZone: string): string {
  const ms = typeof instant === "number" ? instant : isoToMs(instant);
  const parts = getZonedParts(ms, timeZone);
  return formatLocalDateKey(parts.year, parts.month, parts.day);
}

export function addLocalDays(dateKey: string, deltaDays: number): string {
  const { year, month, day } = parseLocalDateKey(dateKey);
  const shifted = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return formatLocalDateKey(shifted.getUTCFullYear(), shifted.getUTCMonth() + 1, shifted.getUTCDate());
}

/**
 * Ключ недели — локальная дата понедельника в часовом поясе события.
 * Неделя начинается в понедельник 00:00:00.000 локального времени.
 */
export function weekKey(instant: string | number, timeZone: string): string {
  const ms = typeof instant === "number" ? instant : isoToMs(instant);
  const parts = getZonedParts(ms, timeZone);
  const localDate = formatLocalDateKey(parts.year, parts.month, parts.day);
  return addLocalDays(localDate, -parts.weekdayMondayFirst);
}

/**
 * Перевод локального «настенного» времени в UTC-момент через итеративное
 * определение смещения IANA. Детерминирован; для неоднозначных моментов
 * перехода на летнее время выбирает первое сходящееся смещение.
 */
export function zonedWallTimeToUtcMs(params: {
  year: number;
  month: number;
  day: number;
  hour?: number;
  minute?: number;
  second?: number;
  timeZone: string;
}): number {
  const hour = params.hour ?? 0;
  const minute = params.minute ?? 0;
  const second = params.second ?? 0;
  const localAsUtc = Date.UTC(
    params.year,
    params.month - 1,
    params.day,
    hour,
    minute,
    second,
    0,
  );
  let guess = localAsUtc;
  for (let iteration = 0; iteration < 5; iteration += 1) {
    const parts = getZonedParts(guess, params.timeZone);
    const formattedAsUtc = Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute,
      parts.second,
      0,
    );
    const offset = guess - formattedAsUtc;
    const next = localAsUtc + offset;
    if (next === guess) return next;
    guess = next;
  }
  return guess;
}

export interface WeekBounds {
  weekKey: string;
  startMs: number;
  endMs: number;
  timeZone: string;
}

/** Границы локальной недели [понедельник 00:00, следующий понедельник 00:00) в UTC-мс. */
export function weekBounds(instant: string | number, timeZone: string): WeekBounds {
  const key = weekKey(instant, timeZone);
  const { year, month, day } = parseLocalDateKey(key);
  const nextKey = addLocalDays(key, 7);
  const next = parseLocalDateKey(nextKey);
  const startMs = zonedWallTimeToUtcMs({ year, month, day, timeZone });
  const endMs = zonedWallTimeToUtcMs({
    year: next.year,
    month: next.month,
    day: next.day,
    timeZone,
  });
  return { weekKey: key, startMs, endMs, timeZone };
}

export function daysBetweenInstants(laterMs: number, earlierMs: number): number {
  return Math.max(0, Math.floor((laterMs - earlierMs) / DAY_MS));
}

export function isValidIsoInstant(value: string): boolean {
  return Number.isFinite(isoToMs(value));
}

export const ENGAGEMENT_TIME_MODULE = Object.freeze({
  timeZoneSource: "Intl.DateTimeFormat IANA",
  systemClockUsed: false,
  localProcessTimeZoneUsed: false,
  weekStartsOn: "monday",
});
