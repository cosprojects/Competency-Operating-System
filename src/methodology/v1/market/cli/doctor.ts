/**
 * Проверка контура рынка без записи и без сети.
 *
 *   npm run market:doctor
 *
 * Показывает, какие источники подключены и подтверждены legal, какие запросы
 * настроены и сколько компетенций в P0-пуле. Реальный сбор требует approved-
 * источника; до этого стенд живёт на демо-данных.
 */
import {
  loadMatrixCompetencies,
  loadP0Pool,
  loadProfessionRequirements,
  loadQueries,
  loadSources,
  P0_PROFESSIONS,
} from "../content-build.ts";

const sources = loadSources();
const queries = loadQueries();
const pool = loadP0Pool();
const matrix = loadMatrixCompetencies();

console.log(`market:doctor: P0-профессии ${P0_PROFESSIONS.join(", ")}; компетенций в пуле ${pool.length}`);
for (const professionId of P0_PROFESSIONS) {
  const query = queries.professions[professionId];
  const requirements = loadProfessionRequirements(professionId);
  console.log(
    `  ${professionId}: ${requirements.length} требований; rabota ${query?.rabotaPaths?.length ?? 0} путей; ` +
      `habr ${query?.habrQueries?.ru.length ?? 0} RU / ${query?.habrQueries?.en.length ?? 0} EN`,
  );
}

let approved = 0;
for (const source of sources) {
  if (source.legalReview === "approved" && source.enabled) approved += 1;
  console.log(
    `  источник ${source.id}: ${source.legalReview}; ${source.enabled ? "включён" : "выключен"}; ` +
      `robots ${source.robotsCheckedAt ?? "?"}; ${source.access}`,
  );
}
if (approved === 0) {
  console.log("  ! нет approved-источников: реальный сбор заблокирован до legal-подтверждения");
}
const missing = P0_PROFESSIONS.filter((id) => !queries.professions[id]);
if (missing.length > 0) console.error(`market:doctor: нет запросов для ${missing.join(", ")}`);
const noTitles = pool.filter((id) => !matrix[id]?.title);
if (noTitles.length > 0) console.error(`market:doctor: нет названий матрицы для ${noTitles.join(", ")}`);
if (missing.length > 0 || noTitles.length > 0) process.exit(1);
console.log(`market:doctor: OK; approved-источников: ${approved}; демо-контур готов`);
