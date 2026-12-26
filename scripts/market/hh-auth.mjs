#!/usr/bin/env node
/**
 * Печать ссылки авторизации hh.ru. Секрет приложения не печатается.
 *
 *   npm run market:hh-auth
 */
const clientId = process.env.HH_CLIENT_ID;
const redirectUri = process.env.HH_REDIRECT_URI ?? "https://enterprise-designer.vercel.app/";
if (!clientId) {
  console.error("HH_CLIENT_ID не задан в .env.local");
  process.exit(1);
}
const url = new URL("https://hh.ru/oauth/authorize");
url.searchParams.set("response_type", "code");
url.searchParams.set("client_id", clientId);
url.searchParams.set("redirect_uri", redirectUri);
console.log(url.toString());
console.log("\nОткрой ссылку, разреши доступ и пришли code из адреса после редиректа.");
console.log("Затем: npm run market:hh-token -- --code <code>");
