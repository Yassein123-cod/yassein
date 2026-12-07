export function printReport(target) {
  const { body } = document;
  body.dataset.printTarget = target;

  const cleanup = () => {
    if (body.dataset.printTarget === target) {
      delete body.dataset.printTarget;
    }
    window.removeEventListener('afterprint', cleanup);
  };

  window.addEventListener('afterprint', cleanup, { once: true });
  window.print();
}
