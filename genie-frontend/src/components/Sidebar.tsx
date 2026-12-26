import React from "react";
import type { Conversation, UserProfile } from "../types";

export type ActiveTab = "chat" | "orders" | "profile";

interface SidebarProps {
  user: UserProfile;
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  conversations: Conversation[];
  activeConversationId: string | null;
  onSelectConversation: (id: string) => void;
  onNewChat: () => void;
  onDeleteConversation: (id: string) => void;
  onLogout: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  user,
  activeTab,
  onSelectTab,
  conversations,
  activeConversationId,
  onSelectConversation,
  onNewChat,
  onDeleteConversation,
  onLogout,
  mobileOpen,
  onCloseMobile,
}) => {
  return (
    <aside className={`sidebar ${mobileOpen ? "mobile-open" : ""}`}>
      <div className="brand-header" style={{ marginBottom: 4 }}>
        <div className="brand-icon">🍜</div>
        <div>
          <div className="brand-title">Genie</div>
          <div className="brand-sub">by Twiggy</div>
        </div>
      </div>

      <button
        type="button"
        className="btn-primary new-chat-btn"
        onClick={() => {
          onNewChat();
          onSelectTab("chat");
          onCloseMobile();
        }}
      >
        + New Chat
      </button>

      <div className="nav-pills">
        <button
          type="button"
          className={`nav-pill ${activeTab === "chat" ? "active" : ""}`}
          onClick={() => {
            onSelectTab("chat");
            onCloseMobile();
          }}
        >
          Chat
        </button>
        <button
          type="button"
          className={`nav-pill ${activeTab === "orders" ? "active" : ""}`}
          onClick={() => {
            onSelectTab("orders");
            onCloseMobile();
          }}
        >
          Orders
        </button>
        <button
          type="button"
          className={`nav-pill ${activeTab === "profile" ? "active" : ""}`}
          onClick={() => {
            onSelectTab("profile");
            onCloseMobile();
          }}
        >
          Profile
        </button>
      </div>

      <div className="sidebar-section-label">Previous Conversations</div>
      <div className="conv-list">
        {conversations.length === 0 ? (
          <div style={{ fontSize: 12, color: "var(--text-muted)", padding: "4px 6px" }}>
            No conversations yet.
          </div>
        ) : (
          conversations.map((c) => (
            <div
              key={c.id}
              className={`conv-item ${activeConversationId === c.id && activeTab === "chat" ? "active" : ""}`}
              onClick={() => {
                onSelectConversation(c.id);
                onSelectTab("chat");
                onCloseMobile();
              }}
            >
              <span className="conv-title">{c.title}</span>
              <button
                type="button"
                className="conv-del"
                title="Delete conversation"
                onClick={(e) => {
                  e.stopPropagation();
                  onDeleteConversation(c.id);
                }}
              >
                ×
              </button>
            </div>
          ))
        )}
      </div>

      <div className="profile-card">
        <div>
          <div className="profile-name">{user.name}</div>
          <div className="profile-meta">
            {user.city} · {user.email}
          </div>
        </div>

        <div className="badge-row">
          <span className="badge badge-diet">Diet: {user.diet}</span>
          {user.budget && (
            <span className="badge badge-budget">Budget: ₹{user.budget}</span>
          )}
          {user.allergens.map((a) => (
            <span key={a} className="badge badge-allergen">
              No {a}
            </span>
          ))}
        </div>

        <button type="button" className="btn-secondary" onClick={onLogout}>
          Sign Out
        </button>
      </div>
    </aside>
  );
};
