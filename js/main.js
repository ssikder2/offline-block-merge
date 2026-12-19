// App entry point: holds the state, turns visitor actions into queued edits,
// runs the sync and re-renders after every change.

import { cloneBlocks, applyEdit, findBlock, visibleBlocks } from './model.js';
import { createSamplePage, createSampleQueues, SAMPLE_CLOCK_START } from './sample-data.js';
import { mergeClients, resolveConflict, choiceLabel, POLICY_NAMES } from './merge.js';
import { nextStatus, STATUS_LABELS } from './sync-state.js';
import { renderApp } from './view.js';

const policySelect = document.getElementById('policy');
const syncButton = document.getElementById('sync');
const resetButton = document.getElementById('reset');
const hint = document.getElementById('hint');

let state = createInitialState();

function createInitialState() {
  const page = createSamplePage();
  const queues = createSampleQueues();
  return {
    server: page, // the shared page everyone syncs with
    clients: ['Laptop', 'Phone'].map((name) => ({
      name,
      base: cloneBlocks(page), // the page as this device last saw it
      queue: queues[name], // edits made since then, not yet synced
      status: 'offline',
      held: false, // "stay offline during sync"
    })),
    policy: policySelect.value,
    conflicts: [],
    log: [], // every event, each with a snapshot of the page for replay
    replayIndex: null, // null means "show the live page"
    clock: SAMPLE_CLOCK_START,
    syncCount: 0,
    nextBlockNumber: 1,
  };
}

/* ---------- Helpers ---------- */

function getClient(name) {
  return state.clients.find((client) => client.name === name);
}

function openConflicts() {
  return state.conflicts.filter((conflict) => !conflict.resolution);
}

// A device's view = its base copy with its own pending edits applied.
function localBlocksFor(client) {
  const blocks = cloneBlocks(client.base);
  client.queue.forEach((edit) => applyEdit(blocks, edit));
  return blocks;
}

function addLog(kind, text, blockId = null) {
  state.log.push({ kind, text, blockId, snapshot: cloneBlocks(state.server) });
}

function sendEvent(client, event) {
  const before = client.status;
  const after = nextStatus(before, event);
  if (after === before) return;
  client.status = after;
  addLog('state', `${client.name}: ${STATUS_LABELS[before]} → ${STATUS_LABELS[after]}`);
}

// Devices with nothing pending pick up the latest shared page.
function refreshIdleBases() {
  for (const client of state.clients) {
    if (!client.held && client.queue.length === 0) client.base = cloneBlocks(state.server);
  }
}

// Stamps a new local edit with its device, time and base version, then queues it.
function queueEdit(clientName, edit) {
  const client = getClient(clientName);
  const baseBlock = findBlock(client.base, edit.blockId);
  client.queue.push({
    ...edit,
    client: clientName,
    at: state.clock,
    baseVersion: baseBlock ? baseBlock.version : 0,
  });
  state.clock += 1;
  sendEvent(client, 'localEdit');
  render();
}

/* ---------- Sync ---------- */

function runSync() {
  const participants = state.clients.filter((client) => !client.held);
  state.syncCount += 1;
  state.replayIndex = null;

  if (participants.length === 0) {
    addLog('info', `Sync #${state.syncCount}: every device is staying offline, nothing to merge.`);
    render();
    return;
  }

  addLog('info', `Sync #${state.syncCount} started. Policy: ${POLICY_NAMES[state.policy]}.`);
  participants.forEach((client) => sendEvent(client, 'sync'));

  const result = mergeClients(state.server, participants, state.policy);
  state.server = result.blocks;
  state.log.push(...result.steps);
  state.conflicts = result.conflicts;

  for (const client of participants) {
    client.queue = [];
    const hasOpenConflict = openConflicts().some((c) => c.incomingBy === client.name || c.existingBy === client.name);
    sendEvent(client, hasOpenConflict ? 'conflictsFound' : 'cleanMerge');
  }
  refreshIdleBases();
  render();
}

/* ---------- Handlers passed to the view ---------- */

const handlers = {
  onText(name, blockId, text) {
    queueEdit(name, { kind: 'edit', blockId, text });
  },
  onCheck(name, blockId, checked) {
    queueEdit(name, { kind: 'edit', blockId, checked });
  },
  onDelete(name, blockId) {
    queueEdit(name, { kind: 'delete', blockId });
  },
  onMove(name, blockId, direction) {
    const visible = visibleBlocks(localBlocksFor(getClient(name)));
    const index = visible.findIndex((block) => block.id === blockId);
    let afterId;
    if (direction < 0) {
      if (index === 0) return;
      afterId = index >= 2 ? visible[index - 2].id : null; // null = move to the top
    } else {
      if (index === visible.length - 1) return;
      afterId = visible[index + 1].id;
    }
    queueEdit(name, { kind: 'move', blockId, afterId });
  },
  onAdd(name) {
    const visible = visibleBlocks(localBlocksFor(getClient(name)));
    const afterId = visible.length ? visible[visible.length - 1].id : null;
    const blockId = `${name.toLowerCase()}-new${state.nextBlockNumber}`;
    state.nextBlockNumber += 1;
    queueEdit(name, { kind: 'add', blockId, type: 'text', text: 'New block', afterId });
  },
  onHold(name, held) {
    const client = getClient(name);
    client.held = held;
    if (held) sendEvent(client, 'goOffline');
    render();
  },
  onResolve(conflictId, choice) {
    const conflict = state.conflicts.find((c) => c.id === conflictId);
    resolveConflict(state.server, conflict, choice);
    addLog('resolved', `You ${choiceLabel(conflict, choice)}.`, conflict.blockId);

    if (openConflicts().length === 0) {
      for (const client of state.clients) {
        if (client.status !== 'needs-review') continue;
        sendEvent(client, 'allResolved');
        if (client.queue.length) sendEvent(client, 'localEdit'); // edits made during review
      }
    }
    refreshIdleBases();
    state.replayIndex = null;
    render();
  },
  onReplay(index) {
    state.replayIndex = index;
    render();
  },
  onStep(delta) {
    const count = state.log.length;
    if (count === 0) return;
    const from = state.replayIndex === null ? count : state.replayIndex;
    const to = from + delta;
    state.replayIndex = to >= count ? null : Math.max(0, to);
    render();
  },
};

/* ---------- Render ---------- */

function render() {
  const localBlocksByName = {};
  state.clients.forEach((client) => { localBlocksByName[client.name] = localBlocksFor(client); });
  renderApp(state, localBlocksByName, handlers);

  const open = openConflicts().length;
  const pending = state.clients.reduce((sum, client) => sum + client.queue.length, 0);
  syncButton.disabled = open > 0;

  if (open > 0) hint.textContent = `${open} conflict${open === 1 ? '' : 's'} waiting for your review below.`;
  else if (pending > 0) hint.textContent = `${pending} offline edit${pending === 1 ? '' : 's'} waiting. Press Sync to merge them.`;
  else hint.textContent = 'Everything is synced. Edit a block on either device, then Sync again.';
}

policySelect.addEventListener('change', () => {
  state.policy = policySelect.value;
});
syncButton.addEventListener('click', runSync);
resetButton.addEventListener('click', () => {
  state = createInitialState();
  render();
});

render();
