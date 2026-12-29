'use strict';

const API_SOURCE = 'TRAINED_ALGORITHMIC_MEDIA';

function setMerchantText(attributes, field, content, generated) {
  if (!generated || !content) {
    attributes[field] = content;
    return;
  }
  const structuredField = field === 'title' ? 'structuredTitle' : 'structuredDescription';
  attributes[structuredField] = { digitalSourceType: API_SOURCE, content };
}

module.exports = { setMerchantText };
