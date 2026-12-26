import { access } from "node:fs/promises";
import { resolve } from "node:path";

const originValue = process.env.API_ORIGIN;
if (!originValue) {
  throw new Error("API_ORIGIN must be set in the Vercel project environment");
}
const origin = new URL(originValue);
if (
  origin.protocol !== "https:" ||
  origin.username ||
  origin.password ||
  origin.pathname !== "/" ||
  origin.search ||
  origin.hash
) {
  throw new Error("API_ORIGIN must be a clean HTTPS origin without path or credentials");
}

for (const path of [
  "apps/dashboard/index.html",
  "apps/dashboard/assets/app.css",
  "apps/dashboard/assets/app.js",
  "api/[...path].js",
]) {
  await access(resolve(process.cwd(), path));
}
console.log("Dashboard static assets and same-origin API proxy are ready.");
