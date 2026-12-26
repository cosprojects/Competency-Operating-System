/**
 * Детерминированные «рыбные» вакансии для стенда P0.
 *
 * Это не рынок и не доказательство: данные синтетические, нужны чтобы прогнать
 * настоящий пайплайн (извлечение → сопоставление → агрегация) до реальных
 * источников и посмотреть интерфейс в браузере.
 *
 *   node --experimental-strip-types scripts/market/make-demo-fixtures.ts
 */
import { writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import {
  buildP0Lexicon,
  loadProfessionRequirements,
  P0_PROFESSIONS,
} from "../../src/methodology/v1/market/content-build.ts";
import type { MarketDemoFile, MarketDemoVacancy } from "../../src/methodology/v1/market/types.ts";

let seed = 20261208;
function random(): number {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 2 ** 32;
}
function pick<T>(items: T[]): T {
  return items[Math.floor(random() * items.length)]!;
}
function shuffle<T>(items: T[]): T[] {
  const result = items.slice();
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j]!, result[i]!];
  }
  return result;
}

const ROLE_TITLES: Record<string, string[]> = {
  uxui: ["UX/UI-дизайнер", "UI/UX дизайнер", "Дизайнер интерфейсов", "Продуктовый дизайнер интерфейсов"],
  product: ["Продуктовый дизайнер", "Product Designer", "Senior Product Designer", "Дизайнер продукта"],
  graphic: ["Графический дизайнер", "Дизайнер графики", "Graphic Designer", "Визуальный дизайнер"],
};

const COMPANIES: Record<string, string[]> = {
  uxui: ["Аврора", "Ланит", "Сбер", "Тинькофф", "ВК", "Яндекс", "Ozon", "Авито", "Студия Пиксель", "Кнопка", "Модуль", "Финтех-лаб"],
  product: ["Поток", "Точка", "Райффайзен", "Wildberries", "Мегамаркет", "Самокат", "Купер", "МТС", "Студия Продукт", "Основа", "Вектор", "Платформа"],
  graphic: ["Бренд-хаус", "Студия Форма", "Логомашина", "РБК", "Афиша", "Смена", "Типография №1", "Айдентика", "Креатив-бюро", "Печать и точка", "Верста", "Контур"],
};

const TOOLS = ["Figma", "Adobe Photoshop", "Adobe Illustrator", "After Effects", "Figma", "Photoshop"];

function phraseFor(id: string, english: boolean, lexicon: ReturnType<typeof buildP0Lexicon>): string | undefined {
  const candidates = lexicon.index.entries.filter(
    (entry) =>
      entry.kind === "competency" &&
      !entry.outsideMatrix &&
      entry.competencyId === id &&
      (english ? /[a-z]/i.test(entry.phrase) && !/[а-я]/i.test(entry.phrase) : /[а-я]/i.test(entry.phrase)),
  );
  if (candidates.length === 0) {
    return lexicon.index.entries.find(
      (entry) => entry.kind === "competency" && !entry.outsideMatrix && entry.competencyId === id,
    )?.phrase;
  }
  const high = candidates.filter((entry) => entry.priority >= 4);
  return pick(high.length > 0 ? high : candidates).phrase;
}

function descriptionFor(input: {
  professionId: string;
  title: string;
  company: string;
  index: number;
  lexicon: ReturnType<typeof buildP0Lexicon>;
  requirements: string[];
}): string {
  const english = input.index % 7 === 3;
  const habrStyle = input.index % 4 === 0;
  const requirementIds = shuffle(input.requirements).slice(0, 6);
  const phrases = requirementIds
    .map((id) => phraseFor(id, english, input.lexicon))
    .filter((phrase): phrase is string => Boolean(phrase));
  const tool = TOOLS[input.index % TOOLS.length]!;

  if (habrStyle) {
    const skills = [...phrases, tool].join(", ");
    return `Навыки: ${skills}. Квалификация: ${input.index % 5 === 0 ? "Senior" : "Middle"}.`;
  }

  const lines = [
    `${input.company} ищет ${input.title}.`,
    english ? "Requirements:" : "Требования:",
    ...phrases.map((phrase) => `— ${english ? "Experience with" : "Уверенное владение"}: ${phrase}.`),
    `— ${english ? "Tools" : "Инструменты"}: ${tool}.`,
    `— ${english ? "At least 2 years of product design experience" : `Опыт работы от ${1 + (input.index % 4)} лет`}.`,
    `— ${english ? "English B2" : "Английский язык — B2"}.`,
    english ? "We offer remote work and a friendly team." : "Предлагаем удалённую работу и дружную команду.",
  ];
  return lines.join("\n");
}

function build(): MarketDemoFile {
  const lexicon = buildP0Lexicon();
  const vacancies: MarketDemoVacancy[] = [];
  for (const professionId of P0_PROFESSIONS) {
    const requirements = loadProfessionRequirements(professionId);
    const companies = COMPANIES[professionId]!;
    const titles = ROLE_TITLES[professionId]!;
    for (let index = 0; index < 28; index += 1) {
      const sourceId = index % 2 === 0 ? "rabota" : "habr";
      const company = companies[index % companies.length]!;
      const title = titles[index % titles.length]!;
      const sourceVacancyId = `${professionId}-${index + 1}`;
      const published = new Date(Date.UTC(2026, 10, 10));
      published.setUTCDate(published.getUTCDate() + (index % 28));
      const publishedAt = published.toISOString().slice(0, 10);
      vacancies.push({
        id: `${sourceId}:${sourceVacancyId}`,
        sourceId,
        url: `https://example.com/demo/${sourceId}/${sourceVacancyId}`,
        title,
        company,
        publishedAt,
        country: "Россия",
        professionId,
        language: index % 7 === 3 ? "en" : "ru",
        description: descriptionFor({
          professionId,
          title,
          company,
          index,
          lexicon,
          requirements,
        }),
        completeness: "full",
      });
    }
  }
  return {
    demoVersion: "1.0.0",
    generatedAt: "2026-12-08T00:00:00.000Z",
    description:
      "Синтетические вакансии для стенда P0. Не рынок: нужны для проверки алгоритмов и интерфейса.",
    vacancies,
  };
}

const file = build();
const out = path.resolve("tests/fixtures/market/demo-vacancies.json");
mkdirSync(path.dirname(out), { recursive: true });
writeFileSync(out, `${JSON.stringify(file, null, 2)}\n`, "utf8");
console.log(`demo fixtures: ${file.vacancies.length} vacancies → ${out}`);
