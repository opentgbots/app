/** A stand-in for the way in which Cloudflare gives every person a letter box: one object per name, in memory. */

import { Mailbox } from '../../botshelf/mailbox.js';

export function fakeMailboxes() {
  const boxes = new Map();
  return {
    idFromName: (name) => name,
    get: (id) => {
      if (!boxes.has(id)) {
        const box = new Mailbox();
        // Node waits for every clock before it ends a program. "unref" says that nobody needs to wait for this one.
        box.later = (work, ms) => setTimeout(work, ms).unref();
        boxes.set(id, box);
      }
      return boxes.get(id);
    },
  };
}
