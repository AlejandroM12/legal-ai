import {
  DEFAULT_PROFILE,
  PROFILES,
  activeProfile,
  applyProfileDefaults,
} from './profiles';

describe('perfiles', () => {
  it('el perfil predeterminado existe y es el equilibrado', () => {
    expect(DEFAULT_PROFILE).toBe('equilibrado');
    expect(PROFILES[DEFAULT_PROFILE]).toBeDefined();
  });

  it('un nombre desconocido cae en el predeterminado', () => {
    expect(activeProfile({ PROFILE: 'inventado' })).toBe(DEFAULT_PROFILE);
    expect(activeProfile({})).toBe(DEFAULT_PROFILE);
    expect(activeProfile({ PROFILE: 'rapido' })).toBe('rapido');
  });

  it('cada perfil define las mismas variables, con valores válidos', () => {
    const keys = Object.keys(PROFILES.equilibrado.settings).sort();
    expect(keys.length).toBeGreaterThan(0);
    for (const profile of Object.values(PROFILES)) {
      expect(Object.keys(profile.settings).sort()).toEqual(keys);
      for (const key of ['TOP_K', 'OLLAMA_NUM_CTX', 'CONTEXT_CHAR_BUDGET']) {
        expect(Number(profile.settings[key])).toBeGreaterThan(0);
      }
      expect(profile.settings.CHAT_MODEL).toBeTruthy();
      expect(profile.description.length).toBeGreaterThan(20);
    }
  });

  it('completa solo lo que el entorno y el .env no definen', () => {
    const env: Record<string, string | undefined> = {
      PROFILE: 'rapido',
      TOP_K: '9',
    };
    const profile = applyProfileDefaults(env, { OLLAMA_NUM_CTX: '2048' });
    expect(profile).toBe('rapido');
    expect(env.TOP_K).toBe('9'); // del entorno
    expect(env.OLLAMA_NUM_CTX).toBeUndefined(); // lo define el .env: no se toca
    expect(env.CONTEXT_CHAR_BUDGET).toBe(
      PROFILES.rapido.settings.CONTEXT_CHAR_BUDGET,
    );
    expect(env.CHAT_MODEL).toBe(PROFILES.rapido.settings.CHAT_MODEL);
  });

  it('un valor vacío del perfil (sin prefijo de embeddings) se aplica tal cual', () => {
    const env: Record<string, string | undefined> = {};
    applyProfileDefaults(env);
    expect(env.EMBEDDING_QUERY_PREFIX).toBe('');
  });

  it('el PROFILE puede venir del .env', () => {
    const env: Record<string, string | undefined> = {};
    expect(applyProfileDefaults(env, { PROFILE: 'rapido' })).toBe('rapido');
    expect(env.TOP_K).toBe(PROFILES.rapido.settings.TOP_K);
  });

  it('solo hay perfiles respaldados por una medición', () => {
    // "Mayor precisión" se probó y no mejoró la exactitud (ver MODEL_BENCHMARK.md): no se ofrece.
    expect(Object.keys(PROFILES).sort()).toEqual(['equilibrado', 'rapido']);
  });
});
