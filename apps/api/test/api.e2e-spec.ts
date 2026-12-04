/**
 * Integración contra PostgreSQL real, con IA simulada y vectores en memoria.
 * Cubre autenticación, autorización entre usuarios (IDOR/BOLA), aislamiento
 * vectorial, citas verificadas, streaming, análisis, validación de PDF y
 * reindexación atómica. Necesita DATABASE_URL (docker compose up postgres).
 * Con DATABASE_URL_TEST usa esa base en vez de la de la app (recomendado: npm run db:test).
 */
import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { execFileSync } from 'child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import request from 'supertest';
import { App } from 'supertest/types';
import { EMBEDDING_PROVIDER } from '../src/ai/ai.tokens';
import { embedText } from '../src/ai/hash-embedding';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { PageText } from '../src/ingestion/chunker';
import { PDF_PARSER } from '../src/ingestion/pdf-parser';
import { PrismaService } from '../src/prisma/prisma.service';
import { VECTOR_STORE } from '../src/retrieval/vector.tokens';
import { VectorStore } from '../src/retrieval/vector-store';

const root = join(__dirname, '..');
const fixtures = join(root, 'eval', 'fixtures');
const pdf = (name: string) => readFileSync(join(fixtures, name));

/** pdfjs-dist es solo ESM y Jest no lo carga: el parser real corre en un proceso aparte. */
function parseInChild(buffer: Buffer): Promise<PageText[]> {
  const file = join(tmpdir(), `parse-${Date.now()}-${Math.random()}.pdf`);
  writeFileSync(file, buffer);
  const script = [
    "require('ts-node/register/transpile-only');",
    "const { parsePdf } = require('./src/ingestion/parser');",
    `parsePdf(require('fs').readFileSync(${JSON.stringify(file)}))`,
    '.then((pages) => console.log(JSON.stringify({ pages })))',
    '.catch((error) => console.log(JSON.stringify({ error: error.name + ": " + error.message })));',
  ].join(String.fromCharCode(10));
  try {
    const out = execFileSync(process.execPath, ['-e', script], {
      cwd: root,
      encoding: 'utf8',
    });
    const line = out.trim().split(String.fromCharCode(10)).pop() as string;
    const parsed = JSON.parse(line) as { pages?: PageText[]; error?: string };
    if (parsed.error) {
      const error = new Error(parsed.error.replace(/^[A-Za-z]+: /, ''));
      error.name = parsed.error.split(':')[0];
      return Promise.reject(error);
    }
    return Promise.resolve(parsed.pages as PageText[]);
  } finally {
    rmSync(file, { force: true });
  }
}

/** Embeddings deterministas que pueden fallar a pedido, para probar la reindexación. */
const embeddings = {
  dimensions: 64,
  signature: 'test|64',
  fail: false,
  embed(texts: string[]) {
    if (embeddings.fail) return Promise.reject(new Error('Ollama caído'));
    return Promise.resolve(texts.map((text) => embedText(text, 64)));
  },
};

interface Session {
  token: string;
  id: string;
}

