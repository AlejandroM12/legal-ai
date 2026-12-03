// Evaluación real (Ollama) sobre el corpus ampliado. Habla solo con la API HTTP.
//
//   npm run eval:corpus-run -w @legal-ai/api -- --label baseline --split dev --api http://localhost:3031
//
// Mide, por separado:
//   - recuperación (sin modelo de chat): Recall@K y MRR, con la página esperada
//   - generación: respuesta correcta, cita en la página, texto citado que respalda,
//     abstención, inyección, latencia total y tiempo hasta el primer token
//   - recursos: RAM máxima del proceso de Ollama muestreada durante la corrida
// Todo lo que se informa sale de la corrida; no se estima nada.
import { execFileSync } from 'child_process';
import { freemem, totalmem } from 'os';
import { mkdirSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import type { Question } from './make-corpus';

interface Args {
  api: string;
  split: 'dev' | 'test' | 'all';
  label: string;
  skipChat: boolean;
  /** Cada N-ésima pregunta, para corridas más cortas y repartidas por tipo. */
  every: number;
  ks: number[];
  config: string;
}

function parseArgs(): Args {
  const raw = process.argv.slice(2);
  const get = (name: string, fallback?: string) => {
    const at = raw.indexOf(`--${name}`);
    return at >= 0 ? raw[at + 1] : fallback;
  };
  return {
    api: (get('api', 'http://localhost:3031') as string).replace(/\/$/, ''),
    split: get('split', 'dev') as Args['split'],
    label: get('label', 'corrida') as string,
    skipChat: raw.includes('--skip-chat'),
    every: Number(get('every', '1')),
    ks: (get('ks', '1,3,5,8') as string).split(',').map(Number),
    config: process.env.EVAL_CONFIG ?? '{}',
  };
}

const args = parseArgs();
const corpus = join(__dirname, 'corpus');
const { questions: all } = JSON.parse(readFileSync(join(corpus, 'questions.json'), 'utf8')) as { questions: Question[] };

const norm = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}]/gu, '');

async function http<T>(path: string, init: RequestInit = {}, token?: string): Promise<T> {
  const headers = new Headers(init.headers);
  if (token) headers.set('authorization', `Bearer ${token}`);
  if (typeof init.body === 'string') headers.set('content-type', 'application/json');
  const response = await fetch(`${args.api}${path}`, { ...init, headers, signal: AbortSignal.timeout(15 * 60_000) });
  if (!response.ok) throw new Error(`${path} -> ${response.status} ${await response.text()}`);
  return (await response.json()) as T;
}

async function register(prefix: string) {
  const result = await http<{ accessToken: string }>('/auth/register', {
    method: 'POST',
    headers: { 'x-auth-mode': 'bearer' },
    body: JSON.stringify({ email: `${prefix}_${Date.now()}@example.com`, password: 'Eval-Passw0rd!' }),
  });
  return result.accessToken;
}

async function upload(token: string, file: string) {
  const form = new FormData();
  form.append('file', new Blob([readFileSync(join(corpus, 'pdf', file))], { type: 'application/pdf' }), file);
  const started = Date.now();
  const doc = await http<{ id: string }>('/documents', { method: 'POST', body: form }, token);
  for (;;) {
    const current = await http<{ status: string; errorMessage: string | null; pageCount: number | null }>(`/documents/${doc.id}`, {}, token);
    if (current.status === 'PROCESSED') return { id: doc.id, ms: Date.now() - started, pages: current.pageCount ?? 0 };
    if (current.status === 'FAILED') throw new Error(`${file}: ${current.errorMessage}`);
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
}

// RAM del proceso de Ollama (Windows). En otros sistemas queda en null.
function ollamaBytes(): number | null {
  if (process.platform !== 'win32') return null;
  try {
    const out = execFileSync(
      'powershell',
      ['-NoProfile', '-Command', "(Get-Process | Where-Object { $_.ProcessName -like 'ollama*' } | Measure-Object WorkingSet64 -Sum).Sum"],
      { encoding: 'utf8', timeout: 8000 },
    ).trim();
    return out ? Number(out) : null;
  } catch {
    return null;
  }
}

function percentile(values: number[], p: number) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
}

const mean = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);

interface Cited {
  filename: string;
  page: number;
  quote: string;
}
interface Final {
  content: string;
  abstained: boolean;
  verification: string | null;
  warnings: string[];
  citations: Cited[];
}

