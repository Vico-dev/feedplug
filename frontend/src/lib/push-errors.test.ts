import {describe, expect, it} from "vitest";
import {describePushError, findPushLog, parsePushErrors, getFeedFailures} from "./push-errors";
describe("historical push errors", () => {
  it("matches only the displayed export", () => {
    const push = {createdAt:"2026-09-30T07:06:00Z", succeeded:97, failed:7759};
    const run = {platform:"gmc",createdat:push.createdAt,...push};
    expect(findPushLog([{...run,platform:"amazon"},{...run,failed:1},run],push)).toBe(run);
    expect(findPushLog([run],{...push,createdAt:undefined})).toBeUndefined();
    expect(findPushLog([{...run,createdat:"2026-09-30T07:07:00Z"}],push)).toBeUndefined();
  });
  it("handles truncated or malformed historical details", () => {
    expect(parsePushErrors(JSON.stringify([{productId:"p/1",error:JSON.stringify({error:{message:"Invalid value"}})}]))).toEqual([{productId:"p/1",message:"Invalid value"}]);
    expect(parsePushErrors("HTTP 503")).toEqual([{message:"HTTP 503"}]);
    expect(parsePushErrors([null,{}, {error:42}])).toEqual([]);
    expect(parsePushErrors(Array.from({length:12},()=>({error:"timeout"})))).toHaveLength(10);
    expect(parsePushErrors(null)).toEqual([]);
  });
  it("distinguishes account and product problems without guessing unknown causes", () => {
    expect(describePushError('HTTP 429').key).toBe('quota');
    expect(describePushError('{"error":{"code":403,').key).toBe('access');
    expect(describePushError('UNAUTHENTICATED').target).toBe('channels');
    expect(describePushError('INVALID_ARGUMENT').key).toBe('data');
    expect(describePushError('fetch failed').key).toBe('temporary');
    expect(describePushError('Unrecognized response').key).toBe('other');
  });
});

it("retains failures independently by feed and platform without assuming resolution", () => {
 const old={id:"a",feedid:"feed",platform:"gmc",createdat:"2026-09-01T00:00:00Z",succeeded:0,failed:1};
 const amazon={...old,id:"b",platform:"amazon"};
 const other={...old,id:"c",feedid:"other",createdat:"2026-10-01T00:00:00Z",failed:0};
 expect(getFeedFailures("feed",[other,amazon,old]).map(x=>x.historical)).toEqual([false,false]);
 const newer={...other,id:"d",feedid:"feed"};
 expect(getFeedFailures("feed",[newer,amazon,old]).map(x=>x.historical)).toEqual([true,false]);
 expect(getFeedFailures("missing",[old])).toEqual([]);
 expect(parsePushErrors([{sku:"external-id",errors:["Invalid attribute"]}])).toEqual([{productId:undefined,message:"Invalid attribute"}]);
});
