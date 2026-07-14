'use strict';

/**
 * domains/comparator-account/deletion.js — Suppression d'un compte CONSO (RGPD +
 * exigence App Store : la suppression de compte doit être possible depuis l'app).
 *
 * Efface toutes les données personnelles rattachées à l'utilisateur :
 * watchlist, abonnements push, intérêts, affinité marques, profil socio-démo,
 * sessions, liens magiques (clé = e-mail), transactions cashback, puis le compte
 * lui-même (les colonnes parrainage vivent sur ComparatorUser).
 *
 * Le ClickEvent est ANONYMISÉ (userid → NULL), pas supprimé : il porte la
 * réconciliation des commissions d'affiliation et ne contient plus aucun
 * identifiant personnel une fois détaché du compte.
 *
 * Conventions repo : SQL brut via $executeRawUnsafe (params typés), `prisma`
 * injecté, colonnes minuscules. Idempotent (rejouable sans erreur).
 */

// Tables purgées par userid, dans un ordre sans contrainte de FK bloquante.
const USER_TABLES = [
  'ComparatorWatchlist',
  'ComparatorPushSubscription',
  'ComparatorInterest',
  'ComparatorBrandAffinity',
  'ComparatorProfile',
  'ComparatorSession',
  'CashbackTransaction',
];

/**
 * Supprime le compte et toutes ses données. Retourne { deleted, user } —
 * deleted=false si l'utilisateur n'existe pas (déjà supprimé : idempotent).
 */
async function deleteComparatorAccount(prisma, userId) {
  const rows = await prisma.$queryRawUnsafe(
    `SELECT id, email FROM "ComparatorUser" WHERE id = $1::text LIMIT 1`,
    userId,
  );
  const user = rows[0];
  if (!user) return { deleted: false };

  for (const table of USER_TABLES) {
    await prisma.$executeRawUnsafe(`DELETE FROM "${table}" WHERE userid = $1::text`, userId);
  }
  // Liens magiques : clé = e-mail (pré-compte), pas userid.
  await prisma.$executeRawUnsafe(`DELETE FROM "ComparatorMagicLink" WHERE email = $1::text`, user.email);
  // Analytics affiliation : détacher, ne pas détruire (réconciliation commissions).
  await prisma.$executeRawUnsafe(`UPDATE "ClickEvent" SET userid = NULL WHERE userid = $1::text`, userId);
  await prisma.$executeRawUnsafe(`DELETE FROM "ComparatorUser" WHERE id = $1::text`, userId);

  return { deleted: true };
}

module.exports = { deleteComparatorAccount, USER_TABLES };
