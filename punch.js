/* 刷卡時間規則（時間一律用「從 00:00 起算的分鐘數」） */
(function (root) {
  'use strict';
  const WORK = 8 * 60, NOON = 12 * 60, ONE = 13 * 60, LUNCH = ONE - NOON;

  /* 從 start 開始工作 work 分鐘後的下班時間（跳過 12:00~13:00） */
  function addWork(start, work) {
    if (start >= NOON && start < ONE) start = ONE;
    return start < NOON && start + work > NOON ? start + work + LUNCH : start + work;
  }
  /* 要在 end 下班、工作 work 分鐘，最晚的開始時間 */
  function subWork(end, work) {
    if (end > NOON && end <= ONE) end = NOON;
    return end > ONE && end - work < ONE ? end - work - LUNCH : end - work;
  }

  /* from～to 之間的工作分鐘數（扣掉午休） */
  function workBetween(from, to) {
    return Math.max(0, to - from - Math.max(0, Math.min(to, ONE) - Math.max(from, NOON)));
  }
  /* 請假以 5 分鐘為單位無條件進位，最多一天 */
  const leaveUnit = minutes => Math.min(WORK, Math.ceil(minutes / 5) * 5);

  /* 下班刷卡計算機 */
  function clockOut({ flexStart, flexEnd, clockIn, leave = 0 }) {
    if (flexEnd < flexStart) return { invalid: true };
    const work = WORK - leave;
    if (work <= 0) return { fullLeave: true };
    const normal = addWork(Math.max(clockIn, flexStart), work);   // 早到視為彈性起始時間
    const latest = addWork(flexEnd, WORK);                        // 遲到不順延，最晚就是彈性迄＋工時
    const result = { time: Math.min(normal, latest) };
    const needed = leaveUnit(workBetween(flexEnd, clockIn));      // 遲到的時間要用請假補
    if (needed > leave) result.shortage = needed;
    return result;
  }
  /* 上班刷卡計算機：最晚幾點要刷上班卡 */
  function clockIn({ flexStart, flexEnd, clockOut, leave = 0 }) {
    if (flexEnd < flexStart) return { invalid: true };
    const work = WORK - leave;
    if (work <= 0) return { fullLeave: true };
    const latest = leave > 0 ? addWork(flexEnd, leave) : flexEnd; // 上午請假可晚到的上限
    const t = Math.min(subWork(clockOut, work), latest);
    if (t < flexStart) {                                          // 最早刷卡也趕不上指定的下班時間
      const needed = leaveUnit(WORK - workBetween(flexStart, clockOut));
      return { tooEarly: true, earliest: addWork(flexStart, work), shortage: needed };
    }
    return { time: t };
  }

  const api = { clockOut, clockIn, addWork, subWork };
  if (typeof module !== 'undefined') module.exports = api; else root.Punch = api;
})(this);
