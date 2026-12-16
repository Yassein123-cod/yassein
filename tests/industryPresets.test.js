import test from 'node:test';
import assert from 'node:assert/strict';
import { INDUSTRY_PRESETS, applyIndustryPreset, presetPayload } from '../src/services/industryPresets.js';

test('presets provide bilingual industry choices and regional prices', () => {
  assert.equal(INDUSTRY_PRESETS.length, 5);
  assert.equal(new Set(INDUSTRY_PRESETS.map((preset) => preset.id)).size, 5);
  for (const preset of INDUSTRY_PRESETS) {
    assert.ok(preset.ar && preset.en && preset.descriptionAr && preset.descriptionEn && preset.icon);
    assert.ok(preset.items.length >= 6 && preset.items.length <= 10);
    assert.deepEqual(new Set(preset.accounts.map((account) => account.type)), new Set(['revenue', 'expense']));
    for (const item of preset.items) {
      assert.ok(item.ar && item.en && item.prices.SA > 0 && item.prices.EG > 0);
      assert.equal(item.taxRate, 15);
    }
  }
});

test('submits only selected records with market-specific prices', async () => {
  const preset = INDUSTRY_PRESETS[0];
  const payload = presetPayload(preset, [1], [0, 3], 'EG');
  assert.deepEqual(payload.p_accounts.map((account) => account.name_ar), [preset.accounts[1].ar]);
  assert.deepEqual(payload.p_items.map((item) => item.sale_price), [900, 700]);
  assert.equal('tax_rate' in payload.p_items[0], false);
  let call;
  const client = { rpc: async (...args) => { call = args; return { data: { items_added: 2 }, error: null }; } };
  assert.deepEqual(await applyIndustryPreset(client, 'org', preset, [1], [0, 3], 'EG'), { items_added: 2 });
  assert.deepEqual(call, ['apply_industry_preset', { p_org_id: 'org', ...payload }]);
});

test('rejects unknown presets and propagates database failures', async () => {
  assert.throws(() => presetPayload({}, [], [], 'SA'), /INVALID_INDUSTRY_PRESET/);
  assert.throws(() => presetPayload(INDUSTRY_PRESETS[0], [], [], 'AE'), /UNSUPPORTED_PRESET_MARKET/);
  const failure = new Error('transaction failed');
  await assert.rejects(applyIndustryPreset({ rpc: async () => ({ error: failure }) }, 'org', INDUSTRY_PRESETS[0], [], [], 'SA'), failure);
});
