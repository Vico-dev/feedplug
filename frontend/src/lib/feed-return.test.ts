import {describe, it, expect} from "vitest";
import {getFeedReturnHref, withFeedReturn} from "./feed-return";
describe("return to origin feed",()=>{
 it("preserves product and catalogue query context",()=>{
  expect(withFeedReturn('/catalogue/p%2F1','feed-a')).toBe('/catalogue/p%2F1?fromFeed=feed-a');
  expect(withFeedReturn('/catalogue?feed=a&q=shirt','a')).toBe('/catalogue?feed=a&q=shirt&fromFeed=a');
  expect(withFeedReturn('/catalogue/p1')).toBe('/catalogue/p1');
 });
 it("keeps locale and embedded parameters without accepting arbitrary return URLs",()=>{
  expect(getFeedReturnHref('?fromFeed=a&host=encoded&shop=test.myshopify.com','/en')).toBe('/en/flux?feed=a&host=encoded&shop=test.myshopify.com&embedded=1');
  expect(getFeedReturnHref('?returnTo=https://example.com','')).toBeNull();
  expect(getFeedReturnHref('?fromFeed=https://example.com','')).toBe('/flux?feed=https%3A%2F%2Fexample.com');
  expect(getFeedReturnHref('?fromFeed=','')).toBeNull();
 });
});
