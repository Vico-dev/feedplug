'use strict';
const PRESENTATIONS = {
  auto: 'Choose a physically plausible presentation for the actual source product. For unsupported clothing, use a natural flat lay rather than an upright rigid shape.',
  packshot: 'Product-only catalogue packshot. No person or mannequin. Soft garments lie naturally flat; never balance an empty garment upright.',
  studio: 'Product-only studio photograph. No person or mannequin. Soft garments lie naturally flat with gravity-driven folds.',
  worn: 'The exact garment MUST be worn by a real human fashion model, not a display dummy, empty clothing or a garment draped on furniture. Show realistic anatomy, fabric weight, fit and natural folds. Preserve garment cut, length, colors, logos and details.',
  mannequin: 'Dress a physical non-human shop-window mannequin in the exact garment. No real person. Fabric follows the mannequin with natural drape and gravity. Preserve garment cut and details.',
  flatlay: 'Lay the product naturally flat and photograph it from above. No person or mannequin. Show realistic fabric weight and folds, never an upright empty garment.',
  hanger: 'Suspend the garment on a single clothing hanger. No person or mannequin. Sleeves hang freely and fabric falls vertically under gravity. No rigid inflated torso or garment on a chair.',
  lifestyle: 'Present the actual product in a plausible use context. Do not invent an unsupported rigid pose for soft clothing.',
  technical: 'Show the product clearly for a technical catalogue with realistic materials and proportions.',
};
function presentationPrompt(mode='auto', profile='none') {
  if (!Object.hasOwn(PRESENTATIONS,mode)) throw Object.assign(new Error('Présentation du produit invalide.'),{status:400});
  const human=mode==='worn';
  const person=human ? ({woman:'Use an adult female human model.',man:'Use an adult male human model.',child:'Use an age-appropriate child model wearing the garment fully and naturally.'}[profile] || 'Use an adult human model.') : '';
  return `Product presentation (takes precedence over any conflicting pose in the decor preset): ${PRESENTATIONS[mode]} ${person}`;
}
module.exports={presentationPrompt};
