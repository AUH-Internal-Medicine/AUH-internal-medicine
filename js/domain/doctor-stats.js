/**
 * Doctor statistics — computed by the app, never read from a sheet.
 *
 * One pass over the on-call log, cross-referenced with the roster, produces per
 * resident: shift counts (total / completed / remaining), group breakdown with
 * the exact dates behind each number, holiday and night counts, hours worked and
 * hours planned, plus praise count and rotations done so far. Bonus/penalty
 * rows from the adjustments tab then nudge the shift and holiday counts by ±1
 * each, with no date or hours involved.
 *
 * This function is PURE: it takes parsed models and returns a new array. That is
 * what makes it verifiable outside the browser (see 5-أدوات/verify-data.mjs) and
 * reusable as-is when the data starts coming from a server.
 */
(function (global) {
  'use strict';

  const AUH = global.AUH;
  const { splitNames, parseDurationHours, exactNameMatch, normAr } = AUH.text;
  const { extractDate, daysSinceDate } = AUH.dates;
  const { isJoined } = AUH.status;
  const schedule = AUH.domain.oncallSchedule;

  function blankEntry(fields) {
    return Object.assign(
      {
        name: '',
        abbr: '',
        spec: '',
        status: '',
        isDetachedOrNotJoined: false,
        join: '',
        joinDaysSince: null,
        total: 0,
        completed: 0,
        remaining: 0,
        wards: 0,
        icu: 0,
        emergency: 0,
        misc: 0,
        holiday: 0,
        night: 0,
        hoursCompleted: 0,
        hoursTotal: 0,
        // Shift hours on their own, kept for the Excel export.
        hoursShiftsCompleted: 0,
        hoursShiftsTotal: 0,
        // Bonus/penalty shift counts — never hours, never dated (see schema.js).
        bonusShiftsCount: 0,
        penaltyShiftsCount: 0,
        // Flat notes and the full rows behind the signed adjustment counts.
        bonusNotes: [],
        penaltyNotes: [],
        dutyAdjustments: { bonus: [], penalty: [] },
        firstOncall: '',
        lastOncall: '',
        groupDetails: { wards: {}, icu: {}, emergency: {}, misc: {}, other: {} },
        catDates: {},
        // Every single duty, kept in full so the Excel export and the
        // per-category filter can show the detail behind each number.
        assignments: [],
        praiseCount: 0,
        penaltyCount: 0,
        rotations: [],
        rotationsCount: 0
      },
      fields || {}
    );
  }

  /** Records one on-call assignment on a resident's entry. */
  function addAssignment(entry, assignment) {
    const { date, category, hours, isHoliday, isNight, group, isCompleted, note, isVolunteerDuty = false } = assignment;

    entry.total++;
    if (isCompleted) entry.completed++;
    else entry.remaining++;

    if (group === 'wards') entry.wards++;
    else if (group === 'icu') entry.icu++;
    else if (group === 'emergency') entry.emergency++;
    else if (group === 'misc') entry.misc++;

    const details = entry.groupDetails[group] || entry.groupDetails.other;
    details[category] = (details[category] || 0) + 1;

    (entry.catDates[category] = entry.catDates[category] || []).push(date);

    if (isHoliday) entry.holiday++;
    if (isNight) entry.night++;

    entry.hoursTotal += hours;
    entry.hoursShiftsTotal += hours;
    if (isCompleted) {
      entry.hoursCompleted += hours;
      entry.hoursShiftsCompleted += hours;
    }

    entry.assignments.push({ date, category, group, hours, isHoliday, isNight, isCompleted, isVolunteerDuty, note: note || '' });

    if (!entry.firstOncall || date < entry.firstOncall) entry.firstOncall = date;
    if (!entry.lastOncall || date > entry.lastOncall) entry.lastOncall = date;
  }

  /**
   * @param {object} ctx
   * @param {object} ctx.residents residents model
   * @param {object} ctx.oncall year-1 on-call model
   * @param {object} ctx.evaluation evaluation model
   * @param {Array} ctx.bonuses resolved bonus rows ({name, abbr, isHoliday})
   * @param {Array} ctx.penalties resolved penalty rows ({name, abbr, isHoliday})
   * @param {Set} ctx.annualHolidays
   * @param {string} ctx.today ISO date
   * @param {number} ctx.currentMonth 1–12, used for "rotations so far"
   * @returns {Array} one entry per resident
   */
  function computeDoctorStats(ctx) {
    const residents = ctx.residents;
    const oncall = ctx.oncall;
    const evaluation = ctx.evaluation;
    const holidays = ctx.annualHolidays;
    const today = ctx.today;

    const statsMap = new Map();

    // 1. Everyone on the roster gets an entry, even with zero on-calls.
    (residents.residents || []).forEach(r => {
      if (!r || !r.name) return;
      const rotations = residents.getRotationsSoFar(r, ctx.currentMonth);
      const evalRecord = evaluation && evaluation.findFor ? evaluation.findFor(r.name, r.abbr) : null;

      statsMap.set(r.abbr || r.name, blankEntry({
        name: r.name,
        abbr: r.abbr || '',
        spec: r.spec || '',
        status: r.st || '',
        isDetachedOrNotJoined: r.st ? !isJoined(r.st) : false,
        join: r.join || '',
        joinDaysSince: daysSinceDate(extractDate(r.join)),
        praiseCount: evalRecord ? evalRecord.praiseCount : 0,
        penaltyCount: evalRecord ? evalRecord.penaltyCount : 0,
        rotations,
        rotationsCount: rotations.length
      }));
    });

    // 2. Walk the on-call log: every category column of every day.
    (oncall.rows || []).forEach(dayRow => {
      const date = dayRow.date;
      const isHoliday = schedule.isHolidayDate(date, holidays);
      const isCompleted = date < today;

      for (let col = 2; col < oncall.headers.length; col++) {
        const category = oncall.headers[col] || '';
        const cell = (dayRow.row[col] || '').trim();
        if (!category || !cell) continue;

        const names = splitNames(cell);
        if (!names.length) continue;

        const sched = schedule.getCategorySchedule(category, date, holidays);
        const standardHours = parseDurationHours(sched ? sched.duration : '');
        const isNight = schedule.isNightCategory(category);
        const group = schedule.classifyGroup(category);

        const seen = new Set();
        names.forEach(rawName => {
          const resident = residents.findByNameOrAbbr(rawName);
          const key = resident ? resident.abbr || resident.name : rawName;
          if (seen.has(key)) return; // same person listed twice in one cell
          seen.add(key);

          let entry = statsMap.get(key);
          if (!entry) {
            // Listed in the on-call sheet but missing from the roster (usually an
            // old abbreviation) — still counted, never silently dropped.
            entry = blankEntry({
              name: resident ? resident.name : rawName,
              abbr: resident ? resident.abbr : '',
              spec: resident ? resident.spec : '',
              status: resident ? resident.st : '',
              join: resident ? resident.join : ''
            });
            statsMap.set(key, entry);
          }

          addAssignment(entry, { date, category, hours: standardHours, isHoliday, isNight, group, isCompleted });
        });
      }
    });

    // 3. Bonus/penalty shifts.
    //    A bonus row with BOTH `date` and `realCategory` filled is resolved
    //    against the resident's actual schedule, built in step 2 above:
    //      - not found there  → a real volunteer shift. Counted fully (group,
    //        holiday, night, hours, catDates — everything a real duty gets),
    //        via the same addAssignment() step 2 uses.
    //      - found there already → just an hours correction for an existing
    //        shift. The old flat +1/holiday bump, nothing more.
    //    A bonus row with no date/category (the traditional kind) always
    //    gets the flat +1. Penalties are never schedule-matched — always ±1.
    const hasRealDuty = (entry, date, category) => {
      const wanted = normAr(schedule.effectiveCategory(category, date));
      return entry.assignments.some(a =>
        a.date === date && normAr(schedule.effectiveCategory(a.category, date)) === wanted);
    };

    (ctx.bonuses || []).forEach(bonus => {
      const key = bonus.abbr || bonus.name;
      let entry = statsMap.get(key);
      if (!entry) {
        entry = blankEntry({ name: bonus.name, abbr: bonus.abbr || '' });
        statsMap.set(key, entry);
      }
      if (bonus.notes) entry.bonusNotes.push(bonus.notes);
      entry.dutyAdjustments.bonus.push({ date: bonus.date, category: bonus.realCategory, notes: bonus.notes });

      if (bonus.date && bonus.realCategory && !hasRealDuty(entry, bonus.date, bonus.realCategory)) {
        // مناوبةٌ تطوعية غير موجودة في جدول الطبيب — تُحتسَب بكامل تفاصيلها.
        const isHolidayB = schedule.isHolidayDate(bonus.date, holidays);
        const sched = schedule.getCategorySchedule(bonus.realCategory, bonus.date, holidays);
        addAssignment(entry, {
          date: bonus.date, category: bonus.realCategory,
          hours: parseDurationHours(sched ? sched.duration : ''),
          isHoliday: isHolidayB, isNight: schedule.isNightCategory(bonus.realCategory),
          group: schedule.classifyGroup(bonus.realCategory),
          isCompleted: bonus.date < today, isVolunteerDuty: true, note: bonus.notes
        });
        entry.bonusShiftsCount++;
      } else {
        // بونص تقليديّ، أو تصحيحُ ساعاتٍ لمناوبةٍ موجودة أصلاً — ⁺١ فقط.
        entry.bonusShiftsCount++;
        entry.total++;
        entry.completed++;
        if (bonus.isHoliday) entry.holiday++;
      }
    });

    (ctx.penalties || []).forEach(penalty => {
      const key = penalty.abbr || penalty.name;
      let entry = statsMap.get(key);
      if (!entry) {
        entry = blankEntry({ name: penalty.name, abbr: penalty.abbr || '' });
        statsMap.set(key, entry);
      }
      if (penalty.notes) entry.penaltyNotes.push(penalty.notes);
      entry.dutyAdjustments.penalty.push({ date: penalty.date, category: penalty.realCategory, notes: penalty.notes });
      entry.penaltyShiftsCount++;
      entry.total--;
      entry.completed--;
      if (penalty.isHoliday) entry.holiday--;
    });

    // 4. Ranks — by shift count now, not by hours.
    const list = Array.from(statsMap.values());
    list
      .slice()
      .sort((a, b) => b.completed - a.completed)
      .forEach((e, i) => (e.rankCompleted = i + 1));
    list
      .slice()
      .sort((a, b) => b.total - a.total)
      .forEach((e, i) => (e.rankTotal = i + 1));
    list
      .slice()
      .sort((a, b) => b.holiday - a.holiday)
      .forEach((e, i) => (e.rankHoliday = i + 1));

    return list;
  }

  function volunteerDutiesByDate(stats) {
    const byDate = new Map();
    for (const person of stats) {
      for (const duty of person.assignments) {
        if (!duty.isVolunteerDuty) continue;
        if (!byDate.has(duty.date)) byDate.set(duty.date, []);
        byDate.get(duty.date).push({ ...duty, name: person.name, abbr: person.abbr });
      }
    }
    return byDate;
  }

  const damascusClock = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Damascus', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  });

  function completedVolunteerDuties(duties, holidays, now = new Date()) {
    if (!duties.length) return [];
    const clock = Object.fromEntries(damascusClock.formatToParts(now).map(({ type, value }) => [type, value]));
    const today = `${clock.year}-${clock.month}-${clock.day}`;
    const nowMinutes = Date.parse(today + 'T00:00:00Z') / 60000 + Number(clock.hour) * 60 + Number(clock.minute);
    return duties.filter(duty => {
      const day = Date.parse(duty.date + 'T00:00:00Z') / 60000;
      if (!Number.isFinite(day)) return false;
      const times = schedule.parseDutyTime(schedule.getCategorySchedule(duty.category, duty.date, holidays)?.time);
      if (!times) return duty.date < today;
      const [start, end] = times;
      return nowMinutes >= day + end + (end <= start ? 1440 : 0);
    });
  }

  /** Finds a resident's computed entry. */
  function findStatsFor(list, name, abbr) {
    return (
      (list || []).find(x => exactNameMatch(x.name, name) || exactNameMatch(x.abbr, abbr) || exactNameMatch(x.name, abbr)) || null
    );
  }

  AUH.domain.doctorStats = { computeDoctorStats, findStatsFor, blankEntry, volunteerDutiesByDate, completedVolunteerDuties };
})(typeof window !== 'undefined' ? window : globalThis);
