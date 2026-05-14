import Chat from "@/components/Chat";
import StackBadge from "@/components/StackBadge";
import { Sparkles } from "lucide-react";

export default function Home() {
  return (
    <main className="mx-auto flex h-screen max-w-4xl flex-col p-4 sm:p-6">
      <header className="mb-4 flex items-end justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-400 to-emerald-600 text-white shadow-sm">
            <Sparkles className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-zinc-900">
              Codebase Investigator
            </h1>
            <p className="text-xs text-zinc-500">
              Ask anything about a public GitHub repo — every answer is independently audited.
            </p>
          </div>
        </div>
        <StackBadge />
      </header>
      <Chat />
    </main>
  );
}
