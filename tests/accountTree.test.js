import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAccountTree,
  defaultNormalBalance,
  filterAccountTree,
  generateAccountCode
} from '../src/services/accountTree.js';

test('builds and filters a parent-child chart without treating posting accounts as parents', () => {
  const tree = buildAccountTree([
    { id: 'assets', code: '1', account_type: 'asset', is_group: true },
    { id: 'cash', code: '1101', account_type: 'asset', is_group: true, parent_id: 'assets' },
    { id: 'branch-cash', code: '110101', account_type: 'asset', is_group: false, parent_id: 'cash' },
    { id: 'expense', code: '5101', account_type: 'expense', is_group: false }
  ]);

  assert.deepEqual(tree.map((account) => account.id), ['assets', 'expense']);
  assert.equal(tree[0].children[0].children[0].id, 'branch-cash');
  assert.deepEqual(filterAccountTree(tree, '110101')[0].children[0].id, 'cash');
});

test('generates unique codes under a parent and defaults the natural balance by type', () => {
  const accounts = [
    { id: 'assets', code: '1', account_type: 'asset', is_group: true },
    { id: 'cash', code: '1101', account_type: 'asset', is_group: true },
    { id: 'cash-1', code: '110101', account_type: 'asset', is_group: false }
  ];

  assert.equal(generateAccountCode(accounts, 'cash', 'asset'), '110102');
  assert.equal(generateAccountCode(accounts, null, 'liability'), '2');
  assert.equal(defaultNormalBalance('expense'), 'debit');
  assert.equal(defaultNormalBalance('liability'), 'credit');
});
