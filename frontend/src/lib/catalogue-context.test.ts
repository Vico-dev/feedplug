import { expect, it } from 'vitest';
import { readCatalogueContext, catalogueContextHref, safeCatalogueReturn } from './catalogue-context';
it('round-trips the complete catalogue context including special characters', () => {
  const original = readCatalogueContext('?feed=abc&q=cr%C3%A8me&brand=A%26B&category=Soins&destination=fr&image=without&optimized=not_optimized&channel=google_off&stock=in_stock&smartView=to_fix&sort=price_desc&recent=true&limit=150');
  const href = catalogueContextHref('/fr', original);
  expect(readCatalogueContext(href.split('?')[1])).toEqual(original);
});
it('bounds restored rows and rejects invalid filter values', () => {
  expect(readCatalogueContext('?limit=100000&sort=invalid&image=invalid')).toMatchObject({limit:2000,sort:'date_desc',image:'all'});
  expect(readCatalogueContext('?limit=-1')).toMatchObject({limit:50});
});
it('only accepts local catalogue return paths for the current locale', () => {
  expect(safeCatalogueReturn('/fr/catalogue?feed=a', '/fr')).toBe('/fr/catalogue?feed=a');
  for (const input of ['https://example.com','//example.com','/fr/catalogue/evil','/catalogue?feed=a',null]) expect(safeCatalogueReturn(input,'/fr')).toBeNull();
});
