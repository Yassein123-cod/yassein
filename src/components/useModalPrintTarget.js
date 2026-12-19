import { useEffect } from 'react';

export function useModalPrintTarget(target) {
  useEffect(() => {
    let assigned = false;
    const parentTarget = {
      'journal-document': 'journal-entries',
      'voucher-document': 'voucher-register',
      'sales-document': 'invoice-history'
    }[target];
    const beforePrint = () => {
      const current = document.body.dataset.printTarget;
      if (!current || current === 'active-screen' || current === parentTarget) {
        document.body.dataset.printTarget = target;
        assigned = true;
      }
    };
    const afterPrint = () => {
      if (assigned && document.body.dataset.printTarget === target) delete document.body.dataset.printTarget;
      assigned = false;
    };
    window.addEventListener('beforeprint', beforePrint);
    window.addEventListener('afterprint', afterPrint);
    return () => {
      window.removeEventListener('beforeprint', beforePrint);
      window.removeEventListener('afterprint', afterPrint);
      afterPrint();
    };
  }, [target]);
}
