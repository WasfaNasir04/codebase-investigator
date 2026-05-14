"use client";

import { useChat } from "ai/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUp, Github, RefreshCw, Loader2, Lock, Link2, MessageSquare, ShieldCheck, CornerDownLeft } from "lucide-react";
import Message from "./Message";
import { cn } from "@/lib/cn";

function genSessionId() {
  return (
    "s_" +
    Math.random().toString(36).slice(2, 10) +
    Date.now().toString(36).slice(-4)
  );
}

export default function Chat() {
  const [sessionId] = useState(genSessionId);
  const [repoUrl, setRepoUrl] = useState("");
  const [repoLocked, setRepoLocked] = useState(false);

  const { messages, input, handleInputChange, handleSubmit, status, error, setMessages } =
    useChat({
      api: "/api/chat",
      body: { sessionId, repoUrl },
    });

  // Auto-scroll behavior:
  // - On every render of new content (streaming or final), pin to bottom.
  // - On generation finish, do a final smooth scroll-to-end.
  const scrollerRef = useRef<HTMLDivElement>(null);
  const endAnchorRef = useRef<HTMLDivElement>(null);
  const wasStreamingRef = useRef(false);

  useEffect(() => {
    // Continuous follow during streaming — keep latest tokens in view.
    if (status === "streaming" || status === "submitted") {
      endAnchorRef.current?.scrollIntoView({ behavior: "auto", block: "end" });
    }
    // On transition from streaming → done: smooth scroll to the end.
    const wasStreaming = wasStreamingRef.current;
    const isStreaming = status === "streaming" || status === "submitted";
    if (wasStreaming && !isStreaming) {
      endAnchorRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
    wasStreamingRef.current = isStreaming;
  }, [messages, status]);

  const isBusy = status === "streaming" || status === "submitted";
  const canSubmit = repoLocked && input.trim().length > 0 && !isBusy;

  const repoSlug = useMemo(() => {
    try {
      const u = repoUrl.trim().replace(/^https?:\/\//, "").replace(/^github\.com\//, "");
      const [owner, repo] = u.split("/");
      return owner && repo ? `${owner}/${repo.replace(/\.git$/, "")}` : null;
    } catch {
      return null;
    }
  }, [repoUrl]);

  function lockRepo() {
    if (!repoSlug || isBusy) return;
    setRepoLocked(true);
  }

  function reset() {
    setMessages([]);
    setRepoLocked(false);
    setRepoUrl("");
  }

  return (
    <div className="flex flex-1 flex-col gap-3 overflow-hidden">
      {/* Repo bar */}
      <div
        className={cn(
          "flex items-center gap-2 rounded-xl border bg-white px-3 py-2 transition-colors",
          repoLocked ? "border-zinc-200" : "border-zinc-300 focus-within:border-zinc-400",
        )}
      >
        {repoLocked ? (
          <Lock className="h-4 w-4 shrink-0 text-emerald-600" />
        ) : (
          <Github className="h-4 w-4 shrink-0 text-zinc-500" />
        )}
        <input
          type="url"
          value={repoUrl}
          onChange={(e) => setRepoUrl(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && lockRepo()}
          disabled={repoLocked}
          placeholder="https://github.com/owner/repo"
          className="flex-1 bg-transparent text-sm outline-none placeholder:text-zinc-400 disabled:text-zinc-500"
        />
        {!repoLocked ? (
          <button
            onClick={lockRepo}
            disabled={!repoSlug}
            className="rounded-md bg-zinc-900 px-3 py-1 text-xs font-medium text-white transition-opacity disabled:opacity-30"
          >
            Investigate
          </button>
        ) : (
          <button
            onClick={reset}
            disabled={isBusy}
            className="flex items-center gap-1 rounded-md border border-zinc-200 px-2 py-1 text-xs text-zinc-600 transition-colors hover:bg-zinc-50 disabled:opacity-40"
          >
            <RefreshCw className="h-3 w-3" /> New session
          </button>
        )}
      </div>

      {/* Conversation panel */}
      <div
        ref={scrollerRef}
        className="flex-1 overflow-y-auto rounded-xl border border-zinc-200 bg-white px-5 py-5"
      >
        {messages.length === 0 ? (
          <Empty repoLocked={repoLocked} repoSlug={repoSlug} />
        ) : (
          <div className="space-y-6">
            {messages.map((m, i) => (
              <Message
                key={m.id}
                role={m.role as "user" | "assistant"}
                content={m.content}
                toolInvocations={(m as unknown as { toolInvocations?: unknown[] }).toolInvocations as never}
                repoUrl={repoUrl}
                sessionId={sessionId}
                messageIndex={i}
                question={
                  m.role === "assistant"
                    ? (messages[i - 1]?.content as string) ?? ""
                    : ""
                }
                isStreaming={isBusy && i === messages.length - 1 && m.role === "assistant"}
              />
            ))}
            {/* When the user just submitted and we haven't received any assistant tokens yet,
                show a standalone pending bubble so the user gets immediate feedback. */}
            {isBusy && messages[messages.length - 1]?.role === "user" && (
              <PendingAssistant />
            )}
          </div>
        )}
        {error && (
          <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            {error.message}
          </div>
        )}
        <div ref={endAnchorRef} />
      </div>

      {/* Composer */}
      <form
        onSubmit={(e) => {
          handleSubmit(e);
        }}
        className="relative"
      >
        <textarea
          value={input}
          onChange={handleInputChange}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              if (canSubmit) handleSubmit();
            }
          }}
          disabled={!repoLocked || isBusy}
          rows={2}
          placeholder={
            !repoLocked
              ? "Paste and lock a repo above first."
              : isBusy
                ? "Investigating… wait for the answer."
                : "Ask anything about this repo. Push back, contradict, demand citations."
          }
          className="w-full resize-none rounded-xl border border-zinc-300 bg-white px-4 py-3 pr-12 text-sm outline-none transition-colors placeholder:text-zinc-400 focus:border-zinc-400 disabled:bg-zinc-50"
        />
        <button
          type="submit"
          disabled={!canSubmit}
          className={cn(
            "absolute bottom-2.5 right-2.5 flex h-8 w-8 items-center justify-center rounded-lg transition-colors",
            canSubmit
              ? "bg-zinc-900 text-white hover:bg-zinc-700"
              : "bg-zinc-200 text-zinc-400",
          )}
          aria-label="Send"
        >
          {isBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-4 w-4" />}
        </button>
      </form>
    </div>
  );
}

function PendingAssistant() {
  return (
    <div className="flex gap-3">
      <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-emerald-400 to-emerald-600 text-white">
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
      </div>
      <div className="flex items-center gap-2 pt-1.5 text-xs text-zinc-500">
        <span>Investigating…</span>
        <span className="flex gap-0.5">
          <span className="h-1 w-1 animate-bounce rounded-full bg-zinc-400 [animation-delay:-0.3s]" />
          <span className="h-1 w-1 animate-bounce rounded-full bg-zinc-400 [animation-delay:-0.15s]" />
          <span className="h-1 w-1 animate-bounce rounded-full bg-zinc-400" />
        </span>
      </div>
    </div>
  );
}

function Empty({ repoLocked, repoSlug }: { repoLocked: boolean; repoSlug: string | null }) {
  if (!repoLocked) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-6 px-4 text-center">
        <div className="space-y-1">
          <h2 className="text-base font-semibold text-zinc-900">How it works</h2>
          <p className="text-xs text-zinc-500">
            Three steps — citations and audit run automatically.
          </p>
        </div>
        <div className="grid w-full max-w-2xl grid-cols-1 gap-3 sm:grid-cols-3">
          <Step n={1} icon={<Link2 className="h-4 w-4" />} title="Lock a repo">
            Paste any public GitHub URL.
          </Step>
          <Step n={2} icon={<MessageSquare className="h-4 w-4" />} title="Ask anything">
            Plain English. Push back, contradict, demand citations.
          </Step>
          <Step n={3} icon={<ShieldCheck className="h-4 w-4" />} title="See the audit">
            A second model + a programmatic check verify every citation.
          </Step>
        </div>
        <p className="text-[11px] text-zinc-400">
          Try{" "}
          <code className="rounded bg-zinc-100 px-1.5 py-0.5 text-zinc-700">
            https://github.com/vercel/ai
          </code>{" "}
          or any repo you know.
        </p>
      </div>
    );
  }
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 px-4 text-center text-sm text-zinc-600">
      <p>
        Locked on{" "}
        <strong className="rounded bg-emerald-50 px-1.5 py-0.5 font-mono text-[12px] text-emerald-700 ring-1 ring-emerald-200">
          {repoSlug}
        </strong>
      </p>
      <p className="text-xs text-zinc-500">Try one of these, or ask anything.</p>
      <div className="grid w-full max-w-md grid-cols-1 gap-2 text-left text-xs sm:grid-cols-2">
        {[
          "What is this library for?",
          "How does auth work here?",
          "Is there dead code? What's safe to delete?",
          "Suggest a better way to handle errors.",
        ].map((s) => (
          <div
            key={s}
            className="rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-zinc-600 transition-colors hover:border-zinc-300 hover:bg-white"
          >
            {s}
          </div>
        ))}
      </div>
      <div className="mt-1 flex items-center gap-2 text-[10.5px] text-zinc-400">
        <Kbd>
          <CornerDownLeft className="h-2.5 w-2.5" />
        </Kbd>
        <span>send</span>
        <span className="text-zinc-300">·</span>
        <Kbd>Shift</Kbd>
        <Kbd>
          <CornerDownLeft className="h-2.5 w-2.5" />
        </Kbd>
        <span>newline</span>
      </div>
    </div>
  );
}

function Step({
  n,
  icon,
  title,
  children,
}: {
  n: number;
  icon: React.ReactNode;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="relative flex flex-col items-start gap-2 rounded-xl border border-zinc-200 bg-white p-3 text-left text-xs">
      <span className="absolute right-2 top-1.5 text-[10px] font-mono text-zinc-300">
        0{n}
      </span>
      <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-50 to-emerald-100 text-emerald-700 ring-1 ring-emerald-200">
        {icon}
      </span>
      <div>
        <div className="font-medium text-zinc-900">{title}</div>
        <p className="mt-0.5 text-[11px] leading-snug text-zinc-500">{children}</p>
      </div>
    </div>
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="inline-flex h-4 items-center justify-center rounded border border-zinc-200 bg-zinc-50 px-1 font-mono text-[10px] text-zinc-600">
      {children}
    </kbd>
  );
}
