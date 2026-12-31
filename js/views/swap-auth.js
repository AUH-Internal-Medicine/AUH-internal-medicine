/**
 * بوّابة الدخول لصفحة التبديل الجديدة — المرحلة ١ من ٤: حسابٌ، دخول،
 * تذكّرني، وشرحٌ خطوة بخطوة لمن يفتح الصفحة أوّل مرّة. لا تلمس تدفّق
 * التبديل القائم في `swap.js` إطلاقاً — تعمل فوقه كطبقة تغطية (overlay) تختفي
 * بعد نجاح الدخول، فـ`swap.js` يُحمَّل بياناته بالتوازي بلا أيّ تعديلٍ فيه.
 *
 * مستقلّةٌ عن حالة `swap.js` الداخلية: تجلب لائحة المقيمين لنفسها (لاختيار
 * الاسم عند التسجيل) من نفس طبقة البيانات (`AUH.data.gviz` + `AUH.parse.residents`).
 */
(function (global) {
  'use strict';

  const AUH = global.AUH;
  const { normAr, smartSearch, escapeHtml } = AUH.text;
  const TOKEN_KEY = 'auh_swap_session';
  const GUIDE_SEEN_KEY = 'auh_swap_guide_seen';
  const BANNER_DISMISSED_KEY = 'auh_banner_find_dismissed';

  let residentsList = []; // [{abbr, name}]
  let registerPicked = null; // {abbr, name} أثناء التسجيل

  function el(id) { return document.getElementById(id); }

  function showGate() {
    const g = el('authGate');
    if (g) g.hidden = false;
  }

  function hideGate(identity) {
    const g = el('authGate');
    if (g) g.hidden = true;
    const badge = el('authWhoBadge');
    if (badge && identity) {
      badge.hidden = false;
      badge.innerHTML = `<i class="fas fa-user-check"></i> ${escapeHtml(identity.name)} ` +
        `<button type="button" id="authChangePassBtn" title="تغيير كلمة السرّ"><i class="fas fa-key"></i></button>` +
        `<button type="button" id="authLogoutBtn" title="تسجيل خروج"><i class="fas fa-right-from-bracket"></i></button>`;
      const out = el('authLogoutBtn');
      if (out) out.onclick = doLogout;
      const cp = el('authChangePassBtn');
      if (cp) cp.onclick = openChangePassword;
    }
    // زرّ «البحث عن بديل» في الرأس — موجودٌ في swap.html فقط (لا داعي له في
    // swap-find.html نفسها)، فيُفحَص وجوده أولاً. يظهر بعد الدخول مباشرةً.
    const findCta = el('heroFindCta');
    if (findCta && identity) findCta.hidden = AUH.config.SHOW_SWAP_FIND !== true;
    // صاحبُ طلب التبديل = صاحبُ الحساب دائماً — راجع swap.js لِمَ هذا مقفل.
    // نفس البوّابة والمنطق يُعاد استخدامهما حرفياً في swap-find.html (واجهة
    // «البحث عن بديل») — فقط أحد الكائنين الآتيين موجودٌ فعلياً بحسب الصفحة.
    if (identity && AUH.swap && AUH.swap.setAuthIdentity) AUH.swap.setAuthIdentity(identity);
    if (identity && AUH.swapFind && AUH.swapFind.setAuthIdentity) AUH.swapFind.setAuthIdentity(identity);
  }

  function setGateError(scope, msg) {
    const box = el(scope === 'login' ? 'loginError' : 'registerError');
    if (!box) return;
    box.textContent = msg || '';
    box.hidden = !msg;
  }

  function setBusy(scope, busy) {
    const btn = el(scope === 'login' ? 'loginBtn' : (scope === 'otp' ? 'registerOtpBtn' : 'registerFinishBtn'));
    if (!btn) return;
    btn.disabled = !!busy;
    btn.classList.toggle('is-busy', !!busy);
  }

  /* ───────────────────────── لائحة المقيمين (للتسجيل) ───────────────────────── */

  function loadResidentsForPicker() {
    return AUH.data.gviz.fetchSource(AUH.data.schema.residents)
      .then(raw => {
        const model = AUH.parse.residents(raw);
        residentsList = (model.residents || [])
          .filter(r => r.abbr && r.name)
          .map(r => ({ abbr: r.abbr, name: r.name }));
        syncNameDatalist();
      })
      .catch(() => { /* لا تمنع بقية البوّابة من العمل لو تعذّرت اللائحة */ });
  }

  function syncNameDatalist() {
    const regList = el('regNameOptions');
    if (regList) {
      regList.innerHTML = residentsList
        .map(r => `<option value="${escapeHtml(r.name)}">${escapeHtml(r.abbr)}</option>`)
        .join('');
    }
    const loginList = el('loginNameOptions');
    if (loginList) {
      loginList.innerHTML = residentsList
        .map(r => `<option value="${escapeHtml(r.abbr)}">${escapeHtml(r.name)}</option>`)
        .join('');
    }
  }

  function pickResidentByName(typed) {
    const n = normAr((typed || '').trim());
    if (!n) return null;
    return residentsList.find(r => normAr(r.name) === n) || null;
  }

  /* ─────────────────────────────── تبويبا الدخول/التسجيل ─────────────────────────────── */

  function switchAuthTab(which) {
    el('authTabLogin').classList.toggle('on', which === 'login');
    el('authTabRegister').classList.toggle('on', which === 'register');
    el('loginPane').hidden = which !== 'login';
    el('registerPane').hidden = which !== 'register';
  }

  /* ────────────────────────────────── تسجيل الدخول ────────────────────────────────── */

  function doLogin() {
    const abbr = el('loginAbbr').value.trim();
    const password = el('loginPassword').value;
    setGateError('login', '');
    el('loginResetSuccess').hidden = true;
    if (!abbr || !password) { setGateError('login', 'أدخل اختصارك وكلمة السرّ.'); return; }

    setBusy('login', true);
    AUH.data.accounts.login(abbr, password)
      .then(res => {
        setBusy('login', false);
        if (!res || res.state !== 'ok') { setGateError('login', (res && res.message) || 'تعذّر الدخول.'); return; }
        AUH.storage.set(TOKEN_KEY, res.token);
        hideGate({ abbr: res.abbr, name: res.name });
      })
      .catch(err => { setBusy('login', false); setGateError('login', err.message || 'تعذّر الدخول.'); });
  }

  function doLogout() {
    const token = AUH.storage.get(TOKEN_KEY);
    AUH.storage.remove(TOKEN_KEY);
    if (token) AUH.data.accounts.logout(token).catch(() => {});
    global.location.reload();
  }

  function wirePasswordRecovery() {
    const details = el('passwordRecovery');
    const send = el('recoverySendForm');
    const reset = el('recoveryResetForm');
    const status = el('recoveryStatus');
    const identifier = el('recoveryIdentifier');
    const email = el('recoveryEmail');
    const codeField = el('recoveryCode');
    const sendButton = el('recoverySendBtn');
    const resetButton = el('recoveryResetBtn');
    let requested = null;

    details.addEventListener('toggle', () => {
      if (details.open && !identifier.value) identifier.value = el('loginAbbr').value.trim();
    });

    for (const field of [identifier, email]) field.addEventListener('input', () => {
      requested = null;
      reset.reset();
      reset.hidden = true;
      status.textContent = '';
    });

    send.addEventListener('submit', async e => {
      e.preventDefault();
      if (sendButton.disabled || resetButton.disabled) return;
      const account = { identifier: identifier.value.trim(), email: email.value.trim() };
      if (!account.identifier) { status.textContent = 'اكتب اختصارك.'; return; }
      el('loginResetSuccess').hidden = true;
      sendButton.disabled = identifier.readOnly = email.readOnly = true;
      status.textContent = 'جارٍ طلب رمز الاستعادة…';
      try {
        const res = await AUH.data.accounts.startPasswordReset(account.identifier, account.email);
        if (res.state !== 'ok') throw new Error(res.message || 'تعذّر طلب الرمز.');
        requested = account;
        reset.hidden = false;
        codeField.value = '';
        status.textContent = 'إذا طابقت البيانات حسابك فسيصلك رمز صالح لعشر دقائق. إذا لم يكن لحسابك بريد مسجّل، تواصل مع الأدمن.';
        if (details.open) codeField.focus();
      } catch (err) {
        status.textContent = err.message || 'تعذّر طلب الرمز.';
      } finally {
        sendButton.disabled = identifier.readOnly = email.readOnly = false;
      }
    });

    reset.addEventListener('submit', async e => {
      e.preventDefault();
      if (!requested || sendButton.disabled || resetButton.disabled) return;
      const digits = '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹';
      const code = codeField.value.trim().replace(/[٠-٩۰-۹]/g, c => String(digits.indexOf(c) % 10));
      if (!/^\d{8}$/.test(code)) { status.textContent = 'أدخل الرمز المكوّن من ثمانية أرقام.'; return; }
      sendButton.disabled = resetButton.disabled = identifier.readOnly = email.readOnly = true;
      try {
        const res = await AUH.data.accounts.completePasswordReset(
          requested.identifier, requested.email, code, el('recoveryPassword').value);
        if (res.state !== 'ok') throw new Error(res.message || 'تعذّر تغيير كلمة السرّ.');
        el('loginAbbr').value = requested.identifier;
        el('loginPassword').value = '';
        requested = null;
        send.reset();
        reset.reset();
        reset.hidden = true;
        status.textContent = '';
        details.open = false;
        switchAuthTab('login');
        setGateError('login', '');
        const success = el('loginResetSuccess');
        success.textContent = 'تم تغيير كلمة السرّ بنجاح. سجّل الدخول بكلمة السرّ الجديدة.';
        success.hidden = false;
        el('loginPassword').focus();
      } catch (err) {
        status.textContent = err.message || 'تعذّر تغيير كلمة السرّ.';
      } finally {
        sendButton.disabled = resetButton.disabled = identifier.readOnly = email.readOnly = false;
      }
    });
  }

  /* ──────────────────────────────── تغيير كلمة السرّ ──────────────────────────────── */

  function setChangePassError(msg) {
    const box = el('changePassError');
    if (!box) return;
    box.textContent = msg || '';
    box.hidden = !msg;
  }

  function openChangePassword() {
    setChangePassError('');
    el('cpOld').value = '';
    el('cpNew').value = '';
    el('cpConfirm').value = '';
    el('cpSubmitBtn').innerHTML = '<i class="fas fa-check"></i> حفظ<span class="btn-spinner"></span>';
    el('changePassModal').hidden = false;
    el('cpOld').focus();
  }

  function closeChangePassword() {
    el('changePassModal').hidden = true;
  }

  function submitChangePassword() {
    const oldPassword = el('cpOld').value;
    const newPassword = el('cpNew').value;
    const confirm = el('cpConfirm').value;

    if (!oldPassword) { setChangePassError('اكتب كلمة السرّ الحالية.'); return; }
    if (newPassword.length < 6) { setChangePassError('كلمةُ السرّ الجديدة قصيرةٌ جداً — ستّة أحرفٍ على الأقل.'); return; }
    if (newPassword !== confirm) { setChangePassError('كلمتا السرّ الجديدتان غيرُ متطابقتين.'); return; }

    const token = AUH.storage.get(TOKEN_KEY);
    if (!token) { setChangePassError('انتهت جلستك — سجّل الدخول من جديد.'); return; }

    const btn = el('cpSubmitBtn');
    btn.disabled = true; btn.classList.add('is-busy');
    AUH.data.accounts.changePassword(token, oldPassword, newPassword)
      .then(res => {
        btn.disabled = false; btn.classList.remove('is-busy');
        if (!res || res.state !== 'ok') { setChangePassError((res && res.message) || 'تعذّر تغيير كلمة السرّ.'); return; }
        btn.innerHTML = '<i class="fas fa-circle-check"></i> تم!';
        setTimeout(closeChangePassword, 900);
      })
      .catch(err => {
        btn.disabled = false; btn.classList.remove('is-busy');
        setChangePassError(err.message || 'تعذّر تغيير كلمة السرّ.');
      });
  }

  /* ──────────────────────────────── إنشاء حساب جديد ──────────────────────────────── */

  function registerStep1() {
    setGateError('register', '');
    const typed = el('regName').value;
    const email = el('regEmail').value.trim();
    registerPicked = pickResidentByName(typed);

    if (!registerPicked) { setGateError('register', 'اختر اسمك من اللائحة المقترحة أثناء الكتابة.'); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { setGateError('register', 'اكتب بريداً إلكترونياً صحيحاً.'); return; }

    setBusy('otp', true);
    AUH.data.accounts.startRegister(registerPicked.abbr, email)
      .then(res => {
        setBusy('otp', false);
        if (!res || res.state !== 'ok') { setGateError('register', (res && res.message) || 'تعذّر إرسال رمز التحقّق.'); return; }
        el('registerStep1').hidden = true;
        el('registerStep2').hidden = false;
        el('regOtpEmailLabel').textContent = email;
      })
      .catch(err => { setBusy('otp', false); setGateError('register', err.message || 'تعذّر إرسال رمز التحقّق.'); });
  }

  function registerStep2() {
    setGateError('register', '');
    const code = el('regCode').value.trim();
    const password = el('regPassword').value;
    const email = el('regEmail').value.trim();

    if (!registerPicked) { setGateError('register', 'ابدأ من جديد — لم يُحفَظ اختيار الاسم.'); return; }
    if (!code) { setGateError('register', 'اكتب رمز التحقّق الذي وصلك بالبريد.'); return; }
    if (password.length < 6) { setGateError('register', 'كلمةُ السرّ قصيرةٌ جداً — ستّة أحرفٍ على الأقل.'); return; }

    setBusy('register', true);
    AUH.data.accounts.completeRegister(registerPicked.abbr, email, code, password)
      .then(res => {
        setBusy('register', false);
        if (!res || res.state !== 'ok') { setGateError('register', (res && res.message) || 'تعذّر إنشاء الحساب.'); return; }
        AUH.storage.set(TOKEN_KEY, res.token);
        // رسالةُ نجاحٍ واضحة قبل الدخول التلقائي — يراها المستخدم فعلاً لأنها
        // داخل بطاقة البوّابة (فوق التغطية)، لا توستاً أسفل الصفحة المخفيّة خلفها.
        el('registerStep2').hidden = true;
        el('registerSuccess').hidden = false;
        global.setTimeout(() => hideGate({ abbr: res.abbr, name: res.name }), 1400);
      })
      .catch(err => { setBusy('register', false); setGateError('register', err.message || 'تعذّر إنشاء الحساب.'); });
  }

  /* ───────────────────────────────── الشرح خطوة بخطوة ───────────────────────────────── */

  /** يُعرض أوّل زيارةٍ تلقائياً (بلا جلسة محفوظة)، ويمكن إعادة فتحه لاحقاً من زرّ «كيف يعمل». */
  function showGuide(onClose) {
    const box = el('firstGuide');
    if (!box) { if (onClose) onClose(); return; }
    box.hidden = false;
    const dismiss = () => {
      AUH.storage.set(GUIDE_SEEN_KEY, '1');
      box.hidden = true;
      if (onClose) onClose();
    };
    el('guideSkip').onclick = dismiss;
    el('guideDone').onclick = dismiss;
  }

  /* ──────────────────────────────────── الإقلاع ──────────────────────────────────── */

  function wireEvents() {
    el('authTabLogin').onclick = () => switchAuthTab('login');
    el('authTabRegister').onclick = () => switchAuthTab('register');
    el('loginBtn').onclick = doLogin;
    el('loginPassword').addEventListener('keydown', e => { if (e.key === 'Enter') doLogin(); });
    wirePasswordRecovery();
    el('registerOtpBtn').onclick = registerStep1;
    el('registerFinishBtn').onclick = registerStep2;
    el('registerBackBtn').onclick = () => { el('registerStep1').hidden = false; el('registerStep2').hidden = true; };
    el('authTutorialToggle').onclick = () => showGuide();

    el('changePassClose').onclick = closeChangePassword;
    el('changePassModal').addEventListener('click', e => { if (e.target.id === 'changePassModal') closeChangePassword(); });
    el('cpSubmitBtn').onclick = submitChangePassword;
    el('cpConfirm').addEventListener('keydown', e => { if (e.key === 'Enter') submitChangePassword(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !el('changePassModal').hidden) closeChangePassword(); });
  }

  /** وضعُ الأدمن (`swap.html?admin=1`) — راجع التعليق في js/swap.js. لا دخول
   * ولا دليلَ هنا إطلاقاً: الأدمن مصادَقٌ عليه بكلمة سرّه هو عند الإرسال. */
  const ADMIN_MODE = new URLSearchParams(location.search).get('admin') === '1';

  /**
   * إشعارُ إطلاق «البحث عن بديل» أعلى الصفحة — نافذةٌ زمنيةٌ ثابتة واحدة
   * لكل الزوّار (`FEATURE_FIND_BANNER_UNTIL` في `core/config.js`)، لا لكل
   * مستخدمٍ على حِدة؛ تنتهي تلقائياً بعد ذلك التاريخ بصرف النظر عن أي شيء.
   * زرّ الإغلاق يُسكِته لمن أغلقه فقط، ولا يُمدِّد النافذة العامّة.
   */
  function initFeatureBanner() {
    if (AUH.config.SHOW_SWAP_FIND !== true) return;
    const banner = el('featureBanner');
    if (!banner) return;
    const until = (AUH.config && AUH.config.FEATURE_FIND_BANNER_UNTIL) || '';
    const deadline = until ? Date.parse(until) : NaN;
    if (!deadline || Date.now() >= deadline) return;
    if (AUH.storage.get(BANNER_DISMISSED_KEY)) return;

    banner.hidden = false;
    const close = el('featureBannerClose');
    if (close) {
      close.onclick = e => {
        e.preventDefault();
        e.stopPropagation();
        AUH.storage.set(BANNER_DISMISSED_KEY, '1');
        banner.hidden = true;
      };
    }
  }

  function sessionWasRejected(result) {
    if (!result || result.state !== 'error') return false;
    if (result.code === 'session_invalid' || result.code === 'session_expired') return true;
    // Older deployments report rejection in Arabic without a status code.
    const message = normAr(result.message || '').replace(/\.$/, '');
    return [
      'الجلسة غير صالحة', 'انتهت الجلسة — سجّل الدخول من جديد', 'الحساب غير موجود'
    ].some(reason => message === normAr(reason));
  }

  async function restoreSavedSession() {
    const token = AUH.storage.get(TOKEN_KEY);
    if (!token) { showGate(); return; }

    const checking = el('authGateChecking');
    const forms = el('authGateForms');
    const retry = el('authSessionRetry');
    showGate();
    checking.hidden = false;
    forms.hidden = true;
    retry.hidden = true;
    setGateError('login', '');

    let result;
    try {
      result = await AUH.data.accounts.validateSession(token);
    } catch {
      // The server may still recognize this session once the connection recovers.
    }
    if (AUH.storage.get(TOKEN_KEY) !== token) return;
    checking.hidden = true;
    if (result?.state === 'ok') {
      hideGate({ abbr: result.abbr, name: result.name });
      return;
    }

    forms.hidden = false;
    if (sessionWasRejected(result)) {
      AUH.storage.remove(TOKEN_KEY);
      setGateError('login', result.message || 'انتهت الجلسة. سجّل الدخول من جديد.');
      return;
    }

    setGateError('login', 'تعذّر التحقق من الجلسة المحفوظة. أعد المحاولة.');
    retry.hidden = false;
  }

  function boot() {
    wireEvents();
    loadResidentsForPicker();

    if (ADMIN_MODE) { el('authGate').hidden = true; return; }
    initFeatureBanner();
    el('authSessionRetry').onclick = restoreSavedSession;

    if (AUH.storage.get(TOKEN_KEY) || AUH.storage.get(GUIDE_SEEN_KEY)) restoreSavedSession();
    else showGuide(showGate);
  }

  document.addEventListener('DOMContentLoaded', boot);
})(typeof window !== 'undefined' ? window : globalThis);
