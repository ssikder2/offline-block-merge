// The data model for a block page.
//
// A page is an ordered array of blocks. Each block carries a version number
// that goes up by one every time its content changes. Deleted blocks stay in
// the array as "tombstones" (deleted: true) so a later edit can still find
// them, notice the delete, and restore them if needed.

export function makeBlock(id, type, text, checked = false) {
  return {
    id,
    type, // 'heading' | 'subheading' | 'text' | 'todo' | 'bullet' | 'callout'
    text,
    checked,
    version: 1,
    lastEditedBy: 'seed',
    lastEditedAt: 0,
    deleted: false,
  };
}

export function cloneBlocks(blocks) {
  return blocks.map((block) => ({ ...block }));
}

export function findBlock(blocks, id) {
  return blocks.find((block) => block.id === id) || null;
}

export function visibleBlocks(blocks) {
  return blocks.filter((block) => !block.deleted);
}

// Puts a block right after the block with id `afterId`.
// afterId === null means "at the very top". An unknown id means "at the end".
export function insertAfter(blocks, block, afterId) {
  if (afterId === null) {
    blocks.unshift(block);
    return;
  }
  const index = blocks.findIndex((other) => other.id === afterId);
  if (index === -1) blocks.push(block);
  else blocks.splice(index + 1, 0, block);
}

function markChanged(block, edit) {
  block.version += 1;
  block.lastEditedBy = edit.client;
  block.lastEditedAt = edit.at;
}

// Applies one queued edit to a list of blocks, with no conflict checks.
// Used for a device's local view and for edits the merge has accepted.
//
// Edit shapes (every edit also has client, at and baseVersion):
//   { kind: 'edit',   blockId, text?, checked? }
//   { kind: 'add',    blockId, type, text, afterId }
//   { kind: 'delete', blockId }
//   { kind: 'move',   blockId, afterId }
export function applyEdit(blocks, edit) {
  if (edit.kind === 'add') {
    const block = makeBlock(edit.blockId, edit.type, edit.text);
    block.lastEditedBy = edit.client;
    block.lastEditedAt = edit.at;
    insertAfter(blocks, block, edit.afterId);
    return;
  }

  const block = findBlock(blocks, edit.blockId);
  if (!block) return; // the block never reached this page, nothing to change

  if (edit.kind === 'edit') {
    if (edit.text !== undefined) block.text = edit.text;
    if (edit.checked !== undefined) block.checked = edit.checked;
    block.deleted = false; // editing a deleted block brings it back
    markChanged(block, edit);
  } else if (edit.kind === 'delete') {
    block.deleted = true;
    markChanged(block, edit);
  } else if (edit.kind === 'move') {
    // Moves change position only, not content, so the version stays the same.
    blocks.splice(blocks.indexOf(block), 1);
    insertAfter(blocks, block, edit.afterId);
  }
}

export function shortText(text, max = 34) {
  return text.length > max ? text.slice(0, max - 1) + '…' : text;
}

// Times are stored as minutes after midnight: 605 -> "10:05".
export function formatTime(minutes) {
  const hours = Math.floor(minutes / 60);
  const mins = String(minutes % 60).padStart(2, '0');
  return `${hours}:${mins}`;
}

// A one-line, human readable summary of an edit.
export function describeEdit(edit, blocks) {
  const block = findBlock(blocks, edit.blockId);
  const name = block ? `"${shortText(block.text)}"` : edit.blockId;
  if (edit.kind === 'add') return `added "${shortText(edit.text)}"`;
  if (edit.kind === 'delete') return `deleted ${name}`;
  if (edit.kind === 'move') return `moved ${name}`;
  if (edit.text !== undefined) return `changed text to "${shortText(edit.text)}"`;
  return `${edit.checked ? 'checked' : 'unchecked'} ${name}`;
}