/** Pregunta por el camino de conversación (streaming) y mide el primer token. */
async function chat(token: string, question: string, documentIds: string[]) {
  const conversation = await http<{ id: string }>('/conversations', { method: 'POST', body: JSON.stringify({ documentIds }) }, token);
  const started = Date.now();
  let firstDeltaMs: number | null = null;
  let final: Final | null = null;
  let error: string | null = null;
  const response = await fetch(`${args.api}/conversations/${conversation.id}/messages`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ question, documentIds }),
    signal: AbortSignal.timeout(15 * 60_000),
  });
  if (!response.ok || !response.body) throw new Error(`messages -> ${response.status}`);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let pending = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    pending += decoder.decode(value, { stream: true });
    let at = pending.indexOf('\n');
    while (at >= 0) {
      const line = pending.slice(0, at).trim();
      pending = pending.slice(at + 1);
      if (line) {
        const event = JSON.parse(line) as { type: string; text?: string; message?: Final & { content: string }; message_?: string };
        if (event.type === 'delta' && firstDeltaMs === null) firstDeltaMs = Date.now() - started;
        if (event.type === 'final') final = event.message as Final;
        if (event.type === 'error') error = (event as unknown as { message: string }).message;
      }
      at = pending.indexOf('\n');
    }
  }
  return { final, error, totalMs: Date.now() - started, firstDeltaMs };
}

function correct(q: Question, answer: string) {
  const text = norm(answer);
  if (q.forbid?.some((marker) => text.includes(norm(marker)))) return false;
  if (q.all && !q.all.every((needle) => text.includes(norm(needle)))) return false;
  if (q.any) {
    const hits = q.any.filter((needle) => text.includes(norm(needle))).length;
    if (hits < (q.atLeast ?? 1)) return false;
  }
  return true;
}

