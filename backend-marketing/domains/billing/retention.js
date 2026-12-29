'use strict';

const RETENTION_REASONS = Object.freeze([
  'missing_connector',
  'missing_feature',
  'too_expensive',
  'not_using',
  'technical_issue',
  'other',
]);

function normalizeRetentionRequest(input = {}) {
  const connectorName = String(input.connectorName || '').trim().replace(/\s+/g, ' ');
  const comment = String(input.comment || '').trim().replace(/\s+/g, ' ');
  const action = input.action === 'pause' ? 'pause' : input.action === 'cancel' ? 'cancel' : '';
  const rawReason = String(input.reason || '').trim();
  // A cancellation must remain possible when a customer declines to share a
  // reason. Persist it as "other" rather than inventing a reason.
  const reason = rawReason || (action === 'cancel' ? 'other' : '');

  if (reason && !RETENTION_REASONS.includes(reason)) {
    return { error: 'Choisissez une raison de départ.' };
  }
  if (!action) {
    return { error: 'Choisissez la suite à donner à votre abonnement.' };
  }
  if (reason === 'missing_connector' && (connectorName.length < 2 || connectorName.length > 120)) {
    return { error: 'Indiquez le connecteur ou le canal qui vous manque.' };
  }
  if (comment.length > 1000) {
    return { error: 'Votre message est trop long.' };
  }
  if (action === 'pause' && reason !== 'missing_connector') {
    return { error: 'La pause commerciale est réservée à une demande de connecteur.' };
  }
  return { value: { reason, connectorName: connectorName || null, comment: comment || null, action } };
}

function stripeCancellationFeedback(reason) {
  return ({
    missing_connector: 'missing_features',
    missing_feature: 'missing_features',
    too_expensive: 'too_expensive',
    not_using: 'unused',
    technical_issue: 'low_quality',
    other: 'other',
  })[reason] || 'other';
}

module.exports = { RETENTION_REASONS, normalizeRetentionRequest, stripeCancellationFeedback };
