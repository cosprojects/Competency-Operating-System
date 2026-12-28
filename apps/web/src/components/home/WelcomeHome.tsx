import Link from "next/link";
import { JsonLd } from "@/components/JsonLd";
import { WelcomeToast } from "@/components/account/WelcomeToast";
import { AxionaHero3D } from "@/components/home/AxionaHero3D";
import { IconArrowRight } from "@/components/icons";
import { OnboardingHeader } from "@/components/onboarding/OnboardingHeader";
import { PrimaryCta } from "@/components/ui/PrimaryCta";
import { getProfessionGroups } from "@/lib/content";
import { buildOnboardingAvailability } from "@/lib/onboarding";
import { organizationJsonLd, websiteJsonLd } from "@/lib/structured-data";
import styles from "./WelcomeHome.module.css";

const CAPABILITIES = [
  {
    title: "Схема профессии",
    text: "Посмотри, как связаны компетенции.",
  },
  {
    title: "Материалы для изучения",
    text: "Найди материалы к нужным компетенциям.",
  },
  {
    title: "Матрица компетенций",
    text: "Сравни уровень с требованиями грейда.",
  },
];

/**
 * Первый визит без выбранной профессии. Подробный рассказ о продукте живёт
 * на `/about`, а здесь только короткое приветствие и один основной переход.
 */
export function WelcomeHome({
  userEmail,
  welcome,
}: {
  userEmail: string | null;
  welcome?: string;
}) {
  const availability = buildOnboardingAvailability(getProfessionGroups());

  return (
    <>
      <JsonLd data={[organizationJsonLd(), websiteJsonLd()]} />
      <div className={styles.page} data-welcome-page>
        <OnboardingHeader user={userEmail ? { email: userEmail } : null} />
        <div className={styles.content}>
          <section className={styles.hero} aria-labelledby="welcome-title">
            <div className={styles.copy}>
              <h1 className={styles.title} id="welcome-title">
                <span className={styles.titleLine}>Привет,</span>{" "}
                <span className={styles.titleLine}>это AXIONA</span>
              </h1>
              <p className={styles.lead}>
                Узнай, какие навыки нужны в профессии, оцени свой уровень и реши, что изучать
                дальше.
              </p>
              <PrimaryCta className={styles.cta} href="/choose-profession">
                Выбрать профессию <IconArrowRight />
              </PrimaryCta>
              <p className={styles.note}>
                <span className={styles.noteFull}>{availability.label}</span>
                <span className={styles.noteCompact}>{availability.compactLabel}</span>
              </p>
            </div>
            <div className={styles.figure}>
              <AxionaHero3D theme="light" variant="onboarding" />
            </div>
          </section>

          <section className={styles.journey} aria-label="Что уже доступно в AXIONA">
            <ul className={styles.pillars}>
              {CAPABILITIES.map((capability) => (
                <li className={styles.pillar} key={capability.title}>
                  <span className={styles.pillarDot} aria-hidden="true" />
                  <h2>{capability.title}</h2>
                  <p>{capability.text}</p>
                </li>
              ))}
            </ul>
          </section>

          <Link className={styles.aboutLink} href="/about">
            <span>Как устроена AXIONA</span>
            <IconArrowRight />
          </Link>
        </div>
      </div>
      {welcome === "1" ? <WelcomeToast /> : null}
    </>
  );
}
