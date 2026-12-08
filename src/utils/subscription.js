const DAY_MS = 24 * 60 * 60 * 1000;

// Mirrors public.organization_has_active_access(): a missing end date means no expiry.
export function getSubscriptionState(org, now = Date.now()) {
  if (org?.is_unlimited === true) {
    return { kind: 'unlimited', hasAccess: true, daysRemaining: null, endsAt: null, period: null };
  }

  const isPaid = org?.subscription_status
    ? org.subscription_status === 'active'
    : org?.subscription_plan === 'active' || org?.subscription_plan === 'enterprise';
  const parsedEnd = Date.parse(isPaid ? org?.subscription_ends_at : org?.trial_ends_at);
  const endsAt = Number.isFinite(parsedEnd) ? parsedEnd : null;
  const expired = endsAt !== null && endsAt <= now;
  const period = isPaid ? org?.subscription_period ?? null : null;

  if (expired) {
    return { kind: 'expired', wasPaid: isPaid, hasAccess: false, daysRemaining: null, endsAt, period };
  }

  return {
    kind: isPaid ? 'active' : 'trial',
    hasAccess: true,
    daysRemaining: endsAt === null ? null : Math.max(1, Math.ceil((endsAt - now) / DAY_MS)),
    endsAt,
    period
  };
}
