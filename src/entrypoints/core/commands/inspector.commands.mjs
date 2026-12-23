

/** The page of the app: its elements, its data and where it is. */
export const inspectorCommands = core => ({
  'inspector.open': payload => core.inspection.inspector.open(payload.sessionId),
  'inspector.close': async payload => { await core.inspection.inspector.close(payload.sessionId); return { closed: true }; },
  'inspector.dom': payload => core.inspection.inspector.dom(payload),
  'inspector.storage': payload => core.inspection.inspector.storage(payload),
  'inspector.store': payload => core.inspection.inspector.store(payload),
  'inspector.sources': payload => core.inspection.inspector.sources(payload),
  'inspector.pause': payload => core.inspection.inspector.pause(payload),
  'inspector.pick': payload => core.inspection.inspector.pick(payload),
  'inspector.performance': payload => core.inspection.inspector.performance(payload),
  'session.page': payload => core.pages.pageState(payload.sessionId),
  'session.navigate': (payload, { by }) => core.pages.navigateSession(payload, by),
});
