/**
 * Routes Onboarding, Billing B2B et Stripe
 * Supporte : 3 plans fixes (legacy) OU configurateur (productTier × channelCount + addon IA).
 */
const express = require('express');
const { getPriceFromConfigurator, getPlanIdFromTier, PRODUCT_TIERS, CHANNEL_OPTIONS, ADDON_IA_PRICE_EUR, PRICING_GRID_EUR } = require('../lib/pricing-grid');
const { normalizeRetentionRequest, stripeCancellationFeedback } = require('../domains/billing/retention');
const { createStripeClient, invoiceTaxCents, stripeId, subscriptionPeriod } = require('../domains/billing/stripe-contract');
const { createOrReuseStripeCheckout, StripeCheckoutError } = require('../domains/billing/stripe-checkout');
const { processStripeBillingEvent } = require('../domains/billing/stripe-events');
const { sendSubscriptionRetentionConfirmationEmail } = require('../email/email-service');

const PLANS = {
  STARTER: {
    name: 'Starter',
    price: 49,
    priceId: process.env.STRIPE_PRICE_STARTER || '',
  },
  PROFESSIONAL: {
    name: 'Professional',
    price: 149,
    priceId: process.env.STRIPE_PRICE_PROFESSIONAL || '',
  },
  ENTERPRISE: {
    name: 'Enterprise',
    price: 399,
    priceId: process.env.STRIPE_PRICE_ENTERPRISE || '',
  },
};

function serializeInvoice(invoice) {
  return {
    id: invoice.id,
    number: invoice.number || null,
    status: invoice.status || null,
    currency: invoice.currency || null,
    amountDueCents: typeof invoice.amount_due === 'number' ? invoice.amount_due : null,
    amountPaidCents: typeof invoice.amount_paid === 'number' ? invoice.amount_paid : null,
    // Montants HT / TVA / TTC tels que renvoyés par Stripe (Stripe Tax).
    subtotalCents: typeof invoice.subtotal === 'number' ? invoice.subtotal : null,
    taxCents: invoiceTaxCents(invoice),
    totalCents: typeof invoice.total === 'number' ? invoice.total : null,
    createdAt: invoice.created ? new Date(invoice.created * 1000).toISOString() : null,
    dueDate: invoice.due_date ? new Date(invoice.due_date * 1000).toISOString() : null,
    paidAt: invoice.status_transitions?.paid_at ? new Date(invoice.status_transitions.paid_at * 1000).toISOString() : null,
    hostedInvoiceUrl: invoice.hosted_invoice_url || null,
    invoicePdf: invoice.invoice_pdf || null,
  };
}

