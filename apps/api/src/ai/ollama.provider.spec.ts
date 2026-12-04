import { ConfigService } from '@nestjs/config';
import { OllamaProvider } from './ollama.provider';
import { isInstalled } from './ollama-status.service';

type FetchMock = jest.MockedFunction<typeof fetch>;

function provider(env: Record<string, string> = {}) {
  return new OllamaProvider(
    new ConfigService({
      OLLAMA_BASE_URL: 'http://ollama.test',
      CHAT_MODEL: 'llama3.1',
      EMBEDDING_MODEL: 'nomic-embed-text',
      EMBEDDING_DIMENSIONS: '768',
      ...env,
    }),
  );
}

const json = (body: unknown, status = 200) =>
  Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    }),
  );

function ndjson(lines: unknown[]) {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const line of lines) {
        controller.enqueue(encoder.encode(`${JSON.stringify(line)}\n`));
      }
      controller.close();
    },
  });
  return Promise.resolve(new Response(stream, { status: 200 }));
}

describe('OllamaProvider', () => {
  describe('calentamiento', () => {
    const realFetch = global.fetch;
    afterEach(() => {
      global.fetch = realFetch;
    });

    it('carga el modelo de embeddings y el de chat con keep_alive y el contexto configurado', async () => {
      const calls: { url: string; body: Record<string, unknown> }[] = [];
      global.fetch = jest.fn((url: string, init: { body: string }) => {
        calls.push({
          url,
          body: JSON.parse(init.body) as Record<string, unknown>,
        });
        return json({});
      });
      const result = await provider({
        OLLAMA_KEEP_ALIVE: '15m',
        OLLAMA_NUM_CTX: '4096',
      }).warmUp();
      expect(result).toEqual({ embeddings: true, chat: true });
      expect(calls.map((call) => call.url)).toEqual([
        'http://ollama.test/api/embed',
        'http://ollama.test/api/generate',
      ]);
      expect(calls[1].body).toMatchObject({
        model: 'llama3.1',
        prompt: '',
        keep_alive: '15m',
        options: { num_ctx: 4096 },
      });
    });

    it('no falla si Ollama todavía no responde', async () => {
      global.fetch = jest.fn().mockRejectedValue(new TypeError('fetch failed'));
      await expect(provider().warmUp()).resolves.toEqual({
        embeddings: false,
        chat: false,
      });
    });
  });

  const realFetch = global.fetch;
  let fetchMock: FetchMock;

  beforeEach(() => {
    fetchMock = jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>();
    global.fetch = fetchMock;
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    global.fetch = realFetch;
    jest.restoreAllMocks();
  });

  describe('chat', () => {
    it('explica cómo instalar el modelo cuando Ollama responde 404', async () => {
      fetchMock.mockReturnValueOnce(json({ error: 'model not found' }, 404));
      await expect(
        provider().chat([{ role: 'user', content: 'hola' }]),
      ).rejects.toThrow('ollama pull llama3.1');
    });

    it('falla con un mensaje genérico (sin volcar el cuerpo) ante un 500', async () => {
      fetchMock.mockReturnValueOnce(json({ error: 'cuda out of memory' }, 500));
      await expect(
        provider().chat([{ role: 'user', content: 'hola' }]),
      ).rejects.toThrow('Ollama no pudo responder');
    });

    it('propaga la caída de red para que la capa superior la muestre', async () => {
      fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'));
      await expect(
        provider().chat([{ role: 'user', content: 'hola' }]),
      ).rejects.toThrow('fetch failed');
    });

    it('envía contexto, temperatura y keep_alive configurados', async () => {
      fetchMock.mockReturnValueOnce(
        json({
          message: { content: '{}' },
          prompt_eval_count: 5,
          eval_count: 3,
        }),
      );
      const result = await provider({
        OLLAMA_NUM_CTX: '2048',
        CHAT_TEMPERATURE: '0',
        OLLAMA_KEEP_ALIVE: '1m',
      }).chat([{ role: 'user', content: 'hola' }]);
      const body = JSON.parse(fetchMock.mock.calls[0][1]?.body as string) as {
        options: { num_ctx: number; temperature: number };
        keep_alive: string;
        format: string;
        stream: boolean;
      };
      expect(body.options).toEqual({ num_ctx: 2048, temperature: 0 });
      expect(body.keep_alive).toBe('1m');
      expect(body.format).toBe('json');
      expect(body.stream).toBe(false);
      expect(result).toMatchObject({ promptTokens: 5, completionTokens: 3 });
    });

    it('en streaming entrega los tokens a medida que llegan y arma la respuesta', async () => {
      fetchMock.mockReturnValueOnce(
        ndjson([
          { message: { content: '{"answer":"Hol' } },
          { message: { content: 'a"}' } },
          {
            done: true,
            prompt_eval_count: 9,
            eval_count: 4,
            message: { content: '' },
          },
        ]),
      );
      const tokens: string[] = [];
      const result = await provider().chat(
        [{ role: 'user', content: 'hola' }],
        undefined,
        {
          onToken: (token) => tokens.push(token),
        },
      );
      expect(tokens).toEqual(['{"answer":"Hol', 'a"}']);
      expect(result.content).toBe('{"answer":"Hola"}');
      expect(result.completionTokens).toBe(4);
    });

    it('cancela la petición cuando el cliente aborta', async () => {
      fetchMock.mockImplementationOnce(
        (_url, init) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () =>
              reject(new DOMException('abortado', 'AbortError')),
            );
          }),
      );
      const controller = new AbortController();
      const pending = provider().chat(
        [{ role: 'user', content: 'hola' }],
        undefined,
        {
          signal: controller.signal,
        },
      );
      controller.abort();
      await expect(pending).rejects.toThrow();
    });

    it('con concurrencia 1 la segunda pregunta espera a la primera', async () => {
      const order: string[] = [];
      let release: (() => void) | undefined;
      fetchMock
        .mockImplementationOnce(async () => {
          order.push('primera empieza');
          await new Promise<void>((resolve) => (release = resolve));
          order.push('primera termina');
          return new Response(JSON.stringify({ message: { content: '1' } }));
        })
        .mockImplementationOnce(() => {
          order.push('segunda empieza');
          return json({ message: { content: '2' } });
        });
      const ollama = provider();
      const first = ollama.chat([{ role: 'user', content: 'a' }]);
      const second = ollama.chat([{ role: 'user', content: 'b' }]);
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(order).toEqual(['primera empieza']);
      release?.();
      await Promise.all([first, second]);
      expect(order).toEqual([
        'primera empieza',
        'primera termina',
        'segunda empieza',
      ]);
    });
  });

  describe('embed', () => {
    it('divide en lotes y agrega el prefijo de tarea de nomic-embed-text', async () => {
      fetchMock.mockImplementation((_url, init) => {
        const body = JSON.parse(init?.body as string) as { input: string[] };
        return json({ embeddings: body.input.map(() => [0.1, 0.2]) });
      });
      const vectors = await provider({ EMBED_BATCH_SIZE: '2' }).embed(
        ['uno', 'dos', 'tres'],
        { kind: 'document' },
      );
      expect(vectors).toHaveLength(3);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      const first = JSON.parse(fetchMock.mock.calls[0][1]?.body as string) as {
        input: string[];
      };
      expect(first.input).toEqual([
        'search_document: uno',
        'search_document: dos',
      ]);
      await provider().embed(['hola'], { kind: 'query' });
      const last = JSON.parse(
        fetchMock.mock.calls.at(-1)?.[1]?.body as string,
      ) as { input: string[] };
      expect(last.input).toEqual(['search_query: hola']);
    });

    it('reintenta ante un fallo transitorio', async () => {
      fetchMock
        .mockRejectedValueOnce(new TypeError('fetch failed'))
        .mockReturnValueOnce(json({ embeddings: [[1, 2]] }));
      const vectors = await provider().embed(['hola'], { kind: 'query' });
      expect(vectors).toEqual([[1, 2]]);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('tras agotar los reintentos explica qué revisar', async () => {
      fetchMock.mockRejectedValue(new TypeError('fetch failed'));
      await expect(provider().embed(['hola'])).rejects.toThrow(
        /¿Está corriendo y descargaste el modelo\?/,
      );
    }, 15_000);

    it('cambiar el modelo de embeddings cambia la firma del índice', () => {
      const a = provider().signature;
      const b = provider({
        EMBEDDING_MODEL: 'bge-m3',
        EMBEDDING_DIMENSIONS: '1024',
      }).signature;
      expect(a).toBe('nomic-embed-text|768|prefix');
      expect(b).toBe('bge-m3|1024|plain');
      expect(a).not.toBe(b);
    });
  });
});

