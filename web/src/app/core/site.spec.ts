import { describe, expect, it } from "vitest";
import { CHAT_URL, LANDING_URL, chatPath, hostKind, landingAbsoluteUrl, landingHref, landingPath } from "./site";

describe("site host routing", () => {
  it("maps the landing apex domain to the landing site", () => {
    expect(hostKind("rayvana.vercel.app")).toBe("landing");
    expect(hostKind("RAYVANA.vercel.app")).toBe("landing");
    expect(hostKind("www.rayvana.vercel.app")).toBe("landing");
  });

  it("maps the chat domain, previews and localhost to the app site", () => {
    expect(hostKind("rayvana-chat.vercel.app")).toBe("app");
    expect(hostKind("localhost")).toBe("app");
    expect(hostKind("rayvana-git-main-saadati-mohammads-projects.vercel.app")).toBe("app");
    expect(hostKind("")).toBe("app");
  });

  it("builds cross-domain links for the landing site", () => {
    expect(chatPath("/login", "landing")).toBe(`${CHAT_URL}/login`);
    expect(chatPath("login", "landing")).toBe(`${CHAT_URL}/login`);
    expect(chatPath("/login", "app")).toBe("/login");
  });

  it("builds in-app landing links for the chat site", () => {
    expect(landingPath("/", "app")).toBe("/landing");
    expect(landingPath("/pricing", "app")).toBe("/landing");
    expect(landingPath("/", "landing")).toBe("/");
  });

  it("links from the chat production domain to the landing domain", () => {
    expect(landingHref("/", "rayvana-chat.vercel.app")).toBe(LANDING_URL);
    expect(landingHref("/pricing", "rayvana-chat.vercel.app")).toBe(`${LANDING_URL}/pricing`);
    expect(landingHref("/", "localhost")).toBe("/landing");
    expect(landingHref("/", "rayvana.vercel.app")).toBe("/");
  });

  it("exposes the absolute landing URL", () => {
    expect(landingAbsoluteUrl("/")).toBe(LANDING_URL);
    expect(landingAbsoluteUrl("/pricing")).toBe(`${LANDING_URL}/pricing`);
  });
});
