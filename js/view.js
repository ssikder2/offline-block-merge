// Rendering. Every render rebuilds the dynamic panels from the state object,
// React style: state in, DOM out. Event handlers come in through `handlers`.

import { visibleBlocks, formatTime, describeEdit, shortText } from './model.js';
import { diffWords, plainWords } from './diff.js';
import { STATUS_LABELS } from './sync-state.js';
import { choiceLabel } from './merge.js';

// Tiny element builder: el('p', { class: 'x', onclick: fn }, ['text', child]).
export function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'class') node.className = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (value === true) node.setAttribute(key, '');
    else if (value !== false && value !== null && value !== undefined) node.setAttribute(key, value);
  }
  // .flat() lets callers pass a mapped array as one of the children.
  for (const child of [].concat(children).flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : String(child));
  }
  return node;
}

function panelHead(title, extra) {
  return el('header', { class: 'panel-head' }, [el('h2', {}, title), extra]);
}

function statusBadge(status) {
  return el('span', { class: `status status-${status}` }, STATUS_LABELS[status]);
}

function bulletMarker(block) {
  return block.type === 'bullet' ? el('span', { class: 'marker', 'aria-hidden': 'true' }, '•') : null;
}

/* ---------- Device editors ---------- */

function toolButton(label, title, disabled, onClick) {
  return el('button', { class: 'tool', title, 'aria-label': title, disabled, onclick: onClick }, label);
}

function renderEditableBlock(client, block, index, count, handlers) {
  const name = client.name;
  const marker = block.type === 'todo'
    ? el('input', { type: 'checkbox', checked: block.checked, 'aria-label': 'Done', onchange: (e) => handlers.onCheck(name, block.id, e.target.checked) })
    : bulletMarker(block);

  const text = el('span', {
    class: 'block-text',
    contenteditable: 'true',
    spellcheck: 'false',
    onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } },
    onblur: (e) => {
      const newText = e.target.textContent.trim();
      if (newText === '') e.target.textContent = block.text; // empty text is not allowed
      else if (newText !== block.text) handlers.onText(name, block.id, newText);
    },
  }, block.text);

  const tools = el('span', { class: 'block-tools' }, [
    toolButton('↑', 'Move up', index === 0, () => handlers.onMove(name, block.id, -1)),
    toolButton('↓', 'Move down', index === count - 1, () => handlers.onMove(name, block.id, 1)),
    toolButton('✕', 'Delete block', false, () => handlers.onDelete(name, block.id)),
  ]);

  const classes = `block block-${block.type}${block.checked ? ' is-checked' : ''}`;
  return el('div', { class: classes }, [marker, text, tools]);
}

function renderQueue(client, lookupBlocks) {
  const items = client.queue.map((edit) => el('li', {}, [
    el('span', { class: 'time' }, formatTime(edit.at)),
    ` ${describeEdit(edit, lookupBlocks)} `,
    el('span', { class: 'base' }, `base v${edit.baseVersion}`),
  ]));
  return el('div', { class: 'queue' }, [
    el('h3', {}, `Pending edits (${client.queue.length})`),
    items.length ? el('ol', {}, items) : el('p', { class: 'muted small' }, 'Nothing waiting to sync.'),
  ]);
}

function renderEditor(client, localBlocks, handlers) {
  const visible = visibleBlocks(localBlocks);
  return el('section', { class: 'panel editor' }, [
    panelHead(client.name, statusBadge(client.status)),
    el('label', { class: 'hold' }, [
      el('input', { type: 'checkbox', checked: client.held, onchange: (e) => handlers.onHold(client.name, e.target.checked) }),
      ' Stay offline during sync',
    ]),
    el('div', { class: 'page' }, visible.map((block, index) => renderEditableBlock(client, block, index, visible.length, handlers))),
    el('button', { class: 'add', onclick: () => handlers.onAdd(client.name) }, '+ Add block'),
    // Look names up in the device's base copy first, so edits show the old text.
    renderQueue(client, [...client.base, ...localBlocks]),
  ]);
}

/* ---------- Shared page (server) ---------- */

// For each block, the kind of the latest log entry that touched it.
function latestOutcomes(log, upToIndex) {
  const outcomes = {};
  for (let i = 0; i <= upToIndex; i += 1) {
    const entry = log[i];
    if (entry.blockId && ['clean', 'conflict', 'resolved'].includes(entry.kind)) outcomes[entry.blockId] = entry.kind;
  }
  return outcomes;
}

function renderMergedBlock(block, outcome, highlighted) {
  let classes = `block block-${block.type}`;
  if (outcome) classes += ` outcome-${outcome}`;
  if (block.deleted) classes += ' is-deleted';
  if (block.checked) classes += ' is-checked';
  if (highlighted) classes += ' is-highlight';

  const marker = block.type === 'todo'
    ? el('input', { type: 'checkbox', checked: block.checked, disabled: true, 'aria-label': 'Done' })
    : bulletMarker(block);

  return el('div', { class: classes }, [
    marker,
    el('span', { class: 'block-text' }, block.text),
    block.copyOf ? el('span', { class: 'tag' }, `copy · ${block.lastEditedBy}`) : null,
    block.deleted ? el('span', { class: 'tag' }, 'deleted') : null,
    el('span', { class: 'version', title: 'Block version' }, `v${block.version}`),
  ]);
}

