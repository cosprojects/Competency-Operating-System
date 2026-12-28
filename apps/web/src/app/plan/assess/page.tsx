import type { Metadata } from "next";
import { resolveAssessmentEntry } from "@/lib/focus";
import { progressKey } from "@/lib/assessment";
import Link from "next/link";
import { redirect } from "next/navigation";
import { MatrixForm } from "@/components/plan/MatrixForm";
import { PlanStepper } from "@/components/plan/PlanStepper";
import { RememberFocus } from "@/components/home/RememberFocus";
import { ViewEvent } from "@/components/ViewEvent";
import { getCurrentUser } from "@/lib/auth";
import { getLatestMatrix } from "@/lib/matrix-server";
import { matrixContentVersion, getMatrixGrade, getMatrixProfession, getMatrixRows } from "@/lib/matrix";
import { NOINDEX_NOFOLLOW } from "@/lib/seo";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  ...NOINDEX_NOFOLLOW,
  title: "План — самооценка",
};

export default async function PlanAssessPage({
  searchParams,
}: {
  searchParams: Promise<{ profession?: string; grade?: string; focus?: string; resume?: string }>;
}) {
  const {
    profession: requestedProfession,
    grade: requestedGrade,
    focus,
    resume,
  } = await searchParams;
  const professionSlug = requestedProfession ?? "uxui";
  const gradeCode = requestedGrade ?? "designer";
  const user = await getCurrentUser();
  const profession = getMatrixProfession(professionSlug);
  if (!profession) redirect("/plan");
  const grade = getMatrixGrade(professionSlug, gradeCode);
  if (!grade) redirect(`/plan/grade?profession=${professionSlug}`);
  const entry = resolveAssessmentEntry(getMatrixRows(professionSlug, gradeCode), {
    focus,
    resume: resume !== undefined,
  });
  const { rows, focusedId, resume: isResume } = entry;
  const focusQuery = focusedId ? "&focus=" + encodeURIComponent(focusedId) : "";

  const latest = user
    ? await getLatestMatrix(user.id, { professionSlug, gradeCode })
    : null;
  const saved = latest && !latest.stale && latest.profession.slug === professionSlug &&
    latest.grade.code === gradeCode ? latest : null;
  const storageKey = progressKey(user?.id ?? null, professionSlug, gradeCode, matrixContentVersion);

  return (
    <div className="plan-page">
      <ViewEvent name="matrix_start" props={{ profession_slug: professionSlug, grade_code: gradeCode }} />
      <RememberFocus professionSlug={professionSlug} gradeCode={gradeCode} />
      <PlanStepper
        current="assess"
        links={{
          profession: "/plan/start",
          grade: `/plan/grade?profession=${professionSlug}&grade=${gradeCode}${focusQuery}`,
          assess: `/plan/assess?profession=${professionSlug}&grade=${gradeCode}${focusQuery}`,
        }}
      />
      <MatrixForm
        professionSlug={professionSlug}
        professionTitle={profession.title}
        gradeCode={gradeCode}
        gradeTitle={grade.title}
        gradeScope={grade.scope}
        focusedId={focusedId}
        rows={rows}
        key={storageKey}
        storageKey={storageKey}
        contentVersion={matrixContentVersion}
        baseline={saved?.createdAt.getTime() ?? 0}
        initialLevels={saved?.levels ?? {}}
        isAuthed={Boolean(user)}
        previousStale={Boolean(latest?.stale)}
        resume={isResume}
      />
      <p className="small muted plan-form-foot">
        Хочешь другой грейд? <Link href={`/plan/grade?profession=${professionSlug}${focusQuery}`}>Вернуться к выбору</Link>.
      </p>
    </div>
  );
}
