import { CONTRACT, RequestSchema } from '@/contract';
import { handlers } from './handlers';

// The glafka plugin as its own program: one JSON request on stdin, one JSON answer on stdout.
async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

async function answer(): Promise<object> {
  try {
    const request = RequestSchema.parse(JSON.parse(await readStdin()));
    const run = handlers(process.env.GLAFKA_BIN || 'glafka')[request.call];
    return {
      contract: CONTRACT,
      ok: true,
      result: (await run(request.project, request.args)) ?? null,
    };
  } catch (err) {
    return {
      contract: CONTRACT,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

// Started by VS Code's own runtime: what glafka starts must not run as that runtime too.
delete process.env.ELECTRON_RUN_AS_NODE;
void answer().then((out) => process.stdout.write(JSON.stringify(out)));
