import { supabase } from '../lib/supabase';
import { getBranchLimitState } from '../utils/branchLimits';

export async function fetchBranchUsage(orgId) {
  const { data, error } = await supabase.rpc('get_branch_usage', { p_org_id: orgId }).single();
  if (error) throw error;
  return getBranchLimitState(Number(data.used_branches), data.branch_limit);
}
