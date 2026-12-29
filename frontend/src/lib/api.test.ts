import { afterEach, describe, expect, it, vi } from "vitest";
import { apiClient } from "./api";

afterEach(() => {
  apiClient.setOn401(async () => false);
  vi.unstubAllGlobals();
});

describe("API GET requests", () => {
  it("shares a failed request and permits another attempt", async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json({ message: "Unavailable" }, { status: 502 }))
      .mockResolvedValueOnce(Response.json({ available: true }));
    vi.stubGlobal("fetch", fetch);

    const results = await Promise.allSettled([
      apiClient.get("/platforms/gmc/outcome"),
      apiClient.get("/platforms/gmc/outcome"),
    ]);
    expect(results.map(result => result.status)).toEqual(["rejected", "rejected"]);
    expect(fetch).toHaveBeenCalledTimes(1);

    await expect(apiClient.get("/platforms/gmc/outcome")).resolves.toMatchObject({ data: { available: true } });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("retries after renewal without waiting on the original GET", async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json({ message: "Expired" }, { status: 401 }))
      .mockResolvedValueOnce(Response.json({ available: true }));
    vi.stubGlobal("fetch", fetch);
    const renew = vi.fn().mockResolvedValue(true);
    apiClient.setOn401(renew);

    await expect(apiClient.get("/platforms/gmc/outcome")).resolves.toMatchObject({ data: { available: true } });
    expect(renew).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
