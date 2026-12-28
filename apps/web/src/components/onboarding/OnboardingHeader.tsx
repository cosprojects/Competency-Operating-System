"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { AccountDialog } from "@/components/account/AccountDialog";
import styles from "./OnboardingHeader.module.css";

/**
 * Спокойная шапка первого знакомства: логотип, «Об AXIONA» и вход/аккаунт.
 * Рабочий рейл и мобильное меню на этих экранах не выводятся.
 */
export function OnboardingHeader({ user }: { user: { email: string } | null }) {
  const pathname = usePathname();
  const [accountOpen, setAccountOpen] = useState(false);
  const returnTo = pathname || "/";

  return (
    <>
      <header className={styles.header}>
        <div className={styles.inner}>
          <Link className={styles.brand} href="/" aria-label="AXIONA — на главную">
            <img src="/brand/Brand.svg" alt="" width={148} height={31} />
          </Link>
          <div className={styles.actions}>
            <Link className={styles.about} href="/about">
              Об AXIONA
            </Link>
            {user ? (
              <button
                className={styles.login}
                type="button"
                aria-haspopup="dialog"
                onClick={() => setAccountOpen(true)}
              >
                Аккаунт
              </button>
            ) : (
              <Link
                className={styles.login}
                href={`/login?returnTo=${encodeURIComponent(returnTo)}`}
              >
                Войти
              </Link>
            )}
          </div>
        </div>
      </header>
      {user ? (
        <AccountDialog
          open={accountOpen}
          onClose={() => setAccountOpen(false)}
          email={user.email}
        />
      ) : null}
    </>
  );
}
