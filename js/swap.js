/**
 * طلب تبديل / شيل مناوبة — the swap request page (swap.html).
 *
 * Reads the SAME live sheets the dashboard reads (no second source of truth),
 * then does three things a plain form cannot:
 *   1. type-ahead on the real roster, filling the abbreviation automatically
 *   2. draws each doctor's actual duty calendar to pick from
 *   3. refuses a swap that would break the department's own scheduling rules
 *      (two duties on the same day, or on two consecutive days)
 *
 * The submission goes through the accounts system (`accounts-client.js` +
 * `نظام-التبديل.gs`), which on admin approval writes the swap directly onto
 * the live schedule tab by column header — so `shiftType`/`backType` below
 * MUST be the category's exact raw text as it appears in that sheet, never a
 * translated/aliased label. (A `formCategory()` helper used to rewrite it
 * into the now-defunct Google Form's wording — e.g. "تالت" → "ثالث" — which
 * silently broke the live write for any category it touched: the Apps
 * Script looked up a column that no longer matched anything. Removed.)
 */
(function (global) {
  'use strict';

  const AUH = global.AUH;
  const { normAr, smartSearch, splitNames, escapeHtml } = AUH.text;
  const { getDayName } = AUH.dates;

  /**
   * وضعُ الأدمن (`swap.html?admin=1`) — لمن يتعذّر عليه تقديم الطلب بنفسه.
   * الأدمن يختار الطرفين كليهما (صاحب المناوبة الأصلية ليس مُقفَلاً على
   * حسابٍ هنا)، ويُرسل بكلمة سرّ الأدمن بدل جلسة مقيم — بقيّة المحرّك
   * (الرزنامة، فحص الستريب، كل القواعد) كما هي حرفياً، بلا أي تكرارٍ لمنطقها.
   */
  let policies = { emergencyOnly: null, restrictSplits: null };
  const ADMIN_MODE = new URLSearchParams(global.location.search).get('admin') === '1';
  const schedule = AUH.domain.oncallSchedule;
  const shiftSplits = AUH.domain.shiftSplits;
  // محرّك فحص الستريب/التعارضات مُستخلَصٌ هنا من `js/domain/swap-rules.js` —
  // يُعاد استخدامه حرفياً في واجهة «البحث عن بديل» (`swap-find.js`) بلا أي
  // تكرارٍ لمنطقه. الأغلفة أدناه (`evaluate`/`coverFeasible`/`swapFeasible`/
  // `feasibleSwaps`/`dutiesAfter`) تحافظ على التوقيعات القديمة تماماً —
  // إعادة تموضعٍ لا إعادة كتابةٍ لأي سلوك.
  const swapRules = AUH.domain.swapRules;
  const { sameDuty, afterExchange, dutyGroup, isDoorDuty, isMale, genderBlocked } = swapRules;

  const $ = id => document.getElementById(id);
  const AR_MONTHS = ['كانون الثاني', 'شباط', 'آذار', 'نيسان', 'أيار', 'حزيران', 'تموز', 'آب',
    'أيلول', 'تشرين الأول', 'تشرين الثاني', 'كانون الأول'];
  const DOW = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

  const isoOf = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const fmt = iso => `${iso.slice(8)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Damascus', year: 'numeric', month: '2-digit', day: '2-digit' }).format();
  // نفس حدّ الخادم في submitRequest_ — يومان رحمةً بمن يقدّم الطلب متأخراً
  // قليلاً، وما قبلهما مرفوضٌ منعاً للعبث بالجدول. التحقّق الحقيقيّ على
  // الخادم؛ هذا فقط يمنع اختيار تاريخٍ سيُرفَض لاحقاً.
  const minShiftDate = AUH.dates.addDays(today, -2);

  /* -------------------------------------------------------------- app state */
  const S = {
    roster: [],          // [{name, abbr, spec, status}]
    oncallModel: null,
    activeSplits: [],
    duties: new Map(),   // key -> [{date, cat, group, night, holiday, hard, hours}]
    months: [],          // ['2026-07', ...] present in the on-call sheet
    kind: 'شيل',
    splitDate: '', splitFirst: '', editSplitId: '', splitHolidays: new Set(),
    from: null, to: null,
    shift: null,         // the duty being given away  {date, cat, ...}
    back: null,          // the duty coming back (تبديل متبادل only)
    m1: 0, m2: 0         // calendar month index into S.months
  };

  /* ---------------------------------------------------------------- loading */
  let authIdentity = null; // {abbr, name} من swap-auth.js بعد تسجيل الدخول
  const AUTOFILL_KEY = 'auh_swap_find_autofill';

  /**
   * صاحبُ الطلب في الواجهة الجديدة هو صاحبُ الحساب نفسُه دائماً — لا يُكتب
   * باسم أحدٍ آخر. يُستدعى من `swap-auth.js` فور معرفة الهوية (دخولٌ جديد
   * أو جلسةٌ محفوظة)، ويُعاد استدعاؤه من `boot()` أيضاً لتغطية ترتيب أيٍّ
   * من الحدثين يسبق الآخر. يفوز دائماً على أي `?from=` في الرابط.
   */
  function applyAuthIdentity() {
    if (!authIdentity || !S.roster.length || !$('q1')) return;
    const doc = S.roster.find(r => normAr(r.abbr) === normAr(authIdentity.abbr));
    if (!doc) return;
    S.from = doc;
    $('q1').value = doc.name;
    $('q1').disabled = true;
    chosenBox($('ch1'), doc, () => {});
    const x = $('ch1').querySelector('.x');
    if (x) x.remove();
    const note = document.createElement('div');
    note.className = 'step-hint';
    note.style.marginTop = '6px';
    note.innerHTML = '<i class="fas fa-lock"></i> هذا حسابُك — لا يمكن تقديم طلبٍ باسم شخصٍ آخر.';
    $('ch1').appendChild(note);
    if (typeof refresh === 'function') refresh();
  }

  /**
   * جسرُ «البحث عن بديل» (`swap-find.html`) — بعد قبول عرضٍ هناك، تُكتب
   * بيانات الطلب الجاهزة في `AUH.storage` ويُعاد توجيه صاحب الإعلان إلى
   * هذه الصفحة. تُستدعى من موضعين (`boot()` وداخل `setAuthIdentity`) لأن
   * ترتيب انتهاء تحميل البيانات مقابل تسجيل الدخول غير مضمون — تماماً كـ
   * `applyAuthIdentity` أعلاه؛ فحصُ الجهوزية إذاً **قبل** حذف المفتاح، وإلا
   * يُستهلَك المفتاح على النداء المبكّر الذي لا يملك بعدُ بيانات الجدول،
   * فيضيع قبل أن يصل النداء الثاني الجاهز فعلياً. يُطبَّق فقط إن طابق
   * `fromAbbr` المخزَّن هوية الجلسة الفعلية — جهازٌ مشتركٌ قد يُسجَّل عليه
   * شخصٌ آخر بين لحظة القبول ولحظة فتح هذه الصفحة. يملأ كل شيءٍ ما عدا
   * خانة الإقرار النهائية — تلك تبقى على صاحب الطلب دائماً.
   */
  function applyFindAutofill() {
    if (!S.from || !S.roster.length || !$('kind')) return; // غير جاهزٍ بعد — سيُعاد النداء لاحقاً
    const raw = AUH.storage.get(AUTOFILL_KEY);
    if (!raw) return;
    AUH.storage.remove(AUTOFILL_KEY); // استهلاكٌ لمرّةٍ واحدة، من الآن فصاعداً بصرف النظر عن النتيجة

    let data;
    try { data = JSON.parse(raw); } catch (err) { return; }
    if (normAr(data.fromAbbr || '') !== normAr(S.from.abbr)) return;

    const to = S.roster.find(r => normAr(r.abbr) === normAr(data.toAbbr || ''));
    if (!to) return;
    const duty = dutiesOf(S.from).find(d => d.date === data.shiftDate && normAr(d.cat) === normAr(data.shiftType));
    if (!duty) return; // المناوبة لم تعد موجودة في الجدول الحيّ — فشلٌ صامتٌ آمن، لا تخمين

    S.kind = (data.kind === 'تبديل') ? 'تبديل' : 'شيل';
    $('kind').querySelectorAll('button').forEach(b => {
      b.classList.toggle('on', b.dataset.kind === S.kind);
      b.disabled = true;
    });

    S.shift = duty;
    S.to = to;
    $('q2').value = to.name;
    $('q2').disabled = true;
    chosenBox($('ch2'), to, () => {});
    const x2 = $('ch2').querySelector('.x');
    if (x2) x2.remove();

    if (S.kind === 'تبديل') {
      S.back = dutiesOf(S.to).find(d => d.date === data.backDate && normAr(d.cat) === normAr(data.backType)) || null;
    }
    if (data.urgent) $('urgent').checked = true;

    const note = document.createElement('div');
    note.className = 'resp-note';
    note.style.marginBottom = '14px';
    note.innerHTML = '<i class="fas fa-handshake"></i> <span>عُبِّئ هذا الطلب تلقائياً من عرضٍ قبلتَه في ' +
      '<b>واجهة البحث عن بديل</b> — راجع التفاصيل أدناه ثم أكمل الإقرار والإرسال.</span>';
    $('form').insertBefore(note, $('form').firstChild);

    if (typeof refresh === 'function') refresh();
  }

  /** راجع تعليق `ADMIN_MODE` أعلى الملفّ — يفتح خطوة ٢ للاختيار بدل قفلها. */
  function applyAdminMode() {
    const banner = $('adminModeBanner');
    if (banner) banner.hidden = false;
    $('consentNotice').textContent = 'سيظهر الطلب في حسابَي الطبيبين. تحقّق من موافقتهما قبل إرساله.';
    const pf = $('adminPasscodeField');
    if (pf) pf.hidden = false;

    const s2 = document.getElementById('s2');
    if (s2) {
      const h2 = s2.querySelector('h2');
      const hint = s2.querySelector('.step-hint');
      if (h2) h2.textContent = 'صاحب المناوبة الأصلي';
      if (hint) hint.innerHTML = '<i class="fas fa-user-shield"></i> ابحث عن الطبيب المسجّل اسمه في جدول المناوبات.';
    }

    const agreeLabel = $('agree') && $('agree').closest('.agree-check');
    if (agreeLabel) {
      const span = agreeLabel.querySelector('span');
      if (span) span.innerHTML = 'أؤكّد أنّ الطرفين متّفقان فعلاً على هذا الطلب، وأُدخِله نيابةً عنهما لتعذُّر تقديمه مباشرةً.';
    }
  }

  async function boot() {
    try {
      // هذه الصفحة تحتاج اللائحة والمناوبات والعطل وتعديلاتها فقط — لا
      // الـ٩ مصادر الأخرى التي يحتاجها index.html (كالتقييم والمحاضرات)،
      // فتحميلها كان ينتظر أبطأ ١٤ طلباً متوازياً بدل أبطأ ٥ فقط.
      // تعديلات المناوبات (Bonus/عقوبة) ضروريةٌ هنا تحديداً: بدونها يعرض عدد
      // مناوباتٍ أقلّ ممّا يراه بقية الموقع لمن لديه تعديل.
      const fetched = await AUH.data.repository.fetchAll({
        only: ['residents', 'oncall', 'holidays', 'oncallAdjustments', 'oncallRules']
      });
      const ds = AUH.data.repository.parseAll(fetched.tables);
      index(ds);

      // نفس حساب الإحصائيات الذي يستعمله بقية الموقع (لائحة المقيمين،
      // معلوماتي) — ليعرض هذا الصفحة نفس «العدد التراكمي» بالضبط، لا عدّاً
      // خاماً من الجدول وحده يتجاهل Bonus/العقوبة فيبدو مخالفاً لما يراه
      // الطبيب في مكانٍ آخر بالموقع.
      try {
        const resolved = AUH.domain.adjustments.resolveAdjustments({
          residents: ds.residents, bonuses: ds.adjustments.bonuses, penalties: ds.adjustments.penalties
        });
        S.doctorStats = AUH.domain.doctorStats.computeDoctorStats({
          residents: ds.residents, oncall: ds.oncall, evaluation: AUH.parse.emptyEvaluation(),
          bonuses: resolved.bonuses, penalties: resolved.penalties,
          annualHolidays: new Set([...(ds.rules.annualHolidays || []), ...ds.holidays.dates]),
          today, currentMonth: today.slice(0, 7)
        });
      } catch (statsErr) {
        AUH.log.warn('swap', 'تعذّر حساب الإحصائيات التراكمية — سيُعرض عددٌ خامٌّ من الجدول بدلاً منها.');
      }

      $('boot').hidden = true;
      $('form').hidden = false;
      wire();
      applyLink();
      applyAuthIdentity();
      applyFindAutofill();
      if (ADMIN_MODE) applyAdminMode();
      AUH.data.swapRequests.swapPolicies().then(result => {
        policies = result;
        if (S.back && !swapRules.exchangeAllowed(S.shift.cat, S.back.cat, policies.emergencyOnly)) S.back = null;
        refresh();
      }).catch(() => { /* The server still validates requests. */ });
    } catch (err) {
      $('boot').innerHTML =
        '<div class="verdict no"><h3><i class="fas fa-triangle-exclamation"></i> تعذر تحميل البيانات</h3>' +
        '<div>تأكد من الاتصال بالإنترنت ثم أعد تحميل الصفحة. ' +
        escapeHtml(err && err.message ? err.message : '') + '</div></div>';
    }
  }

  /**
   * فهرسةُ جدول المناوبات بالكامل — مُفوَّضةٌ لـ`swapRules.buildDutyIndex`
   * (نفس «المرور الواحد» حرفياً، الآن مشتركٌ مع `swap-find.js`)؛ ما يبقى هنا
   * خاصّاً بهذه الصفحة هو فقط فتح الرزنامة على الشهر الذي يهمّ فعلاً.
   */
  function index(ds) {
    const idx = swapRules.buildDutyIndex(ds);
    S.roster = idx.roster;
    S.oncallModel = ds.oncall;
    S.duties = idx.duties;
    S.months = idx.months;
    S.splitHolidays = new Set([...(ds.rules.annualHolidays || []), ...ds.holidays.dates]);
    // open on the month that actually matters: the first one with a future duty
    const upcoming = S.months.findIndex(m => m >= today.slice(0, 7));
    S.m1 = S.m2 = upcoming < 0 ? Math.max(0, S.months.length - 1) : upcoming;
  }

  /**
   * Open the calendar where the swappable duties actually are: the month of the
   * next future duty — unless only one is left there and a later month has more.
   */
  function openBestMonth(doc) {
    const future = dutiesOf(doc).filter(d => d.date >= today);
    if (!future.length) return;
    const month = future[0].date.slice(0, 7);
    const here = future.filter(d => d.date.startsWith(month)).length;
    const laterMonth = S.months.find(m => m > month);
    const later = laterMonth ? future.filter(d => d.date.startsWith(laterMonth)).length : 0;
    const chosen = here < 2 && later > here ? laterMonth : month;
    const i = S.months.indexOf(chosen);
    if (i >= 0) S.m1 = S.m2 = i;
  }

  const keyOf = swapRules.keyOf;
  const dutiesOf = doc => swapRules.dutiesOf(S.duties, doc);
  const isSplit = () => S.kind === 'شفت';
  const splitEligible = duty => shiftSplits.isEligibleDuty(duty, S.splitHolidays);
  const splitDuties = () => dutiesOf(S.from).filter(d => d.date === S.splitDate && splitEligible(d));
  const splitPeriods = () => shiftSplits.requestPeriods({
    fromName: S.from.name, toName: S.to.name, splitFirst: S.splitFirst
  });

  /**
   * العدد التراكمي المعروض للطبيب — نفسُ رقم بقية الموقع (لائحة المقيمين،
   * معلوماتي) حين تتوفّر الإحصائيات، لا عدّاً خاماً من أعمدة الجدول وحدها؛
   * فذاك العدّ الخام يتجاهل تعديلات Bonus/العقوبة فيختلف عن الرقم «الرسمي»
   * ويبدو كأنه خطأ. يسقط إلى العدّ الخام فقط إن تعذّر حساب الإحصائيات أو لم
   * يوجد الطبيب فيها (سنوات غير الأولى، مثلاً).
   */
  function cumulativeCount(doc) {
    if (!doc) return 0;
    const stat = S.doctorStats && AUH.domain.doctorStats.findStatsFor(S.doctorStats, doc.name, doc.abbr);
    return stat ? stat.total : dutiesOf(doc).length;
  }

  /* --------------------------------------------------------------- combobox */
  function combo(inputId, listId, onPick) {
    const input = $(inputId), list = $(listId);
    let items = [], active = -1;

    const close = () => { list.classList.remove('open'); input.setAttribute('aria-expanded', 'false'); active = -1; };

    const render = term => {
      const q = term.trim();
      items = q.length < 1 ? [] : S.roster.filter(r => {
        if (inputId === 'q2' && isSplit() && (!r.abbr || (S.from && keyOf(r) === keyOf(S.from)) ||
            (S.shift && genderBlocked(S.shift.cat, r)))) return false;
        return smartSearch(`${r.name} ${r.abbr}`, q);
      }).slice(0, 40);
      if (!q) { close(); return; }
      if (!items.length) {
        list.innerHTML = '<div class="combo-empty">لا يوجد طبيب بهذا الاسم في اللائحة</div>';
      } else {
        list.innerHTML = items.map((r, i) => {
          const n = cumulativeCount(r);
          return `<div class="combo-opt${i === active ? ' active' : ''}" data-i="${i}">` +
            `<span class="nm">${escapeHtml(r.name)}</span>` +
            `<span class="meta">${escapeHtml(r.abbr)}${n ? ` · ${n} مناوبة` : ''}</span></div>`;
        }).join('');
      }
      list.classList.add('open');
      input.setAttribute('aria-expanded', 'true');
    };

    const choose = i => {
      const r = items[i];
      if (!r) return;
      input.value = r.name;
      close();
      onPick(r);
    };

    input.addEventListener('input', () => {
      const name = normAr(input.value.trim());
      const exact = inputId === 'q2' && S.shift && name
        ? S.roster.filter(doc => normAr(doc.name) === name) : [];
      if (exact.length === 1) {
        input.value = exact[0].name;
        close();
        onPick(exact[0]);
        return;
      }
      onPick(null);
      render(input.value);
    });
    input.addEventListener('focus', () => { if (input.value.trim()) render(input.value); });
    input.addEventListener('keydown', e => {
      if (!list.classList.contains('open')) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        active = Math.max(0, Math.min(items.length - 1, active + (e.key === 'ArrowDown' ? 1 : -1)));
        render(input.value);
        const el = list.querySelector('.combo-opt.active');
        if (el) el.scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'Enter') {
        e.preventDefault();
        choose(active < 0 ? 0 : active);
      } else if (e.key === 'Escape') close();
    });
    list.addEventListener('click', e => {
      const opt = e.target.closest('.combo-opt');
      if (opt) choose(+opt.dataset.i);
    });
    document.addEventListener('click', e => { if (!input.closest('.combo').contains(e.target)) close(); });
  }

  /* --------------------------------------- swap rules — see swap-rules.js */
  /**
   * الأغلفة التالية تحافظ على نفس التواقيع القديمة (طبيبٌ كامل + `S.exceptional`
   * الضمني) بينما تُفوِّض الحساب الفعلي إلى `swapRules` — إعادة تموضعٍ لا
   * إعادة كتابةٍ لأي سلوك؛ كل نداءٍ قائمٍ في هذا الملف يبقى كما هو حرفياً.
   */

  /** Judge `date` for `taker`, ignoring the date they hand over. */
  function evaluate(taker, date, ignore, allowStrip) {
    const allow = allowStrip === undefined ? S.exceptional : allowStrip;
    return swapRules.evaluate(dutiesOf(taker), date, ignore, allow);
  }

  function dialysisBalanceAllowed(duty, from, to) {
    if (!['ديال', 'الديال'].includes(normAr(duty.cat))) return true;
    const names = S.oncallModel.namesFor(duty.date, duty.cat);
    const isPerson = (raw, person) => normAr(raw) === normAr(person.abbr) || normAr(raw) === normAr(person.name);
    const index = names.findIndex(raw => isPerson(raw, from));
    if (names.length !== 2 || index < 0 || names.some(raw => isPerson(raw, to))) return false;
    const remaining = S.roster.find(person => isPerson(names[1 - index], person));
    if (!remaining) return false;
    const genders = [normAr(remaining.gender), normAr(to.gender)];
    return genders.includes(normAr('طبيب')) && genders.includes(normAr('طبيبة'));
  }

  /** شيل — can `to` simply take my duty? */
  function coverFeasible(myDuty, to) {
    return dialysisBalanceAllowed(myDuty, S.from, to) && swapRules.coverFeasible(myDuty, dutiesOf(to), to, S.exceptional);
  }

  /**
   * تبديل — can I give `myDuty` and take `theirDuty`? Both schedules are
   * simulated: each side loses what it hands over BEFORE the arrival is judged.
   */
  function swapFeasible(from, myDuty, to, theirDuty) {
    return swapRules.swapFeasible(from, dutiesOf(from), myDuty, to, dutiesOf(to), theirDuty, S.exceptional);
  }

  /** Every duty of `to` that can be traded for mine. */
  function feasibleSwaps(from, shift, to) {
    return swapRules.feasibleSwaps(from, dutiesOf(from), shift, to, dutiesOf(to), today, S.exceptional)
      .filter(duty => swapRules.exchangeAllowed(shift.cat, duty.cat, policies.emergencyOnly) &&
        dialysisBalanceAllowed(shift, from, to) && dialysisBalanceAllowed(duty, to, from));
  }

  /** The duty list someone ends up with — what "بعد التبديل" draws. */
  function dutiesAfter(doc, add, remove) {
    return swapRules.dutiesAfter(dutiesOf(doc), add, remove);
  }

  /* ------------------------------------------------------- who can take it */
  /**
   * Everyone who may be offered for this duty.
   *   شيل  → the colleague simply has to be free around my duty.
   *   تبديل → additionally, at least one of THEIR duties must be one that I can
   *           take in return. A colleague who can take mine but has nothing I
   *           can take is not a swap — so they are not listed at all.
   */
  function eligibleFor(shift, from) {
    const month = shift.date.slice(0, 7);
    const mutual = S.kind === 'تبديل';
    const out = [];

    const myGroup = dutyGroup(shift.cat);
    const myMale = isMale(from);

    S.roster.forEach(doc => {
      if (from && keyOf(doc) === keyOf(from)) return;
      if (!doc.joined) return;                            // منفك / غير ملتحق

      let options = null;
      if (mutual) {
        options = feasibleSwaps(from, shift, doc);
        if (!options.length) return;
      } else if (!coverFeasible(shift, doc)) {
        return;
      }

      // Rank: same duty family first, then same gender. In a cover the
      // colleague takes MY duty, so the family always matches — there the
      // ranking is gender then load.
      const sameGroup = mutual
        ? options.some(o => dutyGroup(o.cat) === myGroup)
        : true;
      const sameGender = isMale(doc) === myMale;

      out.push({
        doc,
        rank: (sameGroup ? 0 : 2) + (sameGender ? 0 : 1),
        sameGroup, sameGender,
        monthCount: dutiesOf(doc).filter(d => d.date.startsWith(month)).length,
        options
      });
    });

    // same family + same gender first, then the lightest month within each tier
    out.sort((a, b) => a.rank - b.rank || a.monthCount - b.monthCount ||
      (a.doc.name || '').localeCompare(b.doc.name || '', 'ar'));
    out.myGroup = myGroup;
    return out;
  }

  const ELIG_PAGE = 30;

  function renderEligible() {
    const host = $('elig');
    if (!host) return;
    if (!S.shift || isSplit()) { host.innerHTML = ''; S._eligShown = 0; S._eligKey = null; return; }

    const mutual = S.kind === 'تبديل';
    const list = eligibleFor(S.shift, S.from);

    // عدد الخيارات المعروضة يُحفظ طالما المناوبة/الكاتب نفسهما؛ يُعاد لأول
    // صفحة فقط حين يختار المستخدم مناوبة أو صاحب مناوبة جديدين.
    const eligKey = mutual + '|' + S.shift.date + '|' + S.shift.cat + '|' + (S.from ? keyOf(S.from) : '');
    if (S._eligKey !== eligKey) { S._eligKey = eligKey; S._eligShown = ELIG_PAGE; }
    const late = S.shift.date < today
      ? '<div class="late-note"><i class="fas fa-clock-rotate-left"></i> <b>مناوبة مضت</b> — ' +
        'الطلب سيُرسل موسوماً بأنه <b>طلب متأخر</b>، والخيارات المعروضة مناوبات مضت أيضاً.</div>'
      : '';

    if (!list.length) {
      host.innerHTML = late + '<div class="verdict no" style="margin-top:0"><h3><i class="fas fa-user-slash"></i> لا يوجد طبيب متاح</h3>' +
        `<div>${mutual
          ? 'لا يوجد زميل يستطيع أخذ هذه المناوبة ولديه في المقابل مناوبة تستطيع أنت أخذها. جرّب «شيل مناوبة» بدلاً من التبديل المتبادل.'
          : 'كل الأطباء لديهم مناوبة في هذا اليوم أو في اليوم الذي قبله أو بعده. جرّب مناوبة أخرى.'}</div></div>`;
      return;
    }

    /** رقم محليّ سوري يبدأ بصفر — واتساب يحتاج رمز الدولة ٩٦٣ بدلاً من الصفر. */
    const waLink = phone => {
      const digits = phone.replace(/[^\d]/g, '');
      const intl = digits.startsWith('0') ? '963' + digits.slice(1) : digits;
      return `https://wa.me/${intl}`;
    };

    const phoneRow = phone => `<span class="cand-phone-row"><span class="num">${escapeHtml(phone)}</span>` +
      `<span class="pbtns">` +
      `<a href="tel:${escapeHtml(phone)}" class="pbtn" title="اتصال" onclick="event.stopPropagation()"><i class="fas fa-phone"></i></a>` +
      `<a href="${waLink(phone)}" target="_blank" rel="noopener" class="pbtn wa" title="واتساب" onclick="event.stopPropagation()"><i class="fab fa-whatsapp"></i></a>` +
      `<button type="button" class="pbtn copy" data-phone="${escapeHtml(phone)}" title="نسخ الرقم"><i class="fas fa-copy"></i></button>` +
      `</span></span>`;

    const chip = x => {
      const phones = [x.doc.phone, x.doc.phone2].map(p => (p || '').trim()).filter(Boolean);
      const opts = mutual
        ? `<span class="cm-alt"><i class="fas fa-right-left"></i> <span class="num">${x.options.length}</span> مناوبة قابلة للتبادل</span>`
        : '';
      const tags = (x.sameGroup && mutual ? '<span class="ctag grp">نفس نوع المناوبة</span>' : '');
      return `<div class="cand" data-key="${escapeHtml(keyOf(x.doc))}" tabindex="0">` +
        `<span class="cn">${escapeHtml(x.doc.name)}</span>` +
        `<span class="cm"><span class="num">${x.monthCount}</span> مناوبة هذا الشهر</span>${opts}` +
        '<button type="button" class="cand-calendar"><i class="fas fa-calendar-days" aria-hidden="true"></i> عرض رزنامته</button>' +
        (tags ? `<span class="ctags">${tags}</span>` : '') +
        (phones.length
          ? `<span class="cand-phones">${phones.map(phoneRow).join('')}</span>`
          : '<span class="cand-phones none"><i class="fas fa-phone-slash"></i> لا يوجد رقم في اللائحة</span>') +
        '</div>';
    };

    const shown = Math.min(S._eligShown || ELIG_PAGE, list.length);
    const remaining = list.length - shown;

    host.innerHTML = late +
      `<div class="elig-head"><i class="fas fa-user-check"></i> <b>${list.length}</b> ${mutual ? 'زميلاً يمكن التبادل معهم' : 'طبيباً يمكنهم أخذ هذه المناوبة'}` +
      `<span class="elig-note">${mutual
        ? 'يستطيعون أخذ مناوبتك، ولديهم مناوبة تستطيع أنت أخذها'
        : 'لا مناوبة لديهم في نفس اليوم ولا في اليوم السابق أو التالي'} — مرتّبون من الأخفّ عبئاً</span></div>` +
      `<div class="cands">${list.slice(0, shown).map(chip).join('')}</div>` +
      (remaining > 0
        ? `<button type="button" class="elig-more-btn" id="eligMoreBtn"><i class="fas fa-chevron-down"></i> عرض المزيد (${remaining} آخرون)</button>`
        : '');

    host.querySelectorAll('.copy').forEach(btn => btn.addEventListener('click', e => {
      e.stopPropagation();
      navigator.clipboard.writeText(btn.dataset.phone)
        .then(() => toast(`نُسخ الرقم ${btn.dataset.phone}`))
        .catch(() => toast('تعذّر النسخ', true));
    }));

    const moreBtn = $('eligMoreBtn');
    if (moreBtn) moreBtn.addEventListener('click', () => {
      S._eligShown = (S._eligShown || ELIG_PAGE) + ELIG_PAGE;
      renderEligible();
    });

    const byKey = new Map(list.slice(0, shown).map(candidate => [keyOf(candidate.doc), candidate]));
    host.querySelectorAll('.cand').forEach(el => {
      const candidate = byKey.get(el.dataset.key);
      const previewButton = el.querySelector('.cand-calendar');
      previewButton.addEventListener('click', e => {
        e.stopPropagation();
        openCandidateCalendar(candidate);
      });
      el.addEventListener('click', () => chooseRecipient(candidate.doc));
      el.addEventListener('keydown', e => {
        if (e.target === el && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          chooseRecipient(candidate.doc);
        }
      });
    });
  }

  function chooseRecipient(doc, counterpart = null) {
    if (doc && S.from && keyOf(doc) === keyOf(S.from)) {
      toast('لا يمكن اختيار نفس الطبيب في الطرفين', true);
      $('q2').value = '';
      doc = null;
    } else if (doc && !isSplit() && !doc.joined) {
      toast(`${doc.name}: ${doc.status || 'غير ملتحق'} — لا يمكن إسناد مناوبة له`, true);
      $('q2').value = '';
      doc = null;
    }
    S.to = doc;
    S.back = doc ? counterpart : null;
    S.splitFirst = '';
    $('agree').checked = false;
    if (doc) $('q2').value = doc.name;
    if (doc && S.shift) {
      const month = S.months.indexOf((S.back || S.shift).date.slice(0, 7));
      if (month >= 0) S.m2 = month;
    }
    chosenBox($('ch2'), doc, () => { $('q2').value = ''; chooseRecipient(null); });
    refresh();
    if (doc && S.shift && !isSplit()) {
      const behavior = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
      const step = $(S.back ? 's6' : 's5');
      if (S.back) step.focus({ preventScroll: true });
      step.scrollIntoView({ behavior, block: 'start' });
    }
  }

  /* -------------------------------------------------------------- calendars */
  /**
   * @param {object} opts
   *   doctor, monthIdx, mode: 'pick' (choose own duty) | 'check' (validate against target)
   *   selected: iso of the chosen duty · target: {date, cat} being taken (check mode)
   */
  function calendar(host, titleEl, opts) {
    const month = S.months[opts.monthIdx];
    if (!month) { host.innerHTML = '<div class="empty-cal">لا توجد بيانات لهذا الشهر</div>'; return; }

    const [y, m] = month.split('-').map(Number);
    titleEl.textContent = `${AR_MONTHS[m - 1]} ${y}`;

    const splitPicker = opts.mode === 'pick' && isSplit();
    const duties = dutiesOf(opts.doctor).filter(d => d.date.startsWith(month) && (!splitPicker || splitEligible(d)));
    if (!duties.length && opts.mode === 'pick') {
      host.innerHTML = `<div class="empty-cal"><i class="fas fa-calendar-xmark"></i><br>لا توجد ${splitPicker ? 'مناوبات إسعاف نهارية في أيام العطل' : 'مناوبات'} لهذا الطبيب في ${AR_MONTHS[m - 1]}.<br>جرّب شهراً آخر بالأسهم أعلاه.</div>`;
      return;
    }

    const byDate = {};
    duties.forEach(d => (byDate[d.date] = byDate[d.date] || []).push(d));

    const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
    const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const cells = [];
    for (let i = 0; i < 7; i++) cells.push(`<div class="dow">${DOW[i]}</div>`);
    for (let i = 0; i < first; i++) cells.push('<div class="day pad"></div>');

    for (let d = 1; d <= days; d++) {
      const iso = isoOf(y, m, d);
      const mine = byDate[iso] || [];
      const holiday = schedule.isHolidayDate(iso, splitPicker ? S.splitHolidays : null);
      const cls = ['day'];
      let why = '', click = '';

      if (holiday) cls.push('hol');
      if (iso < today) cls.push('past');

      if (opts.mode === 'pick') {
        const splitBlocked = splitPicker && policies.restrictSplits && S.activeSplits.some(request =>
          request.id !== S.editSplitId && [request.fromAbbr, request.toAbbr].some(abbr =>
            normAr(abbr) === normAr(opts.doctor.abbr)) &&
          [iso, AUH.dates.addDays(iso, -1), AUH.dates.addDays(iso, 1)].includes(request.shiftDate));
        // Past duties are selectable too: residents often swap by agreement,
        // work the shift, and only file the request afterwards — لكن ليس
        // أقدم من يومين، يرفضه الخادم بلا شرط (منعاً للعبث بالجدول).
        if (mine.length && splitBlocked) {
          cls.push('blocked');
          why = 'تعارض مع شفت مسجّل';
        } else if (mine.length && iso >= minShiftDate) {
          cls.push('pick');
          click = ` data-date="${iso}"`;
          if (iso < today) { cls.push('late'); why = 'مضت'; }
        }
        // مناوبةٌ أقدم من يومين: لا تُعلَّم «قديمةٌ جداً» بحمرة تنبيه — تبقى
        // رماديةً هادئة (.past العامّة أعلاه) بلا تعليقٍ خاص، فلا تُصبح
        // قابلةً للاختيار فحسب (الخادم سيرفضها على كل حال).
        if (iso === opts.selected) cls.push('sel');
      } else {
        const v = evaluate(opts.doctor, iso, opts.ignore);
        if (!v.ok) { cls.push('blocked'); why = v.blocks[0].replace(/\s*\(.*\)/, ''); }
        if (opts.clickable && v.ok) { cls.push('pick'); click = ` data-date="${iso}"`; }
        if (iso === opts.selected) cls.push('sel');
      }

      const tags = mine.map(x => `<span class="tag">${escapeHtml(x.cat)}</span>`).join('');
      cells.push(`<div class="${cls.join(' ')}"${click}><span class="dn">${d}</span>${tags}` +
        (why ? `<span class="why">${escapeHtml(why)}</span>` : '') + '</div>');
    }

    host.className = 'cal';
    host.innerHTML = cells.join('');
  }

  /* ----------------------------------------------------------------- render */
  function chosenBox(host, doc, onClear) {
    if (!doc) { host.innerHTML = ''; return; }
    const n = cumulativeCount(doc);
    host.innerHTML = `<div class="chosen"><i class="fas fa-user-doctor"></i>` +
      `<span><b>${escapeHtml(doc.name)}</b>${doc.spec ? ` — ${escapeHtml(doc.spec)}` : ''} · ` +
      `<span class="num">${n}</span> مناوبة تراكمياً</span>` +
      `<button type="button" class="x" title="إلغاء الاختيار"><i class="fas fa-xmark"></i></button></div>`;
    host.querySelector('.x').addEventListener('click', onClear);
  }

  function verdictBox() {
    const host = $('verdict');
    if (!S.to || !S.shift || isSplit()) { host.innerHTML = ''; return; }

    const mutual = S.kind === 'تبديل';
    // One source of truth: judge each side on the schedule it ends up with.
    const give = mutual && S.back ? S.back : null;
    const v = afterExchange(dutiesOf(S.to), give, S.shift, S.exceptional);
    const back = mutual && S.back
      ? afterExchange(dutiesOf(S.from), S.shift, S.back, S.exceptional)
      : null;

    const head = `${escapeHtml(S.to.name)} — ${escapeHtml(S.shift.cat)} يوم ` +
      `${getDayName(S.shift.date)} <span class="num">${fmt(S.shift.date)}</span>`;

    // In a mutual swap the colleague is only judged once the counterpart duty is
    // known — until then the duty they are about to hand over still counts
    // against them, which would report a clash that the swap itself removes.
    if (mutual && !S.back) {
      host.innerHTML = `<div class="verdict warn"><h3><i class="fas fa-hand-pointer"></i> اختر المناوبة المقابلة</h3>` +
        `<div>${escapeHtml(S.to.name)} يستطيع أخذ مناوبتك. اختر الآن من رزنامته أدناه المناوبة التي تأخذها أنت — الأخضر فقط متاح.</div></div>`;
      return;
    }

    if (mutual && S.back && !swapRules.exchangeAllowed(S.shift.cat, S.back.cat, policies.emergencyOnly)) {
      host.innerHTML = '<div class="verdict no">اختر مناوبة إسعاف أخرى إذا كانت مناوبتك من فئة الإسعاف.</div>';
      return;
    }
    if (!dialysisBalanceAllowed(S.shift, S.from, S.to) ||
        (S.back && !dialysisBalanceAllowed(S.back, S.to, S.from))) {
      host.innerHTML = '<div class="verdict no">يجب أن تضمّ مناوبة الديال طبيباً واحداً وطبيبة واحدة بعد التبديل.</div>';
      return;
    }
    if (!v.ok || (back && !back.ok)) {
      const why = !v.ok ? v.blocks : back.blocks;
      const who = !v.ok ? escapeHtml(S.to.name) : 'أنت';
      host.innerHTML = `<div class="verdict no"><h3><i class="fas fa-ban"></i> لا يمكن هذا التبديل</h3>` +
        `<div>${head}</div><ul>${why.map(b => `<li>${who}: ${b}</li>`).join('')}</ul></div>`;
      return;
    }

    const backLine = mutual && S.back
      ? `<div style="margin-top:5px">وتأخذ أنت: <b>${escapeHtml(S.back.cat)}</b> يوم ${getDayName(S.back.date)} <span class="num">${fmt(S.back.date)}</span></div>`
      : '';
    host.innerHTML = `<div class="verdict ok"><h3><i class="fas fa-circle-check"></i> ${mutual ? 'التبديل ممكن' : 'الشيل ممكن'}</h3>` +
      `<div>${head}</div>${backLine}` +
      `<div style="margin-top:6px;font-size:12.5px">ستراجع الإدارة الطلب إذا غيّر توازن الذكور والإناث في المناوبة بما يزيد الخلل.</div></div>`;
  }

  function summary() {
    const host = $('sumbox');
    if (!S.from || !S.to || !S.shift) { host.innerHTML = ''; return; }
    if (isSplit()) {
      host.innerHTML = `<div class="split-summary"><strong>${escapeHtml(S.shift.cat)} — <bdi>${fmt(S.shift.date)}</bdi></strong>` +
        (S.splitFirst ? splitPeriods().map(p => `<span>${p.label} <bdi>${p.time}</bdi> · ${escapeHtml(p.name)}</span>`).join('') : '') +
        `<span>تُسجَّل المناوبة كاملةً لصاحبها ${escapeHtml(S.from.name)}.</span></div>`;
      return;
    }
    const back = S.kind === 'تبديل' && S.back
      ? `<div class="what">ويأخذ بدلاً منها: ${escapeHtml(S.back.cat)} — <span class="num">${fmt(S.back.date)}</span></div>` : '';
    host.innerHTML =
      `<div class="sum-box"><div class="who">${escapeHtml(S.from.name)}</div>` +
      `<div class="what">يعطي: ${escapeHtml(S.shift.cat)} — ${getDayName(S.shift.date)} <span class="num">${fmt(S.shift.date)}</span></div>${back}</div>` +
      `<div class="sum-arrow"><i class="fas fa-arrow-left"></i></div>` +
      `<div class="sum-box"><div class="who">${escapeHtml(S.to.name)}</div>` +
      `<div class="what">${S.kind === 'تبديل' ? 'يتبادل معه المناوبة' : 'يأخذ المناوبة'}</div></div>`;
  }

  function renderSplitControls() {
    const splitting = isSplit();
    $('splitHelp').hidden = !splitting;
    const policyStatus = $('splitPolicyStatus');
    const statusText = policies.restrictSplits === true ? 'هذه القيود مفعّلة حالياً.'
      : policies.restrictSplits === false ? 'هذه القيود غير مفعّلة حالياً.'
      : 'تسري هذه القيود عند تفعيلها من الإدارة.';
    if (policyStatus.textContent !== statusText) policyStatus.textContent = statusText;
    $('emergencyPolicyNote').hidden = S.kind !== 'تبديل' || policies.emergencyOnly !== true;
    if (ADMIN_MODE) {
      $('regularAgreeText').textContent = 'أؤكد موافقة الطبيبين على الطلب.';
      $('splitAgreeText').textContent = 'أؤكد اتفاق الطبيبين على الفترتين وإبلاغ صاحب المناوبة بمسؤوليته عنها.';
    }
    $('sendLabel').textContent = S.editSplitId ? 'حفظ تعديل الشفت' : 'إرسال الطلب';
    $('cancelSplitEdit').hidden = !S.editSplitId;
    $('kind').querySelectorAll('button').forEach(button => {
      button.disabled = Boolean(S.editSplitId && button.dataset.kind !== 'شفت');
    });
    $('coverOwnerNote').hidden = splitting;
    $('splitAgreeText').hidden = !splitting;
    $('regularAgreeText').hidden = splitting;
    $('regularResponsibility').hidden = splitting;
    $('requestFoot').hidden = splitting;
    $('urgentField').hidden = splitting;
    if (splitting) $('agree').setAttribute('aria-describedby', 'splitResponsibility');
    else $('agree').removeAttribute('aria-describedby');
    const options = splitting ? splitDuties() : [];
    const dutySelect = $('splitDuty');
    $('splitDutyWrap').hidden = options.length < 2;
    dutySelect.replaceChildren(...options.map(duty => new Option(duty.cat, duty.cat)));
    dutySelect.value = S.shift ? S.shift.cat : '';
    $('firstDutyHint').textContent = splitting
      ? 'اختر مناوبة إسعاف نهارية في يوم عطلة. الرزنامة تعرض المناوبات المؤهّلة فقط.'
      : 'اختر اليوم من جدول مناوباتك، ثم انتقل إلى الخطوة التالية.';
    $('partnerTitle').textContent = splitting ? 'الطبيب المشارك في الشفت' : 'الطبيب الذي سيأخذ المناوبة';
    $('partnerHint').textContent = splitting
      ? 'ابحث عن الطبيب الذي وافق على المشاركة وحدّد فترة كل طبيب.'
      : 'ابحث عن الزميل الذي اتّفقت معه مسبقاً. تعرض القائمة المقترحة من تناسبهم المناوبة.';
    $('splitAssignment').hidden = !splitting;
    $('swapCalendarDetails').hidden = splitting;
    if (!splitting) return;
    const select = $('splitFirst');
    select.replaceChildren(new Option('اختر الطبيب', ''));
    if (S.from && S.to) {
      select.add(new Option(S.from.name, 'owner'));
      select.add(new Option(S.to.name, 'partner'));
    }
    select.disabled = !S.to;
    select.value = S.splitFirst;
    if (policies.restrictSplits && S.shift) {
      const previous = AUH.dates.addDays(S.shift.date, -1);
      const heldFullDuty = doctor => dutiesOf(doctor).some(duty =>
        duty.date === previous && duty.hours === 24 && duty.holiday);
      if (S.from && S.to) {
        for (const [index, doctor] of [[1, S.from], [2, S.to]]) {
          if (!heldFullDuty(doctor)) continue;
          select.options[index].disabled = true;
          select.options[index].textContent += ' · مناوبة ٢٤ ساعة في العطلة السابقة';
        }
      }
      if (select.selectedOptions[0]?.disabled) {
        S.splitFirst = '';
        select.value = '';
      }
    }
    const evening = S.to && S.splitFirst ? splitPeriods()[1] : shiftSplits.periods()[1];
    $('splitSecond').innerHTML = `${evening.label} <bdi dir="ltr">${evening.time}</bdi>` +
      (evening.name ? ` · ${escapeHtml(evening.name)}` : ' يأخذها الطبيب الآخر.');
  }

  function refresh() {
    renderSplitControls();
    const lock = (id, on) => $(id).classList.toggle('locked', on);
    const done = (id, on) => $(id).classList.toggle('done', on);

    done('s2', !!S.from);
    lock('s3', !S.from);
    done('s3', !!S.shift);
    lock('s4', !S.shift);
    done('s4', !!S.to);
    lock('s5', !S.to);
    lock('s6', !(S.from && S.to && S.shift));

    // تمييزُ الخطوة الحالية بنبضةٍ لطيفة — إرشادٌ بصريّ لمن لا يقرأ التلميحات.
    ['s2', 's3', 's4', 's5', 's6'].forEach(id => $(id).classList.remove('current'));
    const mutualNow = S.kind === 'تبديل';
    const currentStep = !S.from ? 's2' : !S.shift ? 's3' : !S.to ? 's4'
      : ((mutualNow && !S.back) || (isSplit() && !S.splitFirst)) ? 's5' : 's6';
    $(currentStep).classList.add('current');

    $('ab1').value = S.from ? S.from.abbr : '';
    $('ab2').value = S.to ? S.to.abbr : '';

    if (S.from) calendar($('cal1'), $('cal1t'), { doctor: S.from, monthIdx: S.m1, mode: 'pick', selected: isSplit() ? S.splitDate : S.shift && S.shift.date });
    else { $('cal1').innerHTML = ''; $('cal1t').textContent = '—'; }

    const mutual = S.kind === 'تبديل';
    $('s5t').textContent = isSplit() ? 'توزيع فترتي الشفت' : mutual ? 'اختر المناوبة التي تأخذها أنت' : 'رزنامته قبل الشيل وبعده';
    $('s5h').textContent = isSplit() ? 'تُسجَّل المناوبة في عدّادة صاحبها الأصلي.' : mutual
      ? 'هذه رزنامة الزميل. اضغط على مناوبة خضراء لتأخذها أنت مقابل مناوبتك؛ الحمراء لا تصلح والسبب مكتوب عليها.'
      : 'على اليمين جدوله كما هو الآن، وعلى اليسار كما يصبح بعد أخذه مناوبتك.';

    if (!isSplit() && S.to && S.shift) renderStep5();
    else { $('cal2').innerHTML = ''; $('cal2t').textContent = '—'; }
    $('saveImg').disabled = !(S.to && S.shift);
    // in a mutual swap step 5 draws ONE calendar, not two
    $('saveImg').innerHTML = mutual
      ? '<i class="fas fa-image"></i> حفظ الرزنامة كصورة'
      : '<i class="fas fa-image"></i> حفظ الجدولين كصورة';

    renderEligible();
    verdictBox();
    summary();
    validateSend();
  }

  /**
   * The taker's month drawn twice: as it stands, and as it would be after the
   * request goes through. In a mutual swap the "قبل" grid is also the picker —
   * only the duties I could actually take in return are selectable.
   */
  /**
   * Step 5 draws the colleague's month. What it draws depends on the request:
   *
   *   شيل   — the month as it stands and as it becomes, side by side, so the
   *           resident can see exactly what they are adding to someone's load.
   *   تبديل — ONE calendar: the colleague's duties, the ones I can take in
   *           green and selectable, everything else red and inert. A duty on
   *           my own date is never selectable, whatever permission I hold.
   */
  function renderStep5() {
    const host = $('cal2');
    const month = S.months[S.m2];
    if (!S.to || !S.shift || !month) { host.innerHTML = ''; $('cal2t').textContent = '—'; return; }

    renderRecipientCalendar(host, $('cal2t'), month, S);
  }

  function renderRecipientCalendar(host, title, month, { from, to, shift, back, kind }) {
    const [y, m] = month.split('-').map(Number);
    title.textContent = `${AR_MONTHS[m - 1]} ${y}`;
    if (kind === 'تبديل') renderSwapPicker(host, y, m, month, { from, to, shift, back });
    else renderBeforeAfter(host, month, to, shift);
  }

  /** The month grid. `mode` decides how each day is judged and painted. */
  function monthGrid(y, m, month, duties, mode) {
    const byDate = {};
    duties.filter(d => d.date.startsWith(month)).forEach(d => {
      (byDate[d.date] = byDate[d.date] || []).push(d);
    });

    const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
    const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const cells = [];
    for (let i = 0; i < 7; i++) cells.push(`<div class="dow">${DOW[i]}</div>`);
    for (let i = 0; i < first; i++) cells.push('<div class="day pad"></div>');

    for (let d = 1; d <= days; d++) {
      const iso = isoOf(y, m, d);
      const mine = byDate[iso] || [];
      const cls = ['day'];
      let click = '', badge = '';

      if (schedule.isHolidayDate(iso, new Set())) cls.push('hol');
      if (iso < today) cls.push('past');

      const state = mode.cell(iso, mine);
      if (state.cls) cls.push(...state.cls.split(' ').filter(Boolean));
      if (state.pick) click = ` data-date="${iso}"`;
      badge = state.badge || '';

      const tags = mine.map(duty => {
        const label = escapeHtml(duty.cat);
        if (!mode.canPickDuty) return `<span class="tag">${label}</span>`;
        if (!mode.canPickDuty(duty)) return `<span class="tag unavailable" data-unavailable>${label}</span>`;
        return `<button type="button" class="tag duty-picker" data-duty="${label}" aria-label="${label} · ${iso}">${label}</button>`;
      }).join('');
      cells.push(`<div class="${cls.join(' ')}"${click}><span class="dn">${d}</span>${tags}` +
        (badge ? `<span class="why">${escapeHtml(badge)}</span>` : '') + '</div>');
    }
    return `<div class="cal">${cells.join('')}</div>`;
  }

  function renderSwapPicker(host, y, m, month, { from, to, shift, back }) {
    const options = feasibleSwaps(from, shift, to).filter(duty => duty.date.startsWith(month));
    const allowed = new Set(options);
    const optionDates = new Set(options.map(d => d.date));
    const duties = dutiesOf(to);
    const inMonth = duties.filter(d => d.date.startsWith(month)).length;

    const grid = monthGrid(y, m, month, duties, {
      canPickDuty: duty => allowed.has(duty),
      cell: (iso, mine) => {
        if (!mine.length) return {};
        if (back && back.date === iso) return { cls: 'pick swappable sel', pick: true };
        // A day is offered when ANY duty on it can be traded — including a duty
        // on my own date, which is a real swap (ليلي ↔ نهاري on the one day).
        if (optionDates.has(iso)) return { cls: 'pick swappable', pick: true };
        if (iso < today !== shift.date < today) {
          return { cls: 'gone', badge: iso < today ? 'مضت' : 'قادمة' };
        }
        // say WHY, precisely — it is the difference between "ask for permission"
        // and "this can never work"
        // judge with the exchange applied, exactly as feasibleSwaps does
        const theirDuty = mine[0];
        if (!dialysisBalanceAllowed(shift, from, to) || !mine.some(duty => dialysisBalanceAllowed(duty, to, from))) {
          return { cls: 'blocked', badge: 'قيد الديال' };
        }
        if (!mine.some(duty => swapRules.exchangeAllowed(shift.cat, duty.cat, policies.emergencyOnly))) {
          return { cls: 'blocked', badge: 'قيد تبديل الإسعافات' };
        }
        const his = afterExchange(duties, theirDuty, shift, S.exceptional);
        const mineSide = afterExchange(dutiesOf(from), shift, theirDuty, S.exceptional);
        const why = !his.ok
          ? (his.sameDay ? 'لديه مناوبة يوم مناوبتك' : 'يسبب له ستريب')
          : (mineSide.sameDay ? 'لديك مناوبة هذا اليوم' : 'يسبب لك ستريب');
        return { cls: 'blocked', badge: why };
      }
    });

    const nOpts = options.length;
    host.innerHTML =
      `<div class="picker-head"><div class="pk-who"><i class="fas fa-user-doctor"></i> ` +
      `رزنامة <b>${escapeHtml(to.name)}</b></div>` +
      `<div class="pk-n"><span class="num">${inMonth}</span> مناوبة هذا الشهر · ` +
      `<span class="pk-ok"><span class="num">${nOpts}</span> متاحة للتبديل</span></div></div>` +
      grid +
      `<div class="pk-hint">${nOpts
        ? 'اضغط على مناوبة <b>خضراء</b> لتأخذها أنت. الحمراء لا تصلح، والسبب مكتوب عليها.'
        : 'لا توجد مناوبة لديه تناسب جدولك في هذا الشهر — جرّب شهراً آخر بالأسهم أعلاه.'}</div>`;
  }

  function calendarComparison(doc, shift, month) {
    const [y, m] = month.split('-').map(Number);
    const before = dutiesOf(doc);
    const after = dutiesAfter(doc, shift, null);
    const count = l => l.filter(d => d.date.startsWith(month)).length;

    const plain = monthGrid(y, m, month, before, { cell: () => ({}) });
    const marked = monthGrid(y, m, month, after, {
      cell: iso => iso === shift.date ? { cls: 'added', badge: 'مناوبتك' } : {}
    });

    return '<div class="ba">' +
      `<div class="ba-side"><div class="ba-h"><span class="ba-t">قبل</span>` +
      `<span class="ba-n"><span class="num">${count(before)}</span> مناوبة</span></div>${plain}</div>` +
      `<div class="ba-side"><div class="ba-h"><span class="ba-t after">بعد</span>` +
      `<span class="ba-n"><span class="num">${count(after)}</span> مناوبة</span></div>${marked}` +
      `<div class="ba-note">${shift.date.startsWith(month) ? 'مناوبتك مضافة بالأخضر' : 'المناوبة المضافة في شهر آخر'}</div></div>` +
      '</div>';
  }

  function renderBeforeAfter(host, month, doc, shift) {
    host.innerHTML =
      `<div class="picker-head"><div class="pk-who"><i class="fas fa-user-doctor"></i> ` +
      `رزنامة <b>${escapeHtml(doc.name)}</b> قبل الشيل وبعده</div></div>` +
      calendarComparison(doc, shift, month);
  }

  let candidateCalendar = null;

  function openCandidateCalendar({ doc }) {
    const months = S.months;
    const monthIndex = Math.max(0, months.indexOf(S.shift.date.slice(0, 7)));
    candidateCalendar = {
      from: S.from, to: doc, shift: S.shift, kind: S.kind, back: null, months, monthIndex
    };
    $('candidateCalendarTitle').textContent = 'رزنامة ' + doc.name;
    renderCandidateCalendar();
    $('candidateCalendar').showModal();
  }

  function renderCandidateCalendar() {
    if (!candidateCalendar) return;
    const { months, monthIndex } = candidateCalendar;
    $('candidateCalendarPrev').disabled = monthIndex === 0;
    $('candidateCalendarNext').disabled = monthIndex === months.length - 1;
    renderRecipientCalendar($('candidateCalendarBody'), $('candidateCalendarMonth'),
      months[monthIndex], candidateCalendar);
  }

  function stepCandidateCalendar(delta) {
    if (!candidateCalendar) return;
    const { monthIndex, months } = candidateCalendar;
    candidateCalendar.monthIndex = Math.min(months.length - 1, Math.max(0, monthIndex + delta));
    renderCandidateCalendar();
  }

  function selectCounterpart(target, selection, dialog = null) {
    if (!selection || selection.kind !== 'تبديل' || target.closest('[data-unavailable]')) return;
    const cell = target.closest('.day[data-date]');
    if (!cell) return;
    const { from, shift, to } = selection;
    const category = target.closest('[data-duty]')?.dataset.duty;
    const duty = feasibleSwaps(from, shift, to).find(option =>
      option.date === cell.dataset.date && (!category || option.cat === category));
    if (!duty) return;

    if (dialog) dialog.close();
    chooseRecipient(to, duty);
  }

  /* ---------------------------------------------------------- save as image */
  /**
   * Draws "قبل" and "بعد" onto a canvas and hands it to the resident as a PNG.
   * Everything is drawn by hand rather than screenshotted: no dependency, it
   * works offline and from file://, and the output stays legible on a phone.
   */
  function drawSchedule() {
    if (!S.to || !S.shift) return null;
    const month = S.months[S.m2];
    if (!month) return null;

    const [y, m] = month.split('-').map(Number);
    const mutual = S.kind === 'تبديل';
    const before = dutiesOf(S.to);
    const after = dutiesAfter(S.to, S.shift, mutual ? S.back : null);

    const PAD = 34, GAP = 7, COLS = 7, CELL_H = 74, DOW_H = 26;
    const W = 900;
    const cellW = (W - PAD * 2 - GAP * (COLS - 1)) / COLS;
    const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
    const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const rows = Math.ceil((first + days) / COLS);
    const gridH = DOW_H + rows * (CELL_H + GAP);
    const HEAD = 118, SECT = 46, FOOT = 58;
    // شيل shows the month twice (before / after); تبديل shows it once, exactly
    // as step 5 does — the button is labelled accordingly.
    const panels = mutual ? 1 : 2;
    const H = HEAD + (SECT + gridH + 26) * panels + FOOT;

    // Always 2×: the file is meant to be read on a phone, so it must stay
    // crisp even when the browser reports a 1× screen.
    const dpr = 2;
    const cv = document.createElement('canvas');
    cv.width = W * dpr; cv.height = H * dpr;
    const c = cv.getContext('2d');
    c.scale(dpr, dpr);
    c.direction = 'rtl';
    c.textBaseline = 'top';

    const FONT = '"Cairo", "Segoe UI", system-ui, sans-serif';
    const font = (size, weight) => `${weight || 400} ${size}px ${FONT}`;
    const round = (x, yy, w, h, r) => {
      c.beginPath();
      c.moveTo(x + r, yy);
      c.arcTo(x + w, yy, x + w, yy + h, r);
      c.arcTo(x + w, yy + h, x, yy + h, r);
      c.arcTo(x, yy + h, x, yy, r);
      c.arcTo(x, yy, x + w, yy, r);
      c.closePath();
    };

    // background
    c.fillStyle = '#ffffff';
    c.fillRect(0, 0, W, H);

    // header
    c.fillStyle = '#1b5e43';
    c.fillRect(0, 0, W, 6);
    c.textAlign = 'right';
    c.fillStyle = '#14251d';
    c.font = font(27, 700);
    c.fillText(S.to.name, W - PAD, 30);
    c.fillStyle = '#5c6b64';
    c.font = font(15, 500);
    c.fillText(`جدول المناوبات — ${AR_MONTHS[m - 1]} ${y}`, W - PAD, 68);
    c.textAlign = 'left';
    c.font = font(13, 600);
    c.fillStyle = '#1b5e43';
    c.fillText(mutual ? 'تبديل' : 'شيل مناوبة', PAD, 34);
    c.fillStyle = '#5c6b64';
    c.font = font(12, 400);
    const gives = `${S.shift.cat} — ${fmt(S.shift.date)}`;
    c.fillText(mutual && S.back ? `${gives}  ⇄  ${S.back.cat} — ${fmt(S.back.date)}` : gives, PAD, 56);

    const grid = (list, top, isAfter) => {
      const byDate = {};
      list.filter(d => d.date.startsWith(month))
        .forEach(d => { (byDate[d.date] = byDate[d.date] || []).push(d); });

      c.textAlign = 'center';
      c.font = font(12, 700);
      c.fillStyle = '#5c6b64';
      for (let i = 0; i < COLS; i++) {
        const x = W - PAD - (i + 1) * cellW - i * GAP;
        c.fillText(DOW[i], x + cellW / 2, top + 5);
      }

      for (let d = 1; d <= days; d++) {
        const idx = first + d - 1;
        const col = idx % COLS, row = Math.floor(idx / COLS);
        const x = W - PAD - (col + 1) * cellW - col * GAP;
        const yy = top + DOW_H + row * (CELL_H + GAP);
        const iso = isoOf(y, m, d);
        const duties = byDate[iso] || [];
        const isAdded = isAfter && iso === S.shift.date;
        const isBack = isAfter && mutual && S.back && iso === S.back.date;
        const holiday = schedule.isHolidayDate(iso, new Set());

        let fill = '#ffffff', stroke = '#e3e8e5', dn = '#5c6b64';
        if (isAdded) { fill = '#e8f3ed'; stroke = '#1b5e43'; dn = '#14432f'; }
        else if (isBack) { fill = '#fdeeec'; stroke = '#c0392b'; dn = '#c0392b'; }
        else if (holiday) { fill = '#fdf6f5'; stroke = '#f3ddda'; dn = '#c0392b'; }

        round(x, yy, cellW, CELL_H, 9);
        c.fillStyle = fill; c.fill();
        c.strokeStyle = stroke; c.lineWidth = isAdded || isBack ? 2 : 1; c.stroke();

        c.textAlign = 'right';
        c.font = font(13, 700);
        c.fillStyle = dn;
        c.fillText(String(d), x + cellW - 8, yy + 6);

        c.textAlign = 'center';
        duties.slice(0, 2).forEach((duty, k) => {
          const ty = yy + 26 + k * 22;
          round(x + 5, ty, cellW - 10, 19, 5);
          c.fillStyle = isAdded ? '#1b5e43' : '#eef4f1'; c.fill();
          c.fillStyle = isAdded ? '#ffffff' : '#1b5e43';
          c.font = font(10.5, 700);
          let label = duty.cat || '';
          while (c.measureText(label).width > cellW - 16 && label.length > 3) label = label.slice(0, -1);
          if (label !== duty.cat) label = label.slice(0, -1) + '…';
          c.fillText(label, x + cellW / 2, ty + 3);
        });
        if (isAdded) {
          c.fillStyle = '#1b5e43'; c.font = font(9, 700);
          c.fillText('مضافة', x + cellW / 2, yy + CELL_H - 15);
        }
      }
    };

    const section = (label, count, top, accent) => {
      c.textAlign = 'right';
      c.font = font(17, 700);
      c.fillStyle = accent;
      c.fillText(label, W - PAD, top);
      c.font = font(13, 500);
      c.fillStyle = '#5c6b64';
      c.fillText(`${count} مناوبة في الشهر`, W - PAD - c.measureText(label).width - 90, top + 3);
      c.strokeStyle = accent; c.lineWidth = 2;
      c.beginPath(); c.moveTo(PAD, top + 30); c.lineTo(W - PAD, top + 30); c.stroke();
    };

    const inMonth = l => l.filter(d => d.date.startsWith(month)).length;
    let top = HEAD;
    if (panels === 2) {
      section('قبل الشيل', inMonth(before), top, '#5c6b64');
      grid(before, top + SECT, false);
      top += SECT + gridH + 26;
      section('بعد الشيل', inMonth(after), top, '#1b5e43');
      grid(after, top + SECT, true);
    } else {
      section('الرزنامة بعد التبديل', inMonth(after), top, '#1b5e43');
      grid(after, top + SECT, true);
    }

    c.textAlign = 'center';
    c.font = font(11.5, 400);
    c.fillStyle = '#8b978f';
    c.fillText('قسم الأمراض الداخلية — مشفى حلب الجامعي · هذه صورة توضيحية، والجدول الرسمي هو المعتمد',
      W / 2, H - FOOT + 20);
    return cv;
  }

  /** Shows the drawn schedule so it can be checked, then saved. */
  function showImage() {
    const cv = drawSchedule();
    if (!cv) { toast('اختر المناوبة والطبيب أولاً', true); return; }

    const name = `مناوبات-${(S.to.name || '').replace(/\s+/g, '-')}-${S.months[S.m2]}.png`;
    const box = $('imgModal');
    const img = $('imgPreview');
    img.src = cv.toDataURL('image/png');
    img.alt = `جدول مناوبات ${S.to.name}`;
    box.hidden = false;
    document.body.style.overflow = 'hidden';

    $('imgSave').onclick = () => {
      cv.toBlob(blob => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = name;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        toast('حُفظت الصورة');
      }, 'image/png');
    };
  }

  function closeImage() {
    $('imgModal').hidden = true;
    document.body.style.overflow = '';
    $('imgPreview').src = '';
  }

  let splitPreview;
  let splitPreviewTimer;

  function validateSplitPreview() {
    const feedback = $('splitValidation');
    feedback.hidden = true;
    if (!isSplit() || !S.from || !S.to || !S.shift || !S.splitFirst) return true;
    if (genderBlocked(S.shift.cat, S.from) || genderBlocked(S.shift.cat, S.to)) {
      feedback.textContent = 'مناوبات إسعاف الباب مخصّصة للأطباء الذكور.';
      feedback.hidden = false;
      return false;
    }
    if (!policies.restrictSplits) return true;

    const auth = ADMIN_MODE
      ? { passcode: $('adminPasscode').value, fromAbbr: S.from.abbr }
      : { token: AUH.storage.get(TOKEN_KEY) };
    if (ADMIN_MODE && !auth.passcode) return true;
    const data = {
      ...auth, id: S.editSplitId, shiftDate: S.shift.date, shiftType: S.shift.cat,
      toAbbr: S.to.abbr, splitFirst: S.splitFirst
    };
    const key = JSON.stringify(data);
    if (splitPreview?.key !== key) {
      clearTimeout(splitPreviewTimer);
      const state = splitPreview = { key, pending: true };
      splitPreviewTimer = setTimeout(async () => {
        try {
          const result = await AUH.data.swapRequests.previewShiftSplit(data);
          state.message = result?.state === 'ok' ? '' : result?.message;
        } catch (error) {
          state.message = '';
        }
        state.pending = false;
        if (splitPreview === state) validateSend();
      }, 250);
    }
    feedback.textContent = splitPreview.pending ? 'جارٍ التحقق من شروط الشفت…' : splitPreview.message || '';
    feedback.hidden = !feedback.textContent;
    return !splitPreview.pending && !splitPreview.message;
  }

  function validateSend() {
    let ok = !!(S.from && S.to && S.shift) && keyOf(S.from) !== keyOf(S.to);
    if (ok && isSplit()) {
      ok = Boolean(splitEligible(S.shift) && S.to.abbr && S.splitFirst && !genderBlocked(S.shift.cat, S.to));
    } else if (ok) {
      const mutual = S.kind === 'تبديل';
      const give = mutual && S.back ? S.back : null;
      ok = afterExchange(dutiesOf(S.to), give, S.shift, S.exceptional).ok
        && !genderBlocked(S.shift.cat, S.to);
      ok = ok && dialysisBalanceAllowed(S.shift, S.from, S.to);
      if (ok && mutual) {
        ok = !!S.back
          && dialysisBalanceAllowed(S.back, S.to, S.from)
          && !sameDuty(S.shift, S.back)
          && swapRules.exchangeAllowed(S.shift.cat, S.back.cat, policies.emergencyOnly)
          && !genderBlocked(S.back.cat, S.from)
          && afterExchange(dutiesOf(S.from), S.shift, S.back, S.exceptional).ok;
      }
    }
    const splitAllowed = validateSplitPreview();
    const ready = ok && splitAllowed && $('agree').checked;
    $('send').disabled = !ready;
  }

  /* ------------------------------------------------------------------- send */
  function payload() {
    if (isSplit()) {
      return {
        kind: S.kind, fromName: S.from.name, fromAbbr: S.from.abbr,
        shiftDate: S.shift.date, shiftType: S.shift.cat,
        toName: S.to.name, toAbbr: S.to.abbr, splitFirst: S.splitFirst,
        reason: $('reason').value.trim(),
        notes: $('notes').value.trim()
      };
    }
    // "شيل" still has to fill the counterpart questions — the form requires
    // them, and its own instructions say to repeat the original duty there.
    const back = S.kind === 'تبديل' && S.back ? S.back : S.shift;
    const mutualReq = S.kind === 'تبديل';
    const giveDuty = mutualReq && S.back ? S.back : null;
    const takerSide = afterExchange(dutiesOf(S.to), giveDuty, S.shift, true);
    const mySide = mutualReq && S.back
      ? afterExchange(dutiesOf(S.from), S.shift, S.back, true)
      : { strip: false, prev: null, next: null };

    const stripWho = [
      takerSide.strip && `${S.to.name}: ${[takerSide.prev && `مناوبة ${fmt(takerSide.prev.date)}`,
        takerSide.next && `مناوبة ${fmt(takerSide.next.date)}`].filter(Boolean).join(' و')}`,
      mySide.strip && `${S.from.name}: ${[mySide.prev && `مناوبة ${fmt(mySide.prev.date)}`,
        mySide.next && `مناوبة ${fmt(mySide.next.date)}`].filter(Boolean).join(' و')}`
    ].filter(Boolean);

    const notes = [
      $('notes').value.trim(),
      // The reviewer must see in the sheet that this is an exception and what
      // exactly makes it one — not have to work it out from the dates.
      S.shift.date < today
        ? `⏱ طلب متأخر — المناوبة تمّت بتاريخ ${fmt(S.shift.date)} قبل تقديم الطلب.`
        : '',
      stripWho.length
        ? `⚠ طلب استثنائي — يتضمّن مناوبتين متتاليتين (ستريب): ${stripWho.join(' · ')}`
        : 'تم التحقق آلياً: لا مناوبة في نفس اليوم، ولا في اليوم السابق أو التالي.'
    ].filter(Boolean).join('\n');

    return {
      kind: S.kind,
      fromName: S.from.name, fromAbbr: S.from.abbr,
      // النصّ الخام تماماً كما في عمود الجدول — لا تحويلٍ ولا كنية. كان
      // `formCategory()` يُترجم الاسمَ لصيغة نموذج Google القديم المهجور
      // (مثلاً "تالت" ← "ثالث")، فيصل الخادمَ اسمٌ لا يطابق أيّ عمودٍ حقيقيّ
      // في الجدول الحيّ فيفشل التنفيذ — راجع تعليق الحذف تحت الدالّة.
      shiftDate: S.shift.date, shiftType: S.shift.cat,
      toName: S.to.name, toAbbr: S.to.abbr,
      backDate: back.date, backType: back.cat || '',
      // The department reads "نفس نوع المناوبة" as the same GROUP
      // (عنايات / إسعاف / أجنحة), not the exact category.
      conditions: (S.kind !== 'تبديل' || !S.back || S.back.group === S.shift.group) ? 'نعم' : 'لا',
      exceptional: stripWho.length > 0,
      reason: $('reason').value.trim(),
      notes
    };
  }

  const TOKEN_KEY = 'auh_swap_session';

  /** يرسل عبر حسابات النظام الجديد (نظام-التبديل.gs) — لا نموذج Google بعد الآن. */
  function send() {
    if ($('send').disabled || $('send').classList.contains('is-busy')) return;
    const data = payload();
    const splitting = data.kind === 'شفت';
    const editId = S.editSplitId;
    const btn = $('send');

    const requestData = {
      kind: data.kind,
      shiftDate: data.shiftDate, shiftType: data.shiftType,
      toAbbr: data.toAbbr, toName: data.toName,
      backDate: data.backDate, backType: data.backType, splitFirst: data.splitFirst,
      reason: data.reason, notes: data.notes,
      urgent: !splitting && $('urgent').checked,
      agreedResponsibility: $('agree') && $('agree').checked
    };

    let submit;
    if (ADMIN_MODE) {
      const passcode = $('adminPasscode').value;
      if (!passcode) { toast('اكتب كلمة سرّ الأدمن.', true); return; }
      submit = AUH.data.swapRequests.adminSubmitRequest(passcode, Object.assign({
        fromAbbr: data.fromAbbr, fromName: data.fromName
      }, requestData));
    } else {
      const token = AUH.storage.get(TOKEN_KEY);
      if (!token) { toast('سجّل الدخول أولاً.', true); return; }
      submit = editId
        ? AUH.data.swapRequests.editShiftSplit(token, editId, requestData)
        : AUH.data.swapRequests.submitRequest(token, requestData);
    }

    btn.disabled = true; btn.classList.add('is-busy');
    submit.then(res => {
      btn.disabled = false; btn.classList.remove('is-busy');
      if (!res || res.state !== 'ok') { toast((res && res.message) || 'تعذّر إرسال الطلب.', true); return; }
      if (splitting && !res.splitApplied) { toast('تعذّر تأكيد تسجيل الشفت. حاول مجدداً.', true); return; }
      $('requestDoneTitle').textContent = editId ? 'تم تعديل الشفت' : splitting ? 'تم تسجيل الشفت' : 'تم إرسال الطلب';
      $('requestDoneText').textContent = splitting
        ? 'سُجّل توزيع الفترتين في جدول المناوبات. تبقى المناوبة كاملة باسم صاحبها الأصلي.'
        : res.requiresBalanceReview
          ? 'يتطلّب الطلب موافقة الإدارة لأنه يؤثر على توازن الذكور والإناث في المناوبة.'
          : res.autoApproved && !res.scheduleResult?.startsWith('فشل')
            ? 'اعتُمد الطلب ونُفّذ في جدول المناوبات.'
            : 'سُجّل الطلب. تابع حالته في «طلباتي».';
      S.editSplitId = '';
      $('form').hidden = true;
      $('done').hidden = false;
      window.scrollTo({ top: 0, behavior: 'smooth' });
      if (!ADMIN_MODE) loadMyRequests();
    }).catch(err => {
      btn.disabled = false; btn.classList.remove('is-busy');
      toast(err.message || 'تعذّر إرسال الطلب.', true);
    });
  }

  /* ------------------------------------------------------------- طلباتي */
  const STATUS_LABEL = {
    pending_admin: 'بانتظار اعتماد الأدمن',
    approved: 'اعتُمِد',
    rejected_by_admin: 'رفضه الأدمن',
    cancelled_by_requester: 'ألغيتَه'
  };
  const STATUS_CLASS = {
    pending_admin: 'pending', approved: 'approved', rejected_by_admin: 'rejected',
    cancelled_by_requester: 'rejected'
  };

  let splitDeletePending = false;

  function beginSplitEdit(request) {
    if (!S.from || normAr(S.from.abbr) !== normAr(request.fromAbbr)) {
      toast('سجّل الدخول بحساب صاحب المناوبة.', true);
      return;
    }
    if ($('send').classList.contains('is-busy')) return;
    S.editSplitId = request.id;
    S.kind = 'شفت';
    S.back = null;
    S.splitDate = request.shiftDate;
    const category = shiftSplits.categoryKey(request.shiftType);
    S.shift = splitDuties().find(duty => shiftSplits.categoryKey(duty.cat) === category) || null;
    S.to = S.roster.find(person => normAr(person.abbr) === normAr(request.toAbbr)) || null;
    S.splitFirst = S.to ? request.splitFirst : '';
    $('kind').querySelectorAll('button').forEach(button => {
      button.classList.toggle('on', button.dataset.kind === S.kind);
    });
    $('q2').disabled = false;
    $('q2').value = S.to?.name || '';
    chosenBox($('ch2'), S.to, () => {
      $('q2').value = ''; S.to = null; S.splitFirst = ''; refresh();
    });
    $('notes').value = request.notes || '';
    $('reason').value = request.reason || '';
    $('agree').checked = false;
    const monthIndex = S.months.indexOf(request.shiftDate.slice(0, 7));
    if (monthIndex >= 0) S.m1 = monthIndex;
    $('done').hidden = true;
    $('form').hidden = false;
    refresh();
    $('s3').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function renderMySplits(list) {
    const section = $('mySplitsSection');
    const host = $('mySplitsList');
    section.hidden = false;
    const card = request => `<article class="req-item">
      <div>
        <div class="who">${escapeHtml(request.shiftType)} · ${escapeHtml(AUH.dates.formatDisplayDateWithDay(request.shiftDate))}</div>
        <div class="what">${shiftSplits.requestPeriods(request).map(period =>
          `${period.label} <bdi dir="ltr">${escapeHtml(period.time)}</bdi> · ${escapeHtml(period.name)}`).join('<br>')}</div>
        <span class="req-badge ${STATUS_CLASS[request.status] || 'pending'}">${escapeHtml(request.status === 'approved' ? 'مسجّل' : STATUS_LABEL[request.status] || request.status)}</span>
      </div>
      ${request.perspective === 'mine' && request.status === 'approved' ? `<div class="split-actions">
        <button type="button" data-split-edit="${escapeHtml(request.id)}">تعديل</button>
        <button type="button" data-split-delete="${escapeHtml(request.id)}">حذف</button>
      </div>` : ''}
    </article>`;
    host.innerHTML = requestLane('شفت قدّمته', list.filter(r => r.perspective === 'mine' && !r.submittedByAdmin), card) +
      requestLane('شفت أشارك فيه', list.filter(r => r.perspective !== 'mine' || r.submittedByAdmin), card);

    host.onclick = async event => {
      const button = event.target.closest('button');
      if (!button || splitDeletePending) return;
      const request = list.find(r => r.id === (button.dataset.splitEdit || button.dataset.splitDelete));
      if (!request) return;
      if (button.dataset.splitEdit) { beginSplitEdit(request); return; }
      if (!window.confirm('حذف هذا الشفت من جدول المناوبات؟')) return;
      const token = AUH.storage.get(TOKEN_KEY);
      if (!token) { toast('سجّل الدخول أولاً.', true); return; }
      splitDeletePending = true;
      button.disabled = true;
      try {
        const result = await AUH.data.swapRequests.cancelRequest(token, request.id);
        if (result?.state !== 'ok') { toast(result?.message || 'تعذّر حذف الشفت.', true); return; }
        if (S.editSplitId === request.id) resetForNewRequest();
        toast('تم حذف الشفت.');
        loadMyRequests();
      } catch (error) {
        toast(error.message || 'تعذّر حذف الشفت.', true);
      } finally {
        splitDeletePending = false;
        button.disabled = false;
      }
    };
  }

  function loadMyRequests() {
    const host = $('myRequestsList');
    if (!host) return;
    const token = AUH.storage.get(TOKEN_KEY);
    if (!token) {
      S.activeSplits = [];
      $('mySplitsSection').hidden = true;
      host.innerHTML = '<p class="step-hint">سجّل الدخول لترى طلباتك.</p>';
      return;
    }

    AUH.data.swapRequests.myRequests(token).then(res => {
      if (!res || res.state !== 'ok') { host.innerHTML = `<p class="step-hint">${escapeHtml((res && res.message) || 'تعذّر التحميل.')}</p>`; return; }
      if (token !== AUH.storage.get(TOKEN_KEY)) return;
      const requests = res.requests || [];
      const splits = requests.filter(request => request.kind === 'شفت');
      S.activeSplits = splits.filter(request => request.status === 'approved');
      renderMyRequests(requests.filter(request => request.kind !== 'شفت'), requests.length);
      renderMySplits(splits);
      if (isSplit() && S.from && !ADMIN_MODE) {
        calendar($('cal1'), $('cal1t'), { doctor: S.from, monthIdx: S.m1, mode: 'pick', selected: S.splitDate });
      }
    }).catch(() => { host.innerHTML = '<p class="step-hint">تعذّر التحميل — أعد تحميل الصفحة.</p>'; });
  }

  let myRequestsAutoRefreshTimer = null;
  /** تحديثٌ تلقائيٌّ كل ٣٠ ثانية — يتخطّى نفسه إن كان زرّ إلغاءٍ مسلَّحاً الآن. */
  function startMyRequestsAutoRefresh() {
    clearInterval(myRequestsAutoRefreshTimer);
    myRequestsAutoRefreshTimer = setInterval(() => {
      if (splitDeletePending || document.querySelector('.req-cancel-btn.armed')) return;
      loadMyRequests();
    }, 30000);
  }

  let disarmCancelBtns = null; // listener الوحيد النشط — يُستبدَل لا يتراكم عبر الرسمات

  const MY_KIND_CLASS = { 'شيل': 'kind-shel', 'تبديل': 'kind-swap', 'شفت': 'kind-swap' };

  function requestLane(title, list, card) {
    return `<section class="request-lane"><h3>${title}</h3>${list.map(card).join('') ||
      '<p class="step-hint">لا توجد طلبات.</p>'}</section>`;
  }

  function renderMyRequests(list, count) {
    const host = $('myRequestsList');
    const countEl = $('myReqCount');
    if (countEl) { countEl.textContent = count; countEl.hidden = !count; }
    if (disarmCancelBtns) { document.removeEventListener('click', disarmCancelBtns); disarmCancelBtns = null; }
    const card = r => {
      const dir = r.submittedByAdmin ? `قدّمته الإدارة · ${escapeHtml(r.fromName)} / ${escapeHtml(r.toName)}` : r.perspective === 'toMe' ? `مقدّم الطلب · ${escapeHtml(r.fromName)}` : `الطبيب الآخر · ${escapeHtml(r.toName)}`;
      const cls = STATUS_CLASS[r.status] || 'pending';
      const label = r.kind === 'شفت' && r.status === 'approved' ? 'تم التسجيل' : STATUS_LABEL[r.status] || r.status;
      const urgentBadge = r.urgent ? '<span class="req-badge urgent"><i class="fas fa-triangle-exclamation"></i> عاجل</span>' : '';
      // الإلغاء متاحٌ لصاحب الطلب وحده (لا للطرف الآخر)، وما دام لم يبتّ فيه الأدمن بعد.
      const cancelBtn = (r.perspective === 'mine' && r.status === 'pending_admin')
        ? `<button type="button" class="req-cancel-btn" data-id="${escapeHtml(r.id)}" title="إلغاء الطلب" aria-label="إلغاء الطلب"><i class="fas fa-xmark"></i></button>`
        : '';

      return `<div class="req-item">
        <div><div class="who">${dir}</div>
        <div class="what"><span class="req-badge ${MY_KIND_CLASS[r.kind] || ''}">${escapeHtml(r.kind)}</span>${escapeHtml(r.shiftType)} — ${escapeHtml(AUH.dates.formatDisplayDateWithDay(r.shiftDate))}</div>
        ${r.kind === 'تبديل' ? `<div class="what">المناوبة المقابلة · ${escapeHtml(r.backType)} · ${escapeHtml(AUH.dates.formatDisplayDateWithDay(r.backDate))}</div>` : ''}</div>
        <div class="req-actions">${urgentBadge}<span class="req-badge ${cls}">${escapeHtml(label)}</span>${cancelBtn}</div>
      </div>`;
    };
    host.innerHTML = requestLane('طلبات قدّمتها', list.filter(r => r.perspective === 'mine' && !r.submittedByAdmin), card) +
      requestLane('طلبات أنا طرف فيها', list.filter(r => r.perspective !== 'mine' || r.submittedByAdmin), card);

    // ضغطةٌ أولى تُسلِّح الزرّ (يتّسع ويحمر ويطلب تأكيداً)، وضغطةٌ ثانية خلال
    // ٤ ثوانٍ تُنفِّذ الإلغاء فعلاً — بلا confirm() أصليّ، اتّساقاً مع بقية
    // الموقع. أيّ نقرٍ آخر في الصفحة أو انتهاء المهلة يُلغي التسليح.
    let armedBtn = null, armedTimer = null;
    const disarm = () => {
      if (armedBtn) { armedBtn.classList.remove('armed'); armedBtn.innerHTML = '<i class="fas fa-xmark"></i>'; }
      armedBtn = null;
      clearTimeout(armedTimer);
    };

    host.querySelectorAll('.req-cancel-btn').forEach(btn => btn.addEventListener('click', e => {
      e.stopPropagation();
      if (btn !== armedBtn) {
        disarm();
        armedBtn = btn;
        btn.classList.add('armed');
        btn.innerHTML = '<i class="fas fa-triangle-exclamation"></i> تأكيد الإلغاء';
        armedTimer = setTimeout(disarm, 4000);
        return;
      }

      disarm();
      btn.disabled = true;
      const token = AUH.storage.get(TOKEN_KEY);
      AUH.data.swapRequests.cancelRequest(token, btn.dataset.id).then(res => {
        if (!res || res.state !== 'ok') {
          toast((res && res.message) || 'تعذّر إلغاء الطلب.', true);
          btn.disabled = false;
          return;
        }
        toast('أُلغي الطلب.');
        loadMyRequests();
      }).catch(() => { toast('تعذّر إلغاء الطلب — حاول مجدداً.', true); btn.disabled = false; });
    }));
    disarmCancelBtns = disarm;
    document.addEventListener('click', disarmCancelBtns);
  }

  /**
   * Deep link: swap.html?from=<abbr|name>&date=YYYY-MM-DD&to=<abbr|name>
   * Lets a doctor share a half-filled request, and lets the reviewer reopen one
   * exactly as it was submitted.
   */
  function applyLink() {
    const p = new URLSearchParams(location.search);
    const find = v => {
      const q = (v || '').trim();
      if (!q) return null;
      return S.roster.find(r => normAr(r.abbr) === normAr(q) || normAr(r.name) === normAr(q)) ||
        S.roster.find(r => smartSearch(`${r.name} ${r.abbr}`, q)) || null;
    };

    const from = find(p.get('from'));
    if (from) {
      S.from = from;
      $('q1').value = from.name;
      openBestMonth(from);
      chosenBox($('ch1'), from, () => { $('q1').value = ''; S.from = null; refresh(); });
    }

    const date = (p.get('date') || '').trim();
    if (S.from && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
      const duty = dutiesOf(S.from).find(d => d.date === date);
      if (duty) {
        S.shift = duty;
        const i = S.months.indexOf(date.slice(0, 7));
        if (i >= 0) S.m1 = S.m2 = i;
      }
    }

    const to = find(p.get('to'));
    if (to && S.from && keyOf(to) !== keyOf(S.from) && to.joined) {
      S.to = to;
      $('q2').value = to.name;
      chosenBox($('ch2'), to, () => { $('q2').value = ''; S.to = null; refresh(); });
    }

    if (from || date || to) refresh();
  }

  function toast(msg, bad) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.toggle('bad', !!bad);
    el.classList.add('show');
    setTimeout(() => el.classList.remove('show'), 4200);
  }

  /* ------------------------------------------------------------------ wiring */
  function wire() {
    combo('q1', 'l1', doc => {
      S.from = doc; S.shift = null; S.back = null; S.splitDate = ''; S.splitFirst = '';
      if (doc) openBestMonth(doc);
      chosenBox($('ch1'), doc, () => { $('q1').value = ''; S.from = null; S.shift = null; refresh(); });
      refresh();
    });

    combo('q2', 'l2', chooseRecipient);

    $('kind').addEventListener('click', e => {
      const b = e.target.closest('button[data-kind]');
      if (!b) return;
      if (S.kind === b.dataset.kind) return;
      if (isSplit() || b.dataset.kind === 'شفت') $('agree').checked = false;
      S.kind = b.dataset.kind;
      S.splitDate = '';
      S.splitFirst = '';
      if (isSplit() && S.shift) {
        S.splitDate = S.shift.date;
        const options = splitDuties();
        if (!options.includes(S.shift)) S.shift = options[0] || null;
      }

      // Switching the kind of request changes WHO is eligible entirely, so the
      // chosen colleague is cleared — keeping it would leave a name selected
      // that the new mode may not even allow. My own identity and my chosen
      // duty are mine, and they stay.
      S.to = null;
      S.back = null;
      $('q2').value = '';
      $('ab2').value = '';
      $('ch2').innerHTML = '';

      $('kind').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
      refresh();
    });

    $('cal1').addEventListener('click', e => {
      const cell = e.target.closest('.day[data-date]');
      if (!cell) return;
      const date = cell.dataset.date;
      S.splitDate = isSplit() ? date : '';
      const list = isSplit() ? splitDuties() : dutiesOf(S.from).filter(d => d.date === date);
      if (!list.length) return;
      S.shift = list[0];
      S.splitFirst = '';
      if (S.to) { const i = S.months.indexOf(date.slice(0, 7)); if (i >= 0) S.m2 = i; }
      refresh();
      $('s4').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });


    $('splitDuty').addEventListener('change', e => {
      S.shift = splitDuties().find(duty => duty.cat === e.target.value) || null;
      S.splitFirst = '';
      refresh();
    });
    $('splitFirst').addEventListener('change', e => {
      S.splitFirst = e.target.value;
      refresh();
    });

    $('saveImg').addEventListener('click', showImage);
    $('imgClose').addEventListener('click', closeImage);
    $('imgModal').addEventListener('click', e => { if (e.target.id === 'imgModal') closeImage(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('imgModal').hidden) closeImage(); });
    $('candidateCalendar').addEventListener('close', () => { candidateCalendar = null; });
    $('candidateCalendarPrev').addEventListener('click', () => stepCandidateCalendar(-1));
    $('candidateCalendarNext').addEventListener('click', () => stepCandidateCalendar(1));
    $('candidateCalendarBody').addEventListener('click', e =>
      selectCounterpart(e.target, candidateCalendar, $('candidateCalendar')));
    $('cal2').addEventListener('click', e => selectCounterpart(e.target, S));

    const step = (which, delta) => {
      if (which === 1) S.m1 = Math.min(S.months.length - 1, Math.max(0, S.m1 + delta));
      else S.m2 = Math.min(S.months.length - 1, Math.max(0, S.m2 + delta));
      refresh();
    };
    $('p1').addEventListener('click', () => step(1, -1));
    $('n1').addEventListener('click', () => step(1, 1));
    $('p2').addEventListener('click', () => step(2, -1));
    $('n2').addEventListener('click', () => step(2, 1));

    ['agree', 'reason', 'notes'].forEach(id =>
      $(id).addEventListener('input', validateSend));
    $('agree').addEventListener('change', validateSend);
    $('adminPasscode').addEventListener('input', validateSend);
    $('send').addEventListener('click', send);
    $('cancelSplitEdit').addEventListener('click', resetForNewRequest);

    refresh();
  }

  /**
   * «طلب جديد» بعد الإرسال — بلا `location.reload()` ولا أي اتصال بالخادم: لا
   * داعي لإعادة التحقّق من الجلسة أو إعادة تحميل الجدول، فالمستخدم لا يزال
   * مسجَّلاً دخوله في نفس الصفحة فعلياً. كان إعادةُ التحميل سابقاً تُظهر
   * شاشة «التحقّق من الجلسة» مجدداً — يبدو للمستخدم وكأنه يسجّل الدخول من
   * جديد في كل مرة، رغم أنه لم يخرج فعلاً.
   */
  function resetForNewRequest() {
    splitPreview = null;
    S.to = null; S.shift = null; S.back = null; S.splitDate = ''; S.splitFirst = ''; S.editSplitId = '';
    $('q2').value = ''; $('ab2').value = ''; $('ch2').innerHTML = '';
    $('notes').value = '';
    $('reason').value = '';
    if ($('agree')) $('agree').checked = false;
    if ($('urgent')) $('urgent').checked = false;

    const upcoming = S.months.findIndex(m => m >= today.slice(0, 7));
    S.m1 = S.m2 = upcoming < 0 ? Math.max(0, S.months.length - 1) : upcoming;

    $('done').hidden = true;
    $('form').hidden = false;
    refresh();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // كل سكربتات swap.html صارت `defer` (تحميلٌ متوازٍ أسرع) — وهذا يضمن أن
  // هذا السطر نفسه لا يُنفَّذ إلا بعد انتهاء التحليل، أي أن `readyState`
  // يكون بالفعل "interactive" لا "loading" عندما يصل التنفيذ إلى هنا. كان
  // هذا الملفّ يحتوي أيضاً فحصاً احتياطياً `if (document.readyState !== 'loading')
  // boot();` من أيام التحميل غير المؤجَّل — فصار ذلك الفحص يُنفِّذ boot() فوراً
  // هنا، ثم يُنفِّذها مرّةً ثانية `DOMContentLoaded` بعد لحظات، فيُضاعَف كل
  // شيءٍ في S.duties (كل مناوبةٍ تُحسَب مرّتين بالضبط — هذا سبب الأعداد
  // الخاطئة التي ضاعفت كل رقمٍ في الصفحة). السطر الاحتياطي حذفٌ لا نقل، فلا
  // داعي له إطلاقاً مع `defer` — المستمع وحده يكفي ويضمن تنفيذاً واحداً فقط.
  document.addEventListener('DOMContentLoaded', boot);

  AUH.swap = {
    setAuthIdentity(identity) {
      authIdentity = identity || null;
      applyAuthIdentity();
      applyFindAutofill();
      if (identity) { loadMyRequests(); startMyRequestsAutoRefresh(); }
    },
    resetForNewRequest
  };
})(typeof window !== 'undefined' ? window : globalThis);
