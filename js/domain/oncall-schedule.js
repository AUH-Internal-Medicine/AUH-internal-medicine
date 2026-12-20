/**
 * On-call duty rules (business logic, not data):
 *   - the fixed duty time/duration tables and the date the system changed
 *   - what counts as a holiday
 *   - which "group" (أجنحة / عنايات / اسعاف / منوع) a category belongs to
 *   - the best-effort Year-1 ↔ Year-2 category correspondence
 *
 * These are fixed in code on purpose: they change once a year at most, and
 * reading them from a sheet proved less reliable than editing them here.
 * To change a duty time or duration, edit the tables below.
 */
(function (global) {
  'use strict';

  const AUH = global.AUH;
  const { normAr, toAsciiDigits } = AUH.text;
  const { isWeekend } = AUH.dates;

  /**
   * Duty genuinely changed from partial (جزئية) to full (كاملة) shifts on this
   * date. On-call days BEFORE it use the OLD table, days on/after it use the NEW
   * one — compared per on-call day, never against "today".
   */
  const SWITCH_DATE = '2026-07-23';

  const ONCALL_SCHEDULE_OLD = {
    'عناية قلبية':{workTime:'2:30 حتى 10:00',workDuration:'7 ساعات ونصف',holidayTime:'9 صباحاً حتى 10 ليلاً',holidayDuration:'13 ساعة'},
    'عناية مركز':{workTime:'2:30 حتى 10:00',workDuration:'7 ساعات ونصف',holidayTime:'9 صباحاً حتى 10 ليلاً',holidayDuration:'13 ساعة'},
    'عناية داخلية':{workTime:'2:30 حتى 10:00',workDuration:'7 ساعات ونصف',holidayTime:'9 صباحاً حتى 10 ليلاً',holidayDuration:'13 ساعة'},
    'سابع':{workTime:'2:30 حتى 10:00',workDuration:'7 ساعات ونصف',holidayTime:'9 صباحاً حتى 10 ليلاً',holidayDuration:'13 ساعة'},
    'رابع':{workTime:'2:30 حتى 10:00',workDuration:'7 ساعات ونصف',holidayTime:'9 صباحاً حتى 10 ليلاً',holidayDuration:'13 ساعة'},
    'تالت':{workTime:'2:30 حتى 10:00',workDuration:'7 ساعات ونصف',holidayTime:'9 صباحاً حتى 10 ليلاً',holidayDuration:'13 ساعة'},
    // «تالت+خارجيات» المدموجة لا تظهر إلا من MERGE_DATE_THIRD_OUTPATIENT،
    // وذاك التاريخ بعد SWITCH_DATE دائماً — هذا السطر احتياط فقط.
    'تالت+خارجيات':{workTime:'2:30 حتى 10:00',workDuration:'7 ساعات ونصف',holidayTime:'9 صباحاً حتى 10 ليلاً',holidayDuration:'13 ساعة'},
    'تاني':{workTime:'2:30 حتى 10:00',workDuration:'7 ساعات ونصف',holidayTime:'9 صباحاً حتى 10 ليلاً',holidayDuration:'13 ساعة'},
    // أُعيدت تسمية عمود «تاني» في الشيت إلى «تاني رجال»، وأُضيف «تاني نساء»
    // (2026-10). الاسمُ القديم يبقى هنا لأنّ الصفوفَ القديمة قد تُقرأ به.
    'تاني رجال':{workTime:'2:30 حتى 10:00',workDuration:'7 ساعات ونصف',holidayTime:'9 صباحاً حتى 10 ليلاً',holidayDuration:'13 ساعة'},
    'تاني نساء':{workTime:'2:30 حتى 10:00',workDuration:'7 ساعات ونصف',holidayTime:'9 صباحاً حتى 10 ليلاً',holidayDuration:'13 ساعة'},
    // «إسعاف مركز» المدموجة لا تظهر إلا من 2026-10-06، أي بعد SWITCH_DATE،
    // فهذا السطرُ احتياطٌ لئلّا يسقط التاريخُ القديم على ساعاتٍ إسعافية خاطئة.
    'إسعاف مركز':{workTime:'2:30 حتى 10:00',workDuration:'7 ساعات ونصف',holidayTime:'9 صباحاً حتى 10 ليلاً',holidayDuration:'13 ساعة'},
    'خارجيات':{workTime:'2:30 حتى 10:00',workDuration:'7 ساعات ونصف',holidayTime:'9 صباحاً حتى 10 ليلاً',holidayDuration:'13 ساعة'},
    'ديال':{workTime:'2:30 حتى 10:00',workDuration:'7 ساعات ونصف',holidayTime:'9 صباحاً حتى 10 ليلاً',holidayDuration:'13 ساعة'},
    'أورام':{workTime:'2:30 حتى 10:00',workDuration:'7 ساعات ونصف',holidayTime:'9 صباحاً حتى 10 ليلاً',holidayDuration:'13 ساعة'},
    'إسعاف مركز صباحي':{workTime:'2:30 حتى 10:00',workDuration:'7 ساعات ونصف',holidayTime:'9 صباحاً حتى 10 ليلاً',holidayDuration:'13 ساعة'},
    'إسعاف مركز ليلي':{workTime:'10:00 ليلاً حتى 8:30 صباحاً',workDuration:'10 ساعات ونصف',holidayTime:'10:00 ليلاً حتى 9:00 صباحاً',holidayDuration:'11 ساعة'},
    'اسعاف بارد صباحي':{workTime:'2:30 حتى 10:00',workDuration:'7 ساعات ونصف',holidayTime:'9 صباحاً حتى 10 ليلاً',holidayDuration:'13 ساعة'},
    'اسعاف بارد ليلي':{workTime:'10:00 ليلاً حتى 8:30 صباحاً',workDuration:'10 ساعات ونصف',holidayTime:'10:00 ليلاً حتى 9:00 صباحاً',holidayDuration:'11 ساعة'},
    'إسعاف باب نهاري':{workTime:'2:30 حتى 10:00',workDuration:'7 ساعات ونصف',holidayTime:'9 صباحاً حتى 10 ليلاً',holidayDuration:'13 ساعة'},
    'اسعاف باب ليلي':{workTime:'10:00 ليلاً حتى 8:30 صباحاً',workDuration:'10 ساعات ونصف',holidayTime:'10:00 ليلاً حتى 9:00 صباحاً',holidayDuration:'11 ساعة'},
    'اسعاف داخلي نهاري':{workTime:'2:30 حتى 10:00',workDuration:'7 ساعات ونصف',holidayTime:'9 صباحاً حتى 10 ليلاً',holidayDuration:'13 ساعة'},
    'اسعاف داخلي ليلي':{workTime:'10:00 ليلاً حتى 8:30 صباحاً',workDuration:'10 ساعات ونصف',holidayTime:'10:00 ليلاً حتى 9:00 صباحاً',holidayDuration:'11 ساعة'}
  };

  const ONCALL_SCHEDULE_NEW = {
    'عناية قلبية':{workTime:'2:30 pm حتى 8:30 am',workDuration:'18 ساعة',holidayTime:'9:00 am حتى 9:00 am',holidayDuration:'24 ساعة'},
    'عناية مركز':{workTime:'2:30 pm حتى 8:30 am',workDuration:'18 ساعة',holidayTime:'9:00 am حتى 9:00 am',holidayDuration:'24 ساعة'},
    'عناية داخلية':{workTime:'2:30 pm حتى 8:30 am',workDuration:'18 ساعة',holidayTime:'9:00 am حتى 9:00 am',holidayDuration:'24 ساعة'},
    'سابع':{workTime:'2:30 pm حتى 8:30 am',workDuration:'18 ساعة',holidayTime:'9:00 am حتى 9:00 am',holidayDuration:'24 ساعة'},
    'رابع':{workTime:'2:30 pm حتى 8:30 am',workDuration:'18 ساعة',holidayTime:'9:00 am حتى 9:00 am',holidayDuration:'24 ساعة'},
    'تالت':{workTime:'2:30 pm حتى 8:30 am',workDuration:'18 ساعة',holidayTime:'9:00 am حتى 9:00 am',holidayDuration:'24 ساعة'},
    // من 2026-11-01 اندمج «تالت» و«الخارجيات» في مناوبةٍ واحدة — نفس أوقات الأجنحة.
    'تالت+خارجيات':{workTime:'2:30 pm حتى 8:30 am',workDuration:'18 ساعة',holidayTime:'9:00 am حتى 9:00 am',holidayDuration:'24 ساعة'},
    'تاني':{workTime:'2:30 pm حتى 8:30 am',workDuration:'18 ساعة',holidayTime:'9:00 am حتى 9:00 am',holidayDuration:'24 ساعة'},
    'تاني رجال':{workTime:'2:30 pm حتى 8:30 am',workDuration:'18 ساعة',holidayTime:'9:00 am حتى 9:00 am',holidayDuration:'24 ساعة'},
    // أُضيفت 2026-10: جناحٌ جديد، أوقاتُه ودوامُه كبقية الأجنحة.
    'تاني نساء':{workTime:'2:30 pm حتى 8:30 am',workDuration:'18 ساعة',holidayTime:'9:00 am حتى 9:00 am',holidayDuration:'24 ساعة'},
    'خارجيات':{workTime:'2:30 pm حتى 8:30 am',workDuration:'18 ساعة',holidayTime:'9:00 am حتى 9:00 am',holidayDuration:'24 ساعة'},
    'ديال':{workTime:'2:30 pm حتى 8:30 am',workDuration:'18 ساعة',holidayTime:'9:00 am حتى 9:00 am',holidayDuration:'24 ساعة'},
    'أورام':{workTime:'2:30 pm حتى 8:30 am',workDuration:'18 ساعة',holidayTime:'9:00 am حتى 9:00 am',holidayDuration:'24 ساعة'},
    'إسعاف مركز صباحي':{workTime:'2:30 pm حتى 10:00 pm',workDuration:'7 ساعات ونصف',holidayTime:'9:00 am حتى 10:00 pm',holidayDuration:'13 ساعة'},
    'إسعاف مركز ليلي':{workTime:'10:00 pm حتى 8:30 am',workDuration:'10 ساعات ونصف',holidayTime:'10:00 pm حتى 9:00 am',holidayDuration:'11 ساعة'},
    // من 2026-10-06 اندمج صباحيُّ المركز وليليُّه في مناوبةٍ كاملة واحدة.
    // هي الوحيدةُ في عائلة الإسعاف التي أوقاتُها وساعاتُها كالأجنحة.
    'إسعاف مركز':{workTime:'2:30 pm حتى 8:30 am',workDuration:'18 ساعة',holidayTime:'9:00 am حتى 9:00 am',holidayDuration:'24 ساعة'},
    'اسعاف بارد صباحي':{workTime:'2:30 pm حتى 10:00 pm',workDuration:'7 ساعات ونصف',holidayTime:'9:00 am حتى 10:00 pm',holidayDuration:'13 ساعة'},
    'اسعاف بارد ليلي':{workTime:'10:00 pm حتى 8:30 am',workDuration:'10 ساعات ونصف',holidayTime:'10:00 pm حتى 9:00 am',holidayDuration:'11 ساعة'},
    'إسعاف باب نهاري':{workTime:'2:30 pm حتى 10:00 pm',workDuration:'7 ساعات ونصف',holidayTime:'9:00 am حتى 10:00 pm',holidayDuration:'13 ساعة'},
    'اسعاف باب ليلي':{workTime:'10:00 pm حتى 8:30 am',workDuration:'10 ساعات ونصف',holidayTime:'10:00 pm حتى 9:00 am',holidayDuration:'11 ساعة'},
    // Added 2026-08-29: two new emergency duties, same hours as the باب pair.
    'اسعاف داخلي نهاري':{workTime:'2:30 pm حتى 10:00 pm',workDuration:'7 ساعات ونصف',holidayTime:'9:00 am حتى 10:00 pm',holidayDuration:'13 ساعة'},
    'اسعاف داخلي ليلي':{workTime:'10:00 pm حتى 8:30 am',workDuration:'10 ساعات ونصف',holidayTime:'10:00 pm حتى 9:00 am',holidayDuration:'11 ساعة'}
  };

  /**
   * Best-effort correspondence between a Year-1 category and its Year-2
   * equivalent(s) — used only to show "زملاء السنة الثانية" in معلوماتي.
   * The two schedules do not track duty identically, so categories with no clear
   * equivalent are simply omitted rather than guessed. Comparison is
   * Arabic-normalized, so "الديال" matches "ديال" automatically.
   */
  const YEAR2_CATEGORY_MAP = {
    'سابع': ['جناح السابع'],
    'رابع': ['جناح الرابع'],
    'تالت': ['ثالث خاص + خارجيات'],
    'خارجيات': ['ثالث خاص + خارجيات'],
    // من 2026-11-01: الاسم المدموج في السنة الأولى، لنفس مقابل السنة الثانية.
    'تالت+خارجيات': ['ثالث خاص + خارجيات'],
    'تاني': ['ثاني رجال'],
    'تاني رجال': ['ثاني رجال'],
    // «تاني نساء» بلا مقابلٍ في شيت السنة الثانية — يُترك بلا تخمين.

    'ديال': ['الديال', 'ديال'],
    'عناية قلبية': ['عناية قلبية'],
    'عناية مركز': ['عناية المركز'],
    'عناية داخلية': ['عناية داخلية'],
    // السنةُ الثانية تكتب «اسعاف مركز» مناوبةً واحدة أصلاً، فالمدموجةُ تقابلها.
    'إسعاف مركز': ['اسعاف مركز'],
    'إسعاف مركز صباحي': ['اسعاف مركز', 'اسعاف نهاري'],
    'إسعاف مركز ليلي': ['اسعاف مركز', 'اسعاف ليلي'],
    'اسعاف بارد صباحي': ['اسعاف بارد نهاري', 'بارد نهاري'],
    'اسعاف بارد ليلي': ['اسعاف بارد ليلي', 'بارد ليلي'],
    'إسعاف باب نهاري': ['اسعاف باب نهاري', 'باب نهاري'],
    'إسعاف باب ليلي': ['اسعاف باب ليلي', 'باب ليلي']
  };

  /**
   * دمج فئات: عمودان حقيقيان في الشيت صارا مناوبةً واحدة من تاريخٍ معيّن.
   * الشيتُ يُبقي العمودين كما هما إلى الأبد؛ الدمجُ يحدث هنا — في طبقة
   * القواعد — مرّةً واحدةً لا في كلّ واجهة (`mergeCategories` في
   * `js/data/parsers/oncall.js` هو من يُطبّق هذه القاعدة فعلياً، لكل قاعدة
   * في هذه اللائحة):
   *
   *   اليومُ قبل تاريخ الدمج → العمودان منفصلان كما كانا، بساعاتهما القديمة
   *   اليومُ من تاريخ الدمج  → عمودٌ واحد مدموج، والعمودان الأصليّان فارغان
   *
   * المقارنةُ بتاريخ المناوبة نفسِه، لا بتاريخ اليوم — فالماضي يبقى صحيحاً،
   * والإحصائيات ترث هذا تلقائياً لأنها تُحصي بالاسم الفعلي لكل يوم.
   */
  const MERGE_RULES = [
    {
      key: 'emergencyCenter',
      mergeDate: '2026-10-06',
      parts: ['إسعاف مركز صباحي', 'إسعاف مركز ليلي'],
      merged: 'إسعاف مركز',
      /**
       * الشهرُ الانتقاليّ: تُعرض بطاقةُ «إسعاف مركز» وحدَها، لكن **داخلها**
       * يُعرض التقسيمُ القديم (نهاري / ليلي) ليعرف كلُّ مناوبٍ أين كان مكتوباً.
       * هذا للشهر المذكور فقط؛ وبعده تُعرض البطاقةُ مجموعةً واحدة.
       * ولحذفِ التقسيم لاحقاً: اجعل القيمةَ '' — لا شيءَ آخرَ يلزم.
       */
      splitMonth: '2026-10'
    },
    {
      key: 'thirdOutpatient',
      // المالك: الدمج من بداية هذا الشهر (2026-11-01).
      mergeDate: '2026-11-01',
      parts: ['تالت', 'خارجيات'],
      merged: 'تالت+خارجيات',
      splitMonth: ''
    }
  ];

  /** The merge rule a RAW part-column category belongs to, or null. */
  function mergeRuleForPart(category) {
    const n = normAr(category || '');
    return MERGE_RULES.find(r => r.parts.some(p => normAr(p) === n)) || null;
  }

  /** The merge rule whose MERGED name this is, or null. */
  function mergeRuleForMerged(category) {
    const n = normAr(category || '');
    return MERGE_RULES.find(r => normAr(r.merged) === n) || null;
  }

  /**
   * The category name to USE for a duty on a given day: the merged name when the
   * day is on/after that rule's merge date and the category is one of its parts,
   * otherwise the category unchanged.
   */
  function effectiveCategory(category, dateIso) {
    const rule = mergeRuleForPart(category);
    if (rule && dateIso && dateIso >= rule.mergeDate) return rule.merged;
    return category;
  }

  /** Group labels used across the statistics UI. */
  const GROUPS = {
    wards: { key: 'wards', label: 'أجنحة', icon: 'fa-bed' },
    icu: { key: 'icu', label: 'عنايات', icon: 'fa-heart-pulse' },
    emergency: { key: 'emergency', label: 'اسعاف', icon: 'fa-truck-medical' },
    misc: { key: 'misc', label: 'منوع', icon: 'fa-shapes' },
    other: { key: 'other', label: 'أخرى', icon: 'fa-circle-question' }
  };

  const WARD_NAMES = ['تاني', 'ثاني', 'تاني رجال', 'ثاني رجال', 'تاني نساء', 'ثاني نساء',
    'تالت', 'ثالث', 'رابع', 'خارجيات', 'سابع', 'تالت+خارجيات'];
  const MISC_NAMES = ['اورام', 'أورام', 'ديال'];

  /** Buckets an on-call category name into one of the four display groups. */
  function classifyGroup(category) {
    const n = normAr(category || '');
    if (!n) return 'other';
    if (n.startsWith(normAr('اسعاف')) || n.startsWith(normAr('إسعاف'))) return 'emergency';
    if (n.includes(normAr('عناية'))) return 'icu';
    if (MISC_NAMES.some(x => n === normAr(x))) return 'misc';
    if (WARD_NAMES.some(x => n === normAr(x))) return 'wards';
    return 'other';
  }

  /** True when a category is a night shift (its own duty times and counter). */
  function isNightCategory(category) {
    return normAr(category || '').includes(normAr('ليلي'));
  }

  /**
   * Holiday = Friday/Saturday, or a date listed under "العطل السنوية" in the
   * rules tab.
   * @param {string} dateIso
   * @param {Set<string>} annualHolidays
   */
  function isHolidayDate(dateIso, annualHolidays) {
    if (!dateIso) return false;
    if (isWeekend(dateIso)) return true;
    return !!(annualHolidays && annualHolidays.has(dateIso));
  }

  /**
   * Duty time + duration for a category on a specific day.
   * @returns {{isHoliday:boolean, time:string, duration:string}|null}
   */
  function getCategorySchedule(category, dateIso, annualHolidays) {
    const table = dateIso && dateIso >= SWITCH_DATE ? ONCALL_SCHEDULE_NEW : ONCALL_SCHEDULE_OLD;
    const target = normAr(category || '');

    let cfg = null;
    const exactKey = Object.keys(table).find(k => normAr(k) === target);
    if (exactKey) cfg = table[exactKey];

    // Unknown emergency sub-type → fall back to any emergency row so the card
    // still shows a plausible duty time instead of nothing.
    if (!cfg && (target.startsWith(normAr('إسعاف')) || target.startsWith(normAr('اسعاف')))) {
      const fallbackKey = Object.keys(table).find(k => {
        const n = normAr(k);
        return n.startsWith(normAr('إسعاف')) || n.startsWith(normAr('اسعاف'));
      });
      if (fallbackKey) cfg = table[fallbackKey];
    }
    if (!cfg) return null;

    const holiday = isHolidayDate(dateIso, annualHolidays);
    return {
      isHoliday: holiday,
      time: holiday ? cfg.holidayTime : cfg.workTime,
      duration: holiday ? cfg.holidayDuration : cfg.workDuration
    };
  }

  /** Start and end as minutes after midnight on their respective days. */
  function parseDutyTime(time) {
    const clocks = toAsciiDigits(String(time || '')).split(/حتى|إلى|الى|\s+until\s+|\s+to\s+|[-–—→]/i);
    if (clocks.length !== 2) return null;
    const minutes = clocks.map(clock => {
      const match = clock.trim().match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm|صباح[اً]*|ليل[اً]*|مساء[ً]*)?$/i);
      if (!match) return NaN;
      const [, hourText, minuteText = '0', period] = match;
      const hour = Number(hourText);
      const minute = Number(minuteText);
      if (hour > 23 || minute > 59 || (period && (hour < 1 || hour > 12))) return NaN;
      if (!period && (hour === 0 || hour >= 12)) return hour * 60 + minute;
      // The historical afternoon and evening ranges omit their PM marker.
      const afternoon = !period || /^(pm|ليل|مساء)/i.test(period);
      return (hour % 12 + (afternoon ? 12 : 0)) * 60 + minute;
    });
    return minutes.every(Number.isFinite) ? minutes : null;
  }

  function formatDutyTime(time, minutes = parseDutyTime(time)) {
    if (!minutes) return String(time || '').trim();
    return minutes.map(value => {
      const hour = Math.floor(value / 60);
      const minute = String(value % 60).padStart(2, '0');
      return `${hour % 12 || 12}:${minute} ${hour < 12 ? 'AM' : 'PM'}`;
    }).join(' – ');
  }

  /** Year-2 category names that correspond to a Year-1 category. */
  function year2CategoriesFor(year1Category) {
    const target = normAr(year1Category || '');
    const key = Object.keys(YEAR2_CATEGORY_MAP).find(k => normAr(k) === target);
    return key ? YEAR2_CATEGORY_MAP[key] : [];
  }

  AUH.domain.oncallSchedule = {
    SWITCH_DATE,
    MERGE_RULES,
    mergeRuleForPart,
    mergeRuleForMerged,
    effectiveCategory,
    ONCALL_SCHEDULE_OLD,
    ONCALL_SCHEDULE_NEW,
    YEAR2_CATEGORY_MAP,
    GROUPS,
    classifyGroup,
    isNightCategory,
    isHolidayDate,
    getCategorySchedule,
    parseDutyTime,
    formatDutyTime,
    year2CategoriesFor
  };
})(typeof window !== 'undefined' ? window : globalThis);
