"use client";

import Link from "next/link";
import {
  IconArrowRight,
  IconGraphUp,
  IconSquareArrowUpRight,
  IconStructure,
} from "@/components/icons";
import { PrimaryCta } from "@/components/ui/PrimaryCta";
import { ProfessionPreviewMap } from "@/components/onboarding/ProfessionPreviewMap";
import { buildHomeAssessmentAction, buildHomeSchemaAction } from "@/lib/home-discovery";
import type { DashboardData } from "@/lib/home-server";
import { DashboardMarket } from "./DashboardMarket";
import { buildHomeActivityItems, MyActions } from "./MyActions";
import { ProfessionChooser } from "./ProfessionChooser";
import {
  DiscoveryProfessionBar,
  useProfessionSwitcher,
} from "./ProfessionSwitcher";
import type { HomeState } from "./useHomeState";
import styles from "./HomeDiscovery.module.css";

function FormFocusIllustration() {
  return (
    <div
      className={styles.formArt}
      role="img"
      aria-label="Статичная иллюстрация формы регистрации: поле почты, поле пароля и кнопка «Показать» с выделенным фокусом."
    >
      <div className={styles.formCard} aria-hidden="true">
        <p className={styles.formTitle}>Регистрация</p>
        <div className={styles.formField}>
          <span className={styles.fieldLabel}>Почта</span>
          <span className={styles.input}>sasha@example.com</span>
        </div>
        <div className={styles.formField}>
          <span className={styles.fieldLabel}>Пароль</span>
          <span className={`${styles.input} ${styles.passwordInput}`}>
            <span className={styles.dots}>
              {Array.from({ length: 8 }, (_, index) => (
                <i key={index} />
              ))}
            </span>
            <span className={styles.focusButton}>Показать</span>
          </span>
        </div>
      </div>
      <span className={styles.tabBadge} aria-hidden="true">
        <span>Tab</span>
        <svg viewBox="0 0 28 22" fill="none">
          <path
            d="M2 11h20m-7-7 7 7-7 7M25 3v16"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
    </div>
  );
}

/**
 * Первый экран персональной главной до матрицы и активного черновика.
 * Профессия в заголовке, подтверждённый пример или реальная схема,
 * две рабочие строки и только реальные события/рынок, если они есть.
 */
export function HomeDiscovery({ data, state }: { data: DashboardData; state: HomeState }) {
  const controller = useProfessionSwitcher(data);
  const discovery = data.discovery;
  const schema = buildHomeSchemaAction(data.profession.slug);
  const grade = state.grade
    ? {
        code: state.grade.code,
        title: state.grade.title,
        requirementCount: state.grade.rows.length,
      }
    : null;
  const assessment = buildHomeAssessmentAction(data.profession.slug, grade);
  const showSchemaRow = discovery.href !== schema.href;
  const items = buildHomeActivityItems(data, state);
  const hasHistory = items.length > 0;
  const hasMarket = data.market.block !== null;

  return (
    <>
      <header className={styles.head}>
        <div className={styles.topLine}>
          <p className={styles.eyebrow}>Главная</p>
          <Link className="hp-saved" href="/saved">
            <span>Изучаю</span>
            <IconSquareArrowUpRight />
          </Link>
        </div>

        <div className={styles.titleRow}>
          <h1 className={styles.title} tabIndex={-1} data-home-heading={data.profession.slug}>
            {data.profession.title}
          </h1>
          <ProfessionChooser
            professions={data.chooser}
            currentSlug={data.profession.slug}
            triggerLabel={
              <>
                <span className={styles.changeWide}>Сменить профессию</span>
                <span className={styles.changeShort}>Сменить</span>
              </>
            }
            triggerAriaLabel="Сменить профессию"
            triggerClassName={styles.changeTrigger}
            dialogTitle="Сменить профессию"
            hideLead
          />
        </div>

        <p className={styles.lead}>{data.profession.previewDescription}</p>
        <DiscoveryProfessionBar data={data} controller={controller} />
      </header>

      <section className={styles.hero} aria-labelledby="home-discovery-title">
        <div className={styles.heroCopy}>
          <p className={styles.heroEyebrow}>{discovery.eyebrow}</p>
          <h2 className={styles.heroTitle} id="home-discovery-title">
            {discovery.title}
          </h2>
          <p className={styles.heroDesc}>{discovery.description}</p>
        </div>
        <div className={styles.heroArt}>
          {discovery.illustration === "form-focus" ? (
            <FormFocusIllustration />
          ) : (
            <div className={styles.schemaArt}>
              <ProfessionPreviewMap graph={discovery.graph} />
            </div>
          )}
        </div>
        <div className={styles.heroActions}>
          <PrimaryCta className={styles.heroCta} href={discovery.href}>
            <span>{discovery.ctaLabel}</span>
            <IconArrowRight />
          </PrimaryCta>
        </div>
      </section>

      <section className={styles.links} aria-label="Дальше">
        {showSchemaRow ? (
          <div className={styles.linkItem}>
            <Link className={styles.linkRow} href={schema.href}>
              <span className={styles.linkIcon} aria-hidden="true">
                <IconStructure />
              </span>
              <span className={styles.linkBody}>
                <span className={styles.linkTitle}>{schema.title}</span>
                <span className={styles.linkDesc}>{schema.description}</span>
              </span>
              <IconArrowRight className={styles.linkArrow} />
            </Link>
          </div>
        ) : null}

        <div className={styles.linkItem}>
          <Link className={styles.linkRow} href={assessment.href}>
            <span className={styles.linkIcon} aria-hidden="true">
              <IconGraphUp />
            </span>
            <span className={styles.linkBody}>
              <span className={styles.linkTitle}>{assessment.title}</span>
              <span className={styles.linkDesc}>{assessment.description}</span>
            </span>
            <IconArrowRight className={styles.linkArrow} />
          </Link>
          {assessment.changeHref ? (
            <Link className={styles.gradeChange} href={assessment.changeHref}>
              {assessment.changeLabel}
            </Link>
          ) : null}
        </div>
      </section>

      {hasHistory || hasMarket ? (
        <div
          className={`${styles.secondary} ${
            hasHistory && hasMarket ? styles.secondaryTwo : styles.secondaryOne
          }`}
        >
          {hasHistory ? (
            <MyActions
              data={data}
              state={state}
              variant="discovery"
              items={items}
            />
          ) : null}
          {hasMarket ? (
            <DashboardMarket slug={data.profession.slug} market={data.market} />
          ) : null}
        </div>
      ) : null}
    </>
  );
}