describe('isInstalled', () => {
  const models = [
    {
      name: 'llama3.1:latest',
      sizeBytes: 1,
      parameterSize: null,
      quantization: null,
      family: null,
    },
  ];
  it('reconoce el nombre con y sin etiqueta', () => {
    expect(isInstalled('llama3.1', models)).toBe(true);
    expect(isInstalled('llama3.1:latest', models)).toBe(true);
    expect(isInstalled('mistral', models)).toBe(false);
  });
});

describe('OllamaProvider: hilos', () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
  });

  it('pasa num_thread en el calentamiento y en el chat cuando está configurado, con las mismas opciones', async () => {
    const bodies: Record<string, unknown>[] = [];
    global.fetch = jest.fn((_url: string, init: { body: string }) => {
      bodies.push(JSON.parse(init.body) as Record<string, unknown>);
      return Promise.resolve(
        new Response(
          JSON.stringify({ message: { content: 'ok' }, done: true }),
          {
            status: 200,
            headers: { 'content-type': 'application/json' },
          },
        ),
      );
    });
    const ollama = new OllamaProvider(
      new ConfigService({
        OLLAMA_BASE_URL: 'http://ollama.test',
        CHAT_MODEL: 'llama3.1',
        EMBEDDING_MODEL: 'bge-m3',
        EMBEDDING_DIMENSIONS: '1024',
        OLLAMA_NUM_CTX: '6144',
        OLLAMA_NUM_THREAD: '12',
      }),
    );
    await ollama.warmUp();
    await ollama.chat([{ role: 'user', content: 'hola' }]);
    const warm = bodies.find((body) => body.prompt === '');
    const chat = bodies.find((body) => Array.isArray(body.messages));
    expect(warm?.options).toEqual({ num_ctx: 6144, num_thread: 12 });
    expect(chat?.options).toMatchObject({ num_ctx: 6144, num_thread: 12 });
  });

  it('sin OLLAMA_NUM_THREAD no manda num_thread (Ollama decide)', async () => {
    const bodies: Record<string, unknown>[] = [];
    global.fetch = jest.fn((_url: string, init: { body: string }) => {
      bodies.push(JSON.parse(init.body) as Record<string, unknown>);
      return Promise.resolve(new Response('{}', { status: 200 }));
    });
    await new OllamaProvider(
      new ConfigService({ OLLAMA_BASE_URL: 'http://ollama.test' }),
    ).warmUp();
    expect(bodies.find((b) => b.prompt === '')?.options).toEqual({
      num_ctx: 6144,
    });
  });
});