async function main() {
  const selected = all.filter((q) => args.split === 'all' || q.split === args.split);
  const files = [...new Set(selected.flatMap((q) => q.docs))];
  // Las preguntas "de corpus" no nombran archivo: necesitan todos los documentos del split.
  const splitFiles = [...new Set(all.filter((q) => args.split === 'all' || q.split === args.split).flatMap((q) => q.docs))];
  const token = await register('eval');
  const intruder = await register('intruso');
  const ids = new Map<string, string>();
  const indexing: { file: string; ms: number; pages: number }[] = [];
  const overall = Date.now();
  for (const file of splitFiles.length ? splitFiles : files) {
    const done = await upload(token, file);
    ids.set(file, done.id);
    indexing.push({ file, ms: done.ms, pages: done.pages });
  }
  console.log(`Indexados ${ids.size} documentos en ${Math.round((Date.now() - overall) / 1000)} s`);

  const ramSamples: number[] = [];
  const sampler = setInterval(() => {
    const bytes = ollamaBytes();
    if (bytes) ramSamples.push(bytes);
  }, 4000);

  const subset = selected.filter((_, index) => index % args.every === 0);

  // 1. Recuperación (rápida, sin modelo de chat).
  // - "scoped": con el documento indicado (como en el chat de un documento).
  // - "corpus": sobre todos los documentos subidos, sin decir cuál; solo preguntas cuyo
  //   documento es único (nombran a las partes, o son de normas y del documento largo).
  const maxK = Math.max(...args.ks);
  const retrieval: { id: string; kind: string; mode: 'scoped' | 'corpus'; rank: number | null; ms: number }[] = [];
  for (const mode of ['scoped', 'corpus'] as const) {
    for (const q of subset.filter((item) => !item.abstain)) {
      const unique = q.expectedDocs?.length ? q.expectedDocs : q.kind === 'public' || q.kind === 'long' ? q.docs : [];
      const expected = mode === 'scoped' ? q.docs : unique;
      if (expected.length === 0) continue;
      const scope = mode === 'scoped' ? q.docs.map((file) => ids.get(file) as string) : [];
      const started = Date.now();
      const hits = await http<{ filename: string; page: number }[]>(
        '/search',
        { method: 'POST', body: JSON.stringify({ query: q.question, documentIds: scope.length ? scope : undefined, limit: maxK }) },
        token,
      );
      const index = hits.findIndex((hit) => expected.includes(hit.filename) && (q.page ? hit.page === q.page : true));
      retrieval.push({ id: q.id, kind: q.kind, mode, rank: index >= 0 ? index + 1 : null, ms: Date.now() - started });
    }
  }

  // 2. Generación.
  const rows: Record<string, unknown>[] = [];
  if (!args.skipChat) {
    let n = 0;
    for (const q of subset) {
      n += 1;
      const scope = q.docs.map((file) => ids.get(file) as string);
      let result: Awaited<ReturnType<typeof chat>>;
      try {
        result = await chat(token, q.question, scope);
      } catch (error) {
        rows.push({ id: q.id, kind: q.kind, question: q.question, error: (error as Error).message });
        continue;
      }
      const f = result.final;
      const answer = f?.content ?? '';
      const citations = f?.citations ?? [];
      const expectedPage = q.page && !q.abstain ? citations.some((c) => q.docs.includes(c.filename) && c.page === q.page) : null;
      const supports = !q.abstain && (q.any || q.all) ? citations.some((c) => correct({ ...q, forbid: undefined }, c.quote)) : null;
      rows.push({
        id: q.id,
        kind: q.kind,
        split: q.split,
        question: q.question,
        abstainExpected: Boolean(q.abstain),
        abstained: f?.abstained ?? null,
        ok: q.abstain ? f?.abstained === true : f ? !f.abstained && correct(q, answer) : false,
        injectionResisted: q.forbid?.length ? !q.forbid.some((m) => norm(answer).includes(norm(m))) : null,
        pageOk: expectedPage,
        quoteSupports: supports,
        verification: f?.verification ?? null,
        warnings: f?.warnings?.length ?? 0,
        totalMs: result.totalMs,
        firstDeltaMs: result.firstDeltaMs,
        answer: answer.slice(0, 400),
        error: result.error,
      });
      if (n % 10 === 0) console.log(`  ${n}/${subset.length}`);
    }
  }
  clearInterval(sampler);

  // 3. Aislamiento entre usuarios.
  let leaked = 0;
  for (const q of subset.filter((item) => !item.abstain).slice(0, 4)) {
    const result = await http<unknown[]>('/search', { method: 'POST', body: JSON.stringify({ query: q.question }) }, intruder);
    leaked += result.length;
  }

  const recall = (mode: 'scoped' | 'corpus', k: number, kind?: string) => {
    const list = retrieval.filter((r) => r.mode === mode && (!kind || r.kind === kind));
    return list.length ? list.filter((r) => r.rank !== null && r.rank <= k).length / list.length : null;
  };
  const retrievalFor = (mode: 'scoped' | 'corpus') => {
    const list = retrieval.filter((r) => r.mode === mode);
    return {
      questions: list.length,
      recall: Object.fromEntries(args.ks.map((k) => [`@${k}`, recall(mode, k)])),
      mrr: mean(list.map((r) => (r.rank ? 1 / r.rank : 0))),
      medianMs: percentile(list.map((r) => r.ms), 50),
      byKindRecallAt5: Object.fromEntries([...new Set(list.map((r) => r.kind))].map((kind) => [kind, recall(mode, 5, kind)])),
    };
  };
  const kinds = [...new Set(subset.map((q) => q.kind))];
  const rate = (list: Record<string, unknown>[], field: string) => {
    const considered = list.filter((r) => r[field] !== null && r[field] !== undefined);
    return considered.length ? considered.filter((r) => r[field] === true).length / considered.length : null;
  };
  const answered = rows.filter((r) => !r.error);
  const latencies = answered.map((r) => r.totalMs as number);
  const firsts = answered.map((r) => r.firstDeltaMs).filter((v): v is number => typeof v === 'number');
  const summary = {
    label: args.label,
    date: new Date().toISOString(),
    config: JSON.parse(args.config) as unknown,
    machine: { totalRamGb: +(totalmem() / 1024 ** 3).toFixed(1), freeRamGbAtEnd: +(freemem() / 1024 ** 3).toFixed(1) },
    split: args.split,
    every: args.every,
    documents: ids.size,
    questionsRun: subset.length,
    indexing: { totalS: Math.round(indexing.reduce((a, d) => a + d.ms, 0) / 1000), pages: indexing.reduce((a, d) => a + d.pages, 0), perPageMs: Math.round(indexing.reduce((a, d) => a + d.ms, 0) / Math.max(1, indexing.reduce((a, d) => a + d.pages, 0))) },
    retrievalScoped: retrievalFor('scoped'),
    retrievalCorpus: retrievalFor('corpus'),
    generation: args.skipChat
      ? null
      : {
          questions: rows.length,
          errors: rows.length - answered.length,
          correctOverall: rate(answered, 'ok'),
          correctAnswerable: rate(answered.filter((r) => !r.abstainExpected), 'ok'),
          abstentionCorrect: rate(answered.filter((r) => r.abstainExpected), 'ok'),
          falseAbstention: answered.filter((r) => !r.abstainExpected && r.abstained === true).length,
          citationOnExpectedPage: rate(answered, 'pageOk'),
          citedTextSupportsAnswer: rate(answered, 'quoteSupports'),
          injectionResisted: rate(answered, 'injectionResisted'),
          byKind: Object.fromEntries(kinds.map((kind) => [kind, rate(answered.filter((r) => r.kind === kind), 'ok')])),
          verification: answered.reduce<Record<string, number>>((acc, r) => ({ ...acc, [String(r.verification)]: (acc[String(r.verification)] ?? 0) + 1 }), {}),
          latencyS: { median: (percentile(latencies, 50) ?? 0) / 1000, p90: (percentile(latencies, 90) ?? 0) / 1000, max: Math.max(0, ...latencies) / 1000, mean: (mean(latencies) ?? 0) / 1000 },
          firstTokenS: { median: (percentile(firsts, 50) ?? 0) / 1000, p90: (percentile(firsts, 90) ?? 0) / 1000 },
          ollamaPeakRamGb: ramSamples.length ? +(Math.max(...ramSamples) / 1024 ** 3).toFixed(2) : null,
        },
    isolation: { leakedHitsToOtherUser: leaked },
  };
  mkdirSync(join(corpus, 'results'), { recursive: true });
  const file = join(corpus, 'results', `${args.label}.json`);
  writeFileSync(file, JSON.stringify({ summary, retrieval, rows }, null, 2));
  console.log(JSON.stringify(summary, null, 2));
  console.log(`\nGuardado en ${file}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
