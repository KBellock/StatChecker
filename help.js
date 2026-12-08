// "How to use this page" guides: open on a colleague's first visit to a page, then remembered (open or closed) per page.
(function () {
  for (const d of document.querySelectorAll('details.howto')) {
    const key = `howto:${location.pathname.split('/').pop() || 'index.html'}`;
    const saved = localStorage.getItem(key);
    d.open = saved == null ? true : saved === 'open';
    d.addEventListener('toggle', () => localStorage.setItem(key, d.open ? 'open' : 'closed'));
    // Save straight away on click too (the toggle event comes a moment later).
    d.querySelector('summary')?.addEventListener('click', () => localStorage.setItem(key, d.open ? 'closed' : 'open'));
  }
})();
