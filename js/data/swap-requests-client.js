/**
 * طلبات التبديل (المرحلة ٢) — الاتصال بـ `نظام-التبديل.gs` عبر
 * `apps-script-client.js`، على نفس نمط `accounts-client.js`.
 */
(function (global) {
  'use strict';

  const AUH = global.AUH;

  function endpoint() {
    const cfg = (AUH.config && AUH.config.swapAccounts) || {};
    return String(cfg.endpoint || '').trim();
  }

  const client = AUH.data.appsScriptClient.createClient(endpoint);
  // timeoutMs قصيرةٌ عمداً (مهلة كل محاولة وحدها، لا مهلة الانتظار الكلية):
  // إن حُجبت إحدى القناتين (fetch أو JSONP بالتناوب) تُكتشف المحاولة
  // الميّتة بسرعة فتتحوّل للقناة الأخرى، بدل عشر ثوانٍ صامتة على كل محاولة.
  const QUICK = { tries: 14, gapMs: 700, timeoutMs: 5000 };
  // adminDecideRequest قد يكتب على جدول المناوبات أيضاً (موافقة) — أثقل من
  // باقي الإجراءات، فميزانية صبرٍ أكبر تمنع رسالة "لم يُجب الخادم" المُضلِّلة
  // بينما القرار نفَّذ فعلاً على الخادم.
  const HEAVY = { tries: 24, gapMs: 700, timeoutMs: 5000 };
  // قرارٌ جماعيّ قد يكتب على الجدول عدّة مرّاتٍ متتالية (طلبٌ واحدٌ لكل عنصر) —
  // ميزانية صبرٍ أكبر من HEAVY نفسها.
  const BULK = { tries: 40, gapMs: 800, timeoutMs: 6000 };

  /** @returns {Promise<{state:'ok', id}|{state:'error', message}>} */
  function submitRequest(token, data) {
    return submit('submitRequest', { token }, data);
  }

  async function editShiftSplit(token, id, data) {
    await requireHolidaySplitSupport(data.shiftDate);
    return client.postAndPoll('editShiftSplit', Object.assign({ token, id }, data), QUICK);
  }

  function previewShiftSplit(data) {
    return client.postAndPoll('previewShiftSplit', data, QUICK);
  }

  async function requireHolidaySplitSupport(date) {
    const availability = await readShiftSplits(date).catch(() => null);
    if (!availability || availability.appliesOnSubmit !== true || availability.holidayOnly !== true) {
      throw new Error('تسجيل الشفت الفوري غير متاح الآن. حاول لاحقاً.');
    }
  }

  async function submit(action, auth, data) {
    if (data.kind === 'شفت') {
      // An older deployment may record the request as a full cover or queue it for approval.
      await requireHolidaySplitSupport(data.shiftDate);
    }
    return client.postAndPoll(action, Object.assign(auth, data), QUICK);
  }

  /** @returns {Promise<{state:'ok', requests:Array}|{state:'error', message}>} */
  function myRequests(token) {
    return client.postAndPoll('myRequests', { token: token }, QUICK);
  }

  /** @returns {Promise<{state:'ok'}|{state:'error', message}>} */
  function cancelRequest(token, id) {
    return client.postAndPoll('cancelRequest', { token: token, id: id }, QUICK);
  }

  /** @returns {Promise<{state:'ok', requests:Array}|{state:'error', message}>} */
  async function adminListRequests(passcode) {
    const requests = [];
    let offset = 0;
    let created = false;
    do {
      const page = await client.postAndPoll('adminListRequests', { passcode, offset, limit: 60 }, QUICK);
      if (!page || page.state !== 'ok') return page;
      created = created || page.created;
      requests.push(...(page.requests || []));
      if (page.nextOffset == null) return { state: 'ok', requests, created };
      if (page.nextOffset <= offset) throw new Error('تعذّر تحميل الصفحة التالية من سجلّ الطلبات.');
      offset = page.nextOffset;
    } while (true);
  }

  async function readPublic(query) {
    let result;
    try {
      result = await client.jsonp(query, 7000);
    } catch (error) {
      const search = new URLSearchParams(query);
      const response = await global.fetch(endpoint() + '?' + search, {
        cache: 'no-store', signal: typeof global.AbortSignal?.timeout === 'function' ? global.AbortSignal.timeout(8000) : undefined
      });
      result = await response.json();
    }
    if (result.state !== 'ok') throw new Error('تعذّر تحميل بيانات التبديل.');
    return result;
  }

  function readShiftSplits(date) {
    return readPublic({ action: 'publicShiftSplits', date });
  }

  function swapPolicies() {
    return readPublic({ action: 'swapPolicies' }).then(result => result.policies);
  }

  function adminSetSwapPolicies(passcode, policies) {
    return client.postAndPoll('adminSetSwapPolicies', { passcode, ...policies }, QUICK);
  }

  async function publicShiftSplits(date) {
    const result = await readShiftSplits(date);
    return result.splits || [];
  }

  /** @returns {Promise<{state:'ok'}|{state:'error', message}>} */
  function adminDecideRequest(passcode, id, decision, note, allowBalanceException = false) {
    return client.postAndPoll('adminDecideRequest', { passcode, id, decision, note, allowBalanceException }, HEAVY);
  }

  /** @returns {Promise<{state:'ok', scheduleResult}|{state:'error', message}>} */
  function retryScheduleExecution(passcode, id, allowBalanceException = false) {
    return client.postAndPoll('retryScheduleExecution', { passcode, id, allowBalanceException }, HEAVY);
  }

  /**
   * طلبٌ يدويٌّ يقدّمه الأدمن نيابةً عن الطرفين — `swap.html?admin=1`. لا
   * جلسة مقيمٍ هنا، كلمة سرّ الأدمن بدلاً منها؛ و`data` تحمل `fromAbbr`/
   * `fromName` أيضاً (الجلسة العادية تستنتجهما من التوكن، وهنا لا توكن).
   * @returns {Promise<{state:'ok', id}|{state:'error', message}>}
   */
  function adminSubmitRequest(passcode, data) {
    return submit('adminSubmitRequest', { passcode }, data);
  }

  /**
   * قرارٌ واحدٌ على عدّة طلباتٍ معاً — تحديدٌ متعدّد في لوحة الأدمن بدل المرور
   * على كل طلبٍ على حِدة.
   * @returns {Promise<{state:'ok', decided:Array, skipped:Array}|{state:'error', message}>}
   */
  function adminDecideRequestsBulk(passcode, ids, decision, note) {
    return client.postAndPoll('adminDecideRequestsBulk', { passcode: passcode, ids: ids, decision: decision, note: note }, BULK);
  }

  /** @returns {Promise<{state:'ok', enabled:boolean}|{state:'error', message}>} */
  function adminSetAutoApprove(passcode, enabled) {
    return client.postAndPoll('adminSetAutoApprove', { passcode: passcode, enabled: !!enabled }, QUICK);
  }

  /** @returns {Promise<{state:'ok', enabled:boolean}|{state:'error', message}>} */
  function adminGetAutoApproveStatus(passcode) {
    return client.postAndPoll('adminGetAutoApproveStatus', { passcode: passcode }, QUICK);
  }

  AUH.data.swapRequests = {
    submitRequest, editShiftSplit, previewShiftSplit, myRequests, cancelRequest, adminListRequests, adminDecideRequest,
    retryScheduleExecution, adminSubmitRequest, adminDecideRequestsBulk,
    adminSetAutoApprove, adminGetAutoApproveStatus, publicShiftSplits, swapPolicies, adminSetSwapPolicies
  };
})(typeof window !== 'undefined' ? window : globalThis);
