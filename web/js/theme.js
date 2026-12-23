// Loaded in <head> without defer so the theme is set before the first paint.
// Dark is the default whatever the device prefers; light is an explicit choice.
(function () {
  var KEY = 'tavern.theme';
  var root = document.documentElement;
  function apply(theme) {
    if (theme === 'light') root.setAttribute('data-theme', 'light');
    else root.removeAttribute('data-theme');
  }
  var saved = null;
  try { saved = localStorage.getItem(KEY); } catch (e) { /* storage blocked: stay dark */ }
  apply(saved);
  window.tavernTheme = {
    toggle: function () {
      var next = root.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
      apply(next);
      try { localStorage.setItem(KEY, next); } catch (e) { /* not saved */ }
      return next;
    },
  };
  document.addEventListener('click', function (event) {
    var button = event.target.closest('[data-theme-toggle]');
    if (button) window.tavernTheme.toggle();
  });
})();
