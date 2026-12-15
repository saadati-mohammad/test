"use client";

import { useMemo, useState } from "react";
import {
  MessageSquare,
  MoreHorizontal,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Search,
  Settings,
  Sparkles,
  Trash2,
  X,
  PanelLeftClose,
} from "lucide-react";
import type { Conversation } from "@/lib/types";

interface SidebarProps {
  conversations: Conversation[];
  activeId: string | null;
  open: boolean;
  onClose: () => void;
  onSelect: (id: string) => void;
  onNew: () => void;
  onDelete: (id: string) => void;
  onRename: (id: string, title: string) => void;
  onTogglePin: (id: string) => void;
  onOpenSettings: () => void;
  providerLabel: string;
}

function groupLabel(ts: number): string {
  const now = new Date();
  const d = new Date(ts);
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const day = 86_400_000;
  if (ts >= startOfToday) return "امروز";
  if (ts >= startOfToday - day) return "دیروز";
  if (ts >= startOfToday - 7 * day) return "هفته گذشته";
  if (ts >= startOfToday - 30 * day) return "ماه گذشته";
  return "قدیمی‌تر";
}

export function Sidebar({
  conversations,
  activeId,
  open,
  onClose,
  onSelect,
  onNew,
  onDelete,
  onRename,
  onTogglePin,
  onOpenSettings,
  providerLabel,
}: SidebarProps) {
  const [query, setQuery] = useState("");
  const [menuId, setMenuId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.messages.some((m) => m.content.toLowerCase().includes(q)),
    );
  }, [conversations, query]);

  const groups = useMemo(() => {
    const sorted = [...filtered].sort((a, b) => {
      if (!!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1;
      return b.updatedAt - a.updatedAt;
    });
    const out: { label: string; items: Conversation[] }[] = [];
    for (const c of sorted) {
      const label = c.pinned ? "سنجاق‌شده" : groupLabel(c.updatedAt);
      let g = out.find((x) => x.label === label);
      if (!g) {
        g = { label, items: [] };
        out.push(g);
      }
      g.items.push(c);
    }
    return out;
  }, [filtered]);

  const startRename = (c: Conversation) => {
    setRenamingId(c.id);
    setRenameValue(c.title);
    setMenuId(null);
  };

  const commitRename = () => {
    if (renamingId) {
      const t = renameValue.trim();
      if (t) onRename(renamingId, t);
    }
    setRenamingId(null);
  };

  return (
    <>
      {/* پرده موبایل */}
      {open && (
        <div
          className="fixed inset-0 z-30 bg-ink-950/40 backdrop-blur-sm lg:hidden"
          onClick={onClose}
          aria-hidden
        />
      )}

      <aside
        className={`fixed inset-y-0 right-0 z-40 flex w-[290px] flex-col border-l border-cream-300 bg-cream-100 transition-transform duration-300 ease-out lg:static lg:z-auto lg:translate-x-0 ${
          open ? "translate-x-0" : "translate-x-full lg:translate-x-0"
        }`}
      >
        {/* سربرگ */}
        <div className="flex items-center justify-between px-4 pt-4 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-clay-400 to-clay-600 text-white shadow-md shadow-clay-600/25">
              <Sparkles size={18} strokeWidth={2.2} />
            </div>
            <div>
              <h1 className="text-[17px] font-extrabold leading-tight text-ink-900">رایان</h1>
              <p className="text-[11px] font-medium text-ink-400">دستیار هوشمند فارسی</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-ink-400 transition-colors hover:bg-cream-200 hover:text-ink-700 lg:hidden"
            aria-label="بستن نوار کناری"
          >
            <PanelLeftClose size={18} />
          </button>
        </div>

        {/* دکمه گفت‌وگوی جدید */}
        <div className="px-4 pb-3">
          <button
            type="button"
            onClick={onNew}
            className="group flex w-full items-center justify-center gap-2 rounded-xl bg-clay-500 px-4 py-2.5 text-sm font-bold text-white shadow-sm shadow-clay-600/30 transition-all hover:bg-clay-600 hover:shadow-md active:scale-[0.98]"
          >
            <Plus size={17} strokeWidth={2.5} className="transition-transform group-hover:rotate-90" />
            گفت‌وگوی جدید
          </button>
        </div>

        {/* جستجو */}
        <div className="px-4 pb-2">
          <div className="relative">
            <Search size={15} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-ink-400" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="جستجو در گفت‌وگوها…"
              className="w-full rounded-lg border border-cream-300 bg-cream-50 py-2 pr-9 pl-8 text-[13px] text-ink-800 placeholder:text-ink-400 transition-shadow focus:border-clay-400 focus:ring-2 focus:ring-clay-500/20"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-ink-400 hover:text-ink-700"
                aria-label="پاک کردن جستجو"
              >
                <X size={14} />
              </button>
            )}
          </div>
        </div>

        {/* لیست گفت‌وگوها */}
        <nav className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
          {groups.length === 0 && (
            <div className="mt-10 flex flex-col items-center px-4 text-center">
              <MessageSquare size={30} className="mb-3 text-cream-400" strokeWidth={1.5} />
              <p className="text-sm font-medium text-ink-500">
                {query ? "نتیجه‌ای پیدا نشد" : "هنوز گفت‌وگویی نداری"}
              </p>
              <p className="mt-1 text-xs leading-6 text-ink-400">
                {query ? "عبارت دیگری را امتحان کن" : "روی «گفت‌وگوی جدید» بزن و اولین سؤالت را بپرس."}
              </p>
            </div>
          )}

          {groups.map((g) => (
            <div key={g.label} className="mb-3">
              <div className="flex items-center gap-1.5 px-2 pb-1.5 pt-2 text-[11px] font-bold text-ink-400">
                {g.label === "سنجاق‌شده" && <Pin size={11} />}
                {g.label}
              </div>
              <ul className="space-y-0.5">
                {g.items.map((c) => {
                  const active = c.id === activeId;
                  const isRenaming = renamingId === c.id;
                  return (
                    <li key={c.id} className="relative">
                      {isRenaming ? (
                        <div className="flex items-center gap-1 rounded-lg bg-cream-50 p-1 ring-1 ring-clay-400">
                          <input
                            autoFocus
                            value={renameValue}
                            onChange={(e) => setRenameValue(e.target.value)}
                            onBlur={commitRename}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") commitRename();
                              if (e.key === "Escape") setRenamingId(null);
                            }}
                            className="min-w-0 flex-1 bg-transparent px-1.5 py-1 text-[13px] text-ink-900"
                          />
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            onSelect(c.id);
                            if (window.innerWidth < 1024) onClose();
                          }}
                          className={`group flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-start text-[13px] transition-colors ${
                            active
                              ? "bg-clay-100 font-semibold text-clay-800"
                              : "text-ink-700 hover:bg-cream-200"
                          }`}
                        >
                          <MessageSquare
                            size={14}
                            className={`shrink-0 ${active ? "text-clay-600" : "text-ink-400"}`}
                          />
                          <span className="min-w-0 flex-1 truncate">{c.title}</span>
                          {c.pinned && <Pin size={11} className="shrink-0 text-clay-500" />}
                          <span
                            role="button"
                            tabIndex={0}
                            onClick={(e) => {
                              e.stopPropagation();
                              setMenuId(menuId === c.id ? null : c.id);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.stopPropagation();
                                setMenuId(menuId === c.id ? null : c.id);
                              }
                            }}
                            className="rounded p-0.5 text-ink-400 opacity-0 transition-opacity hover:bg-cream-300 hover:text-ink-700 focus-visible:opacity-100 group-hover:opacity-100"
                            aria-label="گزینه‌های گفت‌وگو"
                          >
                            <MoreHorizontal size={15} />
                          </span>
                        </button>
                      )}

                      {menuId === c.id && (
                        <>
                          <div className="fixed inset-0 z-40" onClick={() => setMenuId(null)} aria-hidden />
                          <div className="absolute left-1 top-full z-50 -mt-1 w-40 overflow-hidden rounded-xl border border-cream-300 bg-cream-50 py-1 shadow-xl shadow-ink-950/10">
                            <button
                              type="button"
                              onClick={() => startRename(c)}
                              className="flex w-full items-center gap-2 px-3 py-2 text-xs font-medium text-ink-700 hover:bg-cream-200"
                            >
                              <Pencil size={13} /> تغییر نام
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onTogglePin(c.id);
                                setMenuId(null);
                              }}
                              className="flex w-full items-center gap-2 px-3 py-2 text-xs font-medium text-ink-700 hover:bg-cream-200"
                            >
                              {c.pinned ? <PinOff size={13} /> : <Pin size={13} />}
                              {c.pinned ? "برداشتن سنجاق" : "سنجاق کردن"}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setMenuId(null);
                                onDelete(c.id);
                              }}
                              className="flex w-full items-center gap-2 px-3 py-2 text-xs font-medium text-red-600 hover:bg-red-50"
                            >
                              <Trash2 size={13} /> حذف گفت‌وگو
                            </button>
                          </div>
                        </>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        {/* پانوشت */}
        <div className="border-t border-cream-300 p-3">
          <button
            type="button"
            onClick={onOpenSettings}
            className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-start transition-colors hover:bg-cream-200"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-cream-50 text-ink-500 ring-1 ring-cream-300">
              <Settings size={16} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-semibold text-ink-800">تنظیمات و مدل</div>
              <div className="truncate text-[11px] text-ink-400">{providerLabel}</div>
            </div>
          </button>
        </div>
      </aside>
    </>
  );
}
