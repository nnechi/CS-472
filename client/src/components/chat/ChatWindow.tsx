import { FormEvent, ReactNode, useEffect, useRef, useState } from "react";
import { ChatMessage } from "../../types";
import UserAvatar from "../UserAvatar";
import PupAvatar, { isPupId } from "./PupAvatar";

// "2:14 PM" in the viewer's own clock.
const timeOf = (iso: string) =>
  new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

interface ChatWindowProps {
  // Which chat is on screen. Switching chats empties the message box.
  chatId: string;
  messages: ChatMessage[];
  // The signed-in user's name, so their own messages stand out.
  username: string;
  placeholder: string;
  onSend: (text: string) => void;
  // Shown between the messages and the input, e.g. the chat tabs.
  aboveInput?: ReactNode;
  // An ended room: the messages can be read, but nothing can be sent.
  readOnly?: boolean;
  // Not connected to the room right now: typing still works, but sending waits.
  offline?: boolean;
}

// One chat on screen: its messages, and the box to write in it.
export default function ChatWindow({
  chatId,
  messages,
  username,
  placeholder,
  onSend,
  aboveInput,
  readOnly = false,
  offline = false,
}: ChatWindowProps) {
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ul className="m-0 flex-1 list-none overflow-y-auto bg-paper px-4 pt-1 pb-4">
        {messages.map((m, i) => {
          const mine = m.username === username;
          const teacher = m.role === "teacher";
          // Back-to-back messages from the same person share one avatar and name.
          const prev = messages[i - 1];
          const grouped = !!prev && prev.username === m.username && prev.role === m.role;
          const bubble = mine
            ? "rounded-2xl rounded-br-md bg-brand text-white"
            : teacher
              ? "rounded-2xl rounded-bl-md border border-brand-light bg-brand-light/30 text-brand"
              : "rounded-2xl rounded-bl-md border border-brand/15 bg-white text-brand";

          if (mine) {
            return (
              <li key={i} className={`flex flex-col items-end gap-1 ${grouped ? "mt-1" : "mt-3"}`}>
                <div className={`max-w-[80%] px-3 py-2 text-sm leading-relaxed break-words ${bubble}`}>{m.text}</div>
                {!messages[i + 1] || messages[i + 1].username !== m.username ? (
                  <span className="text-xs text-brand/70">{timeOf(m.createdAt)}</span>
                ) : null}
              </li>
            );
          }

          return (
            <li key={i} className={`flex items-end gap-2 ${grouped ? "mt-1" : "mt-3"}`}>
              {/* Avatar only on the first message of a group; a spacer keeps bubbles lined up. */}
              <span className="w-9 shrink-0">
                {!grouped &&
                  (teacher ? (
                    <UserAvatar name={m.username} picture={m.avatarUrl} size="sm" />
                  ) : (
                    <PupAvatar pup={isPupId(m.pup) ? m.pup : "corgi"} size={36} />
                  ))}
              </span>
              <div className="flex min-w-0 max-w-[80%] flex-col gap-1">
                {!grouped && (
                  <span className="flex items-center gap-1.5 text-xs text-brand/70">
                    <b className="font-semibold text-brand">{m.username}</b>
                    {teacher && (
                      <span className="rounded-full bg-brand px-1.5 text-[10px] font-bold leading-4 text-white">Teacher</span>
                    )}
                    {timeOf(m.createdAt)}
                  </span>
                )}
                <div className={`px-3 py-2 text-sm leading-relaxed break-words ${bubble}`}>{m.text}</div>
              </div>
            </li>
          );
        })}
        <div ref={bottomRef} />
      </ul>

      {aboveInput}

      {readOnly ? (
        <p className="border-t border-brand/20 bg-white p-3 text-center text-sm text-brand/70">
          This room has ended. Chat is read-only.
        </p>
      ) : (
        // Keyed by chat so a half-typed message never lands in the wrong chat. Only
        // the box is keyed: the tabs above stay put, so a tab keeps focus when pressed.
        <MessageForm key={chatId} placeholder={placeholder} offline={offline} onSend={onSend} />
      )}
    </div>
  );
}

interface MessageFormProps {
  placeholder: string;
  offline: boolean;
  onSend: (text: string) => void;
}

// The box to write a message in, and Send.
function MessageForm({ placeholder, offline, onSend }: MessageFormProps) {
  const [text, setText] = useState("");

  // While offline the message stays in the box, to send once reconnected.
  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || offline) return;
    onSend(trimmed);
    setText("");
  };

  return (
    <form className="flex items-center gap-2 border-t border-brand/20 bg-white p-3" onSubmit={handleSubmit}>
      <input
        className="h-11 min-w-0 flex-1 rounded-full border border-brand/60 bg-paper px-4 text-sm text-brand focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={offline ? "Reconnecting… you can send once you're back" : placeholder}
        autoComplete="off"
        maxLength={1000}
      />
      <button
        type="submit"
        disabled={offline}
        className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full bg-brand text-white hover:bg-brand/90 disabled:cursor-not-allowed disabled:opacity-50"
        aria-label={offline ? "Send message (waiting to reconnect)" : "Send message"}
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M22 2L11 13" />
          <path d="M22 2l-7 20-4-9-9-4z" />
        </svg>
      </button>
    </form>
  );
}
