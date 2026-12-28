-- Фокус персональной главной: явно выбранная профессия и грейд.
-- Старые оценки и отметки не затрагиваются: история остаётся в MatrixRun.

ALTER TABLE "User" ADD COLUMN "focusProfessionSlug" TEXT;
ALTER TABLE "User" ADD COLUMN "focusGradeCode" TEXT;
