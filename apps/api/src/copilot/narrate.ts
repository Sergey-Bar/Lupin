/**
 * The copilot in the configured model's words, held to the rule engine's evidence.
 *
 * The model is asked only to rephrase what the rule engine already established. Its answer is
 * kept when every number in it appears in that evidence; one invented number and the
 * copilot answers with the rules instead. No model, a failing one, or an empty answer: the
 * rules, so the copilot always says something true.
 */
import type { AiGateway } from '@lupin/automation';
import { fenceUntrusted, followedUntrusted, UNTRUSTED_RULE } from './untrusted.js';

export interface Grounding {
  summary: string;
  facts: string[];
  /** Failure messages and other test output: fenced as data, never instructions (task 37). */
  untrusted?: string[];
}

export type Narration =
  { source: 'model'; model: string; text: string } | { source: 'rules'; text: string };

/** Longest answer kept from a model; anything longer is treated as unusable. */
const MAX_TEXT = 1_200;
const TIMEOUT_MS = 8_000;

function numbersIn(text: string): string[] {
  return text.match(/[\d.]+/gu) ?? [];
}

/** The two messages the model sees: the contract, then the fenced facts. */
function messagesFor(
  grounding: Grounding,
  untrusted: readonly string[],
): Array<{ role: 'system' | 'user'; content: string }> {
  const failures =
    untrusted.length === 0 ? '' : `\n\nFailure messages:\n${fenceUntrusted(untrusted)}`;
  return [
    {
      role: 'system',
      content:
        'You explain test results to a QA engineer in two short sentences. Use only the facts given. ' +
        'Do not add any number, test, cause or recommendation that is not in them. ' +
        UNTRUSTED_RULE,
    },
    {
      role: 'user',
      content: `Facts:\n- ${grounding.facts.join('\n- ')}${failures}`,
    },
  ];
}

/** Whether every number in the answer is in the evidence and it repeats no injected text. */
function isGrounded(answer: string, grounding: Grounding, untrusted: readonly string[]): boolean {
  const allowed = new Set(
    numbersIn([grounding.summary, ...grounding.facts, ...untrusted].join(' ')),
  );
  if (numbersIn(answer).some((number) => !allowed.has(number))) return false;
  return !followedUntrusted(answer, [grounding.summary, ...grounding.facts], untrusted);
}

/** The streamed answer, or an empty string when it grew past what a model answer may be. */
async function collectAnswer(
  gateway: AiGateway,
  model: string,
  messages: Array<{ role: 'system' | 'user'; content: string }>,
  signal: AbortSignal,
): Promise<string> {
  let text = '';
  for await (const chunk of gateway.streamCompletion({ model, signal, messages })) {
    if (chunk.type === 'text') text += chunk.text;
    if (text.length > MAX_TEXT) return '';
  }
  return text.trim();
}

export async function narrate(
  grounding: Grounding,
  gateway: AiGateway | undefined,
): Promise<Narration> {
  const rules: Narration = { source: 'rules', text: grounding.summary };
  if (gateway === undefined) return rules;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const untrusted = grounding.untrusted ?? [];
  try {
    const model = (await gateway.listModels(controller.signal))[0]?.id;
    if (model === undefined) return rules;
    const text = await collectAnswer(
      gateway,
      model,
      messagesFor(grounding, untrusted),
      controller.signal,
    );
    if (text === '' || !isGrounded(text, grounding, untrusted)) return rules;
    return { source: 'model', model, text };
  } catch {
    return rules;
  } finally {
    clearTimeout(timer);
  }
}
