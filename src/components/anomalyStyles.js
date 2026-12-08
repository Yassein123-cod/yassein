import { AlertTriangle, OctagonAlert } from 'lucide-react';

export const SEVERITY_STYLES = {
  critical: { box: 'border-rose-300 bg-rose-50 text-rose-900', icon: OctagonAlert, iconClass: 'text-rose-600' },
  warning: { box: 'border-amber-300 bg-amber-50 text-amber-900', icon: AlertTriangle, iconClass: 'text-amber-600' }
};
