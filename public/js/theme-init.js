/* Tema sebelum render pertama (dimuat sinkron di <head>, tanpa flash).
 * cf_theme = 'light' | 'dark' | 'system' (default). window.cfTheme dipakai halaman Profil. */
(function () {
  var KEY = 'cf_theme';
  var mq = window.matchMedia('(prefers-color-scheme: dark)');
  function get() {
    try {
      var v = localStorage.getItem(KEY);
      if (!v && localStorage.getItem('cf_dark') === 'true') v = 'dark';
      return v === 'light' || v === 'dark' ? v : 'system';
    } catch {
      return 'system';
    }
  }
  function apply() {
    var p = get();
    var dark = p === 'dark' || (p === 'system' && mq.matches);
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', dark ? '#1A1214' : '#FBF7F1');
  }
  function set(p) {
    try {
      localStorage.setItem(KEY, p);
      localStorage.removeItem('cf_dark');
    } catch {
      /* mode privat: tetap diterapkan untuk sesi ini */
    }
    apply();
  }
  apply();
  mq.addEventListener('change', apply);
  window.cfTheme = { get: get, set: set };
})();
