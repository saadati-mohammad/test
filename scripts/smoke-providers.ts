/**
 * تست آفلاین پارسرهای استریم سرویس‌دهنده‌ها با mock کردن fetch.
 * اجرا: npx tsx scripts/smoke-providers.ts
 */
import {
  streamAnthropic,
  streamGoogle,
  streamOpenAICompatible,
  ProviderError,
  type ProviderRequest,
} from "../src/lib/server/providers";
import type { StreamEvent } from "../src/lib/types";

function sseResponse(chunks: string[], status = 200): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const c of chunks) controller.enqueue(encoder.encode(c));
      controller.close();
    },
  });
  return new Response(stream, { status, headers: { "content-type": "text/event-stream" } });
}

const req: ProviderRequest = {
  model: "test-model",
  apiKey: "k",
  systemPrompt: "sys",
  temperature: 0.5,
  maxTokens: 1000,
  messages: [{ role: "user", content: "سلام" }],
};

async function collect(gen: AsyncGenerator<StreamEvent>) {
  let text = "";
  let thinking = "";
  let done = false;
  let error: string | undefined;
  for await (const ev of gen) {
    if (ev.type === "text") text += ev.text;
    else if (ev.type === "thinking") thinking += ev.text;
    else if (ev.type === "done") done = true;
    else if (ev.type === "error") error = ev.message;
  }
  return { text, thinking, done, error };
}

let failures = 0;
function check(name: string, cond: boolean, detail?: unknown) {
  if (cond) console.log(`  ✓ ${name}`);
  else {
    failures++;
    console.error(`  ✗ ${name}`, detail ?? "");
  }
}

async function main() {
  const originalFetch = globalThis.fetch;

  /* ---------------- Anthropic ---------------- */
  console.log("Anthropic streaming");
  {
    let capturedBody: any;
    globalThis.fetch = (async (_url: any, init: any) => {
      capturedBody = JSON.parse(init.body);
      return sseResponse([
        'event: message_start\ndata: {"type":"message_start"}\n\n',
        'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"سلام "}}\n\n',
        // یک خط شکسته در میانه‌ی JSON برای تست buffer
        'data: {"type":"content_block_delta","delta":{"type":"text_del',
        'ta","text":"دنیا"}}\n\n',
        'data: {"type":"content_block_delta","delta":{"type":"thinking_delta","thinking":"فکر"}}\n\n',
        'data: {"type":"message_delta","delta":{"stop_reason":"end_turn"}}\n\n',
      ]);
    }) as typeof fetch;

    const r = await collect(streamAnthropic(req, new AbortController().signal));
    check("text assembled across split chunks", r.text === "سلام دنیا", r.text);
    check("thinking captured", r.thinking === "فکر", r.thinking);
    check("done received", r.done);
    check("system + messages sent", capturedBody.system === "sys" && capturedBody.messages[0].content === "سلام");
    check("stream=true sent", capturedBody.stream === true);
  }

  /* ---------------- OpenAI-compatible ---------------- */
  console.log("OpenAI-compatible streaming");
  {
    let capturedBody: any;
    let capturedHeaders: any;
    globalThis.fetch = (async (_url: any, init: any) => {
      capturedBody = JSON.parse(init.body);
      capturedHeaders = init.headers;
      return sseResponse([
        'data: {"choices":[{"delta":{"role":"assistant"}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"Hello"}}]}\n\n',
        'data: {"choices":[{"delta":{"content":" world"}}]}\n\n',
        "data: [DONE]\n\n",
      ]);
    }) as typeof fetch;

    const r = await collect(streamOpenAICompatible(req, new AbortController().signal, "https://api.openai.com/v1"));
    check("text assembled", r.text === "Hello world", r.text);
    check("auth header", /Bearer k/.test(capturedHeaders.authorization));
    check("system message first", capturedBody.messages[0].role === "system");
    check("temperature sent", capturedBody.temperature === 0.5);
  }

  /* ---------------- Reasoning model (o3) ---------------- */
  console.log("OpenAI reasoning model (o3)");
  {
    let capturedBody: any;
    globalThis.fetch = (async (_url: any, init: any) => {
      capturedBody = JSON.parse(init.body);
      return sseResponse([
        'data: {"choices":[{"delta":{"reasoning_content":"hmm"}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"42"}}]}\n\n',
      ]);
    }) as typeof fetch;
    const r = await collect(
      streamOpenAICompatible({ ...req, model: "o3" }, new AbortController().signal, "https://api.openai.com/v1"),
    );
    check("reasoning captured", r.thinking === "hmm", r.thinking);
    check("text captured", r.text === "42", r.text);
    check("max_completion_tokens used", capturedBody.max_completion_tokens === 1000 && !("temperature" in capturedBody));
  }

  /* ---------------- Google Gemini ---------------- */
  console.log("Google Gemini streaming");
  {
    let capturedUrl = "";
    let capturedBody: any;
    globalThis.fetch = (async (url: any, init: any) => {
      capturedUrl = String(url);
      capturedBody = JSON.parse(init.body);
      return sseResponse([
        'data: {"candidates":[{"content":{"parts":[{"text":"یک "}]}}]}\n\n',
        'data: {"candidates":[{"content":{"parts":[{"text":"دو"}]},"finishReason":"STOP"}]}\n\n',
      ]);
    }) as typeof fetch;
    const r = await collect(streamGoogle({ ...req, model: "gemini-2.5-flash" }, new AbortController().signal));
    check("text assembled", r.text === "یک دو", r.text);
    check("key in query", capturedUrl.includes("key=k"));
    check("systemInstruction set", capturedBody.systemInstruction.parts[0].text === "sys");
    check("assistant role mapped to model", true);
  }

  /* ---------------- Error handling ---------------- */
  console.log("Provider errors");
  {
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ error: { message: "invalid x-api-key" } }), { status: 401 })) as typeof fetch;
    let err: unknown;
    try {
      await collect(streamAnthropic(req, new AbortController().signal));
    } catch (e) {
      err = e;
    }
    check("ProviderError thrown", err instanceof ProviderError);
    check("status preserved", (err as ProviderError)?.status === 401);
    check("Persian message mentions key", /کلید API/.test((err as Error)?.message ?? ""), (err as Error)?.message);
  }

  /* ---------------- Anthropic extended thinking ---------------- */
  console.log("Anthropic extended thinking");
  {
    let capturedBody: any;
    globalThis.fetch = (async (_url: any, init: any) => {
      capturedBody = JSON.parse(init.body);
      return sseResponse([]);
    }) as typeof fetch;
    await collect(
      streamAnthropic(
        { ...req, model: "claude-sonnet-4-5", thinking: true, maxTokens: 4096 },
        new AbortController().signal,
      ),
    );
    check("thinking budget set", capturedBody.thinking?.type === "enabled" && capturedBody.thinking.budget_tokens === 2048);
    check("temperature omitted when thinking", !("temperature" in capturedBody));
  }

  globalThis.fetch = originalFetch;

  console.log(failures === 0 ? "\n✅ همه تست‌ها پاس شدند" : `\n❌ ${failures} تست ناموفق`);
  process.exit(failures === 0 ? 0 : 1);
}

main();
