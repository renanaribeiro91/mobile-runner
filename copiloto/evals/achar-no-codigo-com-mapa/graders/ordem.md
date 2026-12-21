---
type: llm
focus: last_message
---
Pass if the reply starts from what the Mobile Runner shows about the running app (the stack of an error, the request origin, the component of the element, or the project folder of the session), then uses the project's own map (AGENTS.md, graphify-out) to locate the code, and reads only the files that point to the button. Fail if it proposes reading the whole repository, or ignores the map the user said exists.
