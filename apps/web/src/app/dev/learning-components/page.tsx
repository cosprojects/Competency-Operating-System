import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Eyebrow } from "@/components/ui/Eyebrow";
import { LearningTask } from "@/components/learning/LearningTask";
import styles from "@/components/learning/LearningStand.module.css";
import { NOINDEX_NOFOLLOW } from "@/lib/seo";
import {
  LEARNING_COMPONENT_FORMATS,
} from "../../../../../../src/methodology/v1/learning-components/constants.ts";
import {
  SYNTHETIC_PROFESSION_IDS,
  syntheticTaskFor,
} from "../../../../../../src/methodology/v1/learning-components/fixtures.ts";
import {
  getRegistrySnapshot,
} from "../../../../../../src/methodology/v1/learning-components/registry.ts";
import {
  toPublicLearningTask,
} from "../../../../../../src/methodology/v1/learning-components/public-view.ts";
import { validateLearningTask } from "../../../../../../src/methodology/v1/learning-components/validation.ts";
import { submitStandAttempt } from "./actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  ...NOINDEX_NOFOLLOW,
  title: "Стенд учебных компонентов — AXIONA",
};

const PROFESSION_CAPTIONS: Record<(typeof SYNTHETIC_PROFESSION_IDS)[number], string> = {
  "it.uxui": "UX/UI-дизайнер · it.uxui",
  "it.graphic": "Графический дизайнер · it.graphic",
};

function isStandEnabled(): boolean {
  return process.env.NODE_ENV !== "production" && process.env.LEARNING_STAND === "1";
}

export default async function LearningComponentsStandPage() {
  if (!isStandEnabled()) notFound();
  const registry = getRegistrySnapshot();
  if (!registry) notFound();

  const publicTasks = LEARNING_COMPONENT_FORMATS.map((format) => {
    const variants = SYNTHETIC_PROFESSION_IDS.map((professionId) => {
      const rawTask = syntheticTaskFor(format, professionId);
      const validation = validateLearningTask(rawTask);
      if (!validation.ok || !validation.task) {
        throw new Error(
          `Синтетическая задача ${rawTask.taskId} не прошла проверку: ${validation.issues.join("; ")}`,
        );
      }
      return {
        professionId,
        publicTask: toPublicLearningTask(validation.task),
      };
    });
    return { format, variants };
  });

  return (
    <div className={styles.stand}>
      <div className={styles.stack}>
        <header className={styles.head}>
          <Eyebrow as="div">Локальный стенд · fixture</Eyebrow>
          <h1>Стенд учебных компонентов</h1>
          <p>
            Синтетические примеры пяти форматов для двух профессий. Один и тот же компонент
            отрисовывает обе профессии без изменения кода; отличаются только данные задания.
            Внешние API и база данных не вызываются, эталоны остаются на сервере.
          </p>
        </header>

        <section className={styles.section} aria-label="Реестр компонентов">
          <div className={styles.sectionHead}>
            <h2>Реестр {registry.registryVersion}</h2>
            <p className={styles.note}>Версии, режим проверки и доступность зафиксированы в реестре.</p>
          </div>
          <div className={styles.registryWrap}>
            <table className={styles.registryTable}>
              <thead>
                <tr>
                  <th>Формат</th>
                  <th>Компонент</th>
                  <th>Параметры</th>
                  <th>Проверка</th>
                  <th>Доступность</th>
                </tr>
              </thead>
              <tbody>
                {registry.components.map((entry) => (
                  <tr key={entry.componentId}>
                    <td>{entry.label}</td>
                    <td className={styles.mono}>
                      {entry.componentId} v{entry.componentVersion}
                    </td>
                    <td className={styles.mono}>{entry.paramsVersion}</td>
                    <td>
                      {entry.checkPolicy === "expert_rubric"
                        ? "эксперт по рубрике"
                        : "детерминированная автопроверка"}
                    </td>
                    <td>
                      клавиатура, мобильный ввод
                      {entry.capabilities.dragAlternative ? ", альтернатива перетаскиванию" : ""}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {publicTasks.map(({ format, variants }) => {
          const entry = registry.components.find((item) => item.format === format);
          return (
            <section
              key={format}
              className={styles.section}
              aria-label={entry?.label ?? format}
              data-stand-format={format}
            >
              <div className={styles.sectionHead}>
                <h2>
                  {entry?.label ?? format}{" "}
                  <span className={styles.mono}>{entry?.componentId}</span>
                </h2>
                <p className={styles.note}>{entry?.description}</p>
              </div>
              <div className={styles.pair}>
                {variants.map(({ professionId, publicTask }) => (
                  <div key={professionId} className={styles.variant}>
                    <p className={styles.variantLabel}>{PROFESSION_CAPTIONS[professionId]}</p>
                    <LearningTask task={publicTask} onSubmit={submitStandAttempt} />
                  </div>
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
