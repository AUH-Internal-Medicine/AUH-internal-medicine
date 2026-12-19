/** The Emergency Medicines tab reads the first-year duty roster. */
(function (global) {
  'use strict';

  const AUH = global.AUH;
  const { normAr, splitNames, splitPhones, toAsciiDigits, escapeHtml: esc } = AUH.text;
  const schedule = AUH.domain.oncallSchedule;
  const MINUTE_MS = 60000;
  const DAY_MS = 86400000;
  const damascus = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Damascus', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
  });
  const number = new Intl.NumberFormat('ar-SY');
  const dayLabel = new Intl.DateTimeFormat('ar-SY', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC'
  });
  const VOLUNTEERS = [
    { name: 'علي حامد محمد',            abbr: 'علي محمد' },
    { name: 'شهد علي اللاذقاني',        abbr: 'شهد' },
    { name: 'عبد الرحمن صلاح العرابي',  abbr: 'العرابي' },
    { name: 'حلا محمد حمام النعساني',   abbr: 'حلا' },
    { name: 'رزان عدنان الشيخ',         abbr: 'رزان' },
    { name: 'جودي محمود طعمه',          abbr: 'طعمه' },
    { name: 'آية خديجه ابراهيم شنطه',   abbr: 'شنطه' }
  ];
  const SITE = 'https://aleppo-emergency-support.yocclp21349481.chatgpt.site/';
  const DONATION = {
    code:  '1b5c1cd13a9512bfef4abb28ac12ee63',
    owner: 'عبد الله خلدون سمونة',
    label: 'التبرّع للمبادرة',
    via:   'شام كاش',
    image: 'assets/donation-qr.jpg'
  };
  const MESSAGE = `السلام عليكم ورحمة الله وبركاته

في البداية أنا أحد الأشخاص المشرفين على موضوع الأدوية الإسعافية وبدي احكيلكن كم نقطة.

المشروع بلّش قبل سنة وخمس شهور كفكرة من دفعتنا (٤٩)، الهدف كان إنو نأمّن الأدوية الإسعافية المهمة يلي المشفى ما عم يحسن يأمّنها، كحلّ مؤقّت لوقت ما يتحسّن وضع المشفى.

في البداية كنا مفكّرين شغلة ٦ شهور مو أكتر. بعدها بلّشنا نضيف الدفعات التانية (٥٠–٥١) الموجودين بألمانيا، والهدف إنو نجمع شهرياً مبلغ على قدّ استطاعة كل شخص. في ناس عم تدفع ١٠ يورو بالشهر وفي ناس عم تدفع أكتر. وفي ناس عم تدفع بالرغم من إنو لسا ما خلّصوا تعديل وما عندهن الدخل الكبير — يعني الحمدلله في تعاون من الكل. المقصد من كلامي إنو المشروع صغير والتمويل على قدّو، لهيك ما عم نحسن نغطّي شي برّا الإسعاف، وميزانية الإسعاف بالأساس كبيرة بالنسبة لوضعنا. (غروبنا فيه حالياً ١٣٠ شخص من كل الدفعات بس ما الكل عم يتبرّع.)

مع الوقت الحمدلله قدرنا نحافظ على مبلغ ثابت شهري نغطّي فيه الأدوية متل ما الكل كان ملاحظ. وكان الإسعاف الداخلي مغطّى بشكل كامل من ناحية الأدوية والحمد لله الأمور تمام.

بالفترة الأخيرة لاحظنا إنو الاستهلاك زاد — وهاد شي طبيعي بما إنو نحنا مشفى كبير وعدد مراجعين كبير — بس ميزانيتنا بألمانيا ما زادت. ولذلك وللأسف اضطرّينا نوقف المشروع بشكل مؤقّت. لهيك بهالموضوع بدنا كمان مساعدتكم.

سمعنا إنو في أصناف تأمّنت من الصيدلية الإسعافية (تقريباً ١٠ أصناف) ومع ذلك الاستهلاك كان عم يروح من أدوية التبرّعات — يمكن لأنو الوصول إلها أسهل. بس هاد الشي إلو أثر كبير علينا، وبالنهاية تمويل إدارة المشفى مو متل تمويل مشروعنا الصغير.

وكمان في بعض الأدوية زاد استهلاكها بشكل كبير متل الأوميزاك: في أحد الأشهر اقترب الاستعمال لـ١٠٠٠ أمبولة. لذلك كمان ننتبه على هالنقطة. بعرف إنو في بالمشفى قاعدة اسمها «كل ألم بطني غير مستجيب على السبازما نعطيه أوميزاك» — هي القاعدة كانت على زماننا كمان 😁 بس هي غير صحيحة، لذلك التوجّه الصحيح كمان يساعد كتير بهالموضوع، هاد ماعدا الآثار الطبية وتفادي اختلاطات دوائية غير مرغوبة.

بالنهاية المشروع صار أكبر من الشي يلي حسبنالو بالبداية، واستمرّينا أكتر من الفترة يلي كنا متوقّعينها، وحالياً الطلب بالإسعاف أكبر من التمويل تبعنا. وإن شاء الله هدفنا كلنا إنو نساعد المرضى على قدّ استطاعتنا، بس بدنا تعاون الكل: يعني الدوا الموجود بالمشفى لازم ينبعت المرافق يجيبه من الصيدلية الإسعافية، لحتى نخفّف استهلاك أدوية التبرّعات.

من لمّا وقّفنا أدوية التبرّعات حاولنا نلاقي صيغة تانية أو طريقة لننظّم الأمور لحتى ما نقطع الأدوية. متل ما قلتلكن، القصة باختصار هي استهلاك أكبر من قدرة المشروع.

بدنا الكل يتعاون معنا بهي النقطة لحتى ننقّص استهلاك الأدوية يلي متوفّرة بالمشفى، وبالتالي نحسن نكمّل بمشروعنا، وإن شاء الله بالمستقبل نكبّره إذا توفّرت الإمكانيات.

وصحيح نحنا سافرنا من زمان وصرنا بعاد، بس لسا متذكّرين وضع المشفى والمرضى وعم نحاول حسب استطاعتنا نحسّن الوضع. وحتى كمان عم نسمع إنو في قسم منيح منكم — بالمبالغ الموجودة عم يحاولوا يدعموا المشروع ويتبرّعوا ولو بمبالغ زهيدة — وهاد الشي منقدّره كتير. وأي حدا فيكم عم يشتغل بهالمشفى فهو عم يتبرّع من وقته وجهده متل ما نحنا عم نتبرّع بالمصاري؛ بالنهاية المصاري لحالها ما بتعمل شي بدون جهد منكم، فالله يجزيكم الخير.

وصار عنا حالياً علم بالأدوية يلي متوفّرة بالمشفى، لهيك نزّلنا نحنا اليوم الأدوية يلي المشفى مالو موفّرها، والميزانية يلي وفّرناها رح نحطّها بمكان تاني إن شاء الله.

موفّقين إن شاء الله، وأي حدا منكم عنده سؤال أو اقتراح فيه يبعتلنا.

والسلام عليكم ورحمة الله وبركاته`;

  async function copyNumber(btn, num, okText) {
    const span = btn.querySelector('span');
    const original = span ? span.textContent : '';
    const done = t => {
      if (!span) return;
      span.textContent = t;
      btn.classList.add('ok');
      setTimeout(() => { span.textContent = original; btn.classList.remove('ok'); }, 2000);
    };
    try {
      await navigator.clipboard.writeText(num);
      done(okText || 'نُسخ');
    } catch (e) {
      // الحافظة تُرفض على http أو في متصفّح قديم — يبقى التحديد اليدوي
      const t = document.createElement('textarea');
      t.value = num; t.style.position = 'fixed'; t.style.opacity = '0';
      document.body.appendChild(t); t.select();
      try { document.execCommand('copy'); done(okText || 'نُسخ'); }
      catch (e2) { done('انسخه يدوياً'); }
      t.remove();
    }
  }

  function localClock(now) {
    const part = Object.fromEntries(damascus.formatToParts(now).map(({type, value}) => [type, value]));
    const date = part.year + '-' + part.month + '-' + part.day;
    const elapsed = (Number(part.hour) * 60 + Number(part.minute)) * MINUTE_MS +
      Number(part.second) * 1000 + now.getMilliseconds();
    return { date, value: Date.parse(date + 'T00:00:00Z') + elapsed };
  }

  function parseHours(time) {
    const clocks = String(time || '').split(' حتى ').map(part =>
      part.trim().match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm|صباحاً|ليلاً)?$/i));
    if (clocks.length !== 2 || clocks.some(clock => !clock)) return null;
    // The historical schedule writes its afternoon ward hours without a suffix.
    return clocks.map(([, hour, minutes = '0', period = 'pm']) =>
      (Number(hour) % 12 + (/^(pm|ليلاً)$/i.test(period) ? 12 : 0)) * 60 + Number(minutes));
  }

  function displayHour(minutes) {
    const hour = Math.floor(minutes / 60);
    return `${hour % 12 || 12}:${String(minutes % 60).padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'}`;
  }

  function scheduleWindow(category, date, holidays) {
    const table = date >= schedule.SWITCH_DATE ? schedule.ONCALL_SCHEDULE_NEW : schedule.ONCALL_SCHEDULE_OLD;
    const name = normAr(category || '');
    const configured = Object.keys(table).find(key => normAr(key) === name);
    if (!configured) return null;
    const time = schedule.getCategorySchedule(configured, date, holidays)?.time;
    const times = parseHours(time);
    if (!times) return null;
    const [start, end] = times;
    const day = Date.parse(date + 'T00:00:00Z');
    const overnight = end <= start;
    // Both times belong to the recorded duty date. The finish of an overnight
    // duty falls on the following morning.
    return { time: `${displayHour(start)} – ${displayHour(end)}`, overnight,
      starts: day + start * MINUTE_MS, ends: day + end * MINUTE_MS + (overnight ? DAY_MS : 0) };
  }

  function volunteerAliases(app) {
    const people = new Map();
    const roster = app.rosterModelFor(1);
    for (const volunteer of VOLUNTEERS) {
      const person = roster?.findByNameOrAbbr(volunteer.name) || roster?.findByNameOrAbbr(volunteer.abbr);
      const phone = [person?.phone, person?.phone2].flatMap(value => splitPhones(toAsciiDigits(value || '')))
        .map(validPhone).find(Boolean) || '';
      const record = { ...volunteer, phone };
      for (const alias of [volunteer.abbr, volunteer.name, person?.abbr, person?.name]) {
        if (alias) people.set(normAr(alias), record);
      }
    }
    return people;
  }

  function dutiesOnDate(app, date, people = volunteerAliases(app)) {
    const scheduleData = app.dataset?.oncall || app.yearBundles?.[1]?.oncall;
    const row = scheduleData?.rows?.find(entry => entry.date === date);
    if (!row) return null;
    const duties = [];
    for (let column = 2; column < scheduleData.headers.length; column++) {
      const category = scheduleData.headers[column];
      const volunteers = new Set(splitNames(row.row[column]).map(name => people.get(normAr(name))));
      volunteers.delete(undefined);
      if (!volunteers.size) continue;
      const window = scheduleWindow(category, date, app.annualHolidays);
      if (!window) continue;
      for (const person of volunteers) {
        duties.push({ ...person, category, ...window });
      }
    }
    return duties;
  }

  function liveRoster(app, clock, people) {
    const active = duties => duties?.filter(duty => clock.value >= duty.starts && clock.value < duty.ends) ?? null;
    const yesterday = AUH.dates.addDays(clock.date, -1);
    const overnight = active(dutiesOnDate(app, yesterday, people));
    if (overnight?.length) return { date: yesterday, duties: overnight };
    return { date: clock.date, duties: active(dutiesOnDate(app, clock.date, people)) };
  }

  function remainingText(milliseconds) {
    const minutes = Math.ceil(Math.max(0, milliseconds) / MINUTE_MS);
    const hours = Math.floor(minutes / 60);
    return (hours ? number.format(hours) + ' ساعة و' : '') + number.format(minutes % 60) + ' دقيقة';
  }

  function validPhone(value) {
    const phone = String(value || '').replace(/[^+\d]/g, '');
    return /^\+?\d{6,16}$/.test(phone) ? phone : '';
  }

  function canDial() {
    return /Android|iPhone|iPad|iPod|Mobile/i.test(global.navigator.userAgent) ||
      Boolean(global.matchMedia?.('(pointer: coarse)').matches);
  }

  function phoneLinks(phone, available = true) {
    if (!available) {
      return '<div class="em-person-a" aria-label="التواصل متاح أثناء المناوبة">' +
        '<button class="em-act" type="button" disabled>اتصال</button>' +
        '<button class="em-act" type="button" disabled>واتساب</button>' +
        '<button class="em-act" type="button" disabled>نسخ الرقم</button></div>';
    }
    if (!phone) return '<span class="em-nophone">رقم التواصل غير متاح</span>';
    const international = phone.startsWith('00') ? phone.slice(2) :
      phone.startsWith('0') ? '963' + phone.slice(1) : phone.replace(/^\+/, '');
    return '<div class="em-person-a">' +
      `<a class="em-act call" href="tel:${phone}" data-tel="${phone}"><i class="fas fa-phone" aria-hidden="true"></i><span>اتصال</span></a>` +
      `<a class="em-act wa" href="https://wa.me/${international}" target="_blank" rel="noopener"><i class="fab fa-whatsapp" aria-hidden="true"></i> واتساب</a>` +
      `<button class="em-act copy" type="button" data-copy="${phone}"><i class="fas fa-copy" aria-hidden="true"></i><span>نسخ الرقم</span></button>` +
      '</div>';
  }

  function dutyCard(person, available) {
    return `<li class="em-duty${available ? '' : ' em-duty-inactive'}"><div class="em-duty-who"><b>${esc(person.name)}</b>` +
      `<span class="em-duty-cat"><i class="fas fa-hospital" aria-hidden="true"></i> ${esc(person.category)}</span>` +
      `<div class="em-duty-hours"><i class="far fa-clock" aria-hidden="true"></i><bdi class="em-shift-time" dir="ltr">${esc(person.time)}</bdi>` +
      (person.overnight ? '<span>حتى صباح اليوم التالي</span>' : '') + '</div></div>' +
      `<div class="em-remaining" data-starts="${person.starts}" data-ends="${person.ends}"><span></span><bdi></bdi></div>` +
      phoneLinks(available ? validPhone(person.phone) : '', available) + '</li>';
  }

  function dutyStatus(clock, start, end) {
    if (clock < start) return ['', ''];
    if (clock >= end) return ['الحالة', 'انتهت'];
    return ['الوقت المتبقّي', remainingText(end - clock)];
  }

  function volunteerCard(person, active) {
    const phone = validPhone(person.phone);
    return `<li class="em-person"><div class="em-person-n"><b>${esc(person.name)}</b>` +
      (active ? '<span class="em-badge">مناوب الآن</span>' : '') +
      (phone ? `<bdi class="em-num" dir="ltr">${phone}</bdi>` : '') + '</div>' +
      phoneLinks(phone) + '</li>';
  }

  function openDonation(dialog) {
    if (dialog.hasAttribute('open')) return;
    const image = dialog.querySelector('#emDonationQr');
    const qrError = dialog.querySelector('#emDonationQrError');
    // Keep the modal outside the dashboard tab's content-visibility container.
    if (dialog.parentElement !== document.body) document.body.appendChild(dialog);
    if (!image.hasAttribute('src') || !qrError.hidden) {
      qrError.hidden = true;
      image.hidden = false;
      image.src = DONATION.image;
    }
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else {
      dialog.setAttribute('open', '');
      dialog.querySelector('[data-em-close]').focus();
    }
  }

  let lastDuties = '';
  let lastDirectory = '';
  let lastMinute;
  let timer;
  let selectedDate = null;

  function refreshDuties(app, force = false) {
    const now = new Date();
    const minute = Math.floor(now.getTime() / MINUTE_MS);
    if (!force && minute === lastMinute) return;
    lastMinute = minute;
    const clock = localClock(now);
    const preview = selectedDate !== null;
    const people = volunteerAliases(app);
    const live = liveRoster(app, clock, people);
    const date = selectedDate || live.date;
    const duties = preview ? dutiesOnDate(app, date, people) : live.duties;
    const entries = (duties || []).map(duty => ({ duty,
      available: date === live.date && clock.value >= duty.starts && clock.value < duty.ends }));
    const list = document.getElementById('emDutyList');
    const signature = JSON.stringify([clock.date, date, preview, duties === null, entries]);
    if (signature !== lastDuties) {
      lastDuties = signature;
      const dateLabel = document.getElementById('emDutyDate');
      dateLabel.dataset.date = date;
      dateLabel.textContent = dayLabel.format(new Date(date + 'T00:00:00Z'));
      const badge = document.getElementById('emTodayBadge');
      badge.hidden = preview && date !== clock.date;
      badge.textContent = !preview && date !== clock.date ? 'مناوبة مستمرّة' : 'اليوم';
      document.getElementById('emDutyHeading').textContent = preview ? 'المناوبون في هذا اليوم · بتوقيت دمشق' : 'المناوبون الآن · بتوقيت دمشق';
      document.getElementById('emDayToday').hidden = !preview;
      list.innerHTML = entries.map(({duty, available}) => dutyCard(duty, available)).join('');
      const status = document.getElementById('emDutyStatus');
      const message = duties === null ? 'جدول السنة الأولى غير متاح لهذا اليوم.' :
        preview ? 'لا توجد مناوبات للمتطوّعين في هذا اليوم.' : 'لا يوجد متطوّع مناوب الآن.';
      status.hidden = !!entries.length;
      document.getElementById('emDutyMessage').textContent = entries.length ? '' : message;
    }
    const active = new Set((live.duties || []).map(duty => duty.abbr));
    const directory = VOLUNTEERS.map(person => people.get(normAr(person.abbr)));
    const directorySignature = JSON.stringify([directory, [...active]]);
    if (directorySignature !== lastDirectory) {
      lastDirectory = directorySignature;
      document.getElementById('emVolunteerList').innerHTML = directory.map(person => volunteerCard(person, active.has(person.abbr))).join('');
    }
    list.querySelectorAll('[data-ends]').forEach(node => {
      const [label, value] = dutyStatus(clock.value, Number(node.dataset.starts), Number(node.dataset.ends));
      node.style.visibility = label ? '' : 'hidden';
      node.querySelector('span').textContent = label;
      node.querySelector('bdi').textContent = value;
    });
  }

  function render(app) {
    const host = document.getElementById('emergMedsHost');
    if (!host) return;
    if (!document.getElementById('emDutyList')) {
      lastDuties = '';
      lastDirectory = '';
      const paragraphs = MESSAGE.trim().split(/\n\s*\n/).map(text => `<p>${esc(text)}</p>`).join('');
      host.innerHTML = '<div class="section-header"><h2><i class="fas fa-kit-medical" aria-hidden="true"></i> الأدوية الإسعافية</h2>' +
        '<span class="em-sub">مبادرة تطوّعية لتوفير الأدوية الإسعافية من التبرّعات</span></div>' +
        '<section class="em-today" aria-labelledby="emDutyHeading"><div class="em-today-head">' +
        '<button class="em-day-arrow" type="button" data-em-day="-1" aria-label="اليوم السابق" title="اليوم السابق"><i class="fas fa-chevron-right" aria-hidden="true"></i></button>' +
        '<div class="em-today-date"><i class="fas fa-calendar-day" aria-hidden="true"></i> <span id="emDutyDate" aria-live="polite"></span>' +
        '<span class="em-today-badge" id="emTodayBadge">اليوم</span></div>' +
        '<button class="em-day-arrow" type="button" data-em-day="1" aria-label="اليوم التالي" title="اليوم التالي"><i class="fas fa-chevron-left" aria-hidden="true"></i></button>' +
        '<button class="em-day-jump" type="button" data-em-day="today" id="emDayToday" hidden>العودة للمناوبين الآن</button></div>' +
        '<h3 class="em-today-label" id="emDutyHeading"></h3>' +
        '<div class="em-today-empty" id="emDutyStatus" role="status"><i class="fas fa-user-slash" aria-hidden="true"></i><b id="emDutyMessage"></b></div>' +
        '<ul class="em-today-list" id="emDutyList"></ul></section>' +
        '<div class="em-grid"><section class="em-card"><h3><i class="fas fa-user-doctor" aria-hidden="true"></i> المتطوّعون من السنة الأولى</h3>' +
        '<ul class="em-people" id="emVolunteerList"></ul></section>' +
        '<section class="em-card"><h3><i class="fas fa-hand-holding-heart" aria-hidden="true"></i> ادعم المبادرة</h3>' +
        '<p class="em-note">المشروع يُموَّل من تبرّعات الزملاء. كل مبلغ — مهما صغر — يُترجَم دواءً في الإسعاف.</p>' +
        `<div class="em-via"><i class="fas fa-wallet" aria-hidden="true"></i> التبرّع عبر <b>${esc(DONATION.via)}</b></div>` +
        '<button class="em-btn p" type="button" data-em-donate><i class="fas fa-qrcode" aria-hidden="true"></i> تبرّع — الرمز والكود</button>' +
        '<h3 class="em-site-heading"><i class="fas fa-globe" aria-hidden="true"></i> موقع المبادرة</h3>' +
        `<a class="em-btn" href="${SITE}" target="_blank" rel="noopener"><i class="fas fa-up-right-from-square" aria-hidden="true"></i> افتح موقع المبادرة</a>` +
        '<p class="em-vpn"><i class="fas fa-shield-halved" aria-hidden="true"></i><span>فتح موقع المبادرة من داخل سوريا يحتاج إلى VPN.</span></p></section></div>' +
        '<section class="em-card em-msg"><h3><i class="fas fa-envelope-open-text" aria-hidden="true"></i> رسالة من المشرفين</h3>' +
        `<div class="em-msg-body" id="emMsgBody">${paragraphs}</div>` +
        '<button type="button" class="em-more" data-em-more aria-controls="emMsgBody" aria-expanded="false">' +
        '<i class="fas fa-chevron-down" aria-hidden="true"></i><span>اقرأ الرسالة كاملة</span></button></section>' +
        '<dialog class="em-modal-box" id="emDonation" aria-labelledby="emDonationTitle">' +
        '<button class="em-modal-x" type="button" data-em-close aria-label="إغلاق" autofocus>&times;</button>' +
        `<h3 id="emDonationTitle"><i class="fas fa-hand-holding-heart" aria-hidden="true"></i> ${esc(DONATION.label)}</h3>` +
        `<div class="em-via"><i class="fas fa-wallet" aria-hidden="true"></i> التبرّع عبر <b>${esc(DONATION.via)}</b></div>` +
        `<p class="em-owner">باسم <b>${esc(DONATION.owner)}</b></p>` +
        `<a class="em-qr" href="${DONATION.image}"><img id="emDonationQr" width="966" height="1280" alt="رمز QR لمحفظة التبرّع عبر شام كاش"></a>` +
        '<p class="em-note" id="emDonationQrError" role="status" hidden>تعذّر عرض رمز التبرّع. يمكنك نسخ كود المحفظة أدناه.</p>' +
        '<p class="em-code-label">كود المحفظة</p>' +
        `<div class="em-code-row"><code dir="ltr">${esc(DONATION.code)}</code>` +
        `<button class="em-btn p sm" type="button" data-copy="${esc(DONATION.code)}"><i class="fas fa-copy" aria-hidden="true"></i><span>نسخ</span></button></div>` +
        '<p class="em-note em-copy-hint">إذا لم يقرأ التطبيق الرمز، انسخ الكود وألصقه فيه.</p></dialog>';
      const dialog = document.getElementById('emDonation');
      const qr = dialog.querySelector('#emDonationQr');
      qr.addEventListener('error', () => {
        qr.hidden = true;
        dialog.querySelector('#emDonationQrError').hidden = false;
      });
      const restoreDonation = () => {
        host.appendChild(dialog);
        host.querySelector('[data-em-donate]')?.focus();
      };
      dialog.addEventListener('close', restoreDonation);
      dialog.addEventListener('click', event => {
        const button = event.target.closest('button[data-copy]');
        if (button) copyNumber(button, button.dataset.copy);
        if (event.target.closest('[data-em-close]')) {
          if (typeof dialog.close === 'function') dialog.close();
          else {
            dialog.removeAttribute('open');
            restoreDonation();
          }
        }
      });
      host.addEventListener('click', event => {
        const button = event.target.closest('button[data-copy]');
        if (button) copyNumber(button, button.dataset.copy);
        const call = event.target.closest('a[data-tel]');
        if (call && !canDial()) {
          event.preventDefault();
          copyNumber(call, call.dataset.tel, 'نُسخ — اتصل من هاتفك');
        }
        const more = event.target.closest('button[data-em-more]');
        if (more) {
          const open = document.getElementById('emMsgBody').classList.toggle('open');
          more.setAttribute('aria-expanded', String(open));
          more.querySelector('span').textContent = open ? 'اطوِ الرسالة' : 'اقرأ الرسالة كاملة';
        }
        if (event.target.closest('button[data-em-donate]')) openDonation(dialog);
        const day = event.target.closest('button[data-em-day]');
        if (day) {
          if (day.dataset.emDay === 'today') {
            selectedDate = null;
            host.querySelector('[data-em-day="-1"]').focus();
          } else {
            const current = document.getElementById('emDutyDate').dataset.date;
            selectedDate = AUH.dates.addDays(current, Number(day.dataset.emDay));
          }
          refreshDuties(app, true);
        }
      });
    }
    refreshDuties(app, true);
    if (timer) clearInterval(timer);
    timer = setInterval(() => {
      if (app.activeTab !== 'emergmeds') { clearInterval(timer); timer = null; return; }
      refreshDuties(app);
    }, 1000);
  }

  function isVolunteer(name, abbr) {
    return VOLUNTEERS.some(volunteer =>
      AUH.text.exactNameMatch(volunteer.name, name) || AUH.text.exactNameMatch(volunteer.abbr, abbr));
  }

  AUH.views.emergMeds = { render, isVolunteer };
})(typeof window !== 'undefined' ? window : globalThis);
