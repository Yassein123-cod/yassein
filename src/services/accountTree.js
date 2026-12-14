export const ACCOUNT_TYPES = [
  { value: 'asset', label: 'أصول', labelEn: 'Assets', rootCode: '1' },
  { value: 'liability', label: 'خصوم', labelEn: 'Liabilities', rootCode: '2' },
  { value: 'equity', label: 'حقوق ملكية', labelEn: 'Equity', rootCode: '3' },
  { value: 'revenue', label: 'إيرادات', labelEn: 'Revenue', rootCode: '4' },
  { value: 'expense', label: 'مصروفات', labelEn: 'Expenses', rootCode: '5' }
];

export function defaultNormalBalance(accountType) {
  return accountType === 'asset' || accountType === 'expense' ? 'debit' : 'credit';
}

function compareCodes(left, right) {
  return String(left.code).localeCompare(String(right.code), undefined, { numeric: true });
}

export function buildAccountTree(accounts) {
  const nodes = accounts.map((account) => ({ ...account, children: [] }));
  const byId = new Map(nodes.map((account) => [account.id, account]));
  const parentById = new Map();

  nodes.forEach((account) => {
    let parent = account.parent_id ? byId.get(account.parent_id) : null;
    if (!parent && !account.parent_id) {
      parent = nodes
        .filter((candidate) =>
          candidate.id !== account.id &&
          candidate.is_group &&
          candidate.account_type === account.account_type &&
          String(account.code).startsWith(String(candidate.code))
        )
        .sort((left, right) => String(right.code).length - String(left.code).length)[0] || null;
    }

    if (
      parent &&
      parent.id !== account.id &&
      parent.is_group &&
      parent.account_type === account.account_type
    ) {
      parentById.set(account.id, parent);
    }
  });

  parentById.forEach((parent, accountId) => {
    const seen = new Set([accountId]);
    let cursor = parent;
    while (cursor) {
      if (seen.has(cursor.id)) {
        parentById.delete(accountId);
        break;
      }
      seen.add(cursor.id);
      cursor = parentById.get(cursor.id);
    }
  });

  const roots = [];
  nodes.forEach((account) => {
    const parent = parentById.get(account.id);
    if (parent) parent.children.push(account);
    else roots.push(account);
  });

  const sortBranch = (branch) => {
    branch.sort(compareCodes);
    branch.forEach((account) => sortBranch(account.children));
  };
  sortBranch(roots);
  return roots;
}

export function filterAccountTree(tree, searchTerm) {
  const normalizedSearch = String(searchTerm || '').trim().toLocaleLowerCase();
  if (!normalizedSearch) return tree;

  return tree.reduce((matches, account) => {
    const children = filterAccountTree(account.children, normalizedSearch);
    const ownMatch = [account.code, account.name_ar, account.name_en]
      .some((value) => String(value || '').toLocaleLowerCase().includes(normalizedSearch));
    if (ownMatch || children.length) matches.push({ ...account, children });
    return matches;
  }, []);
}

export function generateAccountCode(accounts, parentId, accountType) {
  const parent = accounts.find((account) => account.id === parentId);
  const rootCode = parent?.code || ACCOUNT_TYPES.find((type) => type.value === accountType)?.rootCode;
  if (!rootCode) throw new Error('Choose a valid account type before generating its code.');

  const usedCodes = new Set(accounts.map((account) => String(account.code)));
  if (!parent && !usedCodes.has(String(rootCode))) return String(rootCode);

  for (let sequence = 1; sequence <= 99999; sequence += 1) {
    const suffix = String(sequence).padStart(2, '0');
    const code = `${rootCode}${suffix}`;
    if (!usedCodes.has(code)) return code;
  }
  throw new Error('No unused account code could be generated.');
}

export function getDescendantIds(accounts, accountId) {
  const descendants = new Set();
  const pending = [accountId];
  while (pending.length) {
    const parentId = pending.pop();
    accounts.forEach((account) => {
      if (account.parent_id === parentId && !descendants.has(account.id)) {
        descendants.add(account.id);
        pending.push(account.id);
      }
    });
  }
  return descendants;
}
