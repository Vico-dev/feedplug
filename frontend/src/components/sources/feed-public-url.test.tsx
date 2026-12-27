import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import FeedPublicUrl from "./feed-public-url";

const mockApi = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), delete: vi.fn() }));
vi.mock("@/lib/api", () => ({ apiClient: mockApi }));

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

function button(container: ParentNode, label: string) {
  const match = Array.from(container.querySelectorAll("button")).find(item => item.textContent?.trim() === label);
  if (!match) throw new Error(`Bouton introuvable — ${label}`);
  return match;
}

it("génère et permet de révoquer une URL depuis la carte du flux", async () => {
  const endpoint = "/ingestion/feeds/fixture-feed/public-token";
  const urls = {
    gmc: "https://api.example.test/public/feed/fixture/gmc.csv",
    meta: "https://api.example.test/public/feed/fixture/meta.csv",
  };
  mockApi.get.mockResolvedValue({ data: { token: null, urls: null } });
  mockApi.post.mockResolvedValue({ data: { token: "fixture", urls } });
  mockApi.delete.mockResolvedValue({ data: { revoked: true } });

  await act(async () => root.render(<FeedPublicUrl feedId="fixture-feed" />));
  await act(async () => button(host, "Générer l’URL publique").click());
  const address = host.querySelector<HTMLInputElement>('input[aria-label="Adresse publique du flux"]');
  expect(address?.value).toBe(urls.gmc);
  expect(mockApi.get).toHaveBeenCalledWith(endpoint);
  expect(mockApi.post).toHaveBeenCalledWith(endpoint, {});

  const platform = host.querySelector<HTMLSelectElement>('select[aria-label="Format du flux public"]');
  if (!platform) throw new Error("Sélecteur de format introuvable");
  await act(async () => {
    platform.value = "meta";
    platform.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(address?.value).toBe(urls.meta);
  await act(async () => button(host, "Révoquer").click());
  const modal = document.querySelector('[role="dialog"]');
  if (!modal) throw new Error("Dialogue de confirmation introuvable");
  expect(mockApi.delete).not.toHaveBeenCalled();
  await act(async () => button(modal, "Révoquer l’URL").click());
  expect(mockApi.delete).toHaveBeenCalledWith(endpoint);
  expect(button(host, "Générer l’URL publique")).toBeTruthy();
});
