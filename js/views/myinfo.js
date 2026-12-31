/**
 * معلوماتي — the personal card: identity, cumulative counters, on-call
 * distribution, evaluation, rotation, the month calendar and the on-call list.
 */
(function (global) {
  'use strict';

  const AUH = global.AUH;
  const { normAr, splitNames, escapeHtml, exactNameMatch, smartSearch } = AUH.text;
  const { getDayName, getDayIndex, extractDate, daysSinceDate, nowStamp, formatDisplayDate } = AUH.dates;
  const { isJoined, getStatusBadgeClass } = AUH.status;
  const { mcn, showToast } = AUH.ui;
  const AM = AUH.constants.MONTH_NAMES;


  const residentKey = person => normAr(person.abbr || person.name);
  const sameResident = (first, second) => first.abbr && second.abbr
    ? exactNameMatch(first.abbr, second.abbr)
    : exactNameMatch(first.name, second.name);

  function emergencyPeriod(label) {
    return label === 'ليلي' ? 'ليلي' : 'نهاري';
  }

  function followingMonth(month) {
    const [year, number] = month.split('-').map(Number);
    return new Date(Date.UTC(year, number, 1)).toISOString().slice(0, 7);
  }

  AUH.views.myInfo = {

  searchMe(term) {
    const t = term.toLowerCase().trim();
    const rl = document.getElementById('searchResultsList');
    const rd = document.getElementById('myInfoResult');

    if (t.length < 1) {
      rl.innerHTML = '';
      rd.classList.remove('show');
      return;
    }

    const mt = this.res.filter(r => smartSearch(r.name + ' ' + r.abbr, t));
    if (!mt.length) {
      rl.innerHTML = '<div class="no-results"><i class="fas fa-magnifying-glass"></i> لا يوجد نتائج مطابقة.</div>';
      rd.classList.remove('show');
      return;
    }

    if (mt.length === 1) {
      rl.innerHTML = '';
      this.showMe(mt[0]);
    } else {
      this._sm = mt;
      rl.innerHTML = mt
        .map((m, i) => `<div class="search-result-item" onclick="app.selectMe(${i})"><span><strong>${m.name}</strong> (${m.abbr})</span><span style="color:var(--primary);">${m.spec}</span></div>`)
        .join('');
      rd.classList.remove('show');
    }
  },

  selectMe(i) {
    if (this._sm && this._sm[i]) {
      document.getElementById('searchResultsList').innerHTML = '';
      this.showMe(this._sm[i]);
    }
  },

  buildOncallCategoryBreakdown(list) {
    const counts = {};
    (list || []).forEach(o => {
      counts[o.cat] = (counts[o.cat] || 0) + 1;
    });
    return Object.entries(counts).sort((a, b) => b[1] - a[1]);
  },

  renderMyInfoMonthBreakdown() {
    if (!this.currentMyInfoOncallStats) return '';

    const target = this.currentMyInfoOncallStats.monthTotal || [];
    const title = 'توزيع مناوبات هذا الشهر';
    if (!target.length) {
      return `<div class="myinfo-breakdown-box"><h4><i class="fas fa-chart-pie"></i> ${title}</h4><p>لا توجد بيانات لعرض التوزيع.</p></div>`;
    }

    return `<div class="myinfo-breakdown-box"><h4><i class="fas fa-chart-pie"></i> ${title}</h4><div class="myinfo-breakdown-grid">${target
      .map(([type, count]) => `<div class="myinfo-breakdown-item"><span>${type}</span><strong>${count}</strong></div>`)
      .join('')}</div></div>`;
  },

  /** Moves to the previous/next month that actually has on-calls. */
  stepMyInfoMonth(delta) {
    if (!this.currentMyInfo) return;
    const select = document.getElementById('myInfoMonthSelect');
    if (!select) return;
    const months = Array.from(select.options).map(o => o.value);
    const index = months.indexOf(this.myInfoMonthKey);
    const next = months[Math.min(months.length - 1, Math.max(0, (index < 0 ? 0 : index) + delta))];
    if (next && next !== this.myInfoMonthKey) this.setMyInfoMonth(next);
  },

  setMyInfoMonth(key) {
    if (!this.currentMyInfo || !key) return;
    this.myInfoMonthKey = key;
    this.myInfoMonthPinned = true;   // اختيارٌ صريح — لا يُبطله الانتقالُ التلقائي
    this.showMe(this.currentMyInfo, { keepScroll: true });
  },

  /**
   * العطل الرسمية — the holidays panel under the on-call section.
   * Shows this month's holidays first, then what is coming next, and flags the
   * ones the resident is actually on call for (those pay holiday hours).
   */
  renderMyInfoHolidays(monthOncalls) {
    // Shown only when the selected month actually contains an official holiday —
    // an empty "no holidays this month" panel on every card is just noise.
    const monthHolidays = this.getHolidaysInMonth(this.myInfoMonthKey);
    if (!monthHolidays.length) return '';
    const upcoming = this.holidaysModel.upcoming(this.today, 3).filter(h => !monthHolidays.some(m => m.date === h.date));

    const onCallDates = new Set((monthOncalls || []).map(o => o.date));

    const card = (holiday, muted) => {
      const isPast = holiday.date < this.today;
      const isToday = holiday.date === this.today;
      const onCall = onCallDates.has(holiday.date);
      const badges =
        (isToday ? '<span class="holiday-chip today">اليوم</span>' : '') +
        (onCall ? '<span class="holiday-chip oncall"><i class="fas fa-user-doctor"></i> لديك مناوبة</span>' : '') +
        (isPast && !isToday ? '<span class="holiday-chip past">مضت</span>' : '');

      return (
        `<div class="holiday-item${muted ? ' upcoming' : ''}${isPast && !isToday ? ' is-past' : ''}${onCall ? ' has-oncall' : ''}">` +
          `<div class="holiday-icon"><i class="fas fa-star"></i></div>` +
          `<div class="holiday-body">` +
            `<div class="holiday-name">${escapeHtml(holiday.name)}</div>` +
            `<div class="holiday-date"><span dir="ltr">${escapeHtml(holiday.date)}</span> · ${escapeHtml(holiday.day || getDayName(holiday.date))}</div>` +
          `</div>` +
          `<div class="holiday-chips">${badges}</div>` +
        `</div>`
      );
    };

    const monthPart = `<div class="holiday-list">${monthHolidays.map(h => card(h, false)).join('')}</div>`;

    const upcomingPart = upcoming.length
      ? `<div class="holiday-subtitle"><i class="fas fa-forward"></i> العطل القادمة</div>` +
        `<div class="holiday-list">${upcoming.map(h => card(h, true)).join('')}</div>`
      : '';

    return (
      `<div class="collapsible-section holidays-section"><button class="collapsible-btn open" onclick="toggleCollapsible(this)">` +
        `<span><i class="fas fa-star"></i> العطل الرسمية (${monthHolidays.length})</span><i class="fas fa-chevron-down"></i></button>` +
        `<div class="collapsible-content show">${monthPart}${upcomingPart}` +
        `<div class="holiday-note"><i class="fas fa-circle-info"></i> مناوبات هذه الأيام تُحسب بتوقيت ومدة العطلة تلقائياً.</div>` +
        `</div></div>`
    );
  },

  renderMyInfoMonthCalendar(monthOncalls, monthKey) {
    const parts = String(monthKey || this.today.slice(0, 7)).split('-');
    const yr = parseInt(parts[0], 10);
    const mo = parseInt(parts[1], 10) - 1;
    const dim = new Date(yr, mo + 1, 0).getDate();
    const fd = new Date(yr, mo, 1).getDay();
    const afd = fd === 0 ? 6 : fd - 1;
    const dns = ['اثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة', 'سبت', 'أحد'];

    const byDate = {};
    const volunteerDates = new Set();
    (monthOncalls || []).forEach(o => {
      if (o.isVolunteerDuty) volunteerDates.add(o.date);
      if (!byDate[o.date]) byDate[o.date] = [];
      if (!byDate[o.date].includes(o.cat)) byDate[o.date].push(o.cat);
    });

    let h = `<div class="myinfo-month-calendar"><div class="calendar-header"><h3><i class="fas fa-calendar-days"></i> رزنامة مناوبات ${AM[mo]}</h3></div><div class="calendar-grid">`;
    dns.forEach((d, i) => {
      h += `<div class="calendar-day-header${i === 4 || i === 5 ? ' weekend' : ''}">${d}</div>`;
    });

    for (let i = 0; i < afd; i++) h += '<div class="calendar-day empty"></div>';

    for (let day = 1; day <= dim; day++) {
      const ds = `${yr}-${String(mo + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const d = new Date(yr, mo, day);
      const di = d.getDay();
      const isToday = ds === this.today;
      const isPast = ds < this.today;
      const cats = byDate[ds] || [];
      const hasOncall = cats.length > 0;

      const holidayName = this.getHolidayName(ds);

      let cls = 'calendar-day';
      if (isToday) cls += ' today';
      if (isPast && !isToday) cls += ' past-day';
      if (di === 5 || di === 6) cls += ' weekend';
      if (holidayName) cls += ' official-holiday';
      if (hasOncall) cls += ' has-oncall';

      // Dot indicators instead of text labels
      let dotsHtml = '';
      if (hasOncall) {
        const dotColors = ['#2f7d5c', '#1b3a5c', '#d4a24c', '#c06b4a', '#4f9d7a'];
        const maxDots = Math.min(cats.length, 4);
        dotsHtml = '<div class="calendar-day-dots">';
        for (let ci = 0; ci < maxDots; ci++) {
          dotsHtml += `<span class="calendar-day-dot" style="background:${dotColors[ci % dotColors.length]}"></span>`;
        }
        if (cats.length > 4) {
          dotsHtml += `<span class="calendar-day-dot-more">+${cats.length - 4}</span>`;
        }
        dotsHtml += '</div>';
      }

      const click = hasOncall ? `onclick="app.focusMyInfoOncallDate('${ds}')"` : '';
      const volunteerMark = volunteerDates.has(ds) ? this.volunteerDutyMark(true) : '';
      const tip = [holidayName, cats.join('، '), volunteerMark && 'مناوبة تطوعية'].filter(Boolean).join(' — ');
      const datatipAttr = tip ? `data-tip="${this.escapeHtml(tip)}" title="${this.escapeHtml(tip)}"` : '';
      const holidayMark = holidayName ? `<span class="calendar-holiday-star"><i class="fas fa-star"></i></span>` : '';
      h += `<div class="${cls}${this.myInfoFocusedOncallDate === ds ? ' selected-day' : ''}" data-date="${ds}" ${click} ${datatipAttr}>${day}${holidayMark}${volunteerMark}${AUH.views.layout.calendarDateEmblem(ds)}${dotsHtml}</div>`;
    }

    h += '</div></div>';
    return h;
  },

  focusMyInfoOncallDate(dateIso) {
    this.myInfoFocusedOncallDate = dateIso;
    document.querySelectorAll('#myInfoContent .calendar-day[data-date]').forEach(day => {
      day.classList.toggle('selected-day', day.getAttribute('data-date') === dateIso);
    });

    const rows = Array.from(document.querySelectorAll('#myInfoOncallsList .oncall-info-row'));
    if (!rows.length) return;

    const matches = rows.filter(r => r.getAttribute('data-oncall-date') === dateIso);
    if (!matches.length) {
      showToast('لا توجد بطاقة مناوبة لهذا اليوم في القائمة الحالية.');
      return;
    }

    rows.forEach(r => r.classList.remove('myinfo-row-focus'));
    matches.forEach(r => r.classList.add('myinfo-row-focus'));
    matches[0].scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => matches.forEach(r => r.classList.remove('myinfo-row-focus')), 1900);
  },

  /**
   * Year-2 colleagues on the same date, for a Year-1 category.
   * Category names are compared Arabic-normalized against the mapping in
   * domain/oncall-schedule.js, so a renamed/re-spaced Year-2 column still matches.
   */
  getYear2ColleaguesForDate(dateIso, year1Category) {
    const targets = AUH.domain.oncallSchedule.year2CategoriesFor(year1Category).map(normAr);
    if (!targets.length || !this.oncHeaders2.length) return [];

    const row = this.oncall2Model.getRow(dateIso);
    if (!row) return [];

    const names = [];
    for (let col = 2; col < this.oncHeaders2.length; col++) {
      const category = normAr(this.oncHeaders2[col] || '');
      if (!category || !targets.includes(category)) continue;
      splitNames((row.row[col] || '').trim()).forEach(n => {
        if (n && !names.includes(n)) names.push(n);
      });
    }
    return names;
  },

  getMyInfoDoorDuty(category, categories) {
    const internal = normAr(category).match(/^(?:اسعاف )?داخلي (نهاري|صباحي|ليلي)$/);
    if (!internal) return null;
    const period = emergencyPeriod(internal[1]);
    const people = new Map();
    for (const [label, assigned] of Object.entries(categories)) {
      const door = normAr(label).match(/^(?:اسعاف )?باب (نهاري|صباحي|ليلي)$/);
      if (!door || emergencyPeriod(door[1]) !== period) continue;
      for (const person of assigned) people.set(residentKey(person), person);
    }
    return people.size ? { period, people: [...people.values()] } : null;
  },

  buildMyInfoSharedDuties(resident, cohort, duties, excludeInternal = false) {
    const byResident = new Map(cohort.filter(person => !sameResident(person, resident)).map(person =>
      [residentKey(person), { name: person.name, abbr: person.abbr, duties: new Map(), upcoming: new Map() }]));
    const month = this.today.slice(0, 7);
    const nextMonth = followingMonth(month);
    for (const duty of duties) {
      if (excludeInternal && /^(?:اسعاف )?داخلي (?:نهاري|صباحي|ليلي)$/.test(normAr(duty.cat))) continue;
      const completed = duty.isVolunteerDuty || duty.date < this.today;
      if (!completed && ![month, nextMonth].includes(duty.date.slice(0, 7))) continue;
      const key = duty.date + ':' + normAr(duty.cat);
      for (const colleague of duty.colleagues) {
        const person = byResident.get(residentKey(colleague));
        if (person) person[completed ? 'duties' : 'upcoming'].set(key, { date: duty.date, category: duty.cat });
      }
    }

    const colleagues = [...byResident.values()].map(person => ({
      ...person,
      duties: [...person.duties.values()].sort((a, b) => b.date.localeCompare(a.date)),
      upcoming: [...person.upcoming.values()].sort((a, b) => a.date.localeCompare(b.date))
    })).sort((a, b) => b.duties.length - a.duties.length || a.name.localeCompare(b.name, 'ar'));
    const upcomingFor = key => colleagues.map(person => ({
      ...person,
      upcoming: person.upcoming.filter(duty => duty.date.startsWith(key)),
      isNew: !person.duties.length && !person.upcoming.some(duty => duty.date.slice(0, 7) < key)
    })).filter(person => person.upcoming.length).sort((a, b) =>
      a.upcoming[0].date.localeCompare(b.upcoming[0].date) || a.name.localeCompare(b.name, 'ar'));
    const shared = colleagues.filter(person => person.duties.length > 0).length;
    const percentage = colleagues.length ? Math.round(1000 * shared / colleagues.length) / 10 : 0;
    return { colleagues, upcoming: upcomingFor(month), nextUpcoming: upcomingFor(nextMonth), shared, percentage };
  },

  filterMyInfoSharedDuties(input) {
    const panel = input.closest('.myinfo-shared');
    for (const group of panel.querySelectorAll('.myinfo-shared-group')) {
      let shown = 0;
      for (const row of group.querySelectorAll('[data-colleague]')) {
        row.hidden = !smartSearch(row.dataset.colleague, input.value);
        if (!row.hidden) shown++;
      }
      group.querySelector('[data-colleague-no-match]').hidden =
        shown > 0 || !group.querySelector('[data-colleague]');
    }
  },

  renderMyInfoSharedDuties(resident, cohort, duties, previousPanel) {
    const excludeInternal = previousPanel?.querySelector('#myInfoExcludeInternal')?.checked || false;
    const { colleagues, upcoming, nextUpcoming, shared, percentage } =
      this.buildMyInfoSharedDuties(resident, cohort, duties, excludeInternal);
    if (!colleagues.length) return '';
    const row = (person, entries, isNew = false) => `<details class="myinfo-shared-person${isNew ? ' myinfo-new-colleague' : ''}" data-colleague="${escapeHtml(person.name + ' ' + (person.abbr || ''))}">
      <summary><span>${escapeHtml(person.name)}${isNew ? ' <span class="myinfo-new-colleague-label">أول مناوبة مشتركة</span>' : ''}</span><span class="count-badge">${entries.length}</span><i class="fas fa-chevron-down" aria-hidden="true"></i></summary>
      ${entries.length ? `<ul>${entries.map(duty => `<li>
        <time datetime="${escapeHtml(duty.date)}" dir="ltr">${escapeHtml(formatDisplayDate(duty.date))}</time>
        <span>${escapeHtml(duty.category)}</span>
      </li>`).join('')}</ul>` : '<p>لا توجد مناوبات مشتركة.</p>'}
    </details>`;
    const pastRows = colleagues.map(person => row(person, person.duties)).join('');
    const search = previousPanel?.querySelector('#myInfoColleagueSearch')?.value || '';
    const month = this.today.slice(0, 7);
    const upcomingSection = (people, key) => {
      const [year, number] = key.split('-');
      return `<section class="myinfo-shared-group">
        <h4>الزملاء في المناوبات القادمة · ${AM[Number(number) - 1]} ${year}</h4>
        ${people.length ? `<div class="myinfo-shared-list">${people.map(person => row(person, person.upcoming, person.isNew)).join('')}</div>`
          : '<p>لا توجد مناوبات مشتركة قادمة لهذا الشهر.</p>'}
        <p data-colleague-no-match hidden>لا يوجد زملاء مطابقون للبحث.</p>
      </section>`;
    };

    return `<details class="collapsible-section myinfo-shared"${previousPanel?.open ? ' open' : ''}>
      <summary class="collapsible-btn">
        <span><i class="fas fa-users" aria-hidden="true"></i> الأشخاص الذين ناوبت معهم</span>
        <bdi class="count-badge" dir="ltr">${percentage}%</bdi>
        <i class="fas fa-chevron-down" aria-hidden="true"></i>
      </summary>
      <div class="myinfo-shared-body">
        <label class="myinfo-colleague-search" for="myInfoColleagueSearch"><i class="fas fa-search" aria-hidden="true"></i>
          <input type="search" id="myInfoColleagueSearch" aria-label="ابحث باسم الزميل أو اختصاره" placeholder="ابحث باسم الزميل أو اختصاره" value="${escapeHtml(search)}">
        </label>
        <label class="myinfo-colleague-filter"><input type="checkbox" id="myInfoExcludeInternal"${excludeInternal ? ' checked' : ''}>
          استبعاد الإسعاف الداخلي النهاري والليلي
        </label>
        ${upcomingSection(upcoming, month)}
        ${upcomingSection(nextUpcoming, followingMonth(month))}
        <section class="myinfo-shared-group">
          <h4>المناوبات المشتركة السابقة</h4>
          <p>ناوبت مع <strong>${shared}</strong> من أصل <strong>${colleagues.length}</strong> زميلاً في الدفعة.</p>
          <div class="myinfo-shared-list">${pastRows}</div>
          <p data-colleague-no-match hidden>لا يوجد زملاء مطابقون للبحث.</p>
        </section>
      </div>
    </details>`;
  },

  wireMyInfoSharedDuties(container, resident, cohort, duties) {
    const panel = container.querySelector('.myinfo-shared');
    if (!panel) return;
    const search = panel.querySelector('#myInfoColleagueSearch');
    const filter = panel.querySelector('#myInfoExcludeInternal');
    search.addEventListener('input', () => this.filterMyInfoSharedDuties(search));
    if (search.value) this.filterMyInfoSharedDuties(search);
    filter.addEventListener('change', () => {
      panel.outerHTML = this.renderMyInfoSharedDuties(resident, cohort, duties, panel);
      this.wireMyInfoSharedDuties(container, resident, cohort, duties);
      container.querySelector('#myInfoExcludeInternal')?.focus({ preventScroll: true });
    });
  },

  showMe(r, options) {
    const opts = options || {};
    const keepScroll = opts.keepScroll ? window.scrollY : null;
    const rd = document.getElementById('myInfoResult');
    if (!rd) return;

    const ok = isJoined(r.st);
    const previousShared = this.currentMyInfo && sameResident(this.currentMyInfo, r)
      ? rd.querySelector('.myinfo-shared') : null;
    this.currentMyInfo = r;

    const allOncalls = [];
    const yearId = this.yearForTab('myinfo');
    const isFirstYear = yearId === 1;
    const doctorStats = this.getDoctorStatsForResident(r.name, r.abbr);
    const volunteersFor = date => isFirstYear ? this.getCompletedVolunteerDuties(date) : [];
    const colleaguesFor = (assigned, date, category) => {
      const volunteers = volunteersFor(date).filter(duty => normAr(duty.category) === normAr(category));
      return [...new Map([...assigned, ...volunteers].filter(person => !sameResident(person, r))
        .map(person => [residentKey(person), person])).values()];
    };
    for (const onc of this.oncRows) {
      let categories;
      for (let col = 2; col < this.oncHeaders.length; col++) {
        const cc = (onc.row[col] || '').trim();
        if (!cc) continue;
        const names = splitNames(cc);
        if (!names.length) continue;

        const found = names.some(n => exactNameMatch(n, r.abbr) || exactNameMatch(n, r.name));
        if (!found) continue;

        const cn = this.oncHeaders[col] || 'أخرى';
        categories ??= this.buildOncallCategoriesForDate(onc.date, [onc], this.oncHeaders, yearId);
        const assigned = categories[cn] || [];
        const colleagues = colleaguesFor(assigned, onc.date, cn);
        let team = 0;
        if (this.teamedCategory(cn, isFirstYear) && /نهاري|صباحي|ليلي/.test(normAr(cn))) {
          const teams = this.splitIntoTeams(assigned, cn);
          team = teams.findIndex(members => members.some(person => sameResident(person, r))) + 1;
        }

        const schedule = this.getCategorySchedule(cn, onc.date);
        const year2Colleagues = this.getYear2ColleaguesForDate(onc.date, cn);
        allOncalls.push({
          date: onc.date,
          day: onc.day || getDayName(onc.date),
          dayIdx: getDayIndex(onc.date),
          cat: cn,
          team,
          colleagues,
          doorDuty: this.getMyInfoDoorDuty(cn, categories),
          year2Colleagues,
          schedule
        });
      }
    }

    if (isFirstYear) {
      const dates = new Set((doctorStats?.assignments || []).filter(duty => duty.isVolunteerDuty).map(duty => duty.date));
      for (const date of dates) {
        const personal = volunteersFor(date).filter(person => sameResident(person, r));
        if (!personal.length) continue;
        const categories = this.buildOncallCategoriesForDate(date, this.oncRows, this.oncHeaders, yearId);
        for (const duty of personal) {
          const category = duty.category;
          const official = Object.entries(categories).find(([label]) => normAr(label) === normAr(category))?.[1] || [];
          if (official.some(person => sameResident(person, r))) continue;
          allOncalls.push({
            date, cat: category, day: getDayName(date), dayIdx: getDayIndex(date),
            isVolunteerDuty: true, colleagues: colleaguesFor(official, date, category),
            doorDuty: this.getMyInfoDoorDuty(category, categories),
            year2Colleagues: this.getYear2ColleaguesForDate(date, category),
            schedule: this.getCategorySchedule(category, date)
          });
        }
      }
    }

    allOncalls.sort((a, b) => a.date.localeCompare(b.date));

    const firstOncallDate = allOncalls.length ? allOncalls[0].date : '-';
    const lastOncallDate = allOncalls.length ? allOncalls[allOncalls.length - 1].date : '-';

    const oncallMonths = [...new Set(allOncalls.map(o => o.date.slice(0, 7)))].sort();
    // الشهرُ المعروض: أحدثُ شهرٍ موجودٍ في ورقة المناوبات — لا شهرُ اليوم.
    // فحين يُضاف شهرٌ جديد إلى Sheet تنتقل البطاقةُ إليه من تلقاء نفسها.
    // ولا يُلغى هذا إلا إن اختار المستخدمُ شهراً بنفسه (myInfoMonthPinned).
    const newestMonth = oncallMonths[oncallMonths.length - 1] || this.today.slice(0, 7);
    if (!this.myInfoMonthPinned || !oncallMonths.includes(this.myInfoMonthKey)) {
      this.myInfoMonthKey = newestMonth;
    }

    const monthOncalls = allOncalls.filter(o => o.date.slice(0, 7) === this.myInfoMonthKey).sort((a, b) => a.date.localeCompare(b.date));

    // What the PNG exports render from (see views/capture-layouts.js).
    this._myInfoExport = { resident: r, monthKey: this.myInfoMonthKey, monthOncalls, allOncalls };
    const monthDone = monthOncalls.filter(o => o.isVolunteerDuty || o.date < this.today);
    const monthRemaining = monthOncalls.filter(o => !o.isVolunteerDuty && o.date >= this.today);
    const visibleCounts = {};
    monthOncalls.forEach(o => {
      visibleCounts[o.cat] = (visibleCounts[o.cat] || 0) + 1;
    });
    const totVisible = monthOncalls.length;

    this.currentMyInfoOncallStats = {
      monthTotal: this.buildOncallCategoryBreakdown(monthOncalls),
      monthDone: this.buildOncallCategoryBreakdown(monthDone),
      monthRemaining: this.buildOncallCategoryBreakdown(monthRemaining)
    };

    const ts = nowStamp();

    const evalInfo = this.getEvalForResident(r.name, r.abbr);
    const cumDetails = this.buildOncallCategoryBreakdown(allOncalls);
    const catDates = doctorStats?.catDates || {};
    const joinDateIso = extractDate(r.join) || extractDate(doctorStats?.join) || '';
    const joinDays = daysSinceDate(joinDateIso);
    const miUid = (r.abbr || r.name || '').replace(/[^a-zA-Z0-9أ-ي]/g, '_');

    if (!monthOncalls.find(o => o.date === this.myInfoFocusedOncallDate)) {
      this.myInfoFocusedOncallDate = monthOncalls[0]?.date || '';
    }

    const cumTotal = doctorStats?.total ?? allOncalls.length;
    const holidayCount = doctorStats?.holiday ?? 0;
    const doneTotal = doctorStats?.completed ?? allOncalls.filter(o => o.date < this.today).length;
    const remainingCount = doctorStats?.remaining ?? 0;

    let h = `<div id="myInfoContent" style="padding:8px;"><div class="myinfo-profile-head"><div class="myinfo-heading-row"><h3><i class="fas fa-user"></i> ${r.name}</h3><span class="myinfo-heading-abbr">(${this.escapeHtml(r.abbr || '-')})</span><span class="myinfo-heading-seq">#${this.escapeHtml(String(r.seq || '-'))}</span></div></div><div class="myinfo-top-stats myinfo-top-stats-3"><div class="cumulative-box myinfo-static-stat" style="margin:0;"><div class="cum-num">${this.formatNumDisplay(cumTotal)}</div><div class="cum-lbl">المناوبات التراكمية</div><div class="cum-sub"><i class="fas fa-umbrella-beach"></i> منها عطل: ${this.formatNumDisplay(holidayCount)}</div>${this.dutyAdjustmentBadgesHtml(doctorStats)}</div><div class="cumulative-box myinfo-static-stat" style="margin:0;"><div class="cum-num">${this.formatNumDisplay(doneTotal)}</div><div class="cum-lbl">المناوبات التي تمّت</div><div class="cum-sub">متبقية: ${this.formatNumDisplay(remainingCount)}</div></div><div class="cumulative-box myinfo-static-stat" style="margin:0;"><div class="cum-num">${joinDays ?? 0}</div><div class="cum-lbl">عدد الأيام منذ الالتحاق</div></div></div><div class="myinfo-breakdown-box"><h4><i class="fas fa-list"></i> توزيع المناوبات التراكمية</h4>${cumDetails.length ? `<div class="myinfo-breakdown-grid">${cumDetails.map(([k, v], idx) => {
      const dates = (catDates[k] || []).slice().sort();
      const detId = `miCatDates-${miUid}-${idx}`;
      return `<button type="button" class="myinfo-breakdown-item" onclick="toggleCollapsible(this)"><span>${this.escapeHtml(k)}</span><strong>${v}</strong></button><div class="collapsible-content myinfo-breakdown-detail" id="${detId}">${dates.length ? dates.map(d => `<span class="dsc-detail-chip">${d}</span>`).join('') : '<span class="dsc-detail-empty">لا توجد تواريخ</span>'}</div>`;
    }).join('')}</div>` : '<p>لا توجد بيانات لعرض التوزيع.</p>'}</div>`;

    h += `<div class="collapsible-section"><button class="collapsible-btn" onclick="toggleCollapsible(this)"><span><i class="fas fa-circle-info"></i> معلومات إضافية</span><i class="fas fa-chevron-down"></i></button><div class="collapsible-content"><div class="info-grid"><div class="info-item"><div class="info-label">الاسم</div><div class="info-value">${r.name}</div></div><div class="info-item"><div class="info-label">الاختصار</div><div class="info-value">${r.abbr || '-'}</div></div><div class="info-item"><div class="info-label">الرقم التسلسلي</div><div class="info-value">#${r.seq || '-'}</div></div><div class="info-item"><div class="info-label">الاختصاص</div><div class="info-value">${r.spec}</div></div><div class="info-item"><div class="info-label">الهاتف</div><div class="info-value"><span dir="ltr">${r.phone}</span> <button class="copy-btn" onclick="copyPhone('${r.phone}',this)"><i class="fas fa-copy"></i></button></div></div><div class="info-item"><div class="info-label">تاريخ الالتحاق</div><div class="info-value">${formatDisplayDate(r.join) || '-'}</div></div><div class="info-item"><div class="info-label">الحالة</div><div class="info-value"><span class="status-badge ${ok ? 'status-joined' : getStatusBadgeClass(r.st)}">${ok ? '<i class="fas fa-circle-check"></i>' : '<i class="fas fa-hourglass-half"></i>'} ${r.st || 'غير محدد'}</span></div></div></div></div></div>`;

    if (evalInfo) {
      h += `<div class="collapsible-section"><button class="collapsible-btn" onclick="toggleCollapsible(this)"><span><i class="fas fa-chart-line"></i> التقييم السنوي</span><i class="fas fa-chevron-down"></i></button><div class="collapsible-content"><div class="info-grid">`;
      for (const skill of evalInfo.skills) h += `<div class="info-item"><div class="info-label">${skill.label}</div><div class="info-value">${skill.value}</div></div>`;
      h += `</div>`;
      if (evalInfo.praise && evalInfo.praise.trim()) h += `<div style="margin-top:10px;padding:10px 14px;background:var(--primary-soft);border-radius:10px;border-inline-start:4px solid var(--primary);"><strong style="color:var(--primary);"><i class="fas fa-star"></i> الثناءات:</strong><br><span style="font-weight:600;color:var(--primary);">${evalInfo.praise}</span></div>`;
      if (evalInfo.penalty && evalInfo.penalty.trim()) h += `<div style="margin-top:6px;padding:10px 14px;background:var(--signal-soft);border-radius:10px;border-inline-start:4px solid var(--signal);"><strong style="color:var(--signal);"><i class="fas fa-triangle-exclamation"></i> العقوبات:</strong><br><span style="font-weight:600;color:var(--signal);">${evalInfo.penalty}</span></div>`;
      h += `<div class="stat-card" style="margin-top:10px;"><div class="stat-num">${evalInfo.total}</div><div class="stat-lbl">المحصلة الاجمالية</div></div></div></div>`;
    }

    if (doctorStats) {
      h += `<div class="collapsible-section"><button class="collapsible-btn" onclick="toggleCollapsible(this)"><span><i class="fas fa-chart-column"></i> احصائيات المناوبات</span><i class="fas fa-chevron-down"></i></button><div class="collapsible-content"><div class="myinfo-stat-card-wrap">${this.doctorStatCardHtml(doctorStats)}</div></div></div>`;
    }

    const allMonths = this.getAllShiftMonths();
    const cm = this.getPreferredShiftMonth();
    h += `<div class="collapsible-section"><button class="collapsible-btn open" onclick="toggleCollapsible(this)"><span><i class="fas fa-clipboard-list"></i> الفرز</span><i class="fas fa-chevron-down"></i></button><div class="collapsible-content show">`;
    if (allMonths.length > 0) {
      h += `<div style="margin-bottom:12px;"><select class="month-selector" id="myInfoShiftMonth" onchange="app.updateMyInfoShift('${r.name.replace(/'/g, "\\'")}', '${r.abbr.replace(/'/g, "\\'")}')">${allMonths.map(m => `<option value="${m.key}"${m.key === cm ? ' selected' : ''}>${AM[m.month - 1]} ${m.year}</option>`).join('')}</select></div><div id="myInfoShiftContent"></div>`;
    } else {
      h += '<p style="color:var(--text-secondary);">لا توجد بيانات فروز.</p>';
    }
    h += '</div></div>';

    h += `<div class="collapsible-section"><button class="collapsible-btn open" onclick="toggleCollapsible(this)"><span><i class="fas fa-calendar-days"></i> المناوبات (${totVisible})</span><i class="fas fa-chevron-down"></i></button><div class="collapsible-content show">`;

    if (allOncalls.length) {
      const monthIndex = oncallMonths.indexOf(this.myInfoMonthKey);
      const prevDisabled = monthIndex <= 0 ? ' disabled' : '';
      const nextDisabled = monthIndex < 0 || monthIndex >= oncallMonths.length - 1 ? ' disabled' : '';

      h += `<div class="capture-timestamp"><i class="fas fa-clock"></i> ${ts}</div><div class="myinfo-calendar-controls"><label class="myinfo-month-label" for="myInfoMonthSelect">الشهر</label><span class="month-stepper"><button type="button" class="cal-nav-btn" aria-label="الشهر السابق" title="الشهر السابق"${prevDisabled} onclick="app.stepMyInfoMonth(-1)"><i class="fas fa-chevron-right"></i></button><select class="month-selector" id="myInfoMonthSelect" onchange="app.setMyInfoMonth(this.value)">${oncallMonths
        .map(m => {
          const p = m.split('-');
          const y = p[0] || '';
          const mi = Math.max(0, parseInt(p[1] || '1', 10) - 1);
          const lbl = `${AM[mi] || m} ${y}`;
          return `<option value="${m}"${m === this.myInfoMonthKey ? ' selected' : ''}>${lbl}</option>`;
        })
        .join('')}</select><button type="button" class="cal-nav-btn" aria-label="الشهر التالي" title="الشهر التالي"${nextDisabled} onclick="app.stepMyInfoMonth(1)"><i class="fas fa-chevron-left"></i></button></span><button type="button" class="download-btn download-btn-inline" onclick="app.downloadMyInfoCalendarImage(this)"><i class="fas fa-camera btn-icon"></i><span class="btn-spinner"></span> تحميل الرزنامة كصورة</button></div>`;

      h += `<div class="myinfo-monthly-stats-grid"><div class="stat-card myinfo-static-stat"><div class="stat-num">${monthOncalls.length}</div><div class="stat-lbl">عدد مناوبات الشهر</div></div><div class="stat-card myinfo-static-stat"><div class="stat-num">${monthDone.length}</div><div class="stat-lbl">عدد المناوبات التي تمت</div></div><div class="stat-card myinfo-static-stat"><div class="stat-num">${monthRemaining.length}</div><div class="stat-lbl">عدد المناوبات المتبقية</div></div></div>`;

      h += this.renderMyInfoMonthBreakdown();
      h += this.renderMyInfoMonthCalendar(monthOncalls, this.myInfoMonthKey);

      h += '<div id="myInfoOncallsList">';

      monthOncalls.forEach((o, idx) => {
        const we = this.isHolidayDate(o.date);
        const sch = o.schedule;
        const isPast = o.isVolunteerDuty || o.date < this.today;
        const rowId = `myInfoOncall-${o.date}-${idx}`.replace(/[^a-zA-Z0-9_-]/g, '_');
        h += `<div class="oncall-info-row${we ? ' holiday' : ''}${isPast ? ' past done' : ''}" id="${rowId}" data-oncall-date="${o.date}"><div class="oc-header"><span class="oc-date${we ? ' weekend' : ''}">${we ? '<span class="day-dot holiday"></span>' : ''}<i class="fas fa-calendar-day"></i> ${o.date} - ${o.day}${we ? '<span class="oncall-holiday-badge">عطلة</span>' : ''}</span><span class="oc-type">${escapeHtml(o.cat)}${o.isVolunteerDuty ? this.volunteerDutyMark() : ''}${isPast ? ' <span class="oncall-done-badge"><i class="fas fa-check"></i> تم</span>' : ''}</span></div>`;
        if (sch && (sch.time || sch.duration)) h += `<div class="myinfo-oncall-meta${sch.isHoliday ? ' holiday' : ''}"><span><i class="fas fa-clock"></i> ${sch.time || '-'}</span><span><i class="fas fa-hourglass-half"></i> ${sch.duration || '-'}</span></div>`;
        if (o.team) h += `<div class="myinfo-emergency-team"><i class="fas fa-people-group" aria-hidden="true"></i> فريق ${o.team}</div>`;
        if (o.doorDuty) h += `<aside class="colleague-row myinfo-door-duty">
          <span class="cl-label"><i class="fas fa-door-open" aria-hidden="true"></i> إسعاف باب ${o.doorDuty.period}</span>
          <span class="cl-names">${o.doorDuty.people.map(c => mcn(c.name, c.phone, c.abbr, c.phone2)).join(' ')}</span>
        </aside>`;

        if (o.colleagues.length) h += `<div class="colleague-row"><span class="cl-label"><i class="fas fa-users"></i> الزملاء:</span><span class="cl-names">${o.colleagues.map((c, i) => `${i > 0 ? '<span class="cl-sep"> - </span>' : ''}${mcn(c.name, c.phone, c.abbr, c.phone2)}`).join('')}</span></div>`;
        if (o.year2Colleagues && o.year2Colleagues.length) h += `<div class="colleague-row colleague-row-y2"><span class="cl-label"><i class="fas fa-user-graduate"></i> السنة الثانية:</span><span class="cl-names">${o.year2Colleagues.map((n, i) => `${i > 0 ? '<span class="cl-sep"> - </span>' : ''}${this.escapeHtml(n)}`).join('')}</span></div>`;
        h += '</div>';
      });
      h += '</div>';
    } else h += '<p style="color:var(--text-secondary);">لا توجد مناوبات مسجلة.</p>';

    h += '</div></div>';

    h += this.renderMyInfoSharedDuties(r, this.res, allOncalls, previousShared);
    h += this.renderMyInfoHolidays(monthOncalls);
    h += `<button class="download-btn" onclick="app.downloadMyInfoImage(this)"><i class="fas fa-camera btn-icon"></i><span class="btn-spinner"></span> تحميل الرزنامة والتفاصيل كصورة</button>`;

    h += '</div>';   // يُغلق حاوية بطاقة «معلوماتي»

    rd.innerHTML = h;
    rd.classList.add('show');
    this.wireMyInfoSharedDuties(rd, r, this.res, allOncalls);
    document.getElementById('searchResultsList').innerHTML = '';

    this.updateMyInfoShift(r.name, r.abbr);
    if (keepScroll !== null) window.scrollTo(0, keepScroll);
  },

  /**
   * The "الفرز" section inside معلوماتي: the resident's rotation for the chosen
   * month plus everyone else in the same rotation.
   */
  updateMyInfoShift(name, abbr) {
    const container = document.getElementById('myInfoShiftContent');
    const select = document.getElementById('myInfoShiftMonth');
    if (!container || !select) return;

    const month = select.value;
    const model = this.residentsModel;
    const hasColumn = model.getShiftMonths().some(m => m.key === month);

    if (!hasColumn || model.isFutureMonthAutoCopy(month, this.today.slice(0, 7))) {
      container.innerHTML = '<p style="color:var(--text-secondary);">لا توجد بيانات لهذا الشهر.</p>';
      return;
    }

    const me = model.findByNameOrAbbr(abbr) || model.findByNameOrAbbr(name);
    const shiftName = model.getShift(me, month);

    const members = shiftName
      ? (model.groupByShift(month, { joinedOnly: true })[shiftName] || []).filter(
          m => !exactNameMatch(m.abbr, abbr) && !exactNameMatch(m.name, name)
        )
      : [];

    let html = shiftName
      ? `<div class="shift-card-full" style="margin-bottom:10px;"><h3>${escapeHtml(shiftName)}</h3></div>`
      : '<p style="color:var(--text-secondary);margin-bottom:10px;">لا يوجد فرز للشهر المحدد.</p>';

    if (members.length) {
      const list = members.map(m => `<li>${mcn(m.name, m.phone, m.abbr, m.phone2)}</li>`).join('');
      html += `<div class="names-dropdown" style="margin-top:8px;"><button class="names-dropdown-btn"><span><i class="fas fa-users"></i> الزملاء في نفس الفرز (${members.length})</span><i class="fas fa-chevron-down"></i></button><ul class="names-dropdown-content">${list}</ul></div>`;
    }

    container.innerHTML = html;
  }
  };
})(typeof window !== 'undefined' ? window : globalThis);