function registerOnboardingBillingRoutes(app, {
  getPrisma,
  getPrismaReady,
  authenticateToken,
  sendRetentionConfirmation = sendSubscriptionRetentionConfirmationEmail,
  stripe = createStripeClient(),
}) {
  const APP_URL = process.env.APP_URL || process.env.NEXT_PUBLIC_SITE_URL || 'https://app.feedplug.com';

  function requireBillingOwner(req, res, next) {
    if (req.user?.role !== 'OWNER') {
      return res.status(403).json({ message: 'Facturation réservée au propriétaire du compte' });
    }
    return next();
  }

  // GET onboarding progress
  app.get('/api/v1/onboarding/progress', authenticateToken, async (req, res) => {
    try {
      const prisma = getPrisma?.();
      if (!getPrismaReady?.() || !prisma) return res.status(503).json({ message: 'Service non disponible' });
      const accountId = req.user.accountId;
      const progress = await prisma.$queryRawUnsafe(`
        SELECT * FROM "OnboardingProgress" WHERE accountid = $1 LIMIT 1
      `, accountId);
      if (!progress || progress.length === 0) {
        return res.json({
          currentStep: 'welcome',
          completedSteps: [],
          collectedData: {},
        });
      }
      const p = progress[0];
      return res.json({
        currentStep: p.currentstep || 'welcome',
        completedSteps: Array.isArray(p.completedsteps) ? p.completedsteps : (p.completedsteps ? JSON.parse(p.completedsteps) : []),
        collectedData: typeof p.collecteddata === 'object' ? p.collecteddata : (p.collecteddata ? JSON.parse(p.collecteddata) : {}),
      });
    } catch (e) {
      console.error('Onboarding progress error:', e);
      res.status(500).json({ message: 'Erreur' });
    }
  });

  // PUT onboarding progress
  app.put('/api/v1/onboarding/progress', authenticateToken, async (req, res) => {
    try {
      const prisma = getPrisma?.();
      if (!getPrismaReady?.() || !prisma) return res.status(503).json({ message: 'Service non disponible' });
      const accountId = req.user.accountId;
      const { currentStep, completedSteps, collectedData } = req.body;
      const dataStr = JSON.stringify(collectedData || {});
      const stepsStr = JSON.stringify(completedSteps || []);
      await prisma.$executeRawUnsafe(`
        INSERT INTO "OnboardingProgress" (id, accountid, currentstep, completedsteps, collecteddata, updatedat)
        VALUES (gen_random_uuid()::text, $1, $2, $3::jsonb, $4::jsonb, NOW())
        ON CONFLICT (accountid) DO UPDATE SET
          currentstep = EXCLUDED.currentstep,
          completedsteps = EXCLUDED.completedsteps,
          collecteddata = COALESCE("OnboardingProgress".collecteddata, '{}'::jsonb) || EXCLUDED.collecteddata::jsonb,
          updatedat = NOW()
      `, accountId, currentStep || 'welcome', stepsStr, dataStr);
      res.json({ success: true });
    } catch (e) {
      console.error('Onboarding progress update error:', e);
      res.status(500).json({ message: 'Erreur' });
    }
  });

  // GET plans (liste des plans fixes — legacy)
  app.get('/api/v1/billing/plans', authenticateToken, (req, res) => {
    res.json(Object.entries(PLANS).map(([key, p]) => ({
      id: key,
      name: p.name,
      price: p.price,
      priceId: p.priceId ? 'configured' : null,
    })));
  });

  // GET configurateur (grille Produits × Canaux + addon IA — pour la page choose-plan)
  app.get('/api/v1/billing/configurator', authenticateToken, (req, res) => {
    res.json({
      productTiers: PRODUCT_TIERS,
      channelOptions: CHANNEL_OPTIONS,
      addonIAPriceEur: ADDON_IA_PRICE_EUR,
      pricingGridEur: PRICING_GRID_EUR,
    });
  });

  // GET billing (infos facturation)
  app.get('/api/v1/billing', authenticateToken, requireBillingOwner, async (req, res) => {
    try {
      const prisma = getPrisma?.();
      if (!getPrismaReady?.() || !prisma) return res.status(503).json({ message: 'Service non disponible' });
      const accountId = req.user.accountId;
      const billing = await prisma.$queryRawUnsafe(`
        SELECT * FROM "Billing" WHERE accountid = $1 LIMIT 1
      `, accountId);
      if (!billing || billing.length === 0) return res.json(null);
      const b = billing[0];
      return res.json({
        companyName: b.companyname,
        siret: b.siret,
        siren: b.siren,
        vatNumber: b.vatnumber,
        addressLine1: b.addressline1,
        addressLine2: b.addressline2,
        postalCode: b.postalcode,
        city: b.city,
        country: b.country,
        billingEmail: b.billingemail,
      });
    } catch (e) {
      console.error('Billing get error:', e);
      res.status(500).json({ message: 'Erreur' });
    }
  });

  // GET billing summary (profil + abonnement + dernières factures Stripe)
  app.get('/api/v1/billing/summary', authenticateToken, requireBillingOwner, async (req, res) => {
    try {
      const prisma = getPrisma?.();
      if (!getPrismaReady?.() || !prisma) return res.status(503).json({ message: 'Service non disponible' });

      function toIsoDate(dateValue) {
        if (!dateValue) return null;
        const date = dateValue instanceof Date ? dateValue : new Date(dateValue);
        return Number.isNaN(date.getTime()) ? null : date.toISOString();
      }

      function formatMoney(amountCents, currency) {
        if (amountCents == null) return 'montant inconnu';
        try {
          return new Intl.NumberFormat('fr-FR', {
            style: 'currency',
            currency: String(currency || 'EUR').toUpperCase(),
          }).format(amountCents / 100);
        } catch {
          return `${amountCents / 100} ${String(currency || 'EUR').toUpperCase()}`;
        }
      }

      function formatDateLabel(dateValue) {
        if (!dateValue) return 'date inconnue';
        const date = dateValue instanceof Date ? dateValue : new Date(dateValue);
        if (Number.isNaN(date.getTime())) return 'date inconnue';
        return date.toLocaleDateString('fr-FR');
      }

      const accountId = req.user.accountId;
      const billingRows = await prisma.$queryRawUnsafe(`
        SELECT * FROM "Billing" WHERE accountid = $1 LIMIT 1
      `, accountId);
      const billing = billingRows?.[0] || null;
      let accountBillingState = {
        billingStatus: null,
        trialEndsAt: null,
        paymentGraceUntil: null,
      };

      try {
        const accountRows = await prisma.$queryRawUnsafe(
          `SELECT trialendsat, billingstatus, paymentgraceuntil FROM "Account" WHERE id = $1::text LIMIT 1`,
          accountId
        );
        const account = accountRows?.[0] || null;
        accountBillingState = {
          billingStatus: account?.billingstatus || null,
          trialEndsAt: toIsoDate(account?.trialendsat),
          paymentGraceUntil: toIsoDate(account?.paymentgraceuntil),
        };
      } catch (e) {
        if (!e?.message || !/billingstatus|paymentgraceuntil|42703/i.test(e.message)) {
          console.error('Billing summary account state error:', e);
        }
      }

      const baseSummary = {
        stripeConfigured: !!stripe,
        portalAvailable: !!(stripe && billing?.stripe_customer_id),
        accountBillingState,
        billing: billing ? {
          companyName: billing.companyname || null,
          siret: billing.siret || null,
          siren: billing.siren || null,
          vatNumber: billing.vatnumber || null,
          addressLine1: billing.addressline1 || null,
          addressLine2: billing.addressline2 || null,
          postalCode: billing.postalcode || null,
          city: billing.city || null,
          country: billing.country || null,
          billingEmail: billing.billingemail || null,
        } : null,
        subscription: null,
        invoices: [],
        invoicesHasMore: false,
        invoicesNextCursor: null,
        upcomingInvoice: null,
        events: [],
      };

      if (!billing || !stripe || !billing.stripe_customer_id) {
        return res.json(baseSummary);
      }

      let subscription = null;
      if (billing.stripe_subscription_id) {
        try {
          subscription = await stripe.subscriptions.retrieve(
            billing.stripe_subscription_id,
            { expand: ['default_payment_method'] }
          );
        } catch (e) {
          console.error('Billing summary subscription retrieve error:', e);
        }
      }

      if (!subscription) {
        try {
          const subscriptions = await stripe.subscriptions.list({
            customer: billing.stripe_customer_id,
            status: 'all',
            limit: 5,
          });
          subscription =
            subscriptions.data.find((item) => !['canceled', 'cancelled', 'incomplete_expired'].includes(String(item.status || '').toLowerCase()))
            || subscriptions.data[0]
            || null;
        } catch (e) {
          console.error('Billing summary subscription list error:', e);
        }
      }

      let invoices = [];
      let invoicesHasMore = false;
      let invoicesNextCursor = null;
      try {
        const invoiceList = await stripe.invoices.list({
          customer: billing.stripe_customer_id,
          limit: 6,
        });
        invoices = invoiceList.data.map(serializeInvoice);
        invoicesHasMore = !!invoiceList.has_more;
        invoicesNextCursor = invoices.length > 0 ? invoices[invoices.length - 1].id : null;
      } catch (e) {
        console.error('Billing summary invoice list error:', e);
      }

      let upcomingInvoice = null;
      if (subscription?.id) {
        try {
          const stripeUpcomingInvoice = await stripe.invoices.createPreview({
            customer: billing.stripe_customer_id,
            subscription: subscription.id,
          });
          upcomingInvoice = {
            currency: stripeUpcomingInvoice.currency || null,
            amountDueCents: typeof stripeUpcomingInvoice.amount_due === 'number' ? stripeUpcomingInvoice.amount_due : null,
            subtotalCents: typeof stripeUpcomingInvoice.subtotal === 'number' ? stripeUpcomingInvoice.subtotal : null,
            taxCents: invoiceTaxCents(stripeUpcomingInvoice),
            totalCents: typeof stripeUpcomingInvoice.total === 'number' ? stripeUpcomingInvoice.total : null,
            dueDate: toIsoDate(
              stripeUpcomingInvoice.due_date
                ? new Date(stripeUpcomingInvoice.due_date * 1000)
                : stripeUpcomingInvoice.period_end
                  ? new Date(stripeUpcomingInvoice.period_end * 1000)
                  : null
            ),
            periodStart: toIsoDate(stripeUpcomingInvoice.period_start ? new Date(stripeUpcomingInvoice.period_start * 1000) : null),
            periodEnd: toIsoDate(stripeUpcomingInvoice.period_end ? new Date(stripeUpcomingInvoice.period_end * 1000) : null),
          };
        } catch (e) {
          if (!e?.message || !/upcoming|invoice|none/i.test(e.message)) {
            console.error('Billing summary upcoming invoice error:', e);
          }
        }
      }

      const primaryItem = subscription?.items?.data?.[0] || null;
      const { start: periodStart, end: periodEnd } = subscriptionPeriod(subscription);
      const price = primaryItem?.price || null;
      const defaultPaymentMethod =
        subscription?.default_payment_method && typeof subscription.default_payment_method === 'object'
          ? subscription.default_payment_method
          : null;
      const latestInvoice = invoices[0] || null;
      const effectiveCancellation = subscription?.cancel_at || periodEnd;
      const events = [
        periodStart ? {
          id: 'subscription-start',
          date: toIsoDate(periodStart * 1000),
          title: 'Abonnement en cours',
          description: `${String(subscription.status || 'inconnu')} depuis le ${formatDateLabel(periodStart * 1000)}.`,
          tone: 'success',
        } : null,
        latestInvoice ? {
          id: `invoice-${latestInvoice.id}`,
          date: latestInvoice.paidAt || latestInvoice.createdAt,
          title: 'Derniere facture',
          description: `${String(latestInvoice.status || 'inconnu')} pour ${formatMoney(latestInvoice.amountPaidCents ?? latestInvoice.amountDueCents, latestInvoice.currency)}.`,
          tone: latestInvoice.status === 'paid' ? 'success' : latestInvoice.status === 'open' ? 'warning' : 'neutral',
        } : null,
        upcomingInvoice?.dueDate ? {
          id: 'upcoming-invoice',
          date: upcomingInvoice.dueDate,
          title: 'Prochaine echeance',
          description: `${formatMoney(upcomingInvoice.amountDueCents, upcomingInvoice.currency)} attendu le ${formatDateLabel(upcomingInvoice.dueDate)}.`,
          tone: 'neutral',
        } : null,
        accountBillingState.paymentGraceUntil && (accountBillingState.billingStatus === 'pending' || accountBillingState.billingStatus === 'payment_failed') ? {
          id: 'payment-window',
          date: accountBillingState.paymentGraceUntil,
          title: accountBillingState.billingStatus === 'payment_failed' ? 'Regularisation attendue' : 'Confirmation de paiement attendue',
          description: `Echeance fixee au ${formatDateLabel(accountBillingState.paymentGraceUntil)}.`,
          tone: accountBillingState.billingStatus === 'payment_failed' ? 'danger' : 'warning',
        } : null,
        subscription?.cancel_at_period_end && effectiveCancellation ? {
          id: 'cancel-at-period-end',
          date: toIsoDate(effectiveCancellation * 1000),
          title: 'Fin d abonnement programmee',
          description: `L abonnement se termine le ${formatDateLabel(effectiveCancellation * 1000)}.`,
          tone: 'warning',
        } : null,
        accountBillingState.trialEndsAt && !subscription ? {
          id: 'trial-end',
          date: accountBillingState.trialEndsAt,
          title: 'Fin d essai',
          description: `L essai actuel se termine le ${formatDateLabel(accountBillingState.trialEndsAt)}.`,
          tone: 'neutral',
        } : null,
      ]
        .filter(Boolean)
        .sort((a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime());

      return res.json({
        ...baseSummary,
        subscription: subscription ? {
          id: subscription.id,
          status: subscription.status || null,
          cancelAtPeriodEnd: !!subscription.cancel_at_period_end,
          // Date de fin effective programmée (annulation à échéance) et date
          // d'annulation déjà actée — pour le bandeau "abonnement annulé".
          cancelAt: subscription.cancel_at
            ? new Date(subscription.cancel_at * 1000).toISOString()
            : null,
          canceledAt: subscription.canceled_at
            ? new Date(subscription.canceled_at * 1000).toISOString()
            : null,
          currentPeriodStart: periodStart ? toIsoDate(periodStart * 1000) : null,
          currentPeriodEnd: periodEnd ? toIsoDate(periodEnd * 1000) : null,
          currency: price?.currency || null,
          amountCents: typeof price?.unit_amount === 'number' ? price.unit_amount : null,
          interval: price?.recurring?.interval || null,
          productName: price?.nickname || primaryItem?.plan?.nickname || null,
          defaultPaymentMethod: defaultPaymentMethod ? {
            type: defaultPaymentMethod.type || null,
            brand: defaultPaymentMethod.card?.brand || null,
            last4: defaultPaymentMethod.card?.last4 || defaultPaymentMethod.sepa_debit?.last4 || null,
          } : null,
        } : null,
        invoices,
        invoicesHasMore,
        invoicesNextCursor,
        upcomingInvoice,
        events,
      });
    } catch (e) {
      console.error('Billing summary error:', e);
      res.status(500).json({ message: 'Erreur billing' });
    }
  });

  // GET older invoices for the authenticated account. The cursor is only ever
  // evaluated alongside its Stripe customer, so an invoice from another account
  // cannot be read through this endpoint.
  app.get('/api/v1/billing/invoices', authenticateToken, requireBillingOwner, async (req, res) => {
    try {
      const prisma = getPrisma?.();
      if (!getPrismaReady?.() || !prisma) return res.status(503).json({ message: 'Service non disponible' });

      const billingRows = await prisma.$queryRawUnsafe(
        `SELECT stripe_customer_id FROM "Billing" WHERE accountid = $1 LIMIT 1`,
        req.user.accountId
      );
      const customerId = billingRows?.[0]?.stripe_customer_id;
      if (!stripe || !customerId) {
        return res.json({ invoices: [], hasMore: false, nextCursor: null });
      }

      const startingAfter = typeof req.query.startingAfter === 'string'
        ? req.query.startingAfter.trim()
        : '';
      if (startingAfter.length > 255) {
        return res.status(400).json({ message: 'Curseur de facture invalide' });
      }

      const invoiceList = await stripe.invoices.list({
        customer: customerId,
        limit: 20,
        ...(startingAfter ? { starting_after: startingAfter } : {}),
      });
      const invoices = invoiceList.data.map(serializeInvoice);
      return res.json({
        invoices,
        hasMore: !!invoiceList.has_more,
        nextCursor: invoices.length > 0 ? invoices[invoices.length - 1].id : null,
      });
    } catch (e) {
      console.error('Billing invoice history error:', e);
      return res.status(500).json({ message: 'Impossible de charger les factures' });
    }
  });

  // POST billing (sauvegarder infos B2B)
  app.post('/api/v1/billing', authenticateToken, requireBillingOwner, async (req, res) => {
    try {
      const prisma = getPrisma?.();
      if (!getPrismaReady?.() || !prisma) return res.status(503).json({ message: 'Service non disponible' });
      const accountId = req.user.accountId;
      const {
        companyName,
        siret,
        siren,
        vatNumber,
        addressLine1,
        addressLine2,
        postalCode,
        city,
        country,
        billingEmail,
      } = req.body;

      if (!companyName || !addressLine1 || !postalCode || !city || !country || !billingEmail) {
        return res.status(400).json({ message: 'Champs requis : raison sociale, adresse, code postal, ville, pays, email facturation' });
      }

      await prisma.$executeRawUnsafe(`
        INSERT INTO "Billing" (id, accountid, companyname, siret, siren, vatnumber, addressline1, addressline2, postalcode, city, country, billingemail, createdat, updatedat)
        VALUES (gen_random_uuid()::text, $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, NOW(), NOW())
        ON CONFLICT (accountid) DO UPDATE SET
          companyname = EXCLUDED.companyname,
          siret = EXCLUDED.siret,
          siren = EXCLUDED.siren,
          vatnumber = EXCLUDED.vatnumber,
          addressline1 = EXCLUDED.addressline1,
          addressline2 = EXCLUDED.addressline2,
          postalcode = EXCLUDED.postalcode,
          city = EXCLUDED.city,
          country = EXCLUDED.country,
          billingemail = EXCLUDED.billingemail,
          updatedat = NOW()
      `, accountId, companyName, siret || null, siren || null, vatNumber || null, addressLine1, addressLine2 || null, postalCode, city, country || 'FR', billingEmail);

      res.json({ success: true });
    } catch (e) {
      console.error('Billing save error:', e);
      res.status(500).json({ message: 'Erreur' });
    }
  });

  // POST create Stripe Checkout session (plan fixe legacy OU configurateur productTier/channelCount/addonIA)
  app.post('/api/v1/billing/create-checkout-session', authenticateToken, requireBillingOwner, async (req, res) => {
    try {
      if (!stripe) return res.status(503).json({ message: 'Stripe non configuré' });
      const prisma = getPrisma?.();
      if (!getPrismaReady?.() || !prisma) return res.status(503).json({ message: 'Service non disponible' });

      const accountId = req.user.accountId;
      const { plan, successUrl, cancelUrl, returnUrl, checkoutMode, productTier, channelCount, addonIA } = req.body;
      // Le mode embarqué est opt-in afin que la page existante reste compatible
      // pendant un déploiement progressif front/back.
      const embeddedCheckout = checkoutMode === 'embedded';

      let lineItems;
      const subscriptionMetadata = { accountId };

      if (productTier != null && channelCount != null) {
        const includeAddon = addonIA === true || addonIA === 'true';
        const products = Number(productTier);
        const channels = Number(channelCount);
        // Configurateur : montant dynamique depuis la grille
        const priceResult = getPriceFromConfigurator(products, channels, includeAddon);
        if (!priceResult) {
          return res.status(400).json({ message: 'Configuration hors grille (produits 100–50000, 1–5 canaux)' });
        }
        subscriptionMetadata.plan = getPlanIdFromTier(products);
        subscriptionMetadata.addonIA = includeAddon ? 'true' : 'false';
        subscriptionMetadata.channelCount = String(channels);
        const label = `FeedPlug — Jusqu'à ${products} produits, ${channels} canal${channels > 1 ? 'aux' : ''}${includeAddon ? ' + Pack IA' : ''}`;
        lineItems = [{
          price_data: {
            currency: 'eur',
            product_data: {
              name: label,
              description: `Abonnement mensuel HT — ${priceResult.amountEur} €/mois`,
            },
            unit_amount: priceResult.amountCents,
            recurring: { interval: 'month' },
            // Les montants de la grille sont HT : Stripe Tax ajoute la TVA par-dessus.
            tax_behavior: 'exclusive',
          },
          quantity: 1,
        }];
      } else {
        // Legacy : plan fixe (STARTER / PROFESSIONAL / ENTERPRISE)
        const planKey = plan || 'STARTER';
        const planConfig = Object.hasOwn(PLANS, planKey) ? PLANS[planKey] : null;
        if (!planConfig?.priceId) {
          return res.status(400).json({ message: `Plan ${planKey} non configuré (STRIPE_PRICE_${planKey}). Utilisez le configurateur (productTier, channelCount, addonIA).` });
        }
        subscriptionMetadata.plan = planKey;
        lineItems = [{ price: planConfig.priceId, quantity: 1 }];
      }

      const checkoutParams = {
        mode: 'subscription',
        // Stripe sélectionne les moyens activés et éligibles dans le Dashboard.
        // Forcer SEPA bloque aussi la carte si SEPA est indisponible en mode réel.
        line_items: lineItems,
        ...(embeddedCheckout
          ? {
            ui_mode: 'embedded',
            // Le checkout reste dans FeedPlug. Une return_url est toutefois
            // nécessaire pour les moyens de paiement / authentifications qui
            // imposent une redirection (3DS, certaines banques, etc.).
            return_url: returnUrl || `${APP_URL}/dashboard?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
            redirect_on_completion: 'if_required',
          }
          : {
            success_url: successUrl || `${APP_URL}/dashboard?checkout=success`,
            cancel_url: cancelUrl || `${APP_URL}/choose-plan?checkout=cancelled`,
          }),
        // Stripe Tax (TVA/TTC) — GATÉ par l'env STRIPE_TAX_ENABLED. Tant que Stripe
        // Tax n'est PAS activé dans le dashboard Stripe, on n'envoie PAS automatic_tax
        // (sinon le checkout casse : "Tax is not active"). OFF (défaut) = comportement
        // d'avant (HT, sans TVA). Mettre STRIPE_TAX_ENABLED=true UNE FOIS Stripe Tax
        // activé dans le dashboard → collecte TVA + numéro de TVA + adresse.
        ...(process.env.STRIPE_TAX_ENABLED === 'true' ? {
          automatic_tax: { enabled: true },
          tax_id_collection: { enabled: true },
          customer_update: { address: 'auto', name: 'auto' },
        } : {}),
        subscription_data: { metadata: subscriptionMetadata },
        metadata: subscriptionMetadata,
      };
      const session = await createOrReuseStripeCheckout({
        prisma, stripe, accountId, customerEmail: req.user.email, checkoutParams,
      });

      if (embeddedCheckout && !session.client_secret) {
        return res.status(500).json({ message: 'Stripe n’a pas retourné de secret de session embarquée' });
      }

      res.json({
        sessionId: session.id,
        ...(embeddedCheckout ? { clientSecret: session.client_secret } : { url: session.url }),
      });
    } catch (error) {
      if (error instanceof StripeCheckoutError) {
        return res.status(error.status).json({ message: error.message, code: error.code });
      }
      console.error('[BILLING] Stripe checkout error:', error.code || error.type || error.message);
      return res.status(503).json({ message: 'Le paiement est momentanément indisponible. Réessayez dans quelques instants.' });
    }
  });

  // POST a retention request before the customer reaches a cancellation action.
  // Payment methods and invoices remain available in the Stripe portal.
  app.post('/api/v1/billing/retention-request', authenticateToken, requireBillingOwner, async (req, res) => {
    const normalized = normalizeRetentionRequest(req.body);
    if (normalized.error) return res.status(400).json({ message: normalized.error });
    try {
      if (!stripe) return res.status(503).json({ message: 'Stripe non configuré' });
      const prisma = getPrisma?.();
      if (!getPrismaReady?.() || !prisma) return res.status(503).json({ message: 'Service non disponible' });
      const accountId = req.user.accountId;
      const billingRows = await prisma.$queryRawUnsafe(
        'SELECT stripe_customer_id, stripe_subscription_id, billingemail FROM "Billing" WHERE accountid = $1 LIMIT 1', accountId
      );
      const billing = billingRows?.[0];
      if (!billing?.stripe_customer_id || !billing?.stripe_subscription_id) {
        return res.status(400).json({ message: 'Aucun abonnement actif à gérer.' });
      }
      const subscription = await stripe.subscriptions.retrieve(billing.stripe_subscription_id);
      if (stripeId(subscription.customer) !== billing.stripe_customer_id || ['canceled', 'cancelled', 'incomplete_expired'].includes(String(subscription.status || '').toLowerCase())) {
        return res.status(400).json({ message: 'Cet abonnement ne peut plus être modifié.' });
      }
      const { reason, connectorName, comment, action } = normalized.value;
      if (action === 'pause') {
        const requestId = require('crypto').randomUUID();
        await prisma.$executeRawUnsafe(`
          INSERT INTO "SubscriptionRetentionRequest" (id, accountid, userid, stripesubscriptionid, reason, connectorname, comment, action, status, reviewstatus)
          VALUES ($1, $2, $3, $4, $5, $6, $7, 'pause', 'scheduled', 'pending')
          ON CONFLICT (stripesubscriptionid) WHERE status IN ('scheduled', 'paused')
          DO UPDATE SET reason = EXCLUDED.reason, connectorname = EXCLUDED.connectorname, comment = EXCLUDED.comment,
            action = EXCLUDED.action, reviewstatus = 'pending', reviewedat = NULL, reviewedbyuserid = NULL, reviewdeadline = NULL, updatedat = NOW()
        `, requestId, accountId, req.user.id || null, subscription.id, reason, connectorName, comment);
        return res.json({
          success: true,
          action: 'review',
          message: 'Votre demande de pause commerciale est transmise à FeedPlug. Nous vous confirmerons par email si le connecteur est retenu dans notre roadmap.',
        });
      }
      const cancellationComment = [
        'Résiliation FeedPlug',
        connectorName ? `Connecteur : ${connectorName}` : null,
        comment || null,
      ].filter(Boolean).join(' · ').slice(0, 500);
      const updated = await stripe.subscriptions.update(subscription.id, {
        cancel_at_period_end: true,
        cancellation_details: { feedback: stripeCancellationFeedback(reason), comment: cancellationComment || undefined },
      });
      const requestId = require('crypto').randomUUID();
      try {
        await prisma.$executeRawUnsafe(`
          INSERT INTO "SubscriptionRetentionRequest" (id, accountid, userid, stripesubscriptionid, reason, connectorname, comment, action, status)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'scheduled')
          ON CONFLICT (stripesubscriptionid) WHERE status IN ('scheduled', 'paused')
          DO UPDATE SET reason = EXCLUDED.reason, connectorname = EXCLUDED.connectorname, comment = EXCLUDED.comment,
            action = EXCLUDED.action, updatedat = NOW()
        `, requestId, accountId, req.user.id || null, subscription.id, reason, connectorName, comment, action);
      } catch (storageError) {
        // Never leave a cancellation scheduled without the retention record that explains it.
        await stripe.subscriptions.update(subscription.id, { cancel_at_period_end: false });
        throw storageError;
      }
      const periodEnd = updated.cancel_at || subscriptionPeriod(updated).end;
      const effectiveAt = periodEnd ? new Date(periodEnd * 1000).toISOString() : null;
      // Prefer the billing contact: it is the party that receives invoices and
      // must be able to prove the requested change. Fall back to the requester.
      const recipient = String(billing.billingemail || req.user.email || '').trim();
      if (recipient) {
        // The billing change is already persisted on Stripe and in our database.
        // Delivery failures must be observable but must not cancel that request.
        Promise.resolve().then(() => sendRetentionConfirmation({
          email: recipient,
          firstName: req.user.firstName,
          action,
          effectiveAt,
          connectorName,
          locale: req.user.locale,
        })).catch((emailError) => {
          console.warn('Subscription retention confirmation email not sent:', emailError?.message || emailError);
        });
      } else {
        console.warn('Subscription retention confirmation email skipped: missing recipient');
      }
      res.json({
        success: true,
        action,
        effectiveAt,
        message: action === 'pause'
          ? 'Votre pause commerciale est programmée à la fin de la période en cours. Nous vous recontacterons pour le connecteur demandé.'
          : 'La résiliation est programmée à la fin de la période en cours.',
      });
    } catch (e) {
      console.error('Subscription retention request error:', e?.message || e);
      res.status(500).json({ message: 'Impossible de mettre à jour votre abonnement. Réessayez dans quelques instants.' });
    }
  });

  // POST create Stripe Billing Portal session
  app.post('/api/v1/billing/create-portal-session', authenticateToken, requireBillingOwner, async (req, res) => {
    try {
      if (!stripe) return res.status(503).json({ message: 'Stripe non configuré' });
      const prisma = getPrisma?.();
      if (!getPrismaReady?.() || !prisma) return res.status(503).json({ message: 'Service non disponible' });

      const accountId = req.user.accountId;
      const { returnUrl } = req.body || {};
      // Conformité Shopify : pas de portail Stripe pour un compte facturé via Shopify.
      const acctRows = await prisma.$queryRawUnsafe(`SELECT billing_provider FROM "Account" WHERE id = $1 LIMIT 1`, accountId);
      if (acctRows?.[0]?.billing_provider === 'SHOPIFY') {
        return res.status(403).json({ code: 'SHOPIFY_BILLED', message: 'Compte facturé via Shopify : gérez votre abonnement depuis l\'app Shopify.' });
      }
      const billingRows = await prisma.$queryRawUnsafe(
        `SELECT stripe_customer_id FROM "Billing" WHERE accountid = $1 LIMIT 1`,
        accountId
      );
      const customerId = billingRows?.[0]?.stripe_customer_id;

      if (!customerId) {
        return res.status(400).json({
          message: 'Aucun client Stripe trouvé pour ce compte. Finalisez d’abord une souscription.',
        });
      }

      // Le portail Stripe reste limité au paiement et aux factures. La résiliation
      // passe par FeedPlug afin de recueillir le motif et de pouvoir proposer la
      // pause commerciale lorsqu'un connecteur manque. Ne pas utiliser le portail
      // par défaut : ses réglages peuvent autoriser une résiliation sans ce parcours.
      const portalConfiguration = String(process.env.STRIPE_BILLING_PORTAL_CONFIGURATION_ID || '').trim();
      if (!portalConfiguration) {
        return res.status(503).json({
          message: 'La gestion des factures est en cours de configuration. Réessayez dans quelques instants.',
        });
      }

      const session = await stripe.billingPortal.sessions.create({
        customer: customerId,
        configuration: portalConfiguration,
        return_url: typeof returnUrl === 'string' && returnUrl.trim() ? returnUrl.trim() : `${APP_URL}/facturation`,
      });

      res.json({ url: session.url });
    } catch (e) {
      console.error('Stripe billing portal error:', e);
      res.status(500).json({ message: e.message || 'Erreur portail Stripe' });
    }
  });

  return { PLANS };
}

// Webhook Stripe - doit être enregistré AVANT express.json() avec express.raw pour le body
function registerStripeWebhook(app, {
  getPrisma, getPrismaReady, stripe = createStripeClient(), webhookSecret = process.env.STRIPE_WEBHOOK_SECRET,
}) {
  if (!stripe || !webhookSecret) {
    console.warn('Stripe webhook non configuré (STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET)');
    return;
  }

  app.post('/api/v1/billing/webhook', express.raw({ type: 'application/json' }), async (req, res) => {
    let event;
    try {
      event = stripe.webhooks.constructEvent(req.body, req.headers['stripe-signature'], webhookSecret);
    } catch (error) {
      console.warn('Stripe webhook signature verification failed');
      return res.status(400).send('Signature Stripe invalide');
    }

    try {
      const prisma = getPrisma?.();
      if (!getPrismaReady?.() || !prisma) throw new Error('Database not ready');
      const result = await processStripeBillingEvent(prisma, stripe, event);
      return res.json({ received: true, ...result });
    } catch (error) {
      console.error('Stripe webhook processing error:', error.code || error.type || error.message);
      return res.status(500).json({ message: 'Webhook processing failed' });
    }
  });
}

module.exports = { registerOnboardingBillingRoutes, registerStripeWebhook, PLANS };
