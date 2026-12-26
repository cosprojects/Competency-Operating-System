#!/usr/bin/env node
/**
 * Обмен authorization_code на access/refresh токены hh.ru.
 * Токены пишутся в .env.local (gitignored), не печатаются.
 *
 *   npm run market:hh-token -- --code <code>
 *   npm run market:hh-token -- --refresh
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";

function flag(name) {
  const index = process.argv.indexOf(`--${name}`);
  if (index === -1) return undefined;
  const value = process.argv[index + 1];
  return value && !value.startsWith("--") ? value : undefined;
}

function upsertEnv(file, entries) {
  const current = existsSync(file) ? readFileSync(file, "utf8") : "";
  const keys = new Set(entries.map(([key]) => key));
  const kept = current
    .split("\n")
    .filter((line) => {
      const match = line.match(/^([A-Z0-9_]+)=/);
      return !match || !keys.has(match[1]);
    });
  while (kept.length > 0 && kept[kept.length - 1] === "") kept.pop();
  kept.push("", ...entries.map(([key, value]) => `${key}=${value}`), "");
  writeFileSync(file, kept.join("\n"), "utf8");
}

const clientId = process.env.HH_CLIENT_ID;
const clientSecret = process.env.HH_CLIENT_SECRET;
const redirectUri = process.env.HH_REDIRECT_URI ?? "https://enterprise-designer.vercel.app/";
if (!clientId || !clientSecret) {
  console.error("HH_CLIENT_ID и HH_CLIENT_SECRET должны быть в .env.local");
  process.exit(1);
}

const refresh = process.argv.includes("--refresh");
const code = flag("code");
if (!refresh && !code) {
  console.error("Нужен --code <code> или --refresh");
  process.exit(1);
}

const body = new URLSearchParams();
body.set("client_id", clientId);
body.set("client_secret", clientSecret);
if (refresh) {
  const refreshToken = process.env.HH_REFRESH_TOKEN;
  if (!refreshToken) {
    console.error("HH_REFRESH_TOKEN нет в .env.local");
    process.exit(1);
  }
  body.set("grant_type", "refresh_token");
  body.set("refresh_token", refreshToken);
} else {
  body.set("grant_type", "authorization_code");
  body.set("redirect_uri", redirectUri);
  body.set("code", code);
}

const response = await fetch("https://hh.ru/oauth/token", {
  method: "POST",
  headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "AxionaMarketBot/0.1" },
  body,
});
const data = await response.json().catch(() => ({}));
if (!response.ok || !data.access_token) {
  console.error(`hh token: HTTP ${response.status}; ${data.error ?? "?"}: ${data.error_description ?? ""}`);
  process.exit(1);
}
const entries = [["HH_ACCESS_TOKEN", data.access_token]];
if (data.refresh_token) entries.push(["HH_REFRESH_TOKEN", data.refresh_token]);
upsertEnv(path.resolve(".env.local"), entries);

const check = await fetch("https://api.hh.ru/me", {
  headers: { Authorization: `Bearer ${data.access_token}`, "User-Agent": "AxionaMarketBot/0.1" },
});
console.log(
  `hh token: сохранён в .env.local; проверка /me: HTTP ${check.status}; ` +
    `срок ${Math.round((data.expires_in ?? 0) / 86400)} дн.`,
);
