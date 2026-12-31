/** Published metadata is stamped into each public page by the Pages workflow. */
(() => {
  'use strict';

  const build = document.querySelector('meta[name="app-build"]')?.content;
  const published = document.querySelector('meta[name="app-published-at"]')?.content;
  const timestamp = Date.parse(published);
  const badge = document.createElement('div');
  badge.className = 'site-version';

  if (/^[a-f\d]{12}$/i.test(build || '') && Number.isFinite(timestamp)) {
    const version = document.createElement('bdi');
    version.dir = 'ltr';
    version.textContent = `AUH ${build}`;

    const time = document.createElement('time');
    time.dateTime = published;
    time.title = 'وقت الرفع بتوقيت دمشق';
    time.textContent = new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'Asia/Damascus', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    }).format(timestamp);

    badge.append(version, time);
  } else {
    badge.textContent = location.protocol === 'file:' ? 'معاينة محلية' : 'بيانات النشر غير متاحة';
  }

  document.body.appendChild(badge);
})();
