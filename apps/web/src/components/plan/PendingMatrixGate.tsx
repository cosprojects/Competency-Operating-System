"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  clearMatrixDraft,
  isMatrixDraftCompatible,
  readMatrixDraft,
  type MatrixDraft,
} from "@/lib/matrix-draft";

/**
 * Мост «матрица без аккаунта → аккаунт».
 *
 * После регистрации человек возвращается на `/plan/result`, где ещё нет снимка в БД:
 * этот компонент сохраняет черновик из браузера и обновляет страницу. Если черновика
 * нет — уводит на `/plan`.
 */
export function PendingMatrixGate({ contentVersion }: { contentVersion: string }) {
  const router = useRouter();
  const started = useRef(false);
  const [staleDraft, setStaleDraft] = useState<MatrixDraft | null>(null);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const draft = readMatrixDraft();
    if (!draft) {
      router.replace("/plan");
      return;
    }
    if (!isMatrixDraftCompatible(draft, contentVersion)) {
      // Несовместимые ответы остаются в браузере, но в аккаунт не переносятся.
      setStaleDraft(draft);
      return;
    }
    fetch("/api/matrix", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        professionSlug: draft.professionSlug,
        gradeCode: draft.gradeCode,
        contentVersion: draft.contentVersion,
        levels: draft.levels,
      }),
    })
      .then((response) => {
        if (response.status === 409) {
          setStaleDraft(draft);
          return;
        }
        if (!response.ok) throw new Error("save");
        clearMatrixDraft();
        router.refresh();
      })
      .catch(() => {
        router.replace("/plan");
      });
  }, [contentVersion, router]);

  if (staleDraft) {
    const reassessHref = `/plan/assess?${new URLSearchParams({
      profession: staleDraft.professionSlug,
      grade: staleDraft.gradeCode,
    }).toString()}`;
    return (
      <section>
        <p className="plan-warning">
          Требования изменились. Гостевая оценка относится к другой версии требований,
          поэтому в аккаунт её не переносим. Пройди самооценку заново — прежние ответы
          останутся в этом браузере.
        </p>
        <div className="plan-actions">
          <Link className="button" href={reassessHref}>
            Обновить оценку
          </Link>
          <Link className="button secondary" href="/plan">
            К плану
          </Link>
        </div>
      </section>
    );
  }

  return <p className="plan-empty">Сохраняем твою матрицу…</p>;
}
