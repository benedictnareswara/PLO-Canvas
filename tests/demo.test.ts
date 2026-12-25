import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { isDemo, isReadOnlyMethod } from "@/lib/demo";

const API = path.resolve(import.meta.dirname, "../src/app/api");

describe("demo mode", () => {
  const before = process.env.DEMO_MODE;
  afterEach(() => {
    if (before === undefined) delete process.env.DEMO_MODE;
    else process.env.DEMO_MODE = before;
  });

  it("is off unless DEMO_MODE is exactly 1", () => {
    delete process.env.DEMO_MODE;
    expect(isDemo()).toBe(false);
    process.env.DEMO_MODE = "0";
    expect(isDemo()).toBe(false);
    process.env.DEMO_MODE = "1";
    expect(isDemo()).toBe(true);
  });

  it("lets only reading methods through", () => {
    expect(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"].filter(isReadOnlyMethod)).toEqual(["GET", "HEAD"]);
  });

  it("keeps the list of routes that opt out of the write block short and known", () => {
    const optedOut = (readdirSync(API, { recursive: true }) as string[])
      .filter((f) => f.endsWith("route.ts") && readFileSync(path.join(API, f), "utf8").includes("allowInDemo"))
      .map((f) => f.split(path.sep).join("/"))
      .sort();
    expect(optedOut).toEqual(["auth/demo/route.ts", "auth/login/route.ts", "me/route.ts", "offerings/[id]/import/route.ts"]);
  });
});
