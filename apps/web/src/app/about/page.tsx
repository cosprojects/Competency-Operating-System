import type { Metadata } from "next";
import { LandingHome } from "@/components/home/LandingHome";
import { canonical, socialMetadata } from "@/lib/site";

const TITLE = "Об AXIONA — карта компетенций и путь в профессии";
const DESCRIPTION =
  "AXIONA собирает профессиональные знания и навыки в понятную структуру: компетенции, знания, навыки и материалы для развития.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: canonical("/about"),
  ...socialMetadata({ title: TITLE, description: DESCRIPTION, path: "/about" }),
};

/** Прежняя главная без персонального фокуса — доступна как «Об AXIONA». */
export default function AboutPage() {
  return <LandingHome />;
}
