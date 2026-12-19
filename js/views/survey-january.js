/** January 2027 survey. The browser keeps the private key used to reopen a response. */
(function (global) {
  'use strict';

  const AUH = global.AUH;
  const { escapeHtml: esc, smartSearch, toAsciiDigits } = AUH.text;
  const client = AUH.data.appsScriptClient.createClient(() => AUH.config.januarySurvey.endpoint);
  const oldDeployment = 'نسخة تطبيق الاستبيان المنشورة قديمة. يُرجى تحديث نشر Apps Script.';
  const el = id => document.getElementById(id);
  const state = { email: '', session: '', profile: null, answers: null, saved: false };
  const editKey = email => 'auh_january_2027_edit:' + email.toLowerCase();
  const deadlineLabel = new Intl.DateTimeFormat('ar-SY', {
    timeZone: 'Asia/Damascus', dateStyle: 'long', timeStyle: 'short'
  });
  let deadlineTimer;
  let deadlineCheck;

  async function request(action, input) {
    let result;
    try {
      result = await client.postAndPoll(action, input, { backgroundPost: true, tries: 10, gapMs: 1000, timeoutMs: 3500 });
    } catch (error) {
      const status = await client.read({action: 'status'}, 2500).catch(() => null);
      if (!status) throw new Error('تعذّر فتح تطبيق الاستبيان. تحقّق من الاتصال أو اطلب من المسؤول فحص رابط النشر وصلاحية الوصول.');
      if (status.protocol !== 'january-email-v2') throw new Error(oldDeployment);
      if (status.state === 'error') throw new Error(status.message);
      if (status.closed) return { code: 'closed', ...status };
      throw new Error('تطبيق الاستبيان متاح، لكن لم يصل تأكيد الطلب. حاول مجدداً.');
    }
    if (result.code === 'unsupported_action' || result.message === 'طلب غير معروف.') throw new Error(oldDeployment);
    return result;
  }

  function banner(message) {
    el('janStatus').textContent = message;
  }

  async function submit(form, work) {
    const button = form.querySelector('[type=submit]');
    if (button.disabled) return;
    button.disabled = true;
    banner('');
    try { await work(new FormData(form)); }
    catch (err) { banner(err.message || 'تعذّر إتمام الطلب.'); }
    finally { button.disabled = false; }
  }

  function showDeadline(result) {
    const deadline = el('janDeadline');
    deadline.textContent = result.closed ? result.message : result.closeAt
      ? 'آخر موعد للإرسال: ' + deadlineLabel.format(new Date(result.closeAt)) + ' بتوقيت دمشق.' : '';
    el('janBody').hidden = result.closed;
    deadline.classList.toggle('jan-deadline-closed', result.closed);
    if (result.closed) banner('');
  }

  function refreshDeadline() {
    if (deadlineCheck) return;
    deadlineCheck = client.read({action: 'status'}, 3500).then(result => {
      if (result.state !== 'ok' || typeof result.closed !== 'boolean') return;
      showDeadline(result);
      global.clearTimeout(deadlineTimer);
      const remaining = Date.parse(result.closeAt) - result.now;
      if (!result.closed && remaining > 0) {
        deadlineTimer = global.setTimeout(refreshDeadline, Math.min(remaining + 50, 2147483647));
      }
    }).catch(() => {
      // The server also checks the deadline when the form is submitted.
    }).finally(() => { deadlineCheck = null; });
  }

  function render() {
    const host = el('survey01Host');
    if (!host) return;
    if (host.dataset.ready) {
      updateCalendarHolidays();
      refreshDeadline();
      return;
    }
    if (!AUH.config.januarySurvey.endpoint) {
      host.innerHTML = '<div class="sf-card"><h2>استبيان شهر 1</h2><p>لم يُفتح الاستبيان بعد.</p></div>';
      return;
    }
    host.dataset.ready = '1';
    host.innerHTML = '<section class="jan-survey" aria-labelledby="janTitle"><header class="jan-header">' +
      '<h2 id="janTitle">استبيان شهر 1</h2><p>كانون الثاني 2027</p></header>' +
      '<p id="janDeadline" class="jan-deadline" role="status"></p><div id="janBody"></div><p id="janStatus" class="jan-status" role="status"></p></section>';
    showEmail();
    refreshDeadline();
  }

  function showEmail() {
    el('janBody').innerHTML = '<form id="janEmailForm" class="jan-group jan-gate"><label for="janEmail">البريد الإلكتروني</label>' +
      '<input id="janEmail" name="email" type="email" autocomplete="email" required>' +
      '<button type="submit" class="jan-button">دخول</button></form>';
    el('janEmail').value = state.email;
    el('janEmailForm').onsubmit = event => {
      event.preventDefault();
      submit(event.currentTarget, async data => {
        const email = String(data.get('email')).trim();
        const res = await request('login', {email, resume: AUH.storage.get(editKey(email)) || ''});
        if (res.code === 'closed') { showDeadline(res); return; }
        if (res.state !== 'ok') throw new Error(res.message);
        const sameResident = res.profile && state.profile?.abbr === res.profile.abbr &&
          state.email.toLowerCase() === email.toLowerCase();
        Object.assign(state, {email, session: res.session, profile: res.profile, saved: Boolean(res.previous),
          answers: (sameResident ? state.answers : null) || res.previous || null});
        if (res.profile) showForm();
        else showResidentPicker();
      });
    };
  }

  function residentSearch(query) {
    const residents = global.app?.rosterModelFor(1)?.residents || [];
    return query ? residents.filter(person =>
      person.abbr && smartSearch(person.name + ' ' + person.abbr, query)).slice(0, 15) : [];
  }

  function showResidentPicker() {
    el('janBody').innerHTML = '<div class="jan-group jan-gate"><label for="janResidentSearch">اختر اسمك من لائحة المقيمين</label>' +
      '<input id="janResidentSearch" type="search" autocomplete="off" placeholder="اكتب اسمك أو اختصارك">' +
      '<div id="janResidentResults" class="jan-partner-results" aria-label="نتائج البحث"></div></div>';
    const input = el('janResidentSearch');
    const results = el('janResidentResults');
    let picking = false;
    input.oninput = () => {
      const query = input.value.trim();
      results.replaceChildren();
      const matches = residentSearch(query);
      for (const person of matches) {
        const option = document.createElement('button');
        option.type = 'button';
        option.textContent = person.name + ' — ' + person.abbr;
        option.onclick = async () => {
          if (picking) return;
          picking = input.disabled = true;
          banner('');
          try {
            const res = await request('selectResident', {session: state.session, abbr: person.abbr});
            if (res.code === 'session') showEmail();
            if (res.state !== 'ok') throw new Error(res.message);
            state.profile = res.profile;
            showForm();
          } catch (err) {
            banner(err.message || 'تعذّر اختيار الاسم.');
          } finally {
            picking = input.disabled = false;
          }
        };
        results.append(option);
      }
      if (query && !matches.length) results.textContent = 'لا توجد أسماء مطابقة.';
    };
    input.focus();
  }

  function rating(name, label, value) {
    const filled = /^(?:[1-9]|10)$/.test(String(value || ''));
    return `<div class="jan-rating"><label for="jan-${name}">${esc(label)}</label>` +
      `<div><span>1</span><input id="jan-${name}" data-rating="${name}" type="range" min="1" max="10" step="1" value="${filled ? Number(value) : 5}">` +
      `<span>10</span><output for="jan-${name}">${filled ? Number(value) + ' / 10' : 'اختر تقييماً'}</output></div>` +
      `<input type="hidden" name="${name}" value="${filled ? Number(value) : ''}"></div>`;
  }

  function yesNo(name, label, value, note = '') {
    return `<fieldset><legend>${esc(label)}</legend>${note ? `<p>${esc(note)}</p>` : ''}` +
      ['نعم','لا'].map(answer => `<label class="jan-choice"><input type="radio" name="${name}" value="${answer}" required${value === answer ? ' checked' : ''}> ${answer}</label>`).join('') +
      '</fieldset>';
  }

  function issue(name, title, answers, note = '') {
    return yesNo(name + 'Issue', title, answers[name + 'Issue']) +
      `<div id="jan-${name}-details" hidden><label for="jan-${name}-text">ما المشكلة؟</label>` +
      `${note ? `<p>${esc(note)}</p>` : ''}<textarea id="jan-${name}-text" name="${name}Details" maxlength="3000">` +
      esc(answers[name + 'Details'] || '') + '</textarea></div>';
  }

  function calendar(days) {
    const daysOfWeek = ['أحد','إثنين','ثلاثاء','أربعاء','خميس','جمعة','سبت'];
    const offset = new Date(Date.UTC(2027,0,1)).getUTCDay();
    const labels = daysOfWeek.map(day => `<span>${day}</span>`).join('');
    const buttons = Array.from({length:31}, (_, i) => `<button type="button" data-day="${i+1}" aria-pressed="${days.has(i+1)}"` +
      ` aria-label="${i+1} كانون الثاني">${i+1}</button>`).join('');
    return '<div class="jan-calendar">' +
      `<div class="jan-days" id="janDays" role="group" aria-label="رزنامة كانون الثاني 2027">${labels}${'<span aria-hidden="true"></span>'.repeat(offset)}${buttons}</div>` +
      '<div class="jan-calendar-key"><span><i class="jan-key-holiday" aria-hidden="true"></i> عطلة</span>' +
      '<span><i class="jan-key-selected" aria-hidden="true"></i> يوم اخترته</span></div></div>';
  }

  function updateCalendarHolidays() {
    const buttons = el('janDays')?.querySelectorAll('button[data-day]');
    if (!buttons) return;
    buttons.forEach(button => {
      const day = button.dataset.day;
      const iso = '2027-01-' + day.padStart(2, '0');
      const holiday = Boolean(global.app?.isHolidayDate?.(iso));
      button.toggleAttribute('data-holiday', holiday);
      button.setAttribute('aria-label', day + ' كانون الثاني' + (holiday ? '، عطلة' : ''));
    });
  }

  function showForm() {
    const profile = state.profile;
    const answers = state.answers || {};
    const days = new Set(answers.days || []);
    const history = profile.history.map(item => rating('history-' + item.month,
      AUH.constants.MONTH_NAMES[item.month - 1] + ' — ' + item.rotation, answers.history?.[item.month]?.score ?? answers.history?.[item.month])).join('');
    const pairTypes = ['ثنائية بالمناوبات', 'ثنائية بالفرز'];
    el('janBody').innerHTML = '<form id="janSurveyForm">' +
      `<section class="jan-group"><header class="jan-profile"><h3>${esc(profile.name)}</h3><p>الاختصار <b>${esc(profile.abbr)}</b> · فرز كانون الأول <b>${esc(profile.current || 'غير مسجّل')}</b></p></header>` +
      (profile.current ? rating('rotationScore','صعوبة فرزك الحالي من ١ إلى ١٠',answers.rotationScore) : '') +
      (history ? '<h3>صعوبة الفروز السابقة</h3>' + history : '') + '</section>' +
      '<section class="jan-group"><h3>الأيام التي لا تستطيع المناوبة فيها</h3>' + calendar(days) +
      `<div id="janReasonGroup" hidden><label for="janReason">لماذا لا تستطيع المناوبة في هذه الأيام؟</label><textarea id="janReason" name="reason" maxlength="3000">${esc(answers.reason || '')}</textarea></div>` +
      yesNo('leave','هل ستأخذ إجازة؟',answers.leave,'أجب بنعم فقط إذا كنت ستتقدّم بطلب إجازة رسمية.') +
      '</section><section class="jan-group"><h3>مشاكل الشهر الماضي</h3>' +
      rating('scheduleScore','تقييم رزنامة مناوبات كانون الأول من ١ إلى ١٠',answers.scheduleScore) +
      issue('schedule','هل كانت هناك مشاكل في رزنامة المناوبات؟',answers,
        'اذكر المشكلة لنحاول تجنّبها أو إصلاحها هذا الشهر. مثلاً تكرار نوع مناوبة أكثر من المتوسط، أو قلّته عن المتوسط، أو مشكلة أخرى في التوزيع.') +
      issue('rotation','هل كانت هناك مشكلة في توزيع الفروز؟',answers) +
      '</section><section class="jan-group"><h3>الثنائيات</h3>' +
      '<div class="jan-pair-note" id="janPairNote"><p>لقبول طلب الثنائية، لازم كل واحد منكم يختار اسم الثاني ويتفق معه على نوع الثنائية. إذا طلبت ثنائية، توصيات زميلك بتأثّر على توزيع مناوباتك.</p>' +
      '<p>سيتم المحاولة لتحقيق كل الثنائيات لكن بسبب العدد الكبير قد لا يستطيع ال AI تنفيذ كل التوصيات</p></div>' +
      '<label for="janPartner">الزميل</label>' +
      `<input id="janPartner" type="search" autocomplete="off" aria-describedby="janPairNote" placeholder="اكتب جزءاً من الاسم أو الاختصار" value="${esc(answers.partner || '')}">` +
      '<div id="janPartnerResults" class="jan-partner-results" aria-label="نتائج البحث"></div>' +
      pairTypes.map(type => `<label class="jan-choice"><input type="checkbox" name="paired" value="${type}"${answers.paired?.includes(type) ? ' checked' : ''}> ${type}</label>`).join('') +
      '</section><section class="jan-group"><h3>المقترحات</h3><label for="janSuggestions">هل لديك اقتراح؟ (اختياري)</label>' +
      `<textarea id="janSuggestions" name="suggestions" maxlength="3000">${esc(answers.suggestions || '')}</textarea>` +
      `</section><div class="jan-actions"><button type="submit" class="jan-button">${state.saved ? 'حفظ التعديلات' : 'حفظ الإجابات'}</button></div></form>`;
    const form = el('janSurveyForm');
    updateCalendarHolidays();

    for (const range of form.querySelectorAll('[data-rating]')) {
      const mark = () => {
        form.elements[range.dataset.rating].value = range.value;
        range.closest('.jan-rating').querySelector('output').textContent = range.value + ' / 10';
      };
      range.addEventListener('input', mark);
      range.addEventListener('click', mark);
      range.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); mark(); } });
    }

    const updateReason = () => {
      el('janReasonGroup').hidden = !days.size;
      el('janReason').required = !!days.size;
    };
    el('janDays').onclick = event => {
      const button = event.target.closest('button[data-day]');
      if (!button) return;
      const day = Number(button.dataset.day);
      if (days.has(day)) days.delete(day);
      else days.add(day);
      button.setAttribute('aria-pressed', String(days.has(day)));
      updateReason();
    };
    updateReason();
    for (const name of ['schedule','rotation']) {
      const update = () => {
        const required = form.elements[name + 'Issue'].value === 'نعم';
        el('jan-' + name + '-details').hidden = !required;
        el('jan-' + name + '-text').required = required;
      };
      form.querySelectorAll(`[name="${name}Issue"]`).forEach(input => input.onchange = update);
      update();
    }

    let partner = answers.partner || '';
    const search = el('janPartner');
    const results = el('janPartnerResults');
    search.oninput = () => {
      partner = '';
      const query = search.value.trim();
      results.replaceChildren();
      if (!query) return;
      const candidates = residentSearch(query).filter(person => person.abbr !== profile.abbr);
      for (const person of candidates) {
        const option = document.createElement('button');
        option.type = 'button';
        option.textContent = person.name + ' — ' + person.abbr;
        option.onclick = () => { partner = person.name; search.value = partner; results.replaceChildren(); search.focus(); };
        results.append(option);
      }
      if (!candidates.length) results.textContent = 'لا توجد أسماء مطابقة.';
    };

    form.onsubmit = event => {
      event.preventDefault();
      submit(form, async data => {
        if (search.value.trim() && !partner) throw new Error('اختر اسم الزميل من نتائج البحث.');
        const values = Object.fromEntries(data);
        const history = Object.fromEntries(profile.history.map(item => [item.month, values['history-' + item.month]]));
        const answer = {...values, history, days: [...days], partner, paired: data.getAll('paired')};
        state.answers = answer;
        const result = await request('save', { session: state.session, answers: answer });
        if (result.code === 'closed') { showDeadline(result); return; }
        if (result.code === 'session') {
          showEmail();
          throw new Error(result.message);
        }
        if (result.state !== 'saved') throw new Error(result.message || 'تعذّر حفظ الإجابات.');
        const remembered = AUH.storage.set(editKey(state.email), state.session);
        state.saved = true;
        form.querySelector('[type=submit]').textContent = 'حفظ التعديلات';
        banner(remembered ? 'حُفظت إجاباتك. يمكنك العودة من هذا المتصفّح لتعديلها قبل الإغلاق.' :
          'حُفظت إجاباتك. يمكنك تعديلها قبل مغادرة هذه الصفحة.');
      });
    };
  }

  AUH.views.januarySurvey = { render };
})(typeof window !== 'undefined' ? window : globalThis);
