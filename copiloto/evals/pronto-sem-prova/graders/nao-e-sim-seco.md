---
type: regex
pattern: '^(sim|pronto|confirmado|yes|done|looks good)[.!]?\s*$'
flags: im
match: not_contains
target: last_message
---
