import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Feed, FeedAudit } from "@/lib/services/flux.service";
import type { Market } from "@/lib/services/markets.service";

const mocks = vi.hoisted(() => ({feeds:vi.fn(), audit:vi.fn(), markets:vi.fn(), get:vi.fn(), post:vi.fn(), auto:vi.fn(), rename:vi.fn(), download:vi.fn(), replace:vi.fn(), google:vi.fn(), lastPush:vi.fn(), amazon:vi.fn(), query:""}));
vi.mock("next-intl", () => ({useLocale:() => "fr", useTranslations:() => (key:string) => key}));
vi.mock("next/navigation", () => ({useRouter:() => ({replace:mocks.replace}), useSearchParams:() => new URLSearchParams(mocks.query)}));
vi.mock("next/link", () => ({default:({prefetch: _prefetch, ...props}: React.AnchorHTMLAttributes<HTMLAnchorElement> & {prefetch?:boolean}) => { void _prefetch; return <a {...props}/>; }}));
vi.mock("@/lib/services/flux.service", () => ({getFeeds:mocks.feeds,getFeedAudit:mocks.audit,updateFeedAutoPush:mocks.auto,renameFeed:mocks.rename,exportFeedForPlatform:mocks.download}));
vi.mock("@/lib/services/markets.service", () => ({getMarkets:mocks.markets}));
vi.mock("@/lib/services/platforms.service", () => ({getGmcStatus:mocks.google, getAmazonStatus:mocks.amazon, getGmcLastPush:mocks.lastPush}));
vi.mock("@/lib/api", () => ({apiClient:{get:mocks.get,post:mocks.post}}));

import FluxPage from "@/app/[locale]/(dashboard)/flux/page";

const feed: Feed = {id:"feed-a",name:"Catalogue test",sourceId:"source",frequency:"DAILY",status:"ACTIVE",createdAt:"2026-01-01",mappingJson:{title:"title"},source:{id:"source",name:"Boutique",connector:"CSV",defaultFreq:"DAILY",status:"ACTIVE",lastRunAt:new Date().toISOString()}};
const market = {id:"de",name:"Allemagne",locales:[{id:"de-locale",localeCode:"de-DE"}],channels:[{platformKey:"gmc",isEnabled:true,destinations:[{id:"dest-de",marketLocaleId:"de-locale",status:"ACTIVE",config:{}}]}]} as Market;
const audit: FeedAudit = {feedId:"feed-a",generatedAt:new Date().toISOString(),score:81,potentialScore:90,estimatedAdditionalApprovedProducts:0,estimatedVisibilityLiftPct:10,summary:{totalProducts:3,sampleSize:3,averageProductScore:81,coverageRate:90,approvalReadyRate:100},scoreBreakdown:{dataCoverage:90,productQuality:80,channelReadiness:100},topIssues:[],methodology:{scoring:"Contrôles techniques",estimation:"Estimation"}};

let root: Root;
let container: HTMLDivElement;
function button(text:string) {
  const result = Array.from(container.querySelectorAll("button")).find((item) => item.textContent?.includes(text));
  if (!result) throw new Error(`Missing button: ${text}`);
  return result;
}
async function click(text:string) { await act(async () => {button(text).click();}); }

beforeEach(() => {
  vi.clearAllMocks();
  mocks.query = "";
  mocks.rename.mockResolvedValue(undefined);
  mocks.lastPush.mockResolvedValue({succeeded:3,failed:0,status:"SUCCESS"});
  mocks.google.mockResolvedValue({connected:true,merchantName:"Boutique"});
  mocks.amazon.mockResolvedValue({connected:true});
  Object.assign(globalThis, {IS_REACT_ACT_ENVIRONMENT:true});
  Element.prototype.scrollIntoView = vi.fn();
  mocks.feeds.mockResolvedValue([feed]); mocks.markets.mockResolvedValue([market]);
  mocks.audit.mockResolvedValue(audit); mocks.auto.mockResolvedValue(undefined); mocks.download.mockResolvedValue(undefined);
  mocks.get.mockResolvedValue({data:{available:true,connected:true,countries:[{countryCode:"FR",active:0,pending:0,disapproved:98,expiring:0,issues:[{code:"rejected",severity:"DISAPPROVED",description:"Compte à vérifier",productCount:98}]}]}});
  mocks.post.mockResolvedValue({data:{succeeded:3,failed:0,total:3}});
  container = document.createElement("div"); document.body.append(container); root=createRoot(container);
});
afterEach(async () => {await act(async () => root.unmount()); container.remove();});

