---
name: iPhone evidence first
overview: Make Evidence the first and only screen when starting a project or estimate on iPhone. Use a Photos-style grid and one bottom Submit button, and support permanent, server-confirmed removal of previously submitted media.
todos:
  - id: iphone-evidence-entry
    content: Route iPhone project and estimate starts into a shared offline-capable Evidence draft
    status: completed
  - id: iphone-evidence-grid
    content: Build the Photos-style grid, native picker, recorder return, batch selection, and bottom Submit
    status: completed
  - id: permanent-evidence-removal
    content: Implement permanent draft and submitted media removal with sync, storage cleanup, and retry handling
    status: completed
  - id: evidence-revision-pipeline
    content: Refresh scope and the open draft estimate from remaining evidence on resubmit without rewriting saved estimates
    status: completed
  - id: iphone-evidence-verification
    content: Test both entry points, deletion and retry cases, and verify the iPhone flow
    status: completed
isProject: false
---

# iPhone evidence-first project and estimate flow

## 1. Open Evidence first

- On iPhone, **New Project** opens an empty Evidence screen immediately using the offline draft-project flow. Defer project name, customer, address, and other setup to Project Details; none are required to submit. Starting an estimate for a saved project opens the same Evidence screen after project selection. Reopen an unfinished draft instead of creating duplicates or redirecting it to a previous walkthrough.
- Wire the entry points in [New Project](apps/mobile/src/app/projects/new.tsx), [Estimates](<apps/mobile/src/app/(tabs)/estimates.tsx>), and the shared [capture repository](apps/mobile/src/capture/repository.ts). Show recording consent when the user chooses to record. Keep the web and Android creation screens unchanged.

## 2. Make Evidence feel like iPhone Photos

- Build a three-column thumbnail grid in [review-screen.tsx](apps/mobile/src/capture/review-screen.tsx) with **Add from Library**, **Record Video**, and **Select**. Reuse the native iOS multi-picker in [library-evidence.ts](apps/mobile/src/capture/library-evidence.ts) and return from the existing [recorder](apps/mobile/src/capture/recorder.tsx) directly to the grid. Show video durations, tap-to-preview, selection checkmarks, and batch removal. Selected and recorded items appear together; persist the draft locally so leaving the screen or losing connectivity does not lose evidence.
- Keep the pre-submit screen to evidence and its controls: no setup form, scope, estimate, room editor, or separate End Walkthrough action. Use one fixed bottom **Submit** button, enabled when the new draft has at least one photo or video. Reuse [use-evidence.ts](apps/mobile/src/capture/use-evidence.ts) and [use-pipeline-progress.ts](apps/mobile/src/capture/use-pipeline-progress.ts) for finish, upload, autosync on reconnect, and the six-step loader. Open scope and the unapproved estimate only after processing finishes.

## 3. Permanently delete ScopeSnap media

- Remove unsynced items from the draft and cancel their pending creates atomically when they have never reached the server. In Evidence on an already submitted walkthrough, allow authorized estimators to select and permanently delete photos or videos with a single batch confirmation. Delete ScopeSnap’s copies only; leave Apple Photos untouched.
- Add tenant-scoped, idempotent deletion across [sync-engine.ts](apps/mobile/src/capture/sync-engine.ts), [sync.ts](packages/api/src/services/sync.ts), and [media.ts](packages/api/src/services/media.ts). Hide pending deletions in the grid, keep local bytes until server acknowledgment, and reconcile removals across devices during gallery refresh. On the server, record durable deletion state, stop late upload or worker results from restoring removed media, and retry purging originals and derived media from [R2 storage](packages/storage/src/r2.ts). Exclude deleted evidence from [galleries](packages/api/src/services/gallery.ts) and [worker inputs](apps/worker/src/process-scope.ts); retain only the metadata needed to prevent replay and audit the deletion.
- Mark generated results out of date when submitted evidence is removed. The same **Submit** button starts a fresh generation from the remaining evidence, including room detection, once pending changes sync. Preserve approved or edited work, flag items that cited deleted evidence, and never rewrite saved estimates. If all media is removed, do not start an empty run or present stale generated suggestions as current.

## 4. Verify the whole flow

- Cover both entry points, offline draft resume, mixed photo/video selection and removal, a capture-to-grid round trip, double tap protection, six-step submit, and scope/estimate visibility after completion.
- Test tenant denial, deletion retries, upload/worker races, cross-device refresh, and regeneration without changing saved estimates. Run lint, typecheck, tests, and mobile boundaries. Verify the Photos picker, camera return, thumbnails, and bottom controls on an iPhone development build; report any checks that cannot run.
