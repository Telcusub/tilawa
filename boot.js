/* Runs in <head> before the first paint, so the saved backlight colour and text size show from the first frame. */
(function () {
  try {
    var s = JSON.parse(localStorage.getItem('tl.set'));
    if (s && s.light === 'amber') document.documentElement.setAttribute('data-light', 'amber');
    if (s && s.fs) document.documentElement.style.setProperty('--fs', Math.min(48, Math.max(18, +s.fs || 28)) + 'px');
  } catch (e) {}
})();
