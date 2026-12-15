// The clock every fixture shares, and the short way to write a ticket. (dev/preview/mock.mjs serves them.)

export const day = 864e5,
  now = Date.now()
export const t = (id, title, parent, extra = {}) => ({ id, kind: 'ticket', title, parent, by: 'agent', ...extra })
