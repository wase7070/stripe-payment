// Least privilege: a role has exactly the permissions listed, and anything not listed is refused.
const ROLES = Object.freeze({
  admin: Object.freeze(['links:create', 'balance:read', 'payments:read', 'payouts:read', 'wallet:manage']),
  employee: Object.freeze(['links:create']), // creates invoices; sees no balances, payments or settings
});

const can = (role, permission) => Object.hasOwn(ROLES, role) && ROLES[role].includes(permission);

module.exports = { ROLES, can };
