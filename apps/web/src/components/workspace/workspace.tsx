"use client";

import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@/components/icons";
import { Analysis } from "@/components/workspace/analysis";
import { Chat } from "@/components/workspace/chat";
import { Sidebar } from "@/components/workspace/sidebar";
import { Viewer, ViewerTab, ViewerTarget } from "@/components/workspace/viewer";
import { useDocuments } from "@/hooks/use-documents";
import { api, apiStream } from "@/lib/api";
import { Citation, ConversationRecord, DocumentRecord, MessageRecord, WorkspaceRecord } from "@/lib/types";

const DEMO_FILES = ["contrato-locacion.pdf", "adenda-contrato.pdf", "documento-con-inyeccion.pdf"];

export function Workspace() {
  const params = useSearchParams();
  const { documents, loaded, error: documentsError, reload } = useDocuments();
  const [workspaces, setWorkspaces] = useState<WorkspaceRecord[]>([]);
  const [scope, setScope] = useState("all");
  const [conversations, setConversations] = useState<ConversationRecord[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<MessageRecord[]>([]);
  const [selected, setSelected] = useState<string[]>(() => {
    const id = params.get("doc");
    return id ? [id] : [];
  });
  const [view, setView] = useState<"chat" | "analysis">("chat");
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [viewer, setViewer] = useState<ViewerTarget | null>(null);
  const [tab, setTab] = useState<ViewerTab>("pdf");
  const [busy, setBusy] = useState(false);
  const [uploadNote, setUploadNote] = useState("");
  const [error, setError] = useState("");
  const abort = useRef<AbortController | null>(null);

  const scopeDocuments = useMemo(
    () =>
      documents.filter((document) => (scope === "all" ? true : scope === "none" ? !document.workspaceId : document.workspaceId === scope)),
    [documents, scope],
  );
  const readyDocuments = scopeDocuments.filter((document) => document.status === "PROCESSED");

  const loadWorkspaces = useCallback(async () => {
    setWorkspaces(await api<WorkspaceRecord[]>("/workspaces"));
  }, []);

  const loadConversations = useCallback(async (nextScope: string) => {
    const query = nextScope === "all" ? "" : `?workspaceId=${nextScope}`;
    setConversations(await api<ConversationRecord[]>(`/conversations${query}`));
  }, []);

  useEffect(() => {
    if (window.matchMedia("(max-width: 1023px)").matches) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- en pantallas angostas la barra lateral empieza cerrada
      setSidebarOpen(false);
    }
    loadWorkspaces().catch((caught) => setError((caught as Error).message));
  }, [loadWorkspaces]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- recarga la lista al cambiar de expediente
    loadConversations(scope).catch((caught) => setError((caught as Error).message));
  }, [scope, loadConversations]);

  // ---------- Documentos ----------

  async function upload(files: File[]) {
    setError("");
    const notes: string[] = [];
    for (const [index, file] of files.entries()) {
      setUploadNote(`Subiendo ${index + 1} de ${files.length}: ${file.name}`);
      const form = new FormData();
      form.append("file", file);
      if (scope !== "all" && scope !== "none") form.append("workspaceId", scope);
      try {
        const saved = await api<DocumentRecord>("/documents", { method: "POST", body: form });
        if (saved.duplicate) notes.push(`${file.name} ya estaba cargado.`);
      } catch (caught) {
        notes.push(`${file.name}: ${(caught as Error).message}`);
      }
      await reload();
    }
    setUploadNote(notes.length ? notes.join(" ") : "Subida lista. Se indexa en segundo plano.");
    await loadWorkspaces();
  }

  async function loadDemo() {
    const files = await Promise.all(
      DEMO_FILES.map(async (name) => {
        const blob = await (await fetch(`/demo/${name}`)).blob();
        return new File([blob], name, { type: "application/pdf" });
      }),
    );
    await upload(files);
  }

  async function documentAction(document: DocumentRecord, action: "rename" | "delete" | "retry" | "move") {
    setError("");
    try {
      if (action === "rename") {
        const name = window.prompt("Nuevo nombre del documento", document.filename);
        if (!name || name === document.filename) return;
        await api(`/documents/${document.id}`, { method: "PATCH", body: JSON.stringify({ filename: name }) });
      } else if (action === "delete") {
        if (!window.confirm(`¿Eliminar “${document.filename}” y todos sus datos indexados? No se puede deshacer.`)) return;
        await api(`/documents/${document.id}`, { method: "DELETE" });
        setSelected((current) => current.filter((id) => id !== document.id));
        if (viewer?.documentId === document.id) setViewer(null);
      } else if (action === "retry") {
        await api(`/documents/${document.id}/reprocess`, { method: "POST" });
      } else {
        const names = workspaces.map((workspace, index) => `${index + 1}. ${workspace.name}`).join("\n");
        const answer = window.prompt(`Número del expediente (vacío = sin expediente):\n${names}`, "");
        if (answer === null) return;
        const target = answer.trim() ? workspaces[Number(answer) - 1] : null;
        if (answer.trim() && !target) return setError("Ese expediente no existe.");
        await api(`/documents/${document.id}`, { method: "PATCH", body: JSON.stringify({ workspaceId: target?.id ?? null }) });
      }
      await Promise.all([reload(), loadWorkspaces()]);
    } catch (caught) {
      setError((caught as Error).message);
    }
  }

  async function createWorkspace() {
    const name = window.prompt("Nombre del expediente");
    if (!name?.trim()) return;
    try {
      const created = await api<WorkspaceRecord>("/workspaces", { method: "POST", body: JSON.stringify({ name }) });
      await loadWorkspaces();
      setScope(created.id);
    } catch (caught) {
      setError((caught as Error).message);
    }
  }

  // ---------- Visor ----------

  const openViewer = useCallback(
    (document: Pick<DocumentRecord, "id" | "filename" | "pageCount">, page: number, citation?: Citation) => {
      setViewer({ documentId: document.id, filename: document.filename, page, pageCount: document.pageCount, citation });
      setTab("pdf");
    },
    [],
  );

  function openCitation(citation: Citation) {
    const document = documents.find((item) => item.id === citation.documentId);
    openViewer({ id: citation.documentId, filename: citation.filename, pageCount: document?.pageCount ?? null }, citation.page, citation);
  }

  // ---------- Conversaciones ----------

  async function openConversation(id: string) {
    setError("");
    try {
      const conversation = await api<ConversationRecord & { messages: MessageRecord[] }>(`/conversations/${id}`);
      setActiveId(id);
      setMessages(conversation.messages);
      setSelected(conversation.documentIds);
      setView("chat");
    } catch (caught) {
      setError((caught as Error).message);
    }
  }

  function newConversation() {
    abort.current?.abort();
    setActiveId(null);
    setMessages([]);
    setView("chat");
  }

  async function deleteConversation(id: string) {
    if (!window.confirm("¿Eliminar esta conversación?")) return;
    try {
      await api(`/conversations/${id}`, { method: "DELETE" });
      if (id === activeId) newConversation();
      await loadConversations(scope);
    } catch (caught) {
      setError((caught as Error).message);
    }
  }

  async function send(question: string, regenerate = false) {
    setError("");
    let conversationId = activeId;
    const chatScope = selected.length ? selected : scope === "none" ? readyDocuments.map((document) => document.id) : undefined;
    try {
      if (!conversationId) {
        const created = await api<ConversationRecord>("/conversations", {
          method: "POST",
          body: JSON.stringify({
            workspaceId: scope !== "all" && scope !== "none" ? scope : undefined,
            documentIds: chatScope,
          }),
        });
        conversationId = created.id;
        setActiveId(created.id);
      }
    } catch (caught) {
      return setError((caught as Error).message);
    }

    const pendingId = `pending-${Date.now()}`;
    setMessages((current) => [
      ...(regenerate ? current.filter((message, index) => !(index === current.length - 1 && message.role === "assistant")) : current),
      ...(regenerate
        ? []
        : [{ id: `local-${Date.now()}`, role: "user" as const, content: question, citations: [], abstained: false, verification: null, warnings: [], traceId: null }]),
      { id: pendingId, role: "assistant", content: "", citations: [], abstained: false, verification: null, warnings: [], traceId: null, pending: true, stage: "retrieving" },
    ]);
    setBusy(true);
    const controller = new AbortController();
    abort.current = controller;
    const patchPending = (patch: Partial<MessageRecord>) =>
      setMessages((current) => current.map((message) => (message.id === pendingId ? { ...message, ...patch } : message)));
    try {
      await apiStream(
        `/conversations/${conversationId}/messages`,
        { question: regenerate ? undefined : question, regenerate, documentIds: chatScope },
        (event) => {
          if (event.type === "status") patchPending({ stage: event.stage });
          else if (event.type === "delta") {
            setMessages((current) =>
              current.map((message) => (message.id === pendingId ? { ...message, content: message.content + event.text } : message)),
            );
          } else if (event.type === "final") {
            setMessages((current) => current.map((message) => (message.id === pendingId ? { ...event.message } : message)));
          } else if (event.type === "error") patchPending({ pending: false, failed: event.message, content: "" });
        },
        controller.signal,
      );
    } catch (caught) {
      if ((caught as Error).name === "AbortError") patchPending({ pending: false, cancelled: true, failed: "Detuviste la respuesta. Podés reintentarla cuando quieras.", content: "" });
      else patchPending({ pending: false, failed: (caught as Error).message, content: "" });
    } finally {
      setBusy(false);
      abort.current = null;
      loadConversations(scope).catch(() => undefined);
    }
  }

  const activeChunk = viewer?.citation?.chunkId ?? null;

  return (
    <div className="workspace" data-sidebar={sidebarOpen ? "open" : "closed"} data-viewer={viewer ? "open" : "closed"}>
      <Sidebar
        workspaces={workspaces}
        scope={scope}
        documents={scopeDocuments}
        conversations={conversations}
        activeConversation={activeId}
        activeDocument={viewer?.documentId ?? null}
        uploadNote={uploadNote}
        onScope={(next) => {
          setScope(next);
          setSelected([]);
        }}
        onCreateWorkspace={createWorkspace}
        onUpload={upload}
        onOpenDocument={(document) => {
          if (document.status === "PROCESSED") {
            openViewer(document, 1);
            setSelected([document.id]);
          }
        }}
        onDocumentAction={documentAction}
        onNewConversation={newConversation}
        onOpenConversation={openConversation}
        onDeleteConversation={deleteConversation}
        onClose={() => setSidebarOpen(false)}
      />

      <main className="center">
        <div className="flex items-center gap-1 border-b border-[var(--line)] px-2 py-1.5">
          <button type="button" className="icon-btn" onClick={() => setSidebarOpen((open) => !open)} aria-label={sidebarOpen ? "Ocultar la barra lateral" : "Mostrar la barra lateral"} aria-expanded={sidebarOpen}>
            <Icon name="menu" />
          </button>
          <div className="tabs border-0" role="tablist" aria-label="Modo">
            <button type="button" role="tab" className="tab" aria-selected={view === "chat"} onClick={() => setView("chat")}>
              Conversación
            </button>
            <button type="button" role="tab" className="tab" aria-selected={view === "analysis"} onClick={() => setView("analysis")}>
              Análisis
            </button>
          </div>
          <div className="ml-auto flex items-center gap-1">
            {viewer ? (
              <button type="button" className="icon-btn" onClick={() => setViewer(null)} aria-label="Ocultar el visor">
                <Icon name="panel" />
              </button>
            ) : null}
          </div>
        </div>

        {error || documentsError ? (
          <p className="notice notice-danger mx-3 mt-2" role="alert">
            {error || documentsError}
          </p>
        ) : null}

        {loaded && documents.length === 0 ? (
          <div className="thread">
            <div className="py-12">
              <h1 className="text-3xl">Subí tu primer documento</h1>
              <ol className="mt-4 max-w-xl list-decimal space-y-2 pl-5">
                <li>Arrastrá un PDF a la barra lateral (o usá el botón +). Queda en esta computadora.</li>
                <li>Esperá a que figure como <strong>Listo</strong>: se lee, se divide en fragmentos y se indexa con el modelo local.</li>
                <li>Preguntá. Cada respuesta trae la cita textual y te lleva a la página.</li>
              </ol>
              <p className="muted mt-4 max-w-xl text-sm">
                ¿Querés probar sin usar tus archivos? Cargá tres documentos ficticios (un contrato, su adenda y un acta con una instrucción maliciosa escondida para ver cómo se defiende).
              </p>
              <button type="button" className="btn btn-primary mt-3" onClick={loadDemo}>
                Cargar documentos de ejemplo
              </button>
              <p className="muted mt-2 text-xs">{uploadNote}</p>
            </div>
          </div>
        ) : view === "chat" ? (
          <Chat
            messages={messages}
            busy={busy}
            readyDocuments={readyDocuments}
            selected={selected}
            activeChunk={activeChunk}
            hasDocuments={scopeDocuments.length > 0}
            onSelect={setSelected}
            onSend={(question) => void send(question)}
            onStop={() => abort.current?.abort()}
            onRegenerate={() => void send("", true)}
            onOpenCitation={openCitation}
          />
        ) : (
          <Analysis readyDocuments={readyDocuments} selected={selected} onOpenCitation={openCitation} />
        )}
      </main>

      {viewer ? (
        <Viewer target={viewer} tab={tab} onTab={setTab} onPage={(page) => setViewer({ ...viewer, page })} onClose={() => setViewer(null)} />
      ) : (
        <div className="viewer" />
      )}
    </div>
  );
}
