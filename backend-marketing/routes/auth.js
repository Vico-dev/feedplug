/**
 * Routes d'authentification : login, register, profil, refresh, logout,
 * changement de mot de passe, Google Sign-In, forgot/reset password,
 * acceptation d'invitation.
 *
 * Extrait de server-minimal.js (pattern routes/onboarding-billing.js) :
 * les corps de routes sont identiques, seules les dépendances du scope de
 * run() sont injectées via `deps`.
 */
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { OAuth2Client } = require('google-auth-library');
const { sendEmailVerificationEmail: defaultSendEmailVerificationEmail } = require('../email/email-service');
const {
  hashAuthActionToken,
  normalizeAuthActionToken,
  validatePasswordPolicy,
} = require('../domains/auth/security');
const {
  normalizeEmail,
  isValidEmail,
  isActiveUser,
  isGoogleMailboxAuthoritative,
  isUniqueConflict,
  requestRegistration,
  revokeRegistrationRequest,
  consumeRegistrationRequest,
  findAccountEmail,
  findGoogleSubject,
  linkGoogleSubject,
  createVerifiedAccount,
} = require('../domains/auth/identity');

async function verifyGoogleIdToken(credential, audience) {
  const client = new OAuth2Client(audience);
  const ticket = await client.verifyIdToken({ idToken: credential, audience });
  return ticket.getPayload();
}

function normalizeStoredPasswordHash(value) {
  if (typeof value === 'string') return value;
  if (Buffer.isBuffer(value) || value instanceof Uint8Array) {
    return Buffer.from(value).toString('utf8');
  }
  if (value && value.type === 'Buffer' && Array.isArray(value.data)) {
    return Buffer.from(value.data).toString('utf8');
  }
  return null;
}

