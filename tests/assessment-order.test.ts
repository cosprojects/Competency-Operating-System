import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { nextMissing } from "../apps/web/src/lib/assessment.ts";
import {
  assessmentGroupKey,
  assessmentGroupTitle,
  groupAssessmentRows,
  orderAssessmentRows,
} from "../apps/web/src/lib/assessment-order.ts";
import { selectInterruptedAssessment } from "../apps/web/src/lib/home-dashboard.ts";

const root = process.cwd();
const matrix = (file: string) =>
  JSON.parse(
    readFileSync(path.join(root, "apps/web/src/content/generated/matrix", file), "utf8"),
  );

describe("порядок вопросов самооценки", () => {
  it("группирует строки по первому появлению и сохраняет порядок внутри группы", () => {
    const rows = [
      { id: "core-1", group: "universal" },
      { id: "pro-1", group: "uxui" },
      { id: "core-2", group: "digital" },
      { id: "pro-2", group: "product" },
    ];
    assert.equal(assessmentGroupKey("digital"), "core");
    assert.equal(assessmentGroupKey("product"), "professional");
    assert.equal(assessmentGroupTitle("core"), "Ядро");
    assert.equal(assessmentGroupTitle("professional"), "Профессиональные");
    assert.deepEqual(
      groupAssessmentRows(rows).map(([key, items]) => [key, items.map((item) => item.id)]),
      [
        ["core", ["core-1", "core-2"]],
        ["professional", ["pro-1", "pro-2"]],
      ],
    );
    assert.deepEqual(
      orderAssessmentRows(rows).map((row) => row.id),
      ["core-1", "core-2", "pro-1", "pro-2"],
    );
    assert.deepEqual(
      rows.map((row) => row.id),
      ["core-1", "pro-1", "core-2", "pro-2"],
    );
  });

  it("для всех доступных профессий и грейдов первый пропуск совпадает с визуальным порядком", () => {
    const professions = matrix("professions.json").professions as Array<{
      slug: string;
      ready: boolean;
    }>;
    const competencies = matrix("competencies.json").competencies as Record<
      string,
      { group: string }
    >;
    let checked = 0;

    for (const profession of professions.filter((item) => item.ready)) {
      const file = matrix(`grades/${profession.slug}.json`) as {
        grades: Array<{
          code: string;
          requirements: Array<{ competencyId: string }>;
        }>;
      };
      for (const grade of file.grades) {
        const rows = grade.requirements
          .map((requirement) => ({
            id: requirement.competencyId,
            group: competencies[requirement.competencyId]?.group,
          }))
          .filter((row): row is { id: string; group: string } => typeof row.group === "string");
        const visual = orderAssessmentRows(rows).map((row) => row.id);
        assert.equal(new Set(visual).size, visual.length, `${profession.slug}/${grade.code}: дубли`);

        // Первый пропуск — третий по визуальному порядку; уровень 0 у соседнего
        // вопроса должен считаться ответом, а не пропуском.
        const levels = Object.fromEntries(
          visual.filter((_, index) => index !== 2).map((id, index) => [id, index % 5]),
        );
        levels[visual[3]!] = 0;
        assert.equal(nextMissing(visual, levels, null), visual[2]);

        const selected = selectInterruptedAssessment(
          [
            {
              parts: {
                owner: null,
                profession: profession.slug,
                grade: grade.code,
                version: "test-version",
              },
              levels,
              savedAt: 1,
            },
          ],
          {
            owner: null,
            professionSlug: profession.slug,
            version: "test-version",
            grades: [{ code: grade.code, requirementIds: visual }],
          },
        );
        assert.equal(selected?.gradeCode, grade.code);
        assert.equal(selected?.firstMissing, visual[2]);
        assert.equal(selected?.answered, visual.length - 1);
        assert.equal(selected?.skipped, 1);
        checked += 1;
      }
    }

    assert.ok(checked > 0, "в текущем пакете нет доступных грейдов");
  });
});
