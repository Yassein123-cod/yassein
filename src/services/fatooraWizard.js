import { organizationReadiness } from './zatcaOnboarding.js';

export function emptyFatooraWizardDraft() {
  return { version: 1, step: 1, phase: '', environment: '', branches: [], template: '' };
}

export function sanitizeFatooraWizardDraft(value) {
  if (!value || value.version !== 1 || !Number.isInteger(value.step) || value.step < 1 || value.step > 7 ||
      !['', 'phase1', 'phase2'].includes(value.phase) ||
      !['', 'simulation', 'production'].includes(value.environment) ||
      !['', 'a4', 'thermal'].includes(value.template) || !Array.isArray(value.branches)) {
    throw new Error('INVALID_FATOORA_WIZARD_DRAFT');
  }
  const ids = new Set();
  const branches = value.branches.map((branch) => {
    if (!branch || typeof branch.id !== 'string' || !branch.id || ids.has(branch.id) ||
        typeof branch.egs !== 'string' || branch.egs.length > 100) {
      throw new Error('INVALID_FATOORA_WIZARD_DRAFT');
    }
    ids.add(branch.id);
    return { id: branch.id, egs: branch.egs };
  });
  return { version: 1, step: value.step, phase: value.phase, environment: value.environment, branches, template: value.template };
}

export function fatooraStepComplete(step, draft, org, branches) {
  switch (step) {
    case 1: return ['phase1', 'phase2'].includes(draft.phase);
    case 2: return ['simulation', 'production'].includes(draft.environment);
    case 3: return Object.values(organizationReadiness(org)).every(Boolean);
    case 4: return draft.branches.length > 0 && draft.branches.every((selected) =>
      branches.some((branch) => branch.id === selected.id) && Boolean(selected.egs.trim()) && selected.egs.trim().length <= 100);
    case 5: return ['a4', 'thermal'].includes(draft.template);
    case 6: return [1, 2, 3, 4, 5].every((item) => fatooraStepComplete(item, draft, org, branches));
    default: return false;
  }
}
