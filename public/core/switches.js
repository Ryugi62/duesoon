// Contests on other sites (list, saving, reminders, links for 1 Pi) are kept in the code but switched off.
// To bring them back, set ON to true: screens, addresses and payments all follow. Their words in About, privacy and terms are in git before this file.
const ON = false;
// Their old tests run on this computer only, with ?elsewhere=1. No address turns them on at the real site.
export const outsideAt = (loc) => ON || (['localhost', '127.0.0.1'].includes(loc?.hostname) && new URLSearchParams(loc.search).get('elsewhere') === '1');
export const OUTSIDE = outsideAt(globalThis.location);