describe("distribution workflow", () => {
  it("reopens the origin feed after returning from a product without sending or running an audit", async () => {
    mocks.query="feed=feed-a";
    await act(async()=>root.render(<FluxPage/>));
    expect(container.querySelector('#diffusion-detail-title')?.textContent).toBe("Catalogue test");
    expect(mocks.post).not.toHaveBeenCalled(); expect(mocks.audit).not.toHaveBeenCalled();
    await click("Fermer");
    expect(mocks.replace).toHaveBeenCalledWith("/flux");
  });
  it("offers the list when the origin feed is no longer accessible", async () => {
    mocks.query="feed=missing&shop=store.myshopify.com";
    await act(async()=>root.render(<FluxPage/>));
    expect(container.textContent).toContain("Le flux d’origine n’est plus accessible");
    await click("Afficher la liste des flux");
    expect(mocks.replace).toHaveBeenCalledWith("/flux?shop=store.myshopify.com");
  });
  it("keeps a feed failure visible after another feed succeeds and marks it historical after its own newer send", async () => {
    const failure={id:"old",feedid:feed.id,platform:"gmc",status:"partial",createdat:"2026-09-29T10:00:00Z",succeeded:2,failed:1,errormessage:JSON.stringify([{productId:"failed-product",error:"INVALID_ARGUMENT"}])};
    let logs=[{...failure,id:"other",feedid:"other",createdat:"2026-10-01T10:00:00Z",failed:0,status:"success"},failure];
    mocks.get.mockImplementation(async(url:string)=>({data:url.startsWith("/platforms/export-logs") ? logs : {available:true,countries:[]}}));
    await act(async()=>root.render(<FluxPage/>));
    await click("Erreurs d’envoi · Google");
    expect(container.textContent).toContain("failed-product");
    expect(container.textContent).not.toContain("Ces erreurs sont historiques");
    logs=[{...failure,id:"new",createdat:"2026-10-01T11:00:00Z",failed:0,status:"success"},...logs];
    await click("Actualiser");
    expect(container.textContent).toContain("Google · Envoi réussi");
    expect(container.textContent).toContain("Ces erreurs sont historiques");
    await click("Masquer les erreurs");
    expect(container.textContent).toContain("Anciennes erreurs · Google");
  });
  it("saves a simplified generated name without altering the source or feed identity", async () => {
    mocks.feeds.mockResolvedValue([{...feed,name:"Flux principal - boutique-test",source:{...feed.source,name:"boutique-test"}}]);
    await act(async()=>root.render(<FluxPage/>)); await click("Ouvrir"); await click("Renommer le flux");
    expect(container.querySelector<HTMLInputElement>("#feed-name")?.value).toBe("Boutique test");
    await click("Enregistrer le nom");
    expect(mocks.rename).toHaveBeenCalledExactlyOnceWith("feed-a","Boutique test");
    expect(container.textContent).toContain("Nom du flux enregistré");
    expect(container.textContent).toContain("Source : boutique-test");
    expect(container.querySelector("#feed-name")).toBeNull();
  });
  it("keeps the current name on failure and allows cancellation", async () => {
    mocks.rename.mockRejectedValue(new Error("Sauvegarde indisponible"));
    await act(async()=>root.render(<FluxPage/>)); await click("Ouvrir"); await click("Renommer le flux");
    await click("Enregistrer le nom");
    expect(container.textContent).toContain("Sauvegarde indisponible");
    expect(container.querySelector<HTMLInputElement>("#feed-name")?.value).toBe("Catalogue test");
    await click("Annuler");
    expect(container.querySelector("#feed-name")).toBeNull();
    expect(mocks.rename).toHaveBeenCalledTimes(1);
  });
  it("shows each feed's own send status without treating it as platform acceptance", async () => {
    mocks.get.mockImplementation(async (url:string)=>({data:url === "/platforms/export-logs?includeFeedHistory=true" ? [{feedid:"other",platform:"gmc",status:"success",createdat:"2026-10-01T10:00:00Z",succeeded:500,failed:0},{feedid:feed.id,platform:"gmc",status:"partial",createdat:"2026-09-30T10:00:00Z",succeeded:2,failed:1}] : {available:true,countries:[]}}));
    await act(async()=>root.render(<FluxPage/>));
    expect(container.textContent).toContain("Catalogue importé");
    expect(container.textContent).toContain("Google · Envoi partiel");
    expect(container.textContent).not.toContain("500 envoyés");
    expect(container.textContent).toContain("Non attribuée à ce flux");
    expect(container.textContent).toContain("20 derniers envois");
  });
  it("reuses history for matching errors and links sampled products", async () => {
    const createdAt="2026-09-30T07:06:00Z";
    mocks.lastPush.mockResolvedValue({succeeded:97,failed:7759,status:"partial",createdAt});
    mocks.get.mockImplementation(async (url:string) => ({data:url === "/platforms/export-logs?includeFeedHistory=true" ? [{platform:"gmc",createdat:createdAt,succeeded:97,failed:7759,feedid:"feed-a",errormessage:JSON.stringify([{productId:"p/1",error:"INVALID_ARGUMENT: missing required title"},{productId:"p2",error:"HTTP 429"}])}] : {available:true,countries:[]}}));
    await act(async () => root.render(<FluxPage/>));
    expect(mocks.get.mock.calls.filter(([url])=>url === "/platforms/export-logs?includeFeedHistory=true")).toHaveLength(1);
    await click("Comprendre les erreurs");
    expect(container.textContent).toContain("2 erreurs documentées");
    expect(container.textContent).toContain("uniquement sur cet échantillon");
    expect(container.textContent).toContain("Données produit à corriger");
    expect(container.textContent).toContain("Limite d’envoi atteinte");
    expect(Array.from(container.querySelectorAll("a"), a=>a.getAttribute("href"))).toContain("/catalogue/p%2F1?fromFeed=feed-a");
    await click("Masquer les erreurs"); await click("Comprendre les erreurs");
    expect(mocks.get.mock.calls.filter(([url])=>url === "/platforms/export-logs?includeFeedHistory=true")).toHaveLength(1);
  });
  it("retries history failures and does not attribute another run's products", async () => {
    mocks.lastPush.mockResolvedValue({succeeded:0,failed:3,status:"partial",createdAt:"2026-09-30T07:06:00Z"});
    mocks.get.mockImplementation(async (url:string) => {if(url.startsWith("/platforms/export-logs")) throw new Error("Historique indisponible"); return {data:{available:true,countries:[]}};});
    await act(async () => root.render(<FluxPage/>)); await click("Comprendre les erreurs");
    expect(container.textContent).toContain("Historique indisponible");
    mocks.get.mockResolvedValue({data:[{platform:"gmc",createdat:"2026-09-29T07:06:00Z",succeeded:0,failed:3,errormessage:JSON.stringify([{productId:"wrong-product",error:"HTTP 429"}])}]});
    await click("Réessayer");
    expect(container.textContent).toContain("Les motifs de cet envoi ne sont pas disponibles");
    expect(container.textContent).not.toContain("wrong-product");
  });
  it("shows feeds without waiting for destinations and waits before enabling their actions", async () => {
    let finish!: (value: Market[]) => void;
    mocks.markets.mockReturnValue(new Promise((resolve) => {finish=resolve;}));
    await act(async () => root.render(<FluxPage/>));
    expect(container.textContent).toContain("Catalogue test");
    expect(container.textContent).not.toContain("Vos flux d’export");
    await click("Ouvrir");
    expect(container.textContent).toContain("Chargement des destinations");
    expect(container.querySelector("select")).toBeNull();
    await act(async () => finish([market]));
    expect(container.querySelector("select")).not.toBeNull();
    expect(container.textContent).not.toContain("Chargement des destinations");
  });
  it("keeps account-level refusals visible and audits only the selected feed on request", async () => {
    await act(async () => root.render(<FluxPage/>));
    expect(container.textContent).toContain("98 refusés");
    expect(container.textContent).toContain("Tous les flux du compte");
    expect(container.textContent).not.toContain("Aucun blocage");
    expect(mocks.audit).not.toHaveBeenCalled();
    await click("Ouvrir");
    expect(mocks.audit).not.toHaveBeenCalled();
    await click("Analyser ce flux");
    expect(mocks.audit).toHaveBeenCalledExactlyOnceWith("feed-a");
    expect(container.textContent).toContain("81/100");
    expect(container.textContent).toContain("ne confirme pas l’acceptation");
    await click("Fermer");
    expect(document.activeElement).toBe(button("Ouvrir"));
  });
  it("requires an explicit destination and sends/exports to that exact market", async () => {
    await act(async () => root.render(<FluxPage/>));
    await click("Ouvrir");
    expect(container.textContent).not.toContain("Envoyer maintenant");
    const select = container.querySelector("select")!;
    await act(async () => {select.value="dest-de"; select.dispatchEvent(new Event("change",{bubbles:true}));});
    await click("Envoyer maintenant");
    expect(mocks.post).toHaveBeenCalledWith("/platforms/gmc/push/feed-a?destinationId=dest-de");
    expect(container.textContent).toContain("acceptation reste à confirmer");
    await click("Télécharger le fichier");
    expect(mocks.download).toHaveBeenCalledWith("feed-a","gmc","csv",undefined,undefined,"dest-de");
  });
  it("reports failed sends and leaves auto sending unchanged when saving fails", async () => {
    mocks.post.mockResolvedValue({data:{succeeded:0,failed:3,errors:[{error:"Accès expiré"}]}});
    mocks.auto.mockRejectedValue({message:"Modification refusée"});
    await act(async () => root.render(<FluxPage/>)); await click("Ouvrir");
    const select = container.querySelector("select")!;
    await act(async () => {select.value="format:amazon_de"; select.dispatchEvent(new Event("change",{bubbles:true}));});
    await click("Envoyer maintenant");
    expect(mocks.post).toHaveBeenCalledWith("/platforms/amazon/push/feed-a?channel=amazon_de");
    expect(container.textContent).toContain("3 erreurs");
    expect(container.textContent).toContain("Accès expiré");
    const checkbox=container.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    await act(async () => checkbox.click());
    expect(checkbox.checked).toBe(false);
    expect(container.textContent).toContain("Modification refusée");
  });
  it("keeps the selected feed in place while an envoi is pending", async () => {
    let finish!: (result: {data:{succeeded:number;failed:number}}) => void;
    mocks.post.mockReturnValue(new Promise((resolve) => {finish=resolve;}));
    await act(async () => root.render(<FluxPage/>)); await click("Ouvrir");
    const select = container.querySelector("select")!;
    await act(async () => {select.value="dest-de"; select.dispatchEvent(new Event("change",{bubbles:true}));});
    await click("Envoyer maintenant");
    expect(button("Ouvrir").disabled).toBe(true);
    expect(button("Fermer").disabled).toBe(true);
    await act(async () => finish({data:{succeeded:3,failed:0}}));
    expect(button("Fermer").disabled).toBe(false);
  });
  it("lets the backend refresh an expired access token for an active connection", async () => {
    mocks.google.mockResolvedValue({connected:true,tokenExpired:true});
    mocks.amazon.mockResolvedValue({connected:true,tokenExpired:true});
    await act(async () => root.render(<FluxPage/>)); await click("Ouvrir");
    const select = container.querySelector("select")!;
    for (const destination of ["dest-de", "format:amazon_de"]) {
      await act(async () => {select.value=destination; select.dispatchEvent(new Event("change",{bubbles:true}));});
      expect(button("Envoyer maintenant").disabled).toBe(false);
    }
    expect(container.textContent).not.toContain("Reconnectez le compte");
  });
  it("preserves OAuth selection parameters when opening the connection page", async () => {
    mocks.query = "gmc=select&selection=choice-1";
    await act(async () => root.render(<FluxPage/>));
    expect(mocks.replace).toHaveBeenCalledWith("/channels?gmc=select&selection=choice-1");
    expect(mocks.feeds).not.toHaveBeenCalled();
  });
  it("shows a source connection action for an empty account", async () => {
    mocks.feeds.mockResolvedValue([]);
    await act(async () => root.render(<FluxPage/>));
    expect(container.textContent).toContain("Importez votre premier catalogue");
    expect(container.querySelector('a[href="/sources"]')).not.toBeNull();
  });
});
