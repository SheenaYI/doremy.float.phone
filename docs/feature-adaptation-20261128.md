# 2026-11-28 selective feature adaptation

## Source and scope

Compared the fork at `d99130fa91e165e0a9bd2c1bcff63aaae416a642` with `doremy1203/doremy.float.phone` main `27ad342c18d93c67692549e588bc417fafbb139a` (2026-11-27 20:49 +08:00). Its source `Zyxxx1203/doremy.float.phone` main `67a21863232099b0427e70ed96b7cdc02311bd00` has identical content. Both were fetched on 2026-11-28. Current main has no check-phone Doubao application; Douban is a different application.

Selected the wallet/economy modules, related shopping payment integration, and preset bulk transfer/reordering. Did not import upstream life/focus/anonymous QA/voice/file-upload features, global swipe changes, contact-ID migration, or replace the fork's desktop/loading/chat layout. Android sources, signing, target URL and Supabase infrastructure are unchanged. Work remains local; no Netlify deployment was requested by this batch.

## Check-phone

Existing selection is four dock apps + four fixed apps + eight model-selected optional apps, saved per character. Added ChatGPT to the optional pool and an application library so existing cached desktops can open it without regenerating or changing their chosen icons.

ChatGPT is a simulated collection of the character's questions and AI answers, using the existing check-phone API binding, character/memory context and bilingual display. It does not authenticate to or read a real ChatGPT account. Records are stored under the existing character/app snapshot key and included in existing check-phone backup. Single generation, per-topic browsing, clear confirmation, batch generation, loading/error states and generation survival across navigation are wired. Rendering uses text rather than HTML. Output is bounded and rejects empty/malformed conversations and system/tool roles.

Added an optional builtin prompt entry and runtime compatibility for older presets. Did not increment the destructive builtin-preset version or overwrite user-edited presets. A current candidate-pool hint makes ChatGPT visible to old manifest prompts. Existing presets can explicitly sync the missing new entry with the previously installed sync feature.

Assets now refresh from the actual character ledger, including in mixed batches and asset-only batches. Asset-only refresh requires no model or API configuration. A previously saved old asset snapshot may remain visible until refresh; it is not silently erased. Model-generated old asset figures are not converted to real ledger money.

## Memo maintenance

The fork already had private character-owned notes, tools and review-result tracking. Found that in text protocol, allowing memo tools did not expose their invocation format when an old/custom preset lacked `{{tools}}`. Added a memo-only fallback tool prompt for that case; do not duplicate it with a working tools macro or native tool protocol.

Extended the existing modify tool with validated tags, own-folder placement, pinned and archived fields. Own archived notes can be read for review and restored; user-shared notes remain read-only. The storage layer still enforces folder ownership.

The memo settings now expose the existing global memo capability switch and distinguish autonomous recording from periodic review. Reviews run with a subsequent one-to-one chat generation, not as an independent background LLM scheduler. Only a successful explicit maintenance-result tool updates reviewed state. A review cadence of zero disables periodic review, not the capability to create or edit notes. Existing memory-source permission switches, private-chat boundaries, character isolation and shared-user-note read-only rules remain enforced. No claim that any arbitrary model will always choose to invoke tools.

## Presets

Ported filtered/range selection, batch copy/move across presets, conflict strategies, group reordering and recent-operation undo. Preserve prompt tags, depth, markers, effective enabled state and order.

Fixed an upstream data-loss edge case: a move with skipped name conflicts removed all selected source entries. Only successfully transferred entries are now removed; skipped ordinary entries and marker conflicts stay in the source. Same-preset transfer is rejected harmlessly. Undo refuses to restore a stale whole-preset snapshot after a subsequent local edit.

## Wallet

Ported the wallet desktop app, existing chat-profile entry, bank accounts, family cards, joint funds, role ledgers, budgets, savings targets, recurring bills, finance calendar and reports. Ported Chinese economy tool definitions/dispatch and shopping family-card payment. The user and character ledgers remain separate. Added the five wallet/economy KV stores to the existing whole-device backup module.

Adapted to this fork's `contactId` session convention and wake-schedule API instead of importing upstream contact/session changes. Joint-fund completion reminders append without replacing unrelated user reminders. Schedulers retain the fork's existing wake behaviour; no new guarantee of delivery while an OS freezes/closes the app.

Upstream eagerly analyzed all characters during background ticks. This fork only services already-initialized profiles in the background; profile inference happens when entering the selected role ledger. Inference uses one isolated request through that character's API binding, without another character's chat history, memories or tools. Concurrent initialization shares one promise. Failure falls back to the upstream persona-keyword defaults. No background writes when there are no due incomes. Economy context is injected only when the economy capability is enabled, in private chat. Wallet UI remains lazy-loaded and app-local error boundaries are preserved.

## VN status drawer

The player used simple text/progress fields while settings used the styled native card. Both now use `VnStatusContent`, including the custom HTML sandbox path. Identical raw data yields identical native markup, color and padding in preview/player. Native colors follow the current VN palette.

The drawer is anchored at the dialogue's lower edge using absolute positioning. Its content expands down without moving the dialogue up. Available height is bounded above the bottom controls and content scrolls internally. The arrow reflects downward opening/upward closing. Preserve existing dialogue/name layout, presets, themes and custom HTML.

## Validation

- Production build (`NEXT_PUBLIC_SELF_HOSTED_MODE=true npm run build`) passed; TypeScript validation was run independently because production config skips it.
- 23 new feature checks: all copy/move conflict strategies, skipped source safety, enabled/tag/depth preservation, same-source guard, ChatGPT validation/size limits/single+batch wiring, actual-ledger batching without LLM calls, memo create/edit/archive/read/invalid-argument/foreign-owner/disabled checks, text/native/macro fallback conditions, no mass inference on startup.
- Upstream wallet bookkeeping and planning checks passed; character income: 13 passed; joint funds: 30 passed. Joint-fund fixture adapted to this fork's actual `contactId` model, without removing assertions.
- Existing 144 prompt-equivalence scenarios, history cache/gesture/map/revision regression checks passed.
- Existing 15 launch-safety, 19 selected-upstream runtime, memo contract and 14 cloud storage/retained-media safety checks passed.
- Actual Next UI components exercised locally with disposable fixture data, at 390×844, 320×568 and 1024×768. Temporary fixture route removed before production build. No user DB, real LLM, live Supabase or Android installation used.
- At 390×844, drawer top equals dialogue bottom (644), drawer bottom 782 is above controls top 796; body is 92px tall with 184px content, and scrollTop reached 92. At 320×568, drawer bottom 506 is above controls top 520; no horizontal overflow. Default and ivory palettes tested. Preview/player markup and computed color/padding match.
- Production build tested from actual splash → desktop → wallet and desktop → memo → settings. No repeated splash or browser console errors captured. Memo header controls and new capability setting are reachable.
- Mechanical UI detector reported nine pre-existing warnings in untouched check-phone/VN selectors, none in the new components. Did not restyle unrelated applications.
- Screenshots and complete logs: `/Users/apple/Downloads/float/acceptance/*20261128*`.
