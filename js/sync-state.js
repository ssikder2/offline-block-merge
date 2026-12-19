// The sync state machine for one device.
//
//   offline --sync--> syncing --cleanMerge-----> synced
//                        \----conflictsFound--> needs-review --allResolved--> synced
//   synced --localEdit or goOffline--> offline
//   synced --sync--> syncing
//
// Any event not listed for the current state leaves the state unchanged.

export const STATUS_LABELS = {
  offline: 'Offline',
  syncing: 'Syncing',
  'needs-review': 'Needs review',
  synced: 'Synced',
};

const TRANSITIONS = {
  offline: { sync: 'syncing' },
  syncing: { cleanMerge: 'synced', conflictsFound: 'needs-review' },
  'needs-review': { allResolved: 'synced' },
  synced: { localEdit: 'offline', goOffline: 'offline', sync: 'syncing' },
};

export function nextStatus(status, event) {
  const options = TRANSITIONS[status] || {};
  return options[event] || status;
}
