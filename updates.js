// What he reads in the popup after an update. Newest first.
// Every change to the app needs an entry here, and VERSION at the top of app.js has to match
// the newest one (the tests check both). Write it for him: what he can do now, no tech words.
export const UPDATES = [
  {
    version: "1.1",
    date: "2026-12-27",
    changes: [
      "Make your own order: tap Edit order to move, add or remove exercises and wall sits. Push, Pull and Legs each remember theirs.",
      "After every update, this window tells you what's new.",
    ],
  },
];

// Everything since the version he last saw, up to the one that is running. If this list or the
// app is still the older copy (bad signal), they don't match up and he sees it next time.
export function unseenUpdates(updates, running, seen) {
  const from = updates.findIndex((u) => u.version === running);
  if (from === -1) return [];
  const until = updates.findIndex((u) => u.version === seen);
  return updates.slice(from, until === -1 ? updates.length : until);
}
