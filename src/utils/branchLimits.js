export function getBranchLimitState(usedBranches, branchLimit) {
  if (!Number.isSafeInteger(usedBranches) || usedBranches < 0 ||
      !Number.isSafeInteger(branchLimit) || branchLimit < 1) {
    throw new Error('Invalid branch usage or limit');
  }
  return {
    usedBranches,
    branchLimit,
    reached: usedBranches >= branchLimit,
    nextPlanPrice: branchLimit < 5 ? 99 : branchLimit < 15 ? 149 : null
  };
}

export function branchLimitMessage(state, t) {
  if (state.nextPlanPrice === 99) {
    return t('تم بلوغ حد الفروع. رقِّ من الفردية (49 ريال/شهر) إلى الاحترافية (99 ريال/شهر) لإضافة حتى 5 فروع.',
      'Branch limit reached. Upgrade from Basic (49 SAR/month) to Standard (99 SAR/month) for up to 5 branches.');
  }
  if (state.nextPlanPrice === 149) {
    return t('تم بلوغ حد الفروع. رقِّ من الاحترافية (99 ريال/شهر) إلى الأعمال (149 ريال/شهر) لإضافة حتى 15 فرعاً.',
      'Branch limit reached. Upgrade from Standard (99 SAR/month) to Comprehensive (149 SAR/month) for up to 15 branches.');
  }
  return t('تم بلوغ حد الفروع. تواصل مع الدعم لزيادة سعة باقة الأعمال (149 ريال/شهر).',
    'Branch limit reached. Contact support to expand your Comprehensive plan (149 SAR/month).');
}

export function isBranchLimitError(error) {
  return String(error?.message || '').includes('BRANCH_LIMIT_REACHED');
}
