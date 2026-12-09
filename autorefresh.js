// Auto-refresh: while a game shown on the page is in progress, reload its data every few minutes without a click.
// Each page registers what "live" means and how to refresh (AutoRefresh.register). The control sits in the site header:
// on/off and how often (remembered in this browser), plus when the page was last updated.
// It never refreshes while someone is typing or using a dropdown, keeps typed values and the scroll position,
// and pauses while the browser tab is hidden (catching up as soon as it's visible again).
(function (root) {
  const OPTIONS = [1, 2, 5];           // minutes
  const PREF = 'autorefresh';          // localStorage: "off" or minutes
  let page = null, timer = null, last = null, due = false, busy = false;

  const pref = () => { const v = localStorage.getItem(PREF); return v === 'off' ? 0 : OPTIONS.includes(Number(v)) ? Number(v) : 2; };
  const fmt = d => d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

  function mount() {
    const host = document.querySelector('.site-header-inner');
    if (!host || document.getElementById('ar')) return;
    host.insertAdjacentHTML('beforeend', `<div id="ar" class="autorefresh" title="While a game on this page is in progress, its scores reload automatically. Paused while you type or while this tab is hidden.">
      <label>Auto-refresh <select id="ar-every" aria-label="Auto-refresh">
        <option value="off">Off</option>${OPTIONS.map(m => `<option value="${m}">every ${m} min</option>`).join('')}</select></label>
      <span id="ar-status"></span></div>`);
    const sel = document.getElementById('ar-every');
    sel.value = pref() ? String(pref()) : 'off';
    sel.addEventListener('change', () => { localStorage.setItem(PREF, sel.value); schedule(); status(); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden && due) tick(); });
    setInterval(() => { if (!busy) status(); }, 5000);   // keep "live" / "nothing live" current (no network)
  }

  function status(msg) {
    const el = document.getElementById('ar-status');
    if (!el) return;
    if (msg) { el.textContent = msg; return; }
    const live = page && safe(page.isLive);
    el.textContent = !pref() ? '' : !page ? '' : live ? (last ? `updated ${fmt(last)}` : 'live') : 'nothing live';
    el.classList.toggle('ar-live', !!(pref() && live));
  }
  const safe = fn => { try { return !!fn(); } catch { return false; } };

  function schedule() {
    clearInterval(timer);
    const mins = pref();
    if (mins) timer = setInterval(tick, mins * 60 * 1000);
  }

  // Someone's typing in a box or has a dropdown open: try again shortly.
  const userBusy = () => {
    const a = document.activeElement;
    return a && a.id !== 'ar-every' && (a.tagName === 'TEXTAREA' || a.tagName === 'SELECT' || (a.tagName === 'INPUT' && !/^(checkbox|radio|button|submit)$/i.test(a.type)));
  };

  async function tick() {
    if (!pref() || !page || busy) return;
    if (document.hidden) { due = true; return; }
    if (!safe(page.isLive)) { due = false; status(); return; }
    if (userBusy()) { setTimeout(tick, 15000); return; }
    due = false;
    busy = true;
    status('updating…');
    // Keep what's typed or picked in boxes with an id, and the scroll position, across the redraw.
    const keep = [...document.querySelectorAll('main input[id], main select[id], main textarea[id]')].filter(el => el.id !== 'ar-every')
      .map(el => ({ id: el.id, el, value: el.value, checked: el.checked }));
    const y = window.scrollY;
    try {
      await page.refresh();
      last = new Date();
    } catch (e) {
      console.error('auto-refresh', e);
    }
    for (const k of keep) {
      const el = document.getElementById(k.id);
      // Only boxes the refresh redrew (a new element) need their value back; untouched ones still have it.
      if (!el || el === k.el) continue;
      if (el.type === 'checkbox' || el.type === 'radio') el.checked = k.checked;
      else if (el.tagName === 'SELECT') { if ([...el.options].some(o => o.value === k.value) && el.value !== k.value) { el.value = k.value; el.dispatchEvent(new Event('change')); } }
      else if (el.value !== k.value) el.value = k.value;
    }
    window.scrollTo(0, y);
    busy = false;
    status();
  }

  // page: { isLive(): true when something shown is in progress, refresh(): Promise that reloads it }
  function register(p) {
    page = p;
    mount();
    schedule();
    status();
  }
  // Pages call this after loading something new (another game, another day), so the status text stays current.
  function changed() { last = null; status(); }

  root.AutoRefresh = { register, changed, tick };
})(window);