function registerAuthRoutes(app, {
  trackLogin = async () => {},
  getPrisma,
  getPrismaReady,
  authenticateToken,
  smartAuthLimiter,
  registerLimiter,
  getClientIp,
  getLoginFailureStatus,
  recordLoginFailure,
  recordLoginSuccess,
  findUserByEmail,
  findUserById,
  issueAuthTokens,
  buildAuthUser,
  markMarketingLeadConverted,
  isStaffForUser,
  isStaffUser,
  verifyTurnstileToken,
  sendWelcomeEmail,
  sendPasswordResetEmail,
  sendEmailVerificationEmail = defaultSendEmailVerificationEmail,
  isTokenRevoked,
  jwtAccessSecret,
  jwtRefreshSecret,
  jwtVerifyOptions,
  googleAuthClientId = process.env.GOOGLE_CLIENT_ID,
  verifyGoogleCredential = verifyGoogleIdToken,
}) {
  async function completeRegistration(user, req, res, method, statusCode, locale) {
    const convertedLead = await markMarketingLeadConverted(user.email).catch((error) => {
      console.warn('Lead marketing non converti après inscription:', error.message);
      return null;
    });
    await trackLogin(user, method);
    const { accessToken, refreshToken } = issueAuthTokens(user);
    const welcomeLocale = ['fr', 'en', 'es'].includes(locale) ? locale : convertedLead?.locale || 'fr';
    sendWelcomeEmail(user.email, user.firstname, welcomeLocale)
      .catch((error) => console.warn('Email bienvenue non envoyé:', error.message));
    return res.status(statusCode).json({ accessToken, refreshToken, token: accessToken, user: buildAuthUser(user, req) });
  }

  app.post('/api/v1/auth/login', smartAuthLimiter, async (req, res) => {
    try {
      const { email: rawEmail, password } = req.body || {};
      const email = normalizeEmail(rawEmail);
      if (!email || typeof password !== 'string' || !password) {
        return res.status(401).json({ message: 'Email ou mot de passe incorrect' });
      }
      const clientIp = getClientIp(req);
      const failureStatus = await getLoginFailureStatus(clientIp, email);

      if (failureStatus.blocked) {
        return res.status(429).json({
          message: `Trop de tentatives de connexion échouées. Réessayez dans ${failureStatus.remainingTime} minute(s).`,
        });
      }

      const user = await findUserByEmail(email)
        || (rawEmail.trim() !== email ? await findUserByEmail(rawEmail.trim()) : null);

      if (!isActiveUser(user)) {
        await recordLoginFailure(clientIp, email);
        return res.status(401).json({ message: 'Email ou mot de passe incorrect' });
      }

      const storedPasswordHash = normalizeStoredPasswordHash(user.password);
      if (!storedPasswordHash) {
        await recordLoginFailure(clientIp, email);
        return res.status(401).json({ message: 'Email ou mot de passe incorrect' });
      }

      const isValid = await bcrypt.compare(password, storedPasswordHash);
      if (!isValid) {
        await recordLoginFailure(clientIp, email);
        return res.status(401).json({ message: 'Email ou mot de passe incorrect' });
      }

      await recordLoginSuccess(clientIp, email);
      await markMarketingLeadConverted(user.email).catch((conversionError) => {
        console.warn('Lead marketing non converti après connexion:', conversionError.message);
      });
      await trackLogin(user, 'par mot de passe');
      const { accessToken, refreshToken } = issueAuthTokens(user);

      res.json({
        accessToken,
        refreshToken,
        token: accessToken,
        user: buildAuthUser(user, req)
      });
    } catch (error) {
      console.error('Login error:', error);
      res.status(500).json({ message: 'Erreur lors de la connexion' });
    }
  });

  // L'inscription ne crée aucune identité avant la preuve de possession de l'adresse.
  app.post('/api/v1/auth/register', registerLimiter, async (req, res) => {
    try {
      const {
        email,
        captchaToken,
        companyWebsite,
        formStartedAt,
        planSelection,
        locale,
      } = req.body || {};
      const normalizedEmail = normalizeEmail(email);

      if (!isValidEmail(normalizedEmail)) {
        return res.status(400).json({ code: 'REGISTRATION_INVALID_EMAIL', message: 'Format d\'email invalide' });
      }

      if (String(companyWebsite || '').trim().length > 0) {
        return res.status(400).json({ code: 'REGISTRATION_REFUSED', message: 'Inscription refusée' });
      }

      const startedAtMs = Number(formStartedAt);
      if (Number.isFinite(startedAtMs)) {
        const elapsedMs = Date.now() - startedAtMs;
        if (elapsedMs < 3000) {
          return res.status(400).json({ code: 'REGISTRATION_REFUSED', message: 'Inscription refusée' });
        }
        if (elapsedMs > 1000 * 60 * 60 * 6) {
          return res.status(400).json({ code: 'REGISTRATION_EXPIRED', message: 'Session d’inscription expirée. Rechargez la page puis réessayez.' });
        }
      }

      // Les comptes internes sont provisionnés séparément.
      if (isStaffForUser({ email: normalizedEmail })) {
        return res.status(403).json({
          code: 'REGISTRATION_RESERVED_EMAIL',
          message: 'Cette adresse email est réservée. Utilisez le compte interne existant ou contactez un administrateur FeedPlug.'
        });
      }

      const captchaCheck = await verifyTurnstileToken({
        token: captchaToken,
        remoteIp: getClientIp(req),
      });
      if (!captchaCheck.ok) {
        return res.status(400).json({ code: 'REGISTRATION_CAPTCHA', message: captchaCheck.message || 'Captcha invalide' });
      }

      const prisma = getPrisma?.();
      if (!getPrismaReady?.() || !prisma) {
        return res.status(503).json({ message: 'Service non disponible' });
      }

      const request = await requestRegistration(prisma, normalizedEmail);
      if (request) {
        try {
          await sendEmailVerificationEmail(normalizedEmail, request.token, planSelection, locale);
        } catch (error) {
          await revokeRegistrationRequest(prisma, normalizedEmail, request.tokenHash);
          console.warn('Impossible d’envoyer la confirmation d’inscription:', error?.name);
          return res.status(503).json({ code: 'REGISTRATION_DELIVERY', message: 'Le lien n’a pas pu être envoyé. Réessayez dans un instant.' });
        }
      }
      return res.status(202).json({
        message: 'Si cette adresse peut être utilisée, un lien de confirmation vous a été envoyé.',
      });
    } catch (error) {
      console.error('Register error:', error);
      res.status(500).json({ message: 'Erreur lors de l\'inscription' });
    }
  });

  app.post('/api/v1/auth/verify-email', smartAuthLimiter, async (req, res) => {
    try {
      const { password, firstName: rawFirstName, lastName: rawLastName, accountName: rawAccountName } = req.body || {};
      const token = normalizeAuthActionToken(req.body?.token);
      if (!/^[a-f0-9]{64}$/.test(token)) {
        return res.status(400).json({ code: 'CONFIRMATION_INVALID_LINK', message: 'Lien de confirmation invalide ou expiré' });
      }
      const passwordValidation = validatePasswordPolicy(password);
      if (!passwordValidation.valid) {
        return res.status(400).json({ code: 'CONFIRMATION_INVALID_PASSWORD', message: passwordValidation.message });
      }
      const prisma = getPrisma?.();
      if (!getPrismaReady?.() || !prisma) {
        return res.status(503).json({ message: 'Service non disponible' });
      }
      const firstName = typeof rawFirstName === 'string' ? rawFirstName.trim().slice(0, 100) : '';
      const lastName = typeof rawLastName === 'string' ? rawLastName.trim().slice(0, 100) : '';
      const name = typeof rawAccountName === 'string' ? rawAccountName.trim().slice(0, 200) : '';
      const accountName = name || `${firstName} ${lastName}`.trim() || 'Mon entreprise';
      const tokenHash = hashAuthActionToken(token);
      const user = await prisma.$transaction(async (tx) => {
        const email = await consumeRegistrationRequest(tx, tokenHash);
        if (!email || isStaffForUser({ email })) return null;
        if ((await findAccountEmail(tx, email)).emailInUse) return null;
        const passwordHash = await bcrypt.hash(password, 12);
        return createVerifiedAccount(tx, { email, passwordHash, firstName, lastName, accountName });
      });
      if (!user) {
        return res.status(400).json({ code: 'CONFIRMATION_INVALID_LINK', message: 'Lien de confirmation invalide, déjà utilisé ou expiré' });
      }
      return await completeRegistration(user, req, res, 'après confirmation de l’adresse', 201, req.body?.locale);
    } catch (error) {
      if (isUniqueConflict(error)) {
        return res.status(409).json({ code: 'CONFIRMATION_EXISTING_ACCOUNT', message: 'Un compte existe déjà pour cette adresse. Connectez-vous ou réinitialisez votre mot de passe.' });
      }
      console.error('Email verification error:', error?.name);
      return res.status(500).json({ message: 'Erreur lors de la confirmation de l’adresse' });
    }
  });

  // Profil utilisateur courant
  app.get('/api/v1/auth/me', authenticateToken, async (req, res) => {
    try {
      const user = await findUserById(req.user.id);
      if (!user) {
        return res.status(404).json({ message: 'Utilisateur non trouvé' });
      }
      res.json({
        id: user.id,
        email: user.email,
        firstName: user.firstname,
        lastName: user.lastname,
        role: user.role,
        accountId: user.accountid,
        account: user.accountname ? { name: user.accountname, plan: user.accountplan || 'STARTER', slug: (user.accountname || '').toLowerCase().replace(/\s+/g, '-') } : undefined,
        accountName: user.accountname,
        plan: user.accountplan || 'STARTER',
        trialEndsAt: user.trialendsat || null,
        billingStatus: user.billingstatus || null,
        paymentGraceUntil: user.paymentgraceuntil || null,
        isStaff: isStaffUser(req)
      });
    } catch (error) {
      res.status(500).json({ message: 'Erreur' });
    }
  });

  app.post('/api/v1/auth/refresh', async (req, res) => {
    try {
      const refreshToken = req.body?.refreshToken;
      if (!refreshToken) {
        return res.status(400).json({ message: 'Refresh token requis' });
      }

      let decoded;
      try {
        decoded = jwt.verify(refreshToken, jwtRefreshSecret, jwtVerifyOptions);
      } catch (_) {
        return res.status(401).json({ message: 'Refresh token invalide ou expiré' });
      }

      if (isTokenRevoked && (await isTokenRevoked(decoded))) {
        return res.status(401).json({ message: 'Refresh token révoqué' });
      }

      const user = await findUserById(decoded.id);
      if (!isActiveUser(user)) {
        return res.status(401).json({ message: 'Utilisateur non trouvé' });
      }

      const tokens = issueAuthTokens(user);
      res.json(tokens);
    } catch (error) {
      console.error('Refresh token error:', error);
      res.status(500).json({ message: 'Erreur lors du refresh du token' });
    }
  });

  app.post('/api/v1/auth/logout', async (req, res) => {
    // Révocation explicite du token courant (et du refresh fourni en body).
    // Idempotent : même si la DB est down ou si le token est invalide, on
    // répond 204 pour ne pas révéler l'état d'authentification au client.
    try {
      const prisma = getPrisma?.();
      if (!getPrismaReady?.() || !prisma) {
        return res.status(204).send();
      }

      const authHeader = req.headers['authorization'];
      const access = authHeader && authHeader.split(' ')[1];
      const refresh = req.body?.refreshToken;
      for (const [token, secret] of [[access, jwtAccessSecret], [refresh, jwtRefreshSecret]]) {
        if (typeof token !== 'string' || !secret) continue;
        let decoded;
        try {
          decoded = jwt.verify(token, secret, jwtVerifyOptions);
        } catch {
          continue;
        }
        if (!decoded?.jti || typeof decoded.exp !== 'number') continue;
        try {
          await prisma.$executeRawUnsafe(
            `INSERT INTO "RevokedJti" (jti, userid, expiresat, createdat)
             VALUES ($1::text, $2::text, to_timestamp($3), NOW())
             ON CONFLICT (jti) DO NOTHING`,
            decoded.jti, decoded.id || null, decoded.exp
          );
        } catch (e) {
          console.warn('logout: insert RevokedJti failed', e?.message);
        }
      }
    } catch (e) {
      console.warn('logout: error', e?.message);
    }
    res.status(204).send();
  });

  app.put('/api/v1/auth/me/password', authenticateToken, async (req, res) => {
    try {
      const prisma = getPrisma?.();
      if (!getPrismaReady?.() || !prisma) {
        return res.status(503).json({ message: 'Service non disponible' });
      }
      const { currentPassword, newPassword } = req.body || {};
      if (!currentPassword || !newPassword) {
        return res.status(400).json({ message: 'Mot de passe actuel et nouveau requis' });
      }
      const passwordValidation = validatePasswordPolicy(newPassword);
      if (!passwordValidation.valid) {
        return res.status(400).json({ message: passwordValidation.message });
      }
      const userId = req.user.id;
      const users = await prisma.$queryRawUnsafe(`
        SELECT id, password FROM "User" WHERE id = $1::text LIMIT 1
      `, userId);
      if (!users || users.length === 0) {
        return res.status(404).json({ message: 'Utilisateur non trouvé' });
      }
      const user = users[0];
      const currentPasswordHash = normalizeStoredPasswordHash(user.password);
      if (!currentPasswordHash) {
        return res.status(400).json({ message: 'Compte connecté via Google. Utilisez la déconnexion puis la réinitialisation si besoin.' });
      }
      const valid = typeof currentPassword === 'string' && await bcrypt.compare(currentPassword, currentPasswordHash);
      if (!valid) {
        return res.status(401).json({ message: 'Mot de passe actuel incorrect' });
      }
      const hashed = await bcrypt.hash(newPassword, 12);
      const changed = await prisma.$executeRaw`
        UPDATE "User"
        SET password = ${hashed}::text, resettoken = NULL, resettokenexpiry = NULL,
          passwordchangedat = NOW(), updatedat = NOW()
        WHERE id = ${userId}::text AND password = ${currentPasswordHash}::text AND status = 'ACTIVE'
      `;
      if (!changed) return res.status(409).json({ message: 'Le mot de passe a changé. Reconnectez-vous et réessayez.' });
      // Réémet des tokens : ceux que l'utilisateur tient actuellement viennent
      // d'être invalidés via passwordchangedat. Sans ça, la session courante
      // tombe immédiatement (mauvaise UX).
      const freshUser = await findUserById(userId);
      const tokens = freshUser ? issueAuthTokens(freshUser) : null;
      res.json({ message: 'Mot de passe modifié avec succès', ...(tokens || {}) });
    } catch (error) {
      console.error('PUT /auth/me/password error:', error);
      res.status(500).json({ message: 'Erreur lors du changement de mot de passe' });
    }
  });

  app.post('/api/v1/auth/google', smartAuthLimiter, async (req, res) => {
    try {
      const { credential, currentPassword, linkGoogleAccount } = req.body || {};
      if (typeof credential !== 'string' || !credential) {
        return res.status(400).json({ message: 'Token Google requis' });
      }
      if (!googleAuthClientId) {
        return res.status(503).json({ message: 'Authentification Google indisponible' });
      }
      const prisma = getPrisma?.();
      if (!getPrismaReady?.() || !prisma) {
        return res.status(503).json({ message: 'Service non disponible' });
      }

      let payload;
      try {
        payload = await verifyGoogleCredential(credential, googleAuthClientId);
      } catch {
        return res.status(401).json({ message: 'Token Google invalide ou expiré' });
      }
      const email = normalizeEmail(payload?.email);
      const googleId = payload?.sub;
      if (!isValidEmail(email) || typeof googleId !== 'string' || !googleId || googleId.length > 255) {
        return res.status(400).json({ message: 'Identité Google invalide' });
      }
      if (payload.email_verified !== true) {
        return res.status(400).json({ message: 'Email Google non vérifié' });
      }

      const linkedUserId = await findGoogleSubject(prisma, googleId);
      let linked = false;
      let user;
      if (linkedUserId) {
        user = await findUserById(linkedUserId);
      } else {
        const { account, emailInUse } = await findAccountEmail(prisma, email);
        if (emailInUse) {
          if (!isActiveUser(account) || account.provider !== 'local' || account.providerid) {
            return res.status(409).json({ message: 'Connectez-vous par la méthode déjà associée à ce compte ou contactez le support.' });
          }
          if (!account.emailverifiedat) {
            return res.status(409).json({
              code: 'GOOGLE_CONFIRM_MAILBOX',
              message: 'Un compte existe déjà avec cet email. Réinitialisez votre mot de passe par email avant de lier Google.',
            });
          }
          if (linkGoogleAccount !== true || typeof currentPassword !== 'string' || !currentPassword) {
            return res.status(409).json({
              code: 'GOOGLE_LINK_REQUIRED',
              message: 'Un compte existe déjà avec cet email. Confirmez votre mot de passe pour lier Google.',
            });
          }

          const clientIp = getClientIp(req);
          const failureStatus = await getLoginFailureStatus(clientIp, email);
          if (failureStatus.blocked) {
            return res.status(429).json({ message: 'Trop de tentatives. Réessayez plus tard.' });
          }
          const passwordHash = normalizeStoredPasswordHash(account.password);
          if (!passwordHash || !await bcrypt.compare(currentPassword, passwordHash)) {
            await recordLoginFailure(clientIp, email);
            return res.status(401).json({ message: 'Mot de passe incorrect' });
          }
          const updated = await linkGoogleSubject(prisma, { userId: account.id, googleId, passwordHash });
          if (!updated) {
            return res.status(409).json({ message: 'Le compte a changé. Recommencez la connexion.' });
          }
          await recordLoginSuccess(clientIp, email);
          user = await findUserById(account.id);
          linked = true;
        } else {
          if (isStaffForUser({ email })) {
            return res.status(403).json({ message: 'Cette adresse email est réservée. Contactez un administrateur FeedPlug.' });
          }
          if (!isGoogleMailboxAuthoritative(payload)) {
            return res.status(409).json({
              code: 'GOOGLE_CONFIRM_MAILBOX',
              message: 'Confirmez cette adresse auprès de FeedPlug en créant votre compte par email.',
            });
          }
          const firstName = typeof payload.given_name === 'string' ? payload.given_name.slice(0, 100) : '';
          const lastName = typeof payload.family_name === 'string' ? payload.family_name.slice(0, 100) : '';
          const name = typeof payload.name === 'string' ? payload.name.slice(0, 200) : '';
          const accountName = name || (firstName + ' ' + lastName).trim() || 'Mon entreprise';
          user = await prisma.$transaction((tx) => createVerifiedAccount(tx, {
            email, passwordHash: null, firstName, lastName, accountName, googleId,
          }));
          return await completeRegistration(user, req, res, 'Google', 200);
        }
      }

      if (!isActiveUser(user) || user.providerid !== googleId) {
        return res.status(401).json({ message: 'La connexion Google n’est plus associée à ce compte' });
      }
      await markMarketingLeadConverted(user.email).catch((error) => {
        console.warn('Lead marketing non converti après auth Google:', error.message);
      });
      await trackLogin(user, 'Google');
      const { accessToken, refreshToken } = issueAuthTokens(user);
      return res.json({ accessToken, refreshToken, token: accessToken, linked, user: buildAuthUser(user, req) });
    } catch (error) {
      if (isUniqueConflict(error)) {
        return res.status(409).json({ message: 'Une connexion existe déjà. Recommencez la connexion.' });
      }
      console.error('Google auth error:', error?.name);
      return res.status(500).json({ message: 'Erreur lors de la connexion Google' });
    }
  });

  app.post('/api/v1/auth/forgot-password', smartAuthLimiter, async (req, res) => {
    try {
      const normalizedEmail = normalizeEmail(req.body?.email);
      if (!isValidEmail(normalizedEmail)) {
        return res.status(400).json({ message: 'Adresse email invalide' });
      }

      const prisma = getPrisma?.();
      if (!getPrismaReady?.() || !prisma) {
        return res.status(503).json({ message: 'Service non disponible' });
      }
      const { account } = await findAccountEmail(prisma, normalizedEmail);
      if (isActiveUser(account)) {
        const resetToken = crypto.randomUUID();
        const resetTokenHash = hashAuthActionToken(resetToken);
        const expiry = new Date(Date.now() + 60 * 60 * 1000);

        const updated = await prisma.$executeRaw`
          UPDATE "User" SET resettoken = ${resetTokenHash}::text,
            resettokenexpiry = ${expiry}::timestamptz, updatedat = NOW()
          WHERE id = ${account.id}::text AND status = 'ACTIVE'
        `;
        if (updated) {
          sendPasswordResetEmail(normalizedEmail, resetToken)
            .catch(error => console.warn('Email reset non envoyé:', error?.name));
        }
      }

      res.json({ message: 'Si un compte existe avec cet email, un lien de réinitialisation a été envoyé.' });
    } catch (error) {
      console.error('Forgot password error:', error);
      res.status(500).json({ message: 'Erreur' });
    }
  });

  app.post('/api/v1/auth/reset-password', smartAuthLimiter, async (req, res) => {
    try {
      const normalizedToken = normalizeAuthActionToken(req.body?.token);
      const { password } = req.body || {};
      if (!normalizedToken || !password) {
        return res.status(400).json({ message: 'Token et nouveau mot de passe requis' });
      }

      const passwordValidation = validatePasswordPolicy(password);
      if (!passwordValidation.valid) {
        return res.status(400).json({ message: passwordValidation.message });
      }

      const prisma = getPrisma?.();
      if (!getPrismaReady?.() || !prisma) {
        return res.status(503).json({ message: 'Service non disponible' });
      }

      const hashedToken = hashAuthActionToken(normalizedToken);
      const candidates = await prisma.$queryRaw`
        SELECT id FROM "User"
        WHERE resettoken = ${hashedToken}::text AND resettokenexpiry > NOW() AND status = 'ACTIVE'
        LIMIT 1
      `;
      if (!candidates.length) {
        return res.status(400).json({ message: 'Token invalide ou expiré' });
      }
      const hashedPassword = await bcrypt.hash(password, 12);
      const updated = await prisma.$executeRaw`
        UPDATE "User"
        SET password = ${hashedPassword}::text,
          providerid = CASE WHEN provider = 'google' AND emailverifiedat IS NULL THEN NULL ELSE providerid END,
          provider = CASE WHEN provider = 'google' AND emailverifiedat IS NULL THEN 'local' ELSE provider END,
          emailverifiedat = COALESCE(emailverifiedat, NOW()),
          resettoken = NULL, resettokenexpiry = NULL,
          passwordchangedat = NOW(), updatedat = NOW()
        WHERE resettoken = ${hashedToken}::text AND resettokenexpiry > NOW() AND status = 'ACTIVE'
          AND id = ${candidates[0].id}::text
      `;
      if (!updated) {
        return res.status(400).json({ message: 'Token invalide ou expiré' });
      }

      res.json({ message: 'Mot de passe réinitialisé avec succès' });
    } catch (error) {
      console.error('Reset password error:', error);
      res.status(500).json({ message: 'Erreur' });
    }
  });

  app.post('/api/v1/auth/accept-invitation', smartAuthLimiter, async (req, res) => {
    try {
      const normalizedToken = normalizeAuthActionToken(req.body?.token);
      const { password } = req.body || {};
      if (!normalizedToken || !password) {
        return res.status(400).json({ message: 'Token et mot de passe requis' });
      }

      const passwordValidation = validatePasswordPolicy(password);
      if (!passwordValidation.valid) {
        return res.status(400).json({ message: passwordValidation.message });
      }

      const prisma = getPrisma?.();
      if (!getPrismaReady?.() || !prisma) {
        return res.status(503).json({ message: 'Service non disponible' });
      }

      const hashedToken = hashAuthActionToken(normalizedToken);
      const candidates = await prisma.$queryRaw`
        SELECT id FROM "User"
        WHERE resettoken = ${hashedToken}::text AND resettokenexpiry > NOW()
          AND provider = 'local' AND (status = 'INACTIVE' OR (status = 'ACTIVE' AND password = ''))
        LIMIT 1
      `;
      if (!candidates.length) {
        return res.status(400).json({ message: 'Lien d’invitation invalide ou expiré' });
      }
      const hashedPassword = await bcrypt.hash(password, 12);
      const rows = await prisma.$queryRaw`
        UPDATE "User"
        SET password = ${hashedPassword}::text,
          resettoken = NULL, resettokenexpiry = NULL,
          status = 'ACTIVE', emailverifiedat = COALESCE(emailverifiedat, NOW()),
          passwordchangedat = NOW(), updatedat = NOW()
        WHERE resettoken = ${hashedToken}::text AND resettokenexpiry > NOW()
          AND provider = 'local' AND (status = 'INACTIVE' OR (status = 'ACTIVE' AND password = ''))
          AND id = ${candidates[0].id}::text
        RETURNING id
      `;
      if (!rows.length) {
        return res.status(400).json({ message: 'Lien d’invitation invalide ou expiré' });
      }

      const user = await findUserById(rows[0].id);
      if (!isActiveUser(user)) {
        return res.status(404).json({ message: 'Utilisateur non trouvé' });
      }

      await trackLogin(user, 'après invitation');
      const { accessToken, refreshToken } = issueAuthTokens(user);
      res.json({
        message: 'Compte activé avec succès',
        accessToken,
        refreshToken,
        token: accessToken,
        user: buildAuthUser(user, req)
      });
    } catch (error) {
      console.error('Accept invitation error:', error);
      res.status(500).json({ message: 'Erreur' });
    }
  });
}

module.exports = { registerAuthRoutes, normalizeStoredPasswordHash };
