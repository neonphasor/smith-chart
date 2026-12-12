// Light/dark theme. Loaded as a plain script in <head> so the saved theme is
// applied before the first paint (no flash of the wrong colours).
// Order: the user's choice in this app, else the OS setting.
(function () {
  'use strict';
  var KEY = 'smith-chart-theme';
  var root = document.documentElement;
  var media = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

  function saved() {
    try { return localStorage.getItem(KEY); } catch { return null; }
  }
  function apply(theme) { root.setAttribute('data-theme', theme); }

  apply(saved() || (media && media.matches ? 'dark' : 'light'));

  if (media && media.addEventListener) {
    media.addEventListener('change', function (e) { if (!saved()) apply(e.matches ? 'dark' : 'light'); });
  }

  document.addEventListener('DOMContentLoaded', function () {
    var btn = document.getElementById('theme-toggle');
    if (!btn) return;
    btn.addEventListener('click', function () {
      var next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      apply(next);
      try { localStorage.setItem(KEY, next); } catch { /* private mode: not remembered */ }
    });
  });
})();
