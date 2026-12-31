// Where the bets are kept: this device's own storage, in the layout the first version of the app used, so the bets
// logged with it are still here. Everything is one object under one name. A bet sits under
// data/users/me/lists/bets/<id>, without its id, and the weekly budget under data/users/me/lists/set/main. Entries
// this version doesn't show (the first version's money log) are left as they are and still go into a backup.
'use strict';
const Store = (() => {
  const NAME = 'bet-tracker-db',
    LISTS = 'data/users/me/lists/',
    BETS = LISTS + 'bets/',
    CASH = LISTS + 'cash/',
    SETTINGS = LISTS + 'set/main',
    ID = /^[\w.\-~:@+]+$/;
  let kept = {};
  try {
    kept = JSON.parse(localStorage.getItem(NAME)) || {};
  } catch (e) {
    /* nothing stored yet, or nowhere to store: the app starts empty */
  }
  // Asks the browser not to clear the bets when the device runs short of room.
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

  /** Writes everything to the device. Throws when there is no room, and then nothing has changed. */
  function write(next) {
    localStorage.setItem(NAME, JSON.stringify(next));
    kept = next;
  }
  const under = folder =>
    Object.entries(kept)
      .filter(([path]) => path.startsWith(folder))
      .map(([path, value]) => ({ ...value, id: path.slice(folder.length) }));
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  /** Every bet, oldest first. */
  const bets = () => under(BETS).sort((a, b) => a.placed - b.placed);
  /** Saves a bet, new or changed, and returns it with its id. */
  function put(bet) {
    const { id = newId(), ...rest } = bet;
    write({ ...kept, [BETS + id]: rest });
    return { ...rest, id };
  }
  function remove(id) {
    const rest = { ...kept };
    delete rest[BETS + id];
    write(rest);
  }
  /** The settings: limit is the weekly budget in dollars, or null for none. */
  const settings = () => ({ limit: null, ...kept[SETTINGS] });
  const setLimit = limit => write({ ...kept, [SETTINGS]: { ...kept[SETTINGS], limit } });

  /** Everything in one piece, in the layout the tracker inside Claude also saves and restores. */
  const backup = () => ({ app: 'bet-tracker', made: Date.now(), bets: bets(), cash: under(CASH), set: settings() });
  /**
   * Puts back what a backup holds. A bet already here under the same id is replaced by the file's. Returns how many
   * bets were put back and how many entries were left out for not being whole; throws when it isn't a backup.
   */
  function restore(file) {
    if (!file || file.app !== 'bet-tracker' || !Array.isArray(file.bets)) throw new Error('not a backup');
    const whole = x => x && typeof x.id === 'string' && ID.test(x.id) && Number.isFinite(x.placed),
      isBet = x => whole(x) && Array.isArray(x.legs) && Number.isFinite(x.stake) && Number.isFinite(x.odds),
      good = file.bets.filter(isBet),
      next = { ...kept };
    for (const { id, ...bet } of good) next[BETS + id] = bet;
    for (const { id, ...entry } of (file.cash || []).filter(whole)) next[CASH + id] = entry;
    if (file.set && typeof file.set === 'object') next[SETTINGS] = { ...kept[SETTINGS], ...file.set };
    write(next);
    return { restored: good.length, skipped: file.bets.length - good.length };
  }

  return { bets, put, remove, settings, setLimit, backup, restore };
})();
if (typeof module !== 'undefined') module.exports = Store;
