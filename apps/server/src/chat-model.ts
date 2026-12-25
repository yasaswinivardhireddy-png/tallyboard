import type { Complete } from '@tallyboard/core/ask';

export type ModelOptions = { baseUrl: string; model: string; apiKey?: string | undefined };

/**
 * Talks to any server with an OpenAI-compatible chat endpoint: a hosted model, or a local one through Ollama.
 * The reply is held to a JSON schema, and the caller checks it again.
 */
export function chatModel({ baseUrl, model, apiKey }: ModelOptions): Complete {
  return async ({ system, examples, question, schema }, signal) => {
    const response = await fetch(`${baseUrl.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      signal,
      headers: { 'content-type': 'application/json', ...(apiKey && { authorization: `Bearer ${apiKey}` }) },
      body: JSON.stringify({
        model,
        temperature: 0,
        seed: 1,
        max_tokens: 400,
        messages: [
          { role: 'system', content: system },
          // Models follow what they seem to have answered before more closely than any instruction.
          ...examples.flatMap(({ question: asked, reply }) => [
            { role: 'user', content: asked },
            { role: 'assistant', content: reply },
          ]),
          { role: 'user', content: question },
        ],
        response_format: { type: 'json_schema', json_schema: { name: 'query_form', strict: true, schema } },
      }),
    });
    if (!response.ok) throw new Error(`The language model answered with status ${response.status}.`);
    const reply = (await response.json()) as { choices?: { message?: { content?: string } }[] };
    const content = reply.choices?.[0]?.message?.content;
    if (!content) throw new Error('The language model sent an empty reply.');
    return content;
  };
}

/** Reads the model from the environment, or returns nothing so that questions are answered by rules. */
export function modelFromEnvironment(env: NodeJS.ProcessEnv): Complete | undefined {
  const { ASK_BASE_URL: baseUrl, ASK_MODEL: model, ASK_API_KEY: apiKey } = env;
  return baseUrl && model ? chatModel({ baseUrl, model, apiKey }) : undefined;
}
