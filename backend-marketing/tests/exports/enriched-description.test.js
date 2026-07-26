/**
 * La description enrichie par l'IA (/items/:id/enrich → customfields.description
 * à plat) doit sortir dans les exports via getOptimizedContentForPlatform.
 *
 * Chaîne de priorité contractuelle :
 *   optimized[canal].description  >  cf.description (enrichi IA)  >  brut (colonne)
 *
 * Régression couverte : l'enrichissement IA écrivait cf.description mais le
 * résolveur ne lisait que la colonne descriptiontext → la description générée
 * n'atteignait jamais l'URL publique / le push GMC.
 */

const test = require('node:test');
const assert = require('node:assert');

const { getOptimizedContentForPlatform } = require('../../utils/platform-content');

test('la description enrichie IA (cf.description) prime sur le brut', () => {
  const item = {
    title: 'Veste en cuir',
    descriptiontext: 'Veste en cuir', // brut pauvre (doublon du titre)
    customfields: { description: 'Description riche générée par l’IA.' },
  };
  const { description } = getOptimizedContentForPlatform(item, 'gmc');
  assert.strictEqual(description, 'Description riche générée par l’IA.');
});

test('l’optimisé PAR CANAL garde le dernier mot sur l’enrichi', () => {
  const item = {
    title: 'Veste en cuir',
    descriptiontext: 'Brut',
    customfields: {
      description: 'Enrichi IA générique.',
      optimized: { gmc: { description: 'Optimisé spécifiquement pour Google.' } },
    },
  };
  const { description } = getOptimizedContentForPlatform(item, 'gmc');
  assert.strictEqual(description, 'Optimisé spécifiquement pour Google.');
});

test('sans enrichissement ni optimisé, le brut reste servi (aucune régression)', () => {
  const item = {
    title: 'Veste en cuir',
    descriptiontext: 'Description source du marchand.',
    customfields: {},
  };
  const { description } = getOptimizedContentForPlatform(item, 'gmc');
  assert.strictEqual(description, 'Description source du marchand.');
});

test('cf.description non-string ou HTML : nettoyée ou ignorée sans crash', () => {
  const htmlItem = {
    title: 'T',
    descriptiontext: '',
    customfields: { description: '<p>Enrichi <b>HTML</b></p>' },
  };
  assert.strictEqual(getOptimizedContentForPlatform(htmlItem, 'meta').description, 'Enrichi HTML');

  const badItem = { title: 'Titre seul', descriptiontext: '', customfields: { description: 42 } };
  assert.strictEqual(getOptimizedContentForPlatform(badItem, 'gmc').description, 'Titre seul');
});
