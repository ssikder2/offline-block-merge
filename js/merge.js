// The merge: replays every device's pending edits against the shared page.
//
// Rule of thumb:
//   - Edits to different blocks never conflict. They are applied as they come.
//   - An edit conflicts when its block changed since the device last saw it
//     (block.version > edit.baseVersion) AND the change came from someone else.
//   - Conflicts are settled by the chosen policy, or left open for review.

import { applyEdit, cloneBlocks, findBlock, insertAfter, describeEdit, formatTime } from './model.js';

export const POLICY_NAMES = {
  'last-writer': 'Last writer wins',
  'keep-both': 'Keep both',
  ask: 'Ask me',
};

let conflictCounter = 0;
let copyCounter = 0;

// Returns a conflict object if `edit` clashes with the current page, else null.
export function findConflict(blocks, edit) {
  if (edit.kind === 'add' || edit.kind === 'move') return null;

  const block = findBlock(blocks, edit.blockId);
  if (!block) return null;

  const changedBySomeoneElse = block.version > edit.baseVersion && block.lastEditedBy !== edit.client;
  if (!changedBySomeoneElse) return null;

  // Two deletes of the same block agree with each other, so no conflict.
  if (block.deleted && edit.kind === 'delete') return null;

  conflictCounter += 1;
  return {
    id: `conflict-${conflictCounter}`,
    blockId: block.id,
    type: block.deleted || edit.kind === 'delete' ? 'edit vs delete' : 'same block',
    existing: { ...block }, // what the page held when the edit arrived
    existingBy: block.lastEditedBy,
    incoming: edit,
    incomingBy: edit.client,
    resolution: null, // 'existing' | 'incoming' | 'both' once settled
  };
}

// Last writer wins compares the two edit times. A tie goes to the incoming edit.
function pickLastWriter(conflict) {
  return conflict.incoming.at >= conflict.existing.lastEditedAt ? 'incoming' : 'existing';
}

// Adds a copy of the block holding the incoming text, right under the original.
function addDuplicate(blocks, conflict) {
  const edit = conflict.incoming;
  const original = findBlock(blocks, edit.blockId);
  copyCounter += 1;
  const copy = {
    ...original,
    id: `${original.id}-copy${copyCounter}`,
    text: edit.text !== undefined ? edit.text : original.text,
    checked: edit.checked !== undefined ? edit.checked : original.checked,
    version: 1,
    lastEditedBy: edit.client,
    lastEditedAt: edit.at,
    copyOf: original.id,
  };
  insertAfter(blocks, copy, original.id);
}

// Settles a conflict by changing `blocks` in place.
//   'existing' -> keep what the page already has, drop the incoming edit
//   'incoming' -> apply the incoming edit on top
//   'both'     -> lose nothing: duplicate the block, or keep a deleted block alive
export function resolveConflict(blocks, conflict, choice) {
  const edit = conflict.incoming;
  if (choice === 'incoming') {
    applyEdit(blocks, edit);
  } else if (choice === 'both') {
    if (conflict.type === 'same block') addDuplicate(blocks, conflict);
    else if (edit.kind === 'edit') applyEdit(blocks, edit); // brings the deleted block back
    // If the incoming edit is the delete, we simply skip it so the block survives.
  }
  conflict.resolution = choice;
}

export function choiceLabel(conflict, choice) {
  if (choice === 'existing') return `kept ${conflict.existingBy}'s version`;
  if (choice === 'incoming') return `kept ${conflict.incomingBy}'s version`;
  if (conflict.type === 'same block') return `kept both (${conflict.incomingBy}'s text added as a copy)`;
  return 'kept both (the block stays, with the edit)';
}

// Merges the queues of every syncing device into a copy of the server page.
// Returns the new blocks, the open and settled conflicts, and one step per
// event (with a snapshot) so the UI can replay the sync.
export function mergeClients(serverBlocks, clients, policy) {
  const blocks = cloneBlocks(serverBlocks);
  const steps = [];
  const conflicts = [];

  function record(kind, text, blockId) {
    steps.push({ kind, text, blockId, snapshot: cloneBlocks(blocks) });
  }

  // Oldest edit first, so the page is rebuilt in the order things happened.
  const edits = clients.flatMap((client) => client.queue).sort((a, b) => a.at - b.at);

  for (const edit of edits) {
    const who = `${edit.client} ${formatTime(edit.at)}`;
    const what = describeEdit(edit, blocks);
    const conflict = findConflict(blocks, edit);

    if (!conflict) {
      applyEdit(blocks, edit);
      record('clean', `${who}: ${what}. Merged cleanly.`, edit.blockId);
      continue;
    }

    conflicts.push(conflict);
    record('conflict', `${who}: ${what}. Conflicts with ${conflict.existingBy}'s change (${conflict.type}).`, edit.blockId);

    if (policy === 'ask') {
      record('conflict', `Waiting for your review. The page keeps ${conflict.existingBy}'s version for now.`, edit.blockId);
    } else {
      const choice = policy === 'last-writer' ? pickLastWriter(conflict) : 'both';
      resolveConflict(blocks, conflict, choice);
      record('resolved', `${POLICY_NAMES[policy]}: ${choiceLabel(conflict, choice)}.`, edit.blockId);
    }
  }

  return { blocks, steps, conflicts };
}
