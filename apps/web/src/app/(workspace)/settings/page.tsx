"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { formatBytes } from "@/lib/status";
import { SystemStatus } from "@/lib/types";

function State({ ok, labels = ["Disponible", "No responde"] }: { ok: boolean; labels?: [string, string] }) {
  return <span className={ok ? "badge badge-ok" : "badge badge-danger"}>{ok ? labels[0] : labels[1]}</span>;
}

export default function SettingsPage() {
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      setStatus(await api<SystemStatus>("/system/status"));
    } catch (caught) {
      setError((caught as Error).message);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- diagnóstico inicial
    void load();
  }, [load]);

  async function chooseModel(model: string) {
    setNote("");
    try {
      const result = await api<{ chatModel: string }>("/system/chat-model", { method: "POST", body: JSON.stringify({ model }) });
      setNote(`Modelo de chat: ${result.chatModel}. Vale hasta que se reinicie la API; para dejarlo fijo, cambiá CHAT_MODEL en .env.`);
      await load();
    } catch (caught) {
      setError((caught as Error).message);
    }
  }

  return (
    <main className="scroll flex-1" tabIndex={0}>
      <div className="mx-auto max-w-3xl px-4 py-6">
        <h1 className="text-3xl">Configuración y diagnóstico</h1>
        <p className="muted mt-1">Estado de los servicios locales y de los modelos de Ollama.</p>
        {error ? (
          <p className="notice notice-danger mt-3" role="alert">
            {error}
          </p>
        ) : null}
        {note ? (
          <p className="notice mt-3" role="status">
            {note}
          </p>
        ) : null}

        {status ? (
          <>
            {status.recommendations.length > 0 ? (
              <section className="panel mt-5 p-4" aria-label="Qué conviene hacer">
                <h2 className="text-lg">Qué conviene hacer</h2>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
                  {status.recommendations.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </section>
            ) : null}

            <section className="panel mt-5 divide-y divide-[var(--line)]" aria-label="Servicios">
              <h2 className="p-4 text-lg">Servicios</h2>
              <div className="flex items-center justify-between p-4">
                <span>PostgreSQL</span>
                <State ok={status.database} />
              </div>
              <div className="flex items-center justify-between p-4">
                <span>Qdrant (vectores)</span>
                <State ok={status.vectorStore} />
              </div>
              <div className="flex items-center justify-between p-4">
                <span>
                  Ollama <span className="muted text-sm">({status.ollama.host}
                  {status.ollama.version ? `, v${status.ollama.version}` : ""})</span>
                </span>
                <State ok={status.ollama.reachable} />
              </div>
            </section>

            <section className="panel mt-5 p-4" aria-label="Modelos">
              <h2 className="text-lg">Modelos instalados</h2>
              <p className="muted mt-1 text-sm">
                Embeddings: <strong className="text-[var(--ink)]">{status.ollama.embeddingModel}</strong>{" "}
                <State ok={status.ollama.embeddingModelInstalled} labels={["instalado", "falta"]} />. Cambiarlo exige reindexar los documentos.
              </p>
              <ul className="mt-3 divide-y divide-[var(--line)]">
                {status.ollama.models.length === 0 ? <li className="muted py-2 text-sm">No hay modelos instalados.</li> : null}
                {status.ollama.models.map((model) => (
                  <li key={model.name} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                    <span className="min-w-0 flex-1">
                      <strong>{model.name}</strong>
                      <span className="muted">
                        {" "}
                        · {formatBytes(model.sizeBytes)}
                        {model.parameterSize ? ` · ${model.parameterSize}` : ""}
                        {model.quantization ? ` · ${model.quantization}` : ""}
                      </span>
                    </span>
                    {model.name === status.ollama.chatModel ? (
                      <span className="badge badge-ok">Chat en uso</span>
                    ) : !model.name.includes("embed") ? (
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => void chooseModel(model.name)}>
                        Usar para chat
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>

            <section className="panel mt-5 p-4" aria-label="Perfil">
              <h2 className="text-lg">Perfil de configuración</h2>
              <p className="mt-1 text-sm">
                <strong>{status.profile.label}</strong> — {status.profile.description}
              </p>
              <p className="muted mt-1 text-xs">
                Se elige con <code>PROFILE=rapido|equilibrado|precision</code> en <code>.env</code>. Lo que definas a mano en <code>.env</code> tiene prioridad sobre el perfil.
              </p>
            </section>

            <section className="panel mt-5 p-4" aria-label="Recursos">
              <h2 className="text-lg">Este equipo</h2>
              <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
                <dt className="muted">RAM</dt>
                <dd>
                  {status.hardware.totalMemoryGb} GB ({status.hardware.freeMemoryGb} GB libres)
                </dd>
                <dt className="muted">CPU</dt>
                <dd>
                  {status.hardware.cpuModel ?? "?"} · {status.hardware.cpuCores} hilos
                </dd>
                <dt className="muted">Concurrencia</dt>
                <dd>
                  chat {status.limits.chatConcurrency}, indexación {status.limits.ingestConcurrency}
                </dd>
                <dt className="muted">Contexto del modelo</dt>
                <dd>{status.limits.contextTokens} tokens</dd>
                <dt className="muted">Límites de subida</dt>
                <dd>
                  {formatBytes(status.limits.maxUploadBytes)}, hasta {status.limits.maxPdfPages} páginas, OCR hasta {status.limits.maxOcrPages} páginas
                </dd>
              </dl>
              <p className="muted mt-3 text-xs">Un modelo de 8B cuantizado ocupa unos 5 GB de RAM y, sin GPU, responde en 15 a 60 segundos por pregunta. Un modelo de 3B es más rápido y menos preciso.</p>
            </section>

            <section className="panel mt-5 p-4" aria-label="Privacidad">
              <h2 className="text-lg">Privacidad</h2>
              <p className="mt-2 text-sm">
                {status.privacy.inferenceIsLocal
                  ? "La inferencia y los embeddings usan Ollama en esta misma máquina. La aplicación no envía documentos, preguntas ni vectores a servicios externos."
                  : "Ollama no está en esta máquina: tus documentos y preguntas viajan a ese servidor. Revisá OLLAMA_BASE_URL."}
              </p>
              <p className="muted mt-2 text-xs">
                Limitación: la fuente tipográfica se descarga una sola vez al compilar la web; luego la app no hace pedidos a otros sitios.
              </p>
            </section>
          </>
        ) : !error ? (
          <p className="muted mt-6">Comprobando servicios…</p>
        ) : null}
      </div>
    </main>
  );
}
