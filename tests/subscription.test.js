import test from 'node:test';
import assert from 'node:assert/strict';
import { getSubscriptionState } from '../src/utils/subscription.js';

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse('2026-12-08T12:00:00Z');
const at = (days) => new Date(NOW + days * DAY).toISOString();

test('trial countdown drops by one each day and locks at the end date', () => {
  const org = { subscription_status: 'trial', trial_ends_at: at(12) };
  assert.equal(getSubscriptionState(org, NOW).daysRemaining, 12);
  assert.equal(getSubscriptionState(org, NOW + DAY).daysRemaining, 11);
  assert.equal(getSubscriptionState(org, NOW + 11.5 * DAY).daysRemaining, 1);
  const expired = getSubscriptionState(org, NOW + 12 * DAY);
  assert.equal(expired.kind, 'expired');
  assert.equal(expired.hasAccess, false);
  assert.equal(expired.wasPaid, false);
});

test('active subscription uses subscription_ends_at, not the old trial date', () => {
  const org = { subscription_status: 'active', subscription_period: 'annual', trial_ends_at: at(-30), subscription_ends_at: at(100) };
  const state = getSubscriptionState(org, NOW);
  assert.equal(state.kind, 'active');
  assert.equal(state.period, 'annual');
  assert.equal(state.daysRemaining, 100);
  const lapsed = getSubscriptionState({ ...org, subscription_ends_at: at(-1) }, NOW);
  assert.equal(lapsed.kind, 'expired');
  assert.equal(lapsed.wasPaid, true);
});

test('legacy and unlimited organizations keep access', () => {
  assert.equal(getSubscriptionState({ subscription_plan: 'trial', trial_ends_at: null }, NOW).hasAccess, true);
  assert.equal(getSubscriptionState({ subscription_plan: 'enterprise' }, NOW).kind, 'active');
  assert.equal(getSubscriptionState({ is_unlimited: true, subscription_status: 'trial', trial_ends_at: at(-5) }, NOW).kind, 'unlimited');
  assert.equal(getSubscriptionState({ subscription_plan: 'trial', trial_ends_at: at(-1) }, NOW).hasAccess, false);
});
