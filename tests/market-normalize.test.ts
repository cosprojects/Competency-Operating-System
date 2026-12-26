import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  detectLanguage,
  extractHabrSkills,
  extractRequirementSegments,
  normalizeText,
  regionForCountry,
  stripContacts,
  vacancyDedupeHash,
} from "../src/methodology/v1/market/normalize.ts";
import { parseRabotaPage } from "../src/methodology/v1/market/sources/rabota.ts";
import { parseHabrList, parseHabrVacancy } from "../src/methodology/v1/market/sources/habr.ts";

describe("market normalize", () => {
  it("нормализует ё и пунктуацию", () => {
    assert.equal(normalizeText("Владение Ёмкостью, Figma!"), "владение емкостью figma");
  });

  it("убирает контакты до записи raw", () => {
    const cleaned = stripContacts("Пишите: hr@example.com, +7 (999) 123-45-67, t.me/hr");
    assert.ok(!cleaned.includes("hr@example.com"));
    assert.ok(!cleaned.includes("123-45-67"));
    assert.ok(!cleaned.includes("t.me/hr"));
  });

  it("различает RU/EN/other", () => {
    assert.equal(detectLanguage("Требования к дизайнеру"), "ru");
    assert.equal(detectLanguage("Requirements for designer"), "en");
    assert.equal(detectLanguage("12345"), "other");
  });

  it("выделяет требования и не берёт оффер", () => {
    const segments = extractRequirementSegments(
      "Требования: опыт работы с дизайн-системой. Предлагаем ДМС и удалённую работу.",
    );
    assert.ok(segments.some((segment) => segment.text.includes("дизайн-системой")));
    assert.ok(!segments.some((segment) => segment.text.includes("ДМС")));
  });

  it("берёт навыки Habr отдельными фрагментами", () => {
    const segments = extractHabrSkills("Навыки: Figma Design, UI/UX дизайн, Дизайн продукта. Квалификация: Senior.");
    assert.deepEqual(
      segments.map((segment) => segment.text),
      ["Figma Design", "UI/UX дизайн", "Дизайн продукта", "Квалификация: Senior"],
    );
  });

  it("считает одинаковые вакансии дублем", () => {
    const base = { title: "UX/UI дизайнер", company: "Аврора", description: "Требования: Figma" };
    assert.equal(vacancyDedupeHash(base), vacancyDedupeHash({ ...base }));
    assert.notEqual(vacancyDedupeHash(base), vacancyDedupeHash({ ...base, company: "Другая" }));
  });

  it("разносит страны по регионам", () => {
    assert.equal(regionForCountry("Россия"), "cis");
    assert.equal(regionForCountry("Казахстан"), "cis");
    assert.equal(regionForCountry("Германия"), "europe");
    assert.equal(regionForCountry("США"), "other");
  });
});

describe("market source parsers", () => {
  it("читает rabota JSON-LD", () => {
    const html = `<script type="application/ld+json">[{"@type":"JobPosting","title":"UX/UI дизайнер","url":"https://www.rabota.ru/vacancy/123/","description":"Требования: дизайн-система","datePosted":"2026-12-01","hiringOrganization":{"name":"Аврора"},"jobLocation":{"address":{"addressCountry":{"name":"Россия"}}}}]</script>`;
    const vacancies = parseRabotaPage(html, "uxui");
    assert.equal(vacancies.length, 1);
    assert.equal(vacancies[0]?.sourceVacancyId, "123");
    assert.equal(vacancies[0]?.company, "Аврора");
    assert.equal(vacancies[0]?.country, "Россия");
  });

  it("читает список и детальную Habr", () => {
    const list = '<a href="/vacancies/100">A</a><a href="/vacancies/100">A</a><a href="/vacancies/101">B</a>';
    assert.deepEqual(parseHabrList(list), ["100", "101"]);
    const detail = `<script type="application/ld+json">{"@type":"JobPosting","title":"Product Designer","description":"Навыки: Figma, UI/UX. Квалификация: Senior.","identifier":{"value":"100"},"jobLocation":{"address":{"addressCountry":{"name":"Россия"}}}}</script>`;
    const vacancy = parseHabrVacancy(detail, "product");
    assert.equal(vacancy?.sourceVacancyId, "100");
    assert.equal(vacancy?.title, "Product Designer");
    assert.equal(vacancy?.completeness, "snippet");
  });
});
