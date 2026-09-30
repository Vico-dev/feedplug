import {describe, expect, it} from "vitest";
import {describePushError, findPushLog, parsePushErrors} from "./push-errors";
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
