import { describe, expect, it } from "vitest";
import { formatDiffusionDate, formatDiffusionCountry, getDiffusionTargets, getFeedPreparation, getFeedDisplayName, getFeedSendStatus } from "./diffusion";
import type { Feed } from "./services/flux.service";
import type { Market } from "./services/markets.service";

const now = Date.parse("2026-09-29T12:00:00Z");
const feed: Feed = {id:"feed-1", name:"Catalogue", sourceId:"source-1", frequency:"DAILY", status:"ACTIVE", createdAt:"2026-01-01", mappingJson:{id:"sku", title:"name"}, source:{id:"source-1", name:"Boutique", connector:"CSV", defaultFreq:"DAILY", status:"ACTIVE", lastRunAt:"2026-09-29T10:00:00Z"}};

describe("feed preparation is independent from publication", () => {
  it("never treats an available import as approved or published", () => {
    expect(getFeedPreparation(feed, now)).toMatchObject({label:"Catalogue importé", attention:false});
    expect(getFeedPreparation(feed, now).detail).toContain("acceptation dépend");
  });
  it("prioritizes failed imports over previous freshness and recognizes pending runs", () => {
    expect(getFeedPreparation({...feed, latestRun:{status:"FAILED",errorMessage:"CSV invalide"}}, now)).toMatchObject({attention:true,detail:"CSV invalide"});
    expect(getFeedPreparation({...feed, latestRun:{status:"RUNNING"}}, now).label).toBe("Import en cours");
  });
  it("flags overdue scheduled imports but does not invent a manual schedule", () => {
    const old = {...feed, source:{...feed.source,lastRunAt:"2026-09-20T00:00:00Z"}};
    expect(getFeedPreparation(old, now).label).toBe("Données à actualiser");
    expect(getFeedPreparation({...old,frequency:"MANUAL"}, now).attention).toBe(false);
  });
  it("handles missing import dates, empty imports and paused sources", () => {
    expect(getFeedPreparation({...feed,source:{...feed.source,lastRunAt:null}}, now).attention).toBe(true);
    expect(getFeedPreparation({...feed,latestRun:{status:"SUCCESS",totalFetched:0}}, now).label).toBe("Aucun produit importé");
    expect(getFeedPreparation({...feed,source:{...feed.source,status:"PAUSED"}}, now).label).toBe("Source en pause");
    expect(formatDiffusionDate("invalid", "fr")).toBe("—");
  });
});

describe("destination routing", () => {
  const market = {id:"de", name:"Allemagne",locales:[{id:"de-locale",localeCode:"de-DE"}],channels:[
    {id:"google",platformKey:"gmc",isEnabled:true,destinations:[{id:"google-de",marketLocaleId:"de-locale",status:"ACTIVE",config:{}}]},
    {id:"meta",platformKey:"meta",isEnabled:true,destinations:[{id:"meta-de",marketLocaleId:"de-locale",status:"ACTIVE",config:{}}]},
    {id:"amazon",platformKey:"amazon",isEnabled:true,destinations:[{id:"amazon-de",status:"ACTIVE",config:{legacyChannelKey:"amazon_de"}}]},
    {id:"disabled",platformKey:"gmc",isEnabled:false,destinations:[{id:"disabled-dest",status:"ACTIVE",config:{}}]},
  ]} as Market;
  it("keeps the exact destination and Amazon country without defaulting to France", () => {
    const targets = getDiffusionTargets([market], "fr");
    expect(targets.find((item) => item.id === "google-de")).toMatchObject({destinationId:"google-de",configured:true});
    expect(targets.find((item) => item.id === "google-de")?.label).toContain("allemand");
    expect(targets.find((item) => item.id === "amazon-de")?.channelKey).toBe("amazon_de");
    expect(targets.find((item) => item.id === "meta-de")?.platform).toBe("meta");
    expect(targets.some((item) => item.id === "disabled-dest")).toBe(false);
  });
  it("preserves all standard exports without claiming a configured market", () => {
    const targets = getDiffusionTargets([], "fr");
    expect(targets).toHaveLength(19);
    expect(targets.every((item) => !item.configured && !item.destinationId)).toBe(true);
    expect(targets.find((item) => item.id === "format:amazon_uk")).toMatchObject({platform:"amazon",channelKey:"amazon_uk"});
  });
});

describe("Google country labels", () => {
  it("handles unknown Merchant Center country codes without crashing the page", () => {
    expect(formatDiffusionCountry("FR", "fr")).toBe("France");
    expect(formatDiffusionCountry("—", "fr")).toBe("—");
    expect(formatDiffusionCountry("", "fr")).toBe("Pays non précisé");
  });
});


describe("feed identity and send status", () => {
  it("simplifies generated names and preserves custom names", () => {
    const source={...feed.source,name:"yves-rocher-google-shopping"};
    expect(getFeedDisplayName({...feed,source,name:`Flux principal - ${source.name}`})).toBe("Yves rocher google shopping");
    expect(getFeedDisplayName({...feed,name:"France - été 2026"})).toBe("France - été 2026");
  });
  it("keeps successful, partial, failed, and empty sends distinct", () => {
    const log={feedid:feed.id,platform:"gmc",createdat:"2026-09-30T10:00:00Z",status:"success",succeeded:3,failed:0};
    expect(getFeedSendStatus(feed.id,[log])?.label).toBe("Envoi réussi");
    expect(getFeedSendStatus(feed.id,[{...log,failed:2}])?.label).toBe("Envoi partiel");
    expect(getFeedSendStatus(feed.id,[{...log,failed:2,succeeded:0}])?.label).toBe("Envoi échoué");
    expect(getFeedSendStatus(feed.id,[{...log,succeeded:0}])?.label).toBe("Aucun produit envoyé");
    expect(getFeedSendStatus("other",[log])).toBeNull();
    expect(getFeedSendStatus(feed.id,[{...log,createdat:"invalid"}])).toBeNull();
    expect(getFeedSendStatus(feed.id,[log,{...log,createdat:"2026-10-01T10:00:00Z",platform:"amazon",status:"FAILED",succeeded:0}])?.label).toBe("Envoi échoué");
  });
});
