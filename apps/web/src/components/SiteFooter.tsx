"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CookieModalLink } from "@/components/CookieModal";
import { FeedbackTrigger } from "@/components/feedback/FeedbackTrigger";

/** Подвал сайта по новому макету 369-14582. */
export function SiteFooter() {
  const [authed, setAuthed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/session")
      .then((response) => (response.ok ? response.json() : { authed: false }))
      .then((data: { authed?: boolean }) => {
        if (!cancelled) setAuthed(Boolean(data.authed));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <footer className="site-footer">
      <div className="footer2-inner">
        <div className="footer2-left">
          <div className="footer2-legal">
            <Link href="/legal/privacy">Политика конфиденциальности</Link>
            <Link href="/legal/terms">Условия использования</Link>
          </div>
          <p>Операционная система человеческого развития</p>
          <p>© 2026 Все права защищены.</p>
          <p className="footer2-operator">
            Невзоров Кирилл Игоревич, ИНН 480708141554
          </p>
        </div>

        <div className="footer2-center">
          <img
            src="/brand/logo-mark-white.svg"
            alt=""
            aria-hidden="true"
            className="footer2-logo"
            width={162}
            height={154}
          />
        </div>

        <div className="footer2-right">
          <div className="footer2-nav">
            <Link href="/">Главная</Link>
            <Link href="/professions">Направления</Link>
            <Link href="/about">Об AXIONA</Link>
            <FeedbackTrigger>Ваш фидбек</FeedbackTrigger>
            {authed ? <Link href="/account">Аккаунт</Link> : <Link href="/login">Войти</Link>}
          </div>
          <div className="footer2-nav footer2-nav-sub">
            <a href="https://t.me/myaxiona" target="_blank" rel="noopener noreferrer">
              Мой телеграм
            </a>
            <a href="https://www.axiona.world/en" target="_blank" rel="noopener noreferrer">
              Сайт компании
            </a>
            <CookieModalLink />
          </div>
          <a className="footer2-mail" href="mailto:hi.axiona@protonmail.com">
            hi.axiona@protonmail.com
          </a>
        </div>
      </div>

      <img
        className="footer2-wordmark"
        src="/brand/Footer/big-logo-footer.svg"
        alt=""
        aria-hidden="true"
        width={1073}
        height={165}
      />
    </footer>
  );
}
