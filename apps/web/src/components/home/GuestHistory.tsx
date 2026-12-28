"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { IconArrowRight } from "@/components/icons";
import { listMatrixDrafts, type MatrixDraft } from "@/lib/matrix-draft";
import type { DashboardData } from "@/lib/home-server";

function formatDay(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" });
}

/**
 * Гостевая история оценок в этом браузере. Показывает прежние пары
 * «профессия + грейд»; открываются они по своей паре, а не последним
 * черновиком. В аккаунте историю заменяет серверный список.
 */
export function GuestHistory({ data }: { data: DashboardData }) {
  const [drafts, setDrafts] = useState<MatrixDraft[] | null>(null);

  useEffect(() => {
    setDrafts(listMatrixDrafts());
  }, []);

  if (!drafts || drafts.length === 0) return null;

  const currentGrade = data.activeGradeCode ?? undefined;
  const items = drafts.filter(
    (draft) =>
      !(
        draft.professionSlug === data.profession.slug &&
        (currentGrade === undefined || draft.gradeCode === currentGrade)
      ),
  );
  if (items.length === 0) return null;

  const professionTitles = new Map(data.chooser.map((item) => [item.slug, item.title]));

  return (
    <section className="dash-history" aria-labelledby="dash-history-title">
      <div className="dash-section-head">
        <div>
          <p className="dash-eyebrow">История</p>
          <h2 id="dash-history-title">Прошлые оценки</h2>
        </div>
      </div>
      <ul className="dash-history-list">
        {items.map((draft) => {
          const title =
            professionTitles.get(draft.professionSlug) ?? draft.professionSlug;
          const grade = data.gradeTitles[`${draft.professionSlug}|${draft.gradeCode}`] ?? draft.gradeCode;
          return (
            <li className="dash-history-item" key={`${draft.professionSlug}|${draft.gradeCode}`}>
              <div className="dash-history-main">
                <p className="dash-history-date">{formatDay(draft.savedAt)}</p>
                <p className="dash-history-title">
                  {title} · Грейд «{grade}»
                </p>
                <p className="dash-history-meta">Оценка сохранена в этом браузере</p>
              </div>
              <Link
                className="dash-history-link"
                href={`/plan/result?profession=${draft.professionSlug}&grade=${draft.gradeCode}`}
              >
                Открыть <IconArrowRight />
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
