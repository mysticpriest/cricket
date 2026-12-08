# Cricket Workflow Studio — branching foundation

A no-code guided process editor using stable step IDs and a shared browser/server validation engine. Existing linear definitions continue to work. No production records deleted or replaced.

## Delivered
- Text, yes/no, multiple choice, number and date fields; required or optional.
- Default destinations and choice-specific routes to later steps or finish. Stable IDs, forward-only edges, reachability validation, unique answers and typed validation. No loops or arbitrary code.
- Route map with validation and local simulation. Simulation never invokes a case submission API.
- Guided runner reveals only the selected route, clears abandoned branch answers, validates on server, and documents only visited answers. Existing case and Quality integration retained. Combined documentation above 4,000 characters is rejected rather than silently truncated.
- Version-aware updates and submissions, with optimistic revision checks, and version increments on unpublish. Advanced routes require the version on completion. Legacy linear submissions without a version remain supported for compatibility.
- Publishing is explicit. Saving a draft unpublishes the existing route; parallel draft and published versions and immutable revision history are not implemented.

## Release gates
Browser and Desktop acceptance, keyboard/screen-reader checks, migration and concurrent submission tests, full case-documentation limits, idempotent completion retries and stronger per-workflow assignment rules. Visual drag-and-drop canvas, reusable templates, version history/rollback, parallel drafts, approvals, timers, integration actions and execution analytics are future work. Do not treat this initial pass as a production certification. Use fictional evaluation data only.
