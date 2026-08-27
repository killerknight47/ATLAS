/**
 * Memory Agents — a first-class agent class distinct from the analytic MoE
 * specialists. See ./memory.ts for the classification contract, the
 * three-role roster (Echo / Scribe / Chronicler), and the hard limits.
 */
export * from './memory';
export * from './echoStore';
export { EchoAgent, ECHO_SYSTEM_PROMPT, formatMemoryForPrompt } from './echo';
export type { EchoObserveInput, EchoObserveOutcome } from './echo';
export { curateTranscript } from './scribe';
export type { ScribeRecord, ScribeTranscriptLine, ScribeDecision } from './scribe';
export { buildArchive, mergeScopes, gateRecall, decayedImportance } from './chronicler';
export type { ChroniclerArchive, TimelineEvent } from './chronicler';