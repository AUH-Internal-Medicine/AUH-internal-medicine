(function () {
  'use strict';

  const root = document.documentElement;
  const endsAt = Date.parse(root.dataset.liberationAnniversaryEnd);
  const maxTimeout = 2_147_483_647;
  const section = document.getElementById('liberationAnniversary');
  let template = section.querySelector('template');
  let timer;

  function updateTheme() {
    clearTimeout(timer);
    const now = Date.now();
    const active = now < endsAt;

    if (active && template) {
      template.replaceWith(template.content.cloneNode(true));
      template = null;
    }

    section.hidden = !active;
    root.classList.toggle('liberation-anniversary-active', active);

    if (active) {
      timer = setTimeout(updateTheme, Math.min(endsAt - now, maxTimeout));
    }
  }

  document.addEventListener('visibilitychange', updateTheme);
  window.addEventListener('pageshow', updateTheme);
  updateTheme();
})();
