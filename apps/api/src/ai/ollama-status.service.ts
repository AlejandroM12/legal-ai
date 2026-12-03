import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export interface InstalledModel {
  name: string;
  sizeBytes: number;
  parameterSize: string | null;
  quantization: string | null;
  family: string | null;
}

export interface OllamaStatus {
  reachable: boolean;
  version: string | null;
  models: InstalledModel[];
  error: string | null;
}

interface TagsResponse {
  models?: Array<{
    name: string;
    size?: number;
    details?: {
      parameter_size?: string;
      quantization_level?: string;
      family?: string;
    };
  }>;
}

/** Diagnóstico de Ollama: ¿responde?, ¿qué modelos hay instalados? */
@Injectable()
export class OllamaStatusService {
  private readonly baseUrl: string;

  constructor(config: ConfigService) {
    this.baseUrl = (
      config.get<string>('OLLAMA_BASE_URL') ?? 'http://localhost:11434'
    ).replace(/\/$/, '');
  }

  get host() {
    return new URL(this.baseUrl).host;
  }

  async check(): Promise<OllamaStatus> {
    try {
      const signal = AbortSignal.timeout(3000);
      const [tags, version] = await Promise.all([
        fetch(`${this.baseUrl}/api/tags`, { signal }),
        fetch(`${this.baseUrl}/api/version`, { signal }).catch(() => null),
      ]);
      if (!tags.ok) throw new Error(`HTTP ${tags.status}`);
      const body = (await tags.json()) as TagsResponse;
      const versionBody = version?.ok
        ? ((await version.json()) as { version?: string })
        : null;
      return {
        reachable: true,
        version: versionBody?.version ?? null,
        error: null,
        models: (body.models ?? []).map((model) => ({
          name: model.name,
          sizeBytes: model.size ?? 0,
          parameterSize: model.details?.parameter_size ?? null,
          quantization: model.details?.quantization_level ?? null,
          family: model.details?.family ?? null,
        })),
      };
    } catch (error) {
      return {
        reachable: false,
        version: null,
        models: [],
        error: (error as Error).message,
      };
    }
  }
}

/** ¿El nombre configurado ("llama3.1") coincide con uno instalado ("llama3.1:latest")? */
export function isInstalled(configured: string, models: InstalledModel[]) {
  const wanted = configured.includes(':') ? configured : `${configured}:latest`;
  return models.some(
    (model) => model.name === wanted || model.name === configured,
  );
}
