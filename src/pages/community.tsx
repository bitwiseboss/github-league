import React, { useState } from "react";
import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Hash, Heart, Send, Users } from "lucide-react";
import { api, useAuth, useData } from "../state/auth";
import { Pill } from "../components/ui";

const channels = ["general", "introductions", "open-source-help", "hackathons", "show-and-tell"];

export function Community() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [channel, setChannel] = useState("general");
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);

  const { data: messages = [] } = useData(
    ["community-messages", user?.communityId, channel],
    () => api.communityMessages(channel),
  );
  const { data: members = [] } = useData(
    ["community-members", user?.communityId],
    async () => (user?.communityId ? api.communityMembers(user.communityId) : []),
  );

  const send = async () => {
    const text = draft.trim();
    if (!text || sending || !user?.communityId) return;
    setSending(true);
    try {
      await api.postCommunityMessage(channel, text);
      setDraft("");
      await queryClient.invalidateQueries({ queryKey: ["community-messages", user.communityId, channel] });
    } finally {
      setSending(false);
    }
  };

  const react = async (id: string) => {
    await api.reactCommunityMessage(id);
    await queryClient.invalidateQueries({ queryKey: ["community-messages", user?.communityId, channel] });
  };

  if (!user?.communityId) {
    return (
      <section className="page-content">
        <div className="empty-state">
          You haven’t joined a community yet. <Link to="/onboarding">Pick or create a community</Link> to chat with members.
        </div>
      </section>
    );
  }

  return (
    <section className="community-page">
      <aside className="community-side">
        <div className="community-title">
          <span className="college-seal">{(user.communityName || "C")[0]}</span>
          <div>
            <b>{user.communityName}</b>
            <small>{members.length} members</small>
          </div>
        </div>
        <div className="channel-label">CHANNELS</div>
        {channels.map((item) => (
          <button key={item} onClick={() => setChannel(item)} className={channel === item ? "active" : ""}>
            <Hash size={16} />
            {item}
          </button>
        ))}
      </aside>
      <main className="chat-main">
        <header className="chat-header">
          <div>
            <h2>
              <Hash size={20} />
              {channel}
            </h2>
            <p>{user.communityName} builders sharing, learning, and shipping together.</p>
          </div>
          <div className="chat-members">
            <Users size={17} /> {members.length} builders
          </div>
        </header>
        <div className="chat-feed">
          <div className="chat-welcome">
            <Pill>WELCOME TO #{channel}</Pill>
            <h1>{user.communityName}</h1>
            <p>Ask for help, find teammates, share progress, or cheer on someone else.</p>
          </div>
          {messages.map((message) => (
            <article className="chat-message" key={message.id}>
              <img src={message.user.avatarUrl} alt={message.user.username} />
              <div>
                <div>
                  <b>{message.user.displayName}</b>
                  <span>
                    @{message.user.username} · {new Date(message.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                  </span>
                </div>
                <p>{message.text}</p>
                <button className="reaction" onClick={() => react(message.id)}>
                  <Heart size={13} /> {message.reactions}
                </button>
              </div>
            </article>
          ))}
        </div>
        <div className="chat-compose">
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && send()}
            placeholder={`Message #${channel}`}
          />
          <button className="send" onClick={send} disabled={!draft.trim() || sending}>
            <Send size={17} />
          </button>
        </div>
      </main>
      <aside className="community-members">
        <Pill>COMMUNITY MEMBERS</Pill>
        <h3>Top builders</h3>
        <p>Developers in {user.communityName}.</p>
        {members.slice(0, 6).map((m) => (
          <div className="online-person" key={m.id}>
            <img src={m.avatarUrl} alt={m.username} />
            <span>
              <b>{m.displayName}</b>
              <small>@{m.username} · {m.score} pts</small>
            </span>
            <i className="online" />
          </div>
        ))}
        <Link to="/university/jecrc/members">Browse all members →</Link>
      </aside>
    </section>
  );
}
