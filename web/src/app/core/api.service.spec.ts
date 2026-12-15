import { describe, expect, it } from "vitest";
import { HttpApiError } from "./api.service";

describe("HttpApiError", () => {
  it("exposes status, code and message from the API error envelope", () => {
    const err = new HttpApiError(402, { code: "quota_exceeded", message: "سهمیه تمام شد", requestId: "r1" });
    expect(err.status).toBe(402);
    expect(err.apiError.code).toBe("quota_exceeded");
    expect(err.apiError.message).toBe("سهمیه تمام شد");
    expect(err.message).toBe("سهمیه تمام شد");
  });

  it("is an instance of Error so it can be caught generically", () => {
    const err = new HttpApiError(500, { code: "internal_error", message: "خطا" });
    expect(err instanceof Error).toBe(true);
  });
});
