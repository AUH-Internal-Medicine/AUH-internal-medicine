/** Daytime emergency duties that can be shared without changing schedule ownership. */
(function (global) {
  'use strict';

  const AUH = global.AUH;
  const { normAr } = AUH.text;
  // Keep these aliases in sync with SHIFT_SPLIT_CATEGORIES in نظام-التبديل.gs.
  const categories = [
    ['اسعاف داخلي نهاري', 'داخلي نهاري'],
    ['اسعاف باب نهاري', 'باب نهاري'],
    ['اسعاف بارد صباحي', 'اسعاف بارد نهاري', 'بارد صباحي', 'بارد نهاري']
  ].map(aliases => aliases.map(normAr));

  function categoryKey(label) {
    const normalized = normAr(label);
    const aliases = categories.find(group => group.includes(normalized));
    return aliases ? aliases[0] : '';
  }

  function isEligibleDuty(duty, holidays) {
    return !!(duty && categoryKey(duty.cat) && AUH.domain.oncallSchedule.isHolidayDate(duty.date, holidays));
  }

  function periods(firstName, secondName) {
    return [
      { label: 'الفترة النهارية', time: '9:00 am–3:30 pm', name: firstName },
      { label: 'الفترة المسائية', time: '3:30 pm–10:00 pm', name: secondName }
    ];
  }

  function requestPeriods({ fromName, toName, splitFirst }) {
    return splitFirst === 'owner' ? periods(fromName, toName) : periods(toName, fromName);
  }

  AUH.domain.shiftSplits = { categoryKey, isEligibleDuty, periods, requestPeriods };
})(typeof window !== 'undefined' ? window : globalThis);
