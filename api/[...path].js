"use strict";

const ALLOWED_METHODS = new Set(["GET", "POST", "PUT", "DELETE"]);
const MAX_BODY_BYTES = 1_048_576;
const UPSTREAM_TIMEOUT_MS = 20_000;

function apiOrigin() {
  const raw = process.env.API_ORIGIN;
  if (!raw) throw new Error("API_ORIGIN is not configured");
  const parsed = new URL(raw);
  if (
    parsed.protocol !== "https:" ||
    parsed.username ||
    parsed.password ||
    parsed.pathname !== "/" ||
    parsed.search ||
    parsed.hash
  ) {
    throw new Error("API_ORIGIN must be a clean HTTPS origin");
  }
  return parsed.origin;
}

function requestUrl(req, origin) {
  const target = new URL(req.url || "/", origin);
  if (
    target.origin !== origin ||
    !(target.pathname === "/api" || target.pathname.startsWith("/api/"))
  ) {
    throw new Error("Only same-origin /api routes may be proxied");
  }
  return target;
}

function headerValue(headers, name) {
  const value = headers && headers[name.toLowerCase()];
  if (Array.isArray(value)) return value.join(", ");
  return typeof value === "string" ? value : "";
}

async function requestBody(req) {
  if (req.method === "GET" || req.method === "HEAD") return undefined;

  let body;
  if (req.body !== undefined && req.body !== null) {
    if (Buffer.isBuffer(req.body)) {
      body = req.body;
    } else if (typeof req.body === "string") {
      body = Buffer.from(req.body);
    } else {
      body = Buffer.from(JSON.stringify(req.body));
    }
  } else {
    const chunks = [];
    let length = 0;
    for await (const chunk of req) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      length += buffer.length;
      if (length > MAX_BODY_BYTES) {
        const error = new Error("Request body exceeds the proxy limit");
        error.statusCode = 413;
        throw error;
      }
      chunks.push(buffer);
    }
    body = Buffer.concat(chunks);
  }

  if (body && body.length > MAX_BODY_BYTES) {
    const error = new Error("Request body exceeds the proxy limit");
    error.statusCode = 413;
    throw error;
  }
  return body;
}

function copyResponseHeaders(upstream, res) {
  for (const name of [
    "content-type",
    "cache-control",
    "content-disposition",
    "retry-after",
    "x-request-id",
  ]) {
    const value = upstream.headers.get(name);
    if (value) res.setHeader(name, value);
  }

  const cookies =
    typeof upstream.headers.getSetCookie === "function"
      ? upstream.headers.getSetCookie()
      : [];
  if (cookies.length) {
    res.setHeader("set-cookie", cookies);
  } else {
    const setCookie = upstream.headers.get("set-cookie");
    if (setCookie) res.setHeader("set-cookie", setCookie);
  }
  res.setHeader("cache-control", "no-store");
}

async function handler(req, res) {
  let timeout;
  try {
    const origin = apiOrigin();
    const method = String(req.method || "GET").toUpperCase();
    if (!ALLOWED_METHODS.has(method)) {
      res.setHeader("allow", "GET, POST, PUT, DELETE");
      res.statusCode = 405;
      res.setHeader("content-type", "application/json; charset=utf-8");
      res.end(JSON.stringify({ detail: "Method not allowed" }));
      return;
    }

    const target = requestUrl(req, origin);
    const headers = new Headers();
    for (const name of ["accept", "content-type", "cookie", "x-csrf-token"]) {
      const value = headerValue(req.headers, name);
      if (value) headers.set(name, value);
    }

    const body = await requestBody(req);
    const controller = new AbortController();
    timeout = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

    const upstream = await fetch(target, {
      method,
      headers,
      body,
      redirect: "manual",
      cache: "no-store",
      signal: controller.signal,
    });

    res.statusCode = upstream.status;
    copyResponseHeaders(upstream, res);
    if (method === "HEAD" || upstream.status === 204 || upstream.status === 304) {
      res.end();
      return;
    }
    const payload = Buffer.from(await upstream.arrayBuffer());
    res.end(payload);
  } catch (error) {
    const statusCode =
      Number.isInteger(error && error.statusCode) ? error.statusCode : 502;
    if (statusCode === 502) {
      // Do not log request headers, cookies, bodies, API_ORIGIN, or upstream error text.
      console.error("Same-origin API proxy request failed");
    }
    res.statusCode = statusCode;
    res.setHeader("content-type", "application/json; charset=utf-8");
    res.setHeader("cache-control", "no-store");
    res.end(
      JSON.stringify({
        detail:
          statusCode === 413
            ? "Request body is too large."
            : statusCode === 502
              ? "API service is temporarily unavailable."
              : "API proxy request was rejected.",
      }),
    );
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

module.exports = handler;
module.exports.apiOrigin = apiOrigin;
