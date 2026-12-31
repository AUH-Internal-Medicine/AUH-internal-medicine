/** Release details are visible even when the page is opened directly from disk. */
(() => {
  'use strict';

  const release = { number: '191', modifiedOn: '2026-12-31' };
  const published = document.querySelector('meta[name="app-published-at"]')?.content;
  const timestamp = Date.parse(published);
  const badge = document.createElement('div');
  badge.className = 'site-version';

  const version = document.createElement('bdi');
  version.dir = 'ltr';
  version.lang = 'en';
  version.textContent = `Version ${release.number}`;
  badge.appendChild(version);

  function appendDate(label, dateTime, display) {
    const line = document.createElement('span');
    line.textContent = label + ' ';
    const time = document.createElement('time');
    time.dateTime = dateTime;
    time.textContent = display;
    line.appendChild(time);
    badge.appendChild(line);
  }

  appendDate('تعديل', release.modifiedOn, release.modifiedOn);
  if (Number.isFinite(timestamp)) {
    const localTime = new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'Asia/Damascus', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    }).format(timestamp);
    appendDate('رفع', published, localTime);
  }

  document.body.appendChild(badge);
})();
