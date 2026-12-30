import { notFound } from "next/navigation";
import { NOINDEX_NOFOLLOW } from "@/lib/seo";
import Practice from "./Practice";

export const dynamic = "force-dynamic";
export const metadata = { ...NOINDEX_NOFOLLOW, title: "Практика — AXIONA" };

export default function PracticePage() {
  if (process.env.NODE_ENV === "production" || process.env.LEARNING_STAND !== "1") notFound();
  if (!process.env.AXIONA_PRACTICE_PG) return <p>Для стенда нужна локальная PostgreSQL. Укажи AXIONA_PRACTICE_PG при запуске.</p>;
  return <Practice />;
}
