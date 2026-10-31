import { z } from 'zod';
import { ImageSchema, MAX_PHOTOS } from '../photos';
import { InspectToHostSchemas } from './inspect';
import { RULE_VALUE } from '../rulesToKeep';
import { COMMIT_CHOICES } from './screenState';
import { isSafeName, isChatName } from '../chatLine';

// Webview → host. Requests are strict: an unknown field is a bug, not a no-op.
// Names become paths and tool arguments: only safe ones get through.
const name = z.string().refine(isSafeName, 'not a safe name');
const ref = { project: z.string(), thread: z.string().refine(isChatName, 'not a thread name') };
// The Terminal bar: which window Elaia is in, and the project a new terminal starts in.
const terminal = { ownWindow: z.boolean(), project: z.string().optional() };

export const ToHostSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('ready') }),
  z.strictObject({ type: z.literal('add-project') }),
  z.strictObject({ type: z.literal('remove-project'), project: z.string() }),
  z.strictObject({ type: z.literal('open-thread'), ...ref }),
  // Switch the panel to another thread (a button that says "Open epic chat").
  z.strictObject({ type: z.literal('show-thread'), ...ref }),
  z.strictObject({ type: z.literal('set-permissions'), mode: z.enum(['ask', 'auto']) }),
  z.strictObject({ type: z.literal('set-model'), ...ref, model: z.string().min(1) }),
  z.strictObject({ type: z.literal('set-effort'), ...ref, effort: z.string().min(1) }),
  z.strictObject({ type: z.literal('set-commit'), ...ref, commit: z.enum(COMMIT_CHOICES) }),
  // One turn that commits all the work, in a chat with No commit.
  z.strictObject({ type: z.literal('commit-now'), ...ref }),
  // The refresh button on the usage bar: ask for your plan's usage now.
  z.strictObject({ type: z.literal('refresh-usage') }),
  // This thread is on screen; atBottom = you have scrolled to its last message.
  z.strictObject({ type: z.literal('viewing'), ...ref, atBottom: z.boolean() }),
  // Words, photos, or both.
  z
    .strictObject({
      type: z.literal('send'),
      ...ref,
      text: z.string(),
      images: z.array(ImageSchema).max(MAX_PHOTOS).optional(),
      // A choice button's words, not typed ones.
      button: z.literal(true).optional(),
    })
    .refine((m) => m.text.length > 0 || (m.images ?? []).length > 0, 'no words and no photos'),
  z.strictObject({ type: z.literal('stop'), ...ref }),
  z.strictObject({ type: z.literal('clear-chat'), ...ref }),
  // Show me on a message or a card: the chat draws its text as a picture.
  z.strictObject({ type: z.literal('show-me'), ...ref, text: z.string().min(1).max(20_000) }),
  z.strictObject({ type: z.literal('allow'), ...ref, tool: z.string().min(1) }),
  // You pressed a button on a card: it closes, and the next card can show.
  z.strictObject({ type: z.literal('card-done'), ...ref, card: z.string().min(1).max(80) }),
  z.strictObject({ type: z.literal('push'), project: z.string(), ticket: name }),
  z.strictObject({ type: z.literal('merge'), project: z.string(), ticket: name }),
  z.strictObject({ type: z.literal('close-ticket'), project: z.string(), ticket: name }),
  z.strictObject({ type: z.literal('cancel-ticket'), project: z.string(), ticket: name }),
  // `thread` is the chat the Build card is in: Elaia answers there.
  z.strictObject({ type: z.literal('start-ticket'), ...ref, ticket: name }),
  z.strictObject({ type: z.literal('setup'), project: z.string() }),
  z.strictObject({ type: z.literal('skip-setup'), project: z.string() }),
  // `thread`: the chat the card was in. Old panels send none: the main chat.
  z.strictObject({
    type: z.literal('trust'),
    project: z.string(),
    hash: z.string(),
    thread: z.string().refine(isChatName).optional(),
  }),
  z.strictObject({
    type: z.literal('not-trust'),
    project: z.string(),
    thread: z.string().refine(isChatName).optional(),
  }),
  // A plugin id from your settings or a built-in one; the app checks it against the list.
  z.strictObject({ type: z.literal('use-tool'), project: z.string(), tool: z.string().max(200) }),
  z.strictObject({ type: z.literal('pick-tool'), project: z.string() }),
  z.strictObject({ type: z.literal('use-default'), project: z.string() }),
  // Open the ticket's running app: only an http or https address.
  z.strictObject({ type: z.literal('open-app'), url: z.string().regex(/^https?:\/\/\S+$/) }),
  z.strictObject({ type: z.literal('open-file'), project: z.string(), path: z.string().max(500) }),
  // The card for a plugin command you typed: `id` names the card; the app keeps the line.
  z.strictObject({ type: z.literal('run-plugin'), project: z.string(), id: z.string().max(100) }),
  z.strictObject({
    type: z.literal('not-run-plugin'),
    project: z.string(),
    id: z.string().max(100),
  }),
  // A button on the tool's own question in a ticket chat.
  z.strictObject({ type: z.literal('tool-answer'), ...ref, ask: name, choice: name }),
  // A button on the rules card at Close.
  z.strictObject({ type: z.literal('keep-rules'), ...ref, value: z.string().regex(RULE_VALUE) }),
  z.strictObject({
    type: z.literal('setup-step'),
    project: z.string(),
    step: z.string().min(1),
    choice: z.string().min(1),
  }),
  z.strictObject({ type: z.literal('cut-epic'), project: z.string(), slug: name }),
  z.strictObject({
    type: z.literal('approve-epic'),
    project: z.string(),
    epic: name,
    approval: z.enum(['epic', 'ticket']),
    // The plan the card showed. A card from before it was kept has none.
    plan: z.string().optional(),
  }),
  z.strictObject({
    type: z.literal('drop-files'),
    project: z.string(),
    files: z.array(z.strictObject({ name: z.string().min(1), data: z.string() })).max(20),
  }),
  // Open a ticket's worktree in a new window. The host looks the folder up: no path comes in.
  z.strictObject({ type: z.literal('open-folder'), project: z.string(), ticket: name }),
  z.strictObject({ type: z.literal('open-diff'), project: z.string(), ticket: name }),
  // The Terminal bar at the bottom of the Elaia tab.
  z.strictObject({ type: z.literal('toggle-terminal'), ...terminal }),
  ...InspectToHostSchemas,
]);
export type ToHost = z.infer<typeof ToHostSchema>;
export type ToHostType = ToHost['type'];
