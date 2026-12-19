import test from 'node:test';
import assert from 'node:assert/strict';
import { printReport } from '../src/components/printReport.js';

test('print target is removed after printing or if printing throws', () => {
  const listeners = new Map();
  globalThis.document = { body: { dataset: {} } };
  globalThis.window = {
    addEventListener: (name, callback) => listeners.set(name, callback),
    removeEventListener: (name) => listeners.delete(name),
    print: () => assert.equal(document.body.dataset.printTarget, 'account-statement')
  };
  try {
    printReport('account-statement');
    listeners.get('afterprint')();
    assert.equal(document.body.dataset.printTarget, undefined);
    assert.equal(listeners.size, 0);
    window.print = () => { throw new Error('print failed'); };
    assert.throws(() => printReport('general-ledger'), /print failed/);
    assert.equal(document.body.dataset.printTarget, undefined);
    assert.equal(listeners.size, 0);
  } finally {
    delete globalThis.window;
    delete globalThis.document;
  }
});
