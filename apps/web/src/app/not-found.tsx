import Link from "next/link";
import { NotFoundShell } from "@/components/NotFoundShell";

/**
 * Страница 404 по макету 409-8104: 3D-«404» картинкой (вместо прежнего
 * векторного кода), короткое пояснение и возврат на главную. Рейл навигации
 * остаётся видимым, как в макете; футер на этой странице не нужен.
 */
export default function NotFound() {
  return (
    <>
      <NotFoundShell />
      <main className="not-found-screen">
        <img
          className="not-found-art"
          src="/images/404-image.webp"
          alt=""
          width={751}
          height={423}
          decoding="async"
          draggable={false}
        />
        <h1 className="not-found-title">
          Упс! Страница не найдена.
          <br />
          Работаю над этим.
        </h1>
        <Link className="button not-found-cta" href="/">
          Назад на главную
        </Link>
      </main>
    </>
  );
}
