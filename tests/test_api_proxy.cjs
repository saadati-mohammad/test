"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const proxy = require("../api/[...path].js");

function responseRecorder() {
  return {
    headers: {},
    statusCode: 0,
    body: undefined,
    setHeader(name, value) {
      this.headers[name.toLowerCase()] = value;
    },
    end(value) {
      this.body = value;
    },
  };
}

test("proxy preserves same-origin API path, query, cookie, CSRF and JSON body", async () => {
  process.env.API_ORIGIN = "https://api.example.invalid";
  const originalFetch = global.fetch;
  let received;
  global.fetch = async (url, options) => {
    received = { url: String(url), options };
    return new Response(JSON.stringify({ authenticated: true }), {
      status: 201,
      headers: {
        "content-type": "application/json",
        "x-request-id": "request-123",
      },
    });
  };

  try {
    const req = {
      url: "/api/auth/login?from=dashboard",
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/json",
        cookie: "csrf_token=csrf; crypto_agent_session=session",
        "x-csrf-token": "csrf",
      },
      body: JSON.stringify({ username: "operator", password: "not-a-real-password" }),
    };
    const res = responseRecorder();
    await proxy(req, res);

    assert.equal(
      received.url,
      "https://api.example.invalid/api/auth/login?from=dashboard",
    );
    assert.equal(received.options.method, "POST");
    assert.equal(
      received.options.headers.get("cookie"),
      "csrf_token=csrf; crypto_agent_session=session",
    );
    assert.equal(received.options.headers.get("x-csrf-token"), "csrf");
    assert.deepEqual(
      JSON.parse(Buffer.from(received.options.body).toString("utf8")),
      { username: "operator", password: "not-a-real-password" },
    );
    assert.equal(res.statusCode, 201);
    assert.equal(res.headers["x-request-id"], "request-123");
    assert.equal(res.headers["cache-control"], "no-store");
    assert.deepEqual(
      JSON.parse(res.body.toString("utf8")),
      { authenticated: true },
    );
  } finally {
    global.fetch = originalFetch;
  }
});

test("proxy forwards separate Set-Cookie headers", async () => {
  process.env.API_ORIGIN = "https://api.example.invalid";
  const originalFetch = global.fetch;
  global.fetch = async () => {
    const headers = new Headers({ "content-type": "application/json" });
    headers.getSetCookie = () => [
      "crypto_agent_session=opaque; Path=/; HttpOnly; Secure; SameSite=Lax",
      "csrf_token=opaque; Path=/; Secure; SameSite=Lax",
    ];
    return { status: 200, headers, arrayBuffer: async () => Buffer.from("{}") };
  };
  try {
    const res = responseRecorder();
    await proxy(
      { url: "/api/auth/login", method: "POST", headers: {}, body: "{}" },
      res,
    );
    assert.equal(res.headers["set-cookie"].length, 2);
  } finally {
    global.fetch = originalFetch;
  }
});

test("proxy refuses arbitrary paths and non-API routes", async () => {
  process.env.API_ORIGIN = "https://api.example.invalid";
  const originalFetch = global.fetch;
  let called = false;
  global.fetch = async () => {
    called = true;
    throw new Error("should not be called");
  };
  try {
    const res = responseRecorder();
    await proxy(
      { url: "//attacker.example/path", method: "GET", headers: {} },
      res,
    );
    assert.equal(res.statusCode, 502);
    assert.equal(called, false);
  } finally {
    global.fetch = originalFetch;
  }
});

test("proxy rejects unapproved methods without calling upstream", async () => {
  process.env.API_ORIGIN = "https://api.example.invalid";
  const originalFetch = global.fetch;
  let called = false;
  global.fetch = async () => {
    called = true;
    return new Response("{}");
  };
  try {
    const res = responseRecorder();
    await proxy({ url: "/api/settings", method: "PATCH", headers: {} }, res);
    assert.equal(res.statusCode, 405);
    assert.equal(res.headers.allow, "GET, POST, PUT, DELETE");
    assert.equal(called, false);
  } finally {
    global.fetch = originalFetch;
  }
});

test("proxy refuses missing or insecure API_ORIGIN", async () => {
  const original = process.env.API_ORIGIN;
  delete process.env.API_ORIGIN;
  try {
    const res = responseRecorder();
    await proxy({ url: "/api/healthz", method: "GET", headers: {} }, res);
    assert.equal(res.statusCode, 502);
  } finally {
    process.env.API_ORIGIN = original;
  }
});
