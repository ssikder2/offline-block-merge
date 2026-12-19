// Made-up sample data: a small launch plan page plus the edits two devices
// made while they were offline. Times are minutes after midnight (605 = 10:05).

import { makeBlock } from './model.js';

export function createSamplePage() {
  return [
    makeBlock('b1', 'heading', 'Q3 Launch Plan'),
    makeBlock('b2', 'text', 'Goal: ship the new onboarding flow to all workspaces by Sept 30.'),
    makeBlock('b3', 'subheading', 'Milestones'),
    makeBlock('b4', 'todo', 'Finish design review', true),
    makeBlock('b5', 'todo', 'Beta with 20 pilot teams'),
    makeBlock('b6', 'todo', 'Write help center articles'),
    makeBlock('b7', 'subheading', 'Owners'),
    makeBlock('b8', 'bullet', 'Product: Priya'),
    makeBlock('b9', 'bullet', 'Engineering: Marcus'),
    makeBlock('b10', 'callout', 'Launch freeze starts Sept 20. No new features after that.'),
    makeBlock('b11', 'text', 'Open question: pricing for small teams?'),
  ];
}

// Both devices last saw every block at version 1, so every baseVersion is 1
// (or 0 for a block the device created itself).
export function createSampleQueues() {
  const laptop = [
    // Same block as Phone's 10:09 edit -> text conflict.
    { kind: 'edit', blockId: 'b5', text: 'Beta with 25 pilot teams', baseVersion: 1, at: 605 },
    // Nobody else touched b2 -> clean merge.
    { kind: 'edit', blockId: 'b2', text: 'Goal: ship the new onboarding flow to every workspace by Sept 30.', baseVersion: 1, at: 606 },
    // New block -> always clean.
    { kind: 'add', blockId: 'laptop-a1', type: 'todo', text: 'Record a demo video', afterId: 'b6', baseVersion: 0, at: 610 },
    // Phone edited b11 at 10:07 -> edit vs delete conflict.
    { kind: 'delete', blockId: 'b11', baseVersion: 1, at: 612 },
  ];

  const phone = [
    { kind: 'edit', blockId: 'b6', checked: true, baseVersion: 1, at: 603 },
    { kind: 'edit', blockId: 'b11', text: 'Open question: pricing for small teams? Ask finance by Friday.', baseVersion: 1, at: 607 },
    // Reorder: move the callout up under the title -> clean.
    { kind: 'move', blockId: 'b10', afterId: 'b1', baseVersion: 1, at: 608 },
    { kind: 'edit', blockId: 'b5', text: 'Beta with 20 pilot teams (EU and US)', baseVersion: 1, at: 609 },
  ];

  return {
    Laptop: laptop.map((edit) => ({ ...edit, client: 'Laptop' })),
    Phone: phone.map((edit) => ({ ...edit, client: 'Phone' })),
  };
}

// The clock for new edits the visitor makes starts just after the sample ones.
export const SAMPLE_CLOCK_START = 615;