function renderServer(state) {
  const replaying = state.replayIndex !== null;
  const step = replaying ? state.log[state.replayIndex] : null;
  const blocks = replaying ? step.snapshot : state.server;
  const outcomes = latestOutcomes(state.log, replaying ? state.replayIndex : state.log.length - 1);
  const label = replaying ? `Replay: step ${state.replayIndex + 1} of ${state.log.length}` : 'Live';

  return el('section', { class: `panel server${replaying ? ' is-replaying' : ''}` }, [
    panelHead('Shared page', el('span', { class: 'mode' }, label)),
    el('div', { class: 'page' }, blocks.map((block) => renderMergedBlock(block, outcomes[block.id], step && step.blockId === block.id))),
    el('p', { class: 'legend' }, [
      el('span', { class: 'key key-clean' }), 'merged cleanly ',
      el('span', { class: 'key key-conflict' }), 'open conflict ',
      el('span', { class: 'key key-resolved' }), 'resolved',
    ]),
  ]);
}

/* ---------- Conflict review ---------- */

function renderSide(title, time, words, isDeleted, doneNote) {
  return el('div', { class: 'side' }, [
    el('div', { class: 'side-title' }, `${title} · ${formatTime(time)}`),
    isDeleted
      ? el('p', { class: 'deleted-note' }, 'Deleted this block')
      : el('p', {}, words.map((w) => el('span', { class: w.changed ? 'changed' : '' }, w.word + ' '))),
    doneNote ? el('p', { class: 'muted small' }, doneNote) : null,
  ]);
}

function renderConflict(conflict, handlers) {
  const { existing, incoming } = conflict;
  const existingDeleted = existing.deleted;
  const incomingDeleted = incoming.kind === 'delete';
  const incomingText = incoming.text !== undefined ? incoming.text : existing.text;
  const incomingChecked = incoming.checked !== undefined ? incoming.checked : existing.checked;

  const words = existingDeleted || incomingDeleted
    ? { left: plainWords(existing.text), right: plainWords(incomingText) }
    : diffWords(existing.text, incomingText);

  const doneNote = (checked) => (existing.type === 'todo' ? `Done: ${checked ? 'yes' : 'no'}` : null);

  const footer = conflict.resolution
    ? el('p', { class: 'resolution' }, `Resolved: ${choiceLabel(conflict, conflict.resolution)}.`)
    : el('div', { class: 'choices' }, [
      el('button', { onclick: () => handlers.onResolve(conflict.id, 'existing') }, `Keep ${conflict.existingBy}'s`),
      el('button', { onclick: () => handlers.onResolve(conflict.id, 'incoming') }, `Keep ${conflict.incomingBy}'s`),
      el('button', { onclick: () => handlers.onResolve(conflict.id, 'both') }, 'Keep both'),
    ]);

  return el('article', { class: `conflict${conflict.resolution ? ' is-resolved' : ''}` }, [
    el('h3', {}, [`"${shortText(existing.text, 40)}"`, el('span', { class: 'tag' }, conflict.type)]),
    el('div', { class: 'diff' }, [
      renderSide(conflict.existingBy, existing.lastEditedAt, words.left, existingDeleted, doneNote(existing.checked)),
      renderSide(conflict.incomingBy, incoming.at, words.right, incomingDeleted, doneNote(incomingChecked)),
    ]),
    footer,
  ]);
}

function renderConflicts(conflicts, handlers) {
  const open = conflicts.filter((c) => !c.resolution).length;
  return el('section', { class: 'panel' }, [
    panelHead('Conflict review', el('span', { class: 'mode' }, `${open} open`)),
    conflicts.length
      ? conflicts.map((conflict) => renderConflict(conflict, handlers))
      : el('p', { class: 'muted' }, 'No conflicts from the last sync. Conflicts appear here with a word-by-word comparison.'),
  ]);
}

/* ---------- Event log and replay ---------- */

function renderLog(state, handlers) {
  const count = state.log.length;
  const current = state.replayIndex;
  const position = current === null ? 'Live view' : `Step ${current + 1} of ${count}`;

  const controls = el('div', { class: 'replay' }, [
    el('button', { disabled: count === 0, onclick: () => handlers.onReplay(0) }, 'From start'),
    el('button', { disabled: count === 0 || current === 0, onclick: () => handlers.onStep(-1) }, '◀ Prev'),
    el('span', { class: 'replay-position' }, position),
    el('button', { disabled: current === null, onclick: () => handlers.onStep(1) }, 'Next ▶'),
    el('button', { disabled: current === null, onclick: () => handlers.onReplay(null) }, 'Live'),
  ]);

  const list = count === 0
    ? el('p', { class: 'muted' }, 'Events appear here after you press Sync. Click any event to see the page at that moment.')
    : el('ol', { class: 'log-list' }, state.log.map((entry, index) => el('li', {}, [
      el('button', {
        class: `log-entry log-${entry.kind}${index === current ? ' is-current' : ''}`,
        onclick: () => handlers.onReplay(index),
      }, entry.text),
    ])));

  return el('section', { class: 'panel' }, [panelHead('Event log', null), controls, list]);
}

export function renderApp(state, localBlocksByName, handlers) {
  for (const client of state.clients) {
    const container = document.getElementById(client.name.toLowerCase());
    container.replaceChildren(renderEditor(client, localBlocksByName[client.name], handlers));
  }
  document.getElementById('server').replaceChildren(renderServer(state));
  document.getElementById('conflicts').replaceChildren(renderConflicts(state.conflicts, handlers));
  document.getElementById('log').replaceChildren(renderLog(state, handlers));
}
