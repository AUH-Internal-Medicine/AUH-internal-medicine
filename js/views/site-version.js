/** Release details are visible even when the page is opened directly from disk. */
(() => {
  'use strict';

  const release = { number: '194', modifiedAt: '2026-12-31T23:39+03:00' };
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

  const clock = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Damascus', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  });
  appendDate('تعديل', release.modifiedAt, clock.format(Date.parse(release.modifiedAt)));
  if (Number.isFinite(timestamp)) appendDate('رفع', published, clock.format(timestamp));

  document.body.appendChild(badge);
})();
