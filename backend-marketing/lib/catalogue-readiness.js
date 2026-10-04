'use strict';

function categorySql() {
  return `COALESCE(
    NULLIF(BTRIM(customfields->>'product_type'), ''),
    NULLIF(BTRIM(customfields->>'google_product_category'), ''),
    NULLIF(BTRIM(customfields->>'category'), '')
  )`;
}

function descriptionSql() {
  return `COALESCE(
    NULLIF(BTRIM(descriptiontext), ''),
    NULLIF(BTRIM(descriptionhtml), ''),
    NULLIF(BTRIM(customfields->>'description'), '')
  )`;
}

function identifierSql() {
  return `COALESCE(NULLIF(BTRIM(gtin), ''), NULLIF(BTRIM(mpn), ''), NULLIF(BTRIM(sku), ''))`;
}

function missingRequiredOutputSql() {
  return `(
    title IS NULL OR BTRIM(title) = ''
    OR ${descriptionSql()} IS NULL
    OR imageurl IS NULL OR BTRIM(imageurl) = ''
    OR price IS NULL
    OR url IS NULL OR BTRIM(url) = ''
    OR brand IS NULL OR BTRIM(brand) = ''
    OR ${categorySql()} IS NULL
    OR ${identifierSql()} IS NULL
  )`;
}

function parseCustomFields(value) {
  if (!value) return {};
  if (typeof value === 'string') {
    try { return JSON.parse(value); } catch { return {}; }
  }
  return typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function hasText(value) {
  return typeof value === 'string' ? value.trim().length > 0 : value != null && String(value).trim().length > 0;
}

function hasRequiredOutputFields(item, { category = null } = {}) {
  const customFields = parseCustomFields(item?.customfields ?? item?.customFields);
  // Match SQL COALESCE(NULLIF(BTRIM(...), '')) for historical empty fields.
  const firstText = (...values) => values.find(hasText);
  const effectiveCategory = category ?? firstText(customFields.product_type, customFields.google_product_category, customFields.category);
  const description = firstText(item?.descriptionText, item?.descriptiontext, item?.descriptionHtml, item?.descriptionhtml, customFields.description);
  return Boolean(
    hasText(item?.title)
    && hasText(description)
    && hasText(item?.imageUrl ?? item?.imageurl)
    && item?.price !== null && item?.price !== undefined && item?.price !== ''
    && hasText(item?.url ?? item?.link)
    && hasText(item?.brand)
    && hasText(effectiveCategory)
    && hasText(firstText(item?.gtin, item?.mpn, item?.sku))
  );
}

module.exports = {
  categorySql,
  descriptionSql,
  identifierSql,
  missingRequiredOutputSql,
  hasRequiredOutputFields,
  parseCustomFields,
};
