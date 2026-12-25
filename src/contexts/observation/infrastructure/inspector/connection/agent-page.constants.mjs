// @ts-check
/** The most one agent message may carry. WebKit serializes every frame the page sends over a WebSocket once its network inspector listens: a huge one takes the page down. */
export const AGENT_MESSAGE_LIMIT = 1024 * 1024;
/** The longest text one field of an agent message keeps: node text, attribute values, console objects, script sources and bodies come with their size instead of whole. */
export const AGENT_FIELD_LIMIT = 64 * 1024;