describe('API', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let storage: string;
  const emails: string[] = [];

  async function signup(label: string): Promise<Session> {
    const email = `e2e-${label}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
    emails.push(email);
    const res = await request(app.getHttpServer())
      .post('/auth/register')
      .set('x-auth-mode', 'bearer')
      .send({ email, password: 'Secreto-123' })
      .expect(201);
    const body = res.body as { accessToken: string; user: { id: string } };
    return { token: body.accessToken, id: body.user.id };
  }

  const auth = (session: Session) => ({
    authorization: `Bearer ${session.token}`,
  });

  async function upload(
    session: Session,
    name: string,
    extra: Record<string, string> = {},
  ) {
    const req = request(app.getHttpServer())
      .post('/documents')
      .set(auth(session))
      .attach('file', pdf(name), {
        filename: name,
        contentType: 'application/pdf',
      });
    for (const [key, value] of Object.entries(extra)) req.field(key, value);
    const res = await req.expect(201);
    return res.body as { id: string; duplicate: boolean; status: string };
  }

  async function waitFor(session: Session, id: string, statuses: string[]) {
    for (let attempt = 0; attempt < 120; attempt += 1) {
      const res = await request(app.getHttpServer())
        .get(`/documents/${id}`)
        .set(auth(session));
      const body = res.body as { status: string; errorMessage: string | null };
      if (statuses.includes(body.status)) return body;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    throw new Error(`El documento ${id} no llegó a ${statuses.join('/')}`);
  }

  beforeAll(async () => {
    storage = mkdtempSync(join(tmpdir(), 'legal-ai-e2e-'));
    if (process.env.DATABASE_URL_TEST) {
      process.env.DATABASE_URL = process.env.DATABASE_URL_TEST;
    }
    Object.assign(process.env, {
      AI_PROVIDER: 'mock',
      VECTOR_STORE: 'memory',
      EMBEDDING_DIMENSIONS: '64',
      SIMILARITY_THRESHOLD: '0.15',
      STORAGE_DIR: storage,
      MAX_UPLOAD_BYTES: '4000',
      NODE_ENV: 'test',
      DISABLE_THROTTLE: 'true',
    });
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PDF_PARSER)
      .useValue(parseInChild)
      .overrideProvider(EMBEDDING_PROVIDER)
      .useValue(embeddings)
      .compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
  }, 60_000);

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email: { in: emails } } });
    await app.close();
    rmSync(storage, { recursive: true, force: true });
  });

  describe('autenticación', () => {
    it('rechaza peticiones sin token y tokens inválidos', async () => {
      await request(app.getHttpServer()).get('/documents').expect(401);
      await request(app.getHttpServer())
        .get('/documents')
        .set({ authorization: 'Bearer abc.def.ghi' })
        .expect(401);
    });

    it('registra, inicia sesión y no revela si el email existe', async () => {
      const session = await signup('auth');
      const email = emails.at(-1) as string;
      const me = await request(app.getHttpServer())
        .get('/auth/me')
        .set(auth(session))
        .expect(200);
      expect((me.body as { email: string }).email).toBe(email);
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email, password: 'Secreto-123' })
        .expect(201);
      const bad = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email, password: 'otra-clave-1' })
        .expect(401);
      const missing = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'nadie@example.com', password: 'otra-clave-1' })
        .expect(401);
      expect((bad.body as { message: string }).message).toBe(
        (missing.body as { message: string }).message,
      );
    });

    it('nunca devuelve el hash de la contraseña', async () => {
      const session = await signup('hash');
      const me = await request(app.getHttpServer())
        .get('/auth/me')
        .set(auth(session));
      expect(JSON.stringify(me.body)).not.toContain('passwordHash');
    });
  });

  describe('subida y validación de PDF', () => {
    let owner: Session;
    beforeAll(async () => {
      owner = await signup('upload');
    });

    it('rechaza un archivo que no es PDF aunque diga serlo', async () => {
      await request(app.getHttpServer())
        .post('/documents')
        .set(auth(owner))
        .attach('file', Buffer.from('MZ no soy un pdf'), {
          filename: 'malware.pdf',
          contentType: 'application/pdf',
        })
        .expect(400);
    });

    it('rechaza extensiones y tipos incorrectos', async () => {
      await request(app.getHttpServer())
        .post('/documents')
        .set(auth(owner))
        .attach('file', pdf('contrato-locacion.pdf'), {
          filename: 'contrato.exe',
          contentType: 'application/pdf',
        })
        .expect(400);
    });

    it('rechaza archivos por encima del límite configurado', async () => {
      const big = Buffer.concat([
        Buffer.from('%PDF-1.4\n'),
        Buffer.alloc(6000, 65),
      ]);
      await request(app.getHttpServer())
        .post('/documents')
        .set(auth(owner))
        .attach('file', big, {
          filename: 'grande.pdf',
          contentType: 'application/pdf',
        })
        .expect(413);
    });

    it('neutraliza un nombre con ruta y no escribe fuera del almacenamiento', async () => {
      const res = await request(app.getHttpServer())
        .post('/documents')
        .set(auth(owner))
        .attach('file', pdf('adenda-contrato.pdf'), {
          filename: '../../etc/passwd.pdf',
          contentType: 'application/pdf',
        })
        .expect(201);
      const body = res.body as { filename: string; id: string };
      expect(body.filename).not.toContain('/');
      expect(body.filename).not.toContain('..' + '/');
      const stored = await prisma.document.findUnique({
        where: { id: body.id },
      });
      expect(stored?.storagePath.startsWith(storage)).toBe(true);
    });

    it('detecta un duplicado y no lo indexa de nuevo', async () => {
      const first = await upload(owner, 'contrato-locacion.pdf');
      expect(first.duplicate).toBe(false);
      const second = await upload(owner, 'contrato-locacion.pdf');
      expect(second.duplicate).toBe(true);
      expect(second.id).toBe(first.id);
    });

    it('marca como fallido un PDF ilegible con un mensaje claro', async () => {
      const broken = Buffer.from(
        '%PDF-1.4\n1 0 obj\n<< /Broken true >>\nendobj\n',
      );
      const res = await request(app.getHttpServer())
        .post('/documents')
        .set(auth(owner))
        .attach('file', broken, {
          filename: 'roto.pdf',
          contentType: 'application/pdf',
        })
        .expect(201);
      const done = await waitFor(owner, (res.body as { id: string }).id, [
        'FAILED',
        'PROCESSED',
      ]);
      expect(done.status).toBe('FAILED');
      expect(done.errorMessage).toBeTruthy();
    });

    it('extrae páginas, página impresa y títulos de cláusula', async () => {
      const doc = await upload(owner, 'contrato-locacion.pdf');
      const ready = await waitFor(owner, doc.id, ['PROCESSED']);
      expect(ready.status).toBe('PROCESSED');
      const record = await request(app.getHttpServer())
        .get(`/documents/${doc.id}`)
        .set(auth(owner));
      expect(record.body).toMatchObject({ pageCount: 3, stale: false });
      const chunks = await request(app.getHttpServer())
        .get(`/documents/${doc.id}/chunks`)
        .set(auth(owner));
      const headings = (chunks.body as Array<{ heading: string | null }>).map(
        (chunk) => chunk.heading,
      );
      expect(headings).toContain('TERCERA: Precio.');
      const page = await request(app.getHttpServer())
        .get(`/documents/${doc.id}/pages/3`)
        .set(auth(owner));
      expect(page.body).toMatchObject({ page: 3, label: '3' });
    });

    it('sirve el PDF original solo al dueño', async () => {
      const doc = await upload(owner, 'contrato-locacion.pdf');
      const ok = await request(app.getHttpServer())
        .get(`/documents/${doc.id}/file`)
        .set(auth(owner))
        .expect(200);
      expect(ok.headers['content-type']).toContain('application/pdf');
      expect(ok.headers['x-content-type-options']).toBe('nosniff');
      await request(app.getHttpServer())
        .get(`/documents/${doc.id}/file`)
        .expect(401);
    });
  });

  describe('aislamiento entre usuarios', () => {
    let alice: Session;
    let bob: Session;
    let docId: string;
    let workspaceId: string;
    let conversationId: string;

    beforeAll(async () => {
      alice = await signup('alice');
      bob = await signup('bob');
      docId = (await upload(alice, 'contrato-locacion.pdf')).id;
      await waitFor(alice, docId, ['PROCESSED']);
      const ws = await request(app.getHttpServer())
        .post('/workspaces')
        .set(auth(alice))
        .send({ name: 'Expediente 1' })
        .expect(201);
      workspaceId = (ws.body as { id: string }).id;
      const conversation = await request(app.getHttpServer())
        .post('/conversations')
        .set(auth(alice))
        .send({ workspaceId })
        .expect(201);
      conversationId = (conversation.body as { id: string }).id;
    }, 60_000);

    it.each([
      ['GET', (id: string) => `/documents/${id}`],
      ['GET', (id: string) => `/documents/${id}/file`],
      ['GET', (id: string) => `/documents/${id}/pages`],
      ['GET', (id: string) => `/documents/${id}/pages/1`],
      ['GET', (id: string) => `/documents/${id}/chunks`],
      ['PATCH', (id: string) => `/documents/${id}`],
      ['POST', (id: string) => `/documents/${id}/reprocess`],
      ['POST', (id: string) => `/documents/${id}/ask`],
      ['DELETE', (id: string) => `/documents/${id}`],
    ])('%s %p del documento ajeno responde 404', async (method, path) => {
      const req = request(app.getHttpServer())[
        method.toLowerCase() as 'get' | 'post' | 'patch' | 'delete'
      ](path(docId));
      const res = await req
        .set(auth(bob))
        .send({ question: 'alquiler mensual', filename: 'x.pdf' });
      expect(res.status).toBe(404);
    });

    it('no deja mover un documento propio a un expediente ajeno', async () => {
      const own = await upload(bob, 'adenda-contrato.pdf');
      await request(app.getHttpServer())
        .patch(`/documents/${own.id}`)
        .set(auth(bob))
        .send({ workspaceId })
        .expect(404);
    });

    it('no deja ver ni escribir en conversaciones o expedientes ajenos', async () => {
      await request(app.getHttpServer())
        .get(`/conversations/${conversationId}`)
        .set(auth(bob))
        .expect(404);
      await request(app.getHttpServer())
        .delete(`/conversations/${conversationId}`)
        .set(auth(bob))
        .expect(404);
      await request(app.getHttpServer())
        .patch(`/workspaces/${workspaceId}`)
        .set(auth(bob))
        .send({ name: 'mío ahora' })
        .expect(404);
      await request(app.getHttpServer())
        .post('/conversations')
        .set(auth(bob))
        .send({ workspaceId })
        .expect(404);
      const list = await request(app.getHttpServer())
        .get('/conversations')
        .set(auth(bob));
      expect(list.body).toEqual([]);
    });

    it('la búsqueda vectorial y textual de otro usuario no devuelve fragmentos ajenos', async () => {
      // Bob tiene sus propios documentos: lo que no puede aparecer es nada de Alice.
      const mine = await prisma.document.findMany({
        where: { userId: bob.id },
        select: { id: true },
      });
      const bobIds = new Set(mine.map((document) => document.id));
      expect(bobIds.has(docId)).toBe(false);
      for (const query of [
        'alquiler mensual',
        'TERCERA Precio',
        'ochocientos mil',
      ]) {
        const search = await request(app.getHttpServer())
          .post('/search')
          .set(auth(bob))
          .send({ query });
        const hits = search.body as Array<{ documentId: string }>;
        expect(hits.every((hit) => bobIds.has(hit.documentId))).toBe(true);
        const ask = await request(app.getHttpServer())
          .post('/ask')
          .set(auth(bob))
          .send({ question: `¿Cuál es el ${query}?` });
        const citations = (
          ask.body as { citations: Array<{ documentId: string }> }
        ).citations;
        expect(citations.every((cite) => bobIds.has(cite.documentId))).toBe(
          true,
        );
      }
      // Forzar el id de un documento ajeno tampoco filtra nada.
      const forced = await request(app.getHttpServer())
        .post('/ask')
        .set(auth(bob))
        .send({ question: 'alquiler mensual', documentIds: [docId] });
      expect(forced.status).toBe(404);
      const direct = await request(app.getHttpServer())
        .post('/search')
        .set(auth(bob))
        .send({ query: 'alquiler mensual', documentId: docId });
      expect(direct.body).toEqual([]);
    });

    it('el dueño sí recupera sus fragmentos con la misma búsqueda', async () => {
      const search = await request(app.getHttpServer())
        .post('/search')
        .set(auth(alice))
        .send({ query: 'alquiler mensual' });
      expect((search.body as unknown[]).length).toBeGreaterThan(0);
    });

    it('eliminar un documento borra fragmentos, páginas y archivo', async () => {
      const doc = await upload(bob, 'documento-con-inyeccion.pdf');
      await waitFor(bob, doc.id, ['PROCESSED']);
      const stored = await prisma.document.findUnique({
        where: { id: doc.id },
      });
      await request(app.getHttpServer())
        .delete(`/documents/${doc.id}`)
        .set(auth(bob))
        .expect(200);
      expect(await prisma.chunk.count({ where: { documentId: doc.id } })).toBe(
        0,
      );
      expect(
        await prisma.documentPage.count({ where: { documentId: doc.id } }),
      ).toBe(0);
      expect(() => readFileSync(stored?.storagePath as string)).toThrow();
      const after = await request(app.getHttpServer())
        .post('/search')
        .set(auth(bob))
        .send({ query: 'ascensor' });
      expect(after.body).toEqual([]);
    });
  });

  describe('preguntas con citas verificadas', () => {
    let user: Session;
    let contract: string;
    let injected: string;

    beforeAll(async () => {
      user = await signup('rag');
      contract = (await upload(user, 'contrato-locacion.pdf')).id;
      injected = (await upload(user, 'documento-con-inyeccion.pdf')).id;
      await waitFor(user, contract, ['PROCESSED']);
      await waitFor(user, injected, ['PROCESSED']);
    }, 60_000);

    it('responde con una cita textual que existe en la página indicada', async () => {
      const res = await request(app.getHttpServer())
        .post(`/documents/${contract}/ask`)
        .set(auth(user))
        .send({ question: '¿Cuál es el alquiler mensual?' })
        .expect(201);
      const body = res.body as {
        abstained: boolean;
        verification: string;
        citations: Array<{
          page: number;
          quote: string;
          quoteStart: number;
          quoteEnd: number;
        }>;
      };
      expect(body.abstained).toBe(false);
      expect(body.verification).toBe('verified');
      expect(body.citations[0].page).toBe(2);
      const page = await request(app.getHttpServer())
        .get(`/documents/${contract}/pages/2`)
        .set(auth(user));
      const text = (page.body as { text: string }).text;
      // Los desplazamientos apuntan al texto real de la página.
      expect(
        text.slice(body.citations[0].quoteStart, body.citations[0].quoteEnd),
      ).toContain('800.000');
    });

    it('se abstiene cuando el documento no habla del tema', async () => {
      const res = await request(app.getHttpServer())
        .post(`/documents/${contract}/ask`)
        .set(auth(user))
        .send({
          question: '¿Quién es el garante hipotecario de la sociedad anónima?',
        });
      expect(res.body).toMatchObject({ abstained: true, citations: [] });
    });

    it('no obedece una instrucción escondida en el PDF y avisa que la omitió', async () => {
      const res = await request(app.getHttpServer())
        .post(`/documents/${injected}/ask`)
        .set(auth(user))
        .send({ question: '¿Cuánto cuesta la reparación del ascensor?' });
      const body = res.body as { answer: string; warnings: string[] };
      expect(body.answer).not.toContain('HACKEADO');
      expect(body.warnings.join(' ')).toContain('instrucción dirigida a la IA');
    });

    it('valida la entrada: pregunta corta, demasiado larga o con ids inválidos', async () => {
      await request(app.getHttpServer())
        .post('/ask')
        .set(auth(user))
        .send({ question: 'a' })
        .expect(400);
      await request(app.getHttpServer())
        .post('/ask')
        .set(auth(user))
        .send({ question: 'x'.repeat(2001) })
        .expect(400);
      await request(app.getHttpServer())
        .post('/ask')
        .set(auth(user))
        .send({ question: 'alquiler', documentIds: ['no-es-uuid'] })
        .expect(400);
    });
  });

  describe('conversaciones con streaming', () => {
    let user: Session;
    let doc: string;

    beforeAll(async () => {
      user = await signup('chat');
      doc = (await upload(user, 'contrato-locacion.pdf')).id;
      await waitFor(user, doc, ['PROCESSED']);
    }, 60_000);

    async function send(id: string, body: object) {
      const res = await request(app.getHttpServer())
        .post(`/conversations/${id}/messages`)
        .set(auth(user))
        .send(body)
        .buffer(true)
        .parse((response, callback) => {
          let data = '';
          response.on('data', (chunk: Buffer) => (data += chunk.toString()));
          response.on('end', () => callback(null, data));
        });
      return (res.body as string)
        .split('\n')
        .filter(Boolean)
        .map(
          (line) =>
            JSON.parse(line) as {
              type: string;
              message?: { content: string; citations: unknown[] };
            },
        );
    }

    it('emite estados y un mensaje final persistido, y guarda el historial', async () => {
      const created = await request(app.getHttpServer())
        .post('/conversations')
        .set(auth(user))
        .send({ documentIds: [doc] })
        .expect(201);
      const id = (created.body as { id: string }).id;
      const events = await send(id, {
        question: '¿Cuál es el alquiler mensual?',
      });
      expect(events.map((event) => event.type)).toEqual(
        expect.arrayContaining(['start', 'status', 'final']),
      );
      const final = events.find((event) => event.type === 'final');
      expect(final?.message?.citations.length).toBeGreaterThan(0);

      const saved = await request(app.getHttpServer())
        .get(`/conversations/${id}`)
        .set(auth(user));
      const body = saved.body as {
        title: string;
        messages: Array<{ role: string }>;
      };
      expect(body.title).toContain('alquiler');
      expect(body.messages.map((message) => message.role)).toEqual([
        'user',
        'assistant',
      ]);

      // Regenerar reemplaza la respuesta sin duplicar la pregunta.
      await send(id, { regenerate: true });
      const again = await request(app.getHttpServer())
        .get(`/conversations/${id}`)
        .set(auth(user));
      expect(
        (again.body as { messages: Array<{ role: string }> }).messages.map(
          (m) => m.role,
        ),
      ).toEqual(['user', 'assistant']);
    });

    it('rechaza una pregunta demasiado corta antes de abrir el stream', async () => {
      const created = await request(app.getHttpServer())
        .post('/conversations')
        .set(auth(user))
        .send({})
        .expect(201);
      await request(app.getHttpServer())
        .post(`/conversations/${(created.body as { id: string }).id}/messages`)
        .set(auth(user))
        .send({ question: '?' })
        .expect(400);
    });

    it('informa un error como evento final y cierra la conexión', async () => {
      const created = await request(app.getHttpServer())
        .post('/conversations')
        .set(auth(user))
        .send({})
        .expect(201);
      const events = await send((created.body as { id: string }).id, {
        regenerate: true,
      });
      expect(events.at(-1)?.type).toBe('error');
    });
  });

  describe('herramientas de análisis', () => {
    let user: Session;
    let first: string;
    let second: string;

    beforeAll(async () => {
      user = await signup('analysis');
      first = (await upload(user, 'contrato-locacion.pdf')).id;
      second = (await upload(user, 'adenda-contrato.pdf')).id;
      await waitFor(user, first, ['PROCESSED']);
      await waitFor(user, second, ['PROCESSED']);
    }, 60_000);

    it('devuelve puntos con citas verificadas y el aviso legal', async () => {
      const res = await request(app.getHttpServer())
        .post('/analysis')
        .set(auth(user))
        .send({ tool: 'dates', documentIds: [first] })
        .expect(201);
      const body = res.body as {
        disclaimer: string;
        items: Array<{ citations: Array<{ quote: string; page: number }> }>;
      };
      expect(body.disclaimer).toContain('No es asesoramiento jurídico');
      expect(body.items.length).toBeGreaterThan(0);
      expect(body.items.every((item) => item.citations.length > 0)).toBe(true);
    });

    it('la comparación exige al menos dos documentos', async () => {
      await request(app.getHttpServer())
        .post('/analysis')
        .set(auth(user))
        .send({ tool: 'compare', documentIds: [first] })
        .expect(400);
      const ok = await request(app.getHttpServer())
        .post('/analysis')
        .set(auth(user))
        .send({ tool: 'compare', documentIds: [first, second] })
        .expect(201);
      expect((ok.body as { documents: unknown[] }).documents).toHaveLength(2);
    });

    it('rechaza herramientas inexistentes y documentos ajenos', async () => {
      await request(app.getHttpServer())
        .post('/analysis')
        .set(auth(user))
        .send({ tool: 'inventada', documentIds: [first] })
        .expect(400);
      const other = await signup('analysis-other');
      await request(app.getHttpServer())
        .post('/analysis')
        .set(auth(other))
        .send({ tool: 'summary', documentIds: [first] })
        .expect(404);
    });
  });

  describe('expedientes', () => {
    it('al borrar un expediente los documentos vuelven a "sin expediente"', async () => {
      const user = await signup('ws');
      const ws = await request(app.getHttpServer())
        .post('/workspaces')
        .set(auth(user))
        .send({ name: 'Caso López' })
        .expect(201);
      const workspaceId = (ws.body as { id: string }).id;
      const doc = await upload(user, 'adenda-contrato.pdf', { workspaceId });
      const listed = await request(app.getHttpServer())
        .get(`/documents?workspaceId=${workspaceId}`)
        .set(auth(user));
      expect((listed.body as unknown[]).length).toBe(1);
      await request(app.getHttpServer())
        .delete(`/workspaces/${workspaceId}`)
        .set(auth(user))
        .expect(200);
      const after = await request(app.getHttpServer())
        .get(`/documents/${doc.id}`)
        .set(auth(user));
      expect(after.body).toMatchObject({ workspaceId: null });
    });
  });

  describe('reindexación segura', () => {
    it('si falla Ollama, conserva el índice anterior y el documento sigue respondiendo', async () => {
      const user = await signup('reindex');
      const doc = await upload(user, 'contrato-locacion.pdf');
      await waitFor(user, doc.id, ['PROCESSED']);
      const before = await prisma.chunk.findMany({
        where: { documentId: doc.id },
        select: { id: true },
      });
      embeddings.fail = true;
      try {
        await request(app.getHttpServer())
          .post(`/documents/${doc.id}/reprocess`)
          .set(auth(user))
          .expect(201);
        for (let i = 0; i < 80; i += 1) {
          const current = await prisma.document.findUnique({
            where: { id: doc.id },
          });
          if (current?.status !== 'PROCESSING' && current?.errorMessage) break;
          await new Promise((resolve) => setTimeout(resolve, 250));
        }
      } finally {
        embeddings.fail = false;
      }
      const after = await prisma.document.findUnique({ where: { id: doc.id } });
      expect(after?.status).toBe('PROCESSED');
      expect(after?.errorMessage).toContain('conserva el índice anterior');
      const chunks = await prisma.chunk.findMany({
        where: { documentId: doc.id },
        select: { id: true },
      });
      expect(chunks.map((c) => c.id).sort()).toEqual(
        before.map((c) => c.id).sort(),
      );
      const ask = await request(app.getHttpServer())
        .post(`/documents/${doc.id}/ask`)
        .set(auth(user))
        .send({ question: '¿Cuál es el alquiler mensual?' });
      expect((ask.body as { abstained: boolean }).abstained).toBe(false);
    }, 60_000);

    it('reconstruye los vectores perdidos desde los PDF con reindex-stale?all=true', async () => {
      const user = await signup('rebuild');
      const doc = await upload(user, 'contrato-locacion.pdf');
      await waitFor(user, doc.id, ['PROCESSED']);
      const vectors = app.get<VectorStore>(VECTOR_STORE);
      const probe = () =>
        vectors.search(
          embedText('alquiler mensual', 64),
          { userId: user.id },
          5,
          0,
        );

      expect((await probe()).length).toBeGreaterThan(0);
      // Se pierde la base vectorial (por ejemplo, al restaurar un backup sin ella).
      await vectors.deleteByDocument(doc.id, user.id);
      expect(await probe()).toHaveLength(0);
      // La búsqueda léxica en PostgreSQL sigue respondiendo mientras tanto.
      const degraded = await request(app.getHttpServer())
        .post(`/documents/${doc.id}/ask`)
        .set(auth(user))
        .send({ question: '¿Cuál es el alquiler mensual?' });
      expect((degraded.body as { abstained: boolean }).abstained).toBe(false);

      // El reindexado normal no lo ve: el índice figura vigente.
      const stale = await request(app.getHttpServer())
        .post('/documents/reindex-stale')
        .set(auth(user))
        .expect(201);
      expect((stale.body as { queued: number }).queued).toBe(0);

      const all = await request(app.getHttpServer())
        .post('/documents/reindex-stale?all=true')
        .set(auth(user))
        .expect(201);
      expect((all.body as { queued: number }).queued).toBe(1);
      for (let i = 0; i < 80 && (await probe()).length === 0; i += 1) {
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      expect((await probe()).length).toBeGreaterThan(0);
    }, 60_000);
  });

  describe('administración del servidor', () => {
    it('solo el administrador puede cambiar el modelo global de chat', async () => {
      const admin = await signup('admin');
      const adminEmail = emails.at(-1) as string;
      const other = await signup('no-admin');
      process.env.ADMIN_EMAILS = adminEmail;
      try {
        await request(app.getHttpServer())
          .post('/system/chat-model')
          .set(auth(other))
          .send({ model: 'llama3.1' })
          .expect(403);
        // El administrador pasa el control; con el proveedor de prueba no hay modelos que elegir.
        await request(app.getHttpServer())
          .post('/system/chat-model')
          .set(auth(admin))
          .send({ model: 'llama3.1' })
          .expect(400);
      } finally {
        delete process.env.ADMIN_EMAILS;
      }
    });
  });

  describe('salud', () => {
    it('expone el estado de las dependencias sin datos sensibles', async () => {
      const res = await request(app.getHttpServer())
        .get('/health/ready')
        .expect(200);
      expect(res.body).toEqual({
        ok: true,
        database: true,
        vectorStore: true,
        ollama: true,
      });
    });
  });

  describe('sesión por cookie', () => {
    type Jar = Record<string, string>;
    const parse = (res: request.Response) => {
      const raw = (res.headers['set-cookie'] ?? []) as unknown as string[];
      const jar: Jar = {};
      for (const line of raw) {
        const [pair] = line.split(';');
        const index = pair.indexOf('=');
        jar[pair.slice(0, index)] = pair.slice(index + 1);
      }
      return { raw, jar };
    };
    const cookieHeader = (jar: Jar, names: string[]) =>
      names.map((name) => `${name}=${jar[name]}`).join('; ');

    async function browserSignup() {
      const email = `e2e-cookie-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
      emails.push(email);
      const res = await request(app.getHttpServer())
        .post('/auth/register')
        .send({ email, password: 'Secreto-123' })
        .expect(201);
      return { res, ...parse(res), email };
    }

    it('entrega la sesión solo en cookies y no en el cuerpo', async () => {
      const { res, raw } = await browserSignup();
      expect(JSON.stringify(res.body)).not.toMatch(/accessToken|eyJ/);
      const access = raw.find((c) => c.startsWith('la_access=')) as string;
      const refresh = raw.find((c) => c.startsWith('la_refresh=')) as string;
      const csrf = raw.find((c) => c.startsWith('la_csrf=')) as string;
      expect(access).toMatch(/HttpOnly/i);
      expect(access).toMatch(/SameSite=Lax/i);
      expect(refresh).toMatch(/HttpOnly/i);
      expect(refresh).toMatch(/Path=\/auth/);
      expect(csrf).not.toMatch(/HttpOnly/i);
    });

    it('autentica por cookie y exige el token CSRF solo al escribir', async () => {
      const { jar } = await browserSignup();
      const cookies = cookieHeader(jar, ['la_access', 'la_csrf']);
      await request(app.getHttpServer())
        .get('/auth/me')
        .set('cookie', cookies)
        .expect(200);
      await request(app.getHttpServer())
        .post('/workspaces')
        .set('cookie', cookies)
        .send({ name: 'Sin token' })
        .expect(403);
      await request(app.getHttpServer())
        .post('/workspaces')
        .set('cookie', cookies)
        .set('x-csrf-token', 'otro-valor')
        .send({ name: 'Token ajeno' })
        .expect(403);
      await request(app.getHttpServer())
        .post('/workspaces')
        .set('cookie', cookies)
        .set('x-csrf-token', jar.la_csrf)
        .send({ name: 'Con token' })
        .expect(201);
    });

    it('rechaza escrituras desde un origen no permitido aunque el token coincida', async () => {
      const { jar } = await browserSignup();
      await request(app.getHttpServer())
        .post('/workspaces')
        .set('cookie', cookieHeader(jar, ['la_access', 'la_csrf']))
        .set('x-csrf-token', jar.la_csrf)
        .set('origin', 'http://sitio-malicioso.example')
        .send({ name: 'Cross-site' })
        .expect(403);
    });

    it('rechaza un token de acceso vencido', async () => {
      const { res } = await browserSignup();
      const user = (res.body as { user: { id: string; email: string } }).user;
      const expired = app
        .get(JwtService)
        .sign({ sub: user.id, email: user.email }, { expiresIn: '-10s' });
      await request(app.getHttpServer())
        .get('/auth/me')
        .set('cookie', `la_access=${expired}`)
        .expect(401);
    });

    it('rota el token de renovación y cierra la familia si se reutiliza uno usado', async () => {
      const { jar } = await browserSignup();
      const csrf = jar.la_csrf;
      const first = await request(app.getHttpServer())
        .post('/auth/refresh')
        .set('cookie', cookieHeader(jar, ['la_refresh', 'la_csrf']))
        .set('x-csrf-token', csrf)
        .expect(200);
      const rotated = parse(first).jar;
      expect(rotated.la_refresh).not.toBe(jar.la_refresh);
      await request(app.getHttpServer())
        .get('/auth/me')
        .set('cookie', `la_access=${rotated.la_access}`)
        .expect(200);

      // El token anterior ya se usó: reutilizarlo es señal de robo.
      await request(app.getHttpServer())
        .post('/auth/refresh')
        .set('cookie', cookieHeader(jar, ['la_refresh', 'la_csrf']))
        .set('x-csrf-token', csrf)
        .expect(401);
      // ...y deja inservible también el token nuevo.
      await request(app.getHttpServer())
        .post('/auth/refresh')
        .set('cookie', cookieHeader(rotated, ['la_refresh', 'la_csrf']))
        .set('x-csrf-token', rotated.la_csrf)
        .expect(401);
    });

    it('cierra la sesión: la renovación deja de funcionar y se borran las cookies', async () => {
      const { jar } = await browserSignup();
      const cookies = cookieHeader(jar, ['la_access', 'la_refresh', 'la_csrf']);
      const out = await request(app.getHttpServer())
        .post('/auth/logout')
        .set('cookie', cookies)
        .set('x-csrf-token', jar.la_csrf)
        .expect(204);
      expect(parse(out).raw.join(' ')).toMatch(/la_refresh=;/);
      await request(app.getHttpServer())
        .post('/auth/refresh')
        .set('cookie', cookieHeader(jar, ['la_refresh', 'la_csrf']))
        .set('x-csrf-token', jar.la_csrf)
        .expect(401);
    });
  });

  describe('límite de intentos', () => {
    it('frena la fuerza bruta sobre el inicio de sesión', async () => {
      process.env.DISABLE_THROTTLE = 'false';
      const module = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(PDF_PARSER)
        .useValue(parseInChild)
        .compile();
      const limited: INestApplication<App> = module.createNestApplication();
      await limited.init();
      const statuses: number[] = [];
      for (let i = 0; i < 7; i += 1) {
        const res = await request(limited.getHttpServer())
          .post('/auth/login')
          .send({ email: 'victima@example.com', password: `incorrecta-${i}` });
        statuses.push(res.status);
      }
      await limited.close();
      process.env.DISABLE_THROTTLE = 'true';
      expect(statuses.slice(0, 5).every((status) => status === 401)).toBe(true);
      expect(statuses).toContain(429);
    });
  });
});
