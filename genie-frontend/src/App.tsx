import React, { useEffect, useState } from "react";
import { api, streamGenieChat } from "./api/client";
import { AuthScreen } from "./components/AuthScreen";
import { CartPanel } from "./components/CartPanel";
import { ChatPanel } from "./components/ChatPanel";
import { OrdersView } from "./components/OrdersView";
import { ProfileView } from "./components/ProfileView";
import { Sidebar, type ActiveTab } from "./components/Sidebar";
import type {
  Cart,
  ChatMessage,
  Conversation,
  ToolTraceEntry,
  UserProfile,
} from "./types";

export const App: React.FC = () => {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authChecked, setAuthChecked] = useState(false);

  const [activeTab, setActiveTab] = useState<ActiveTab>("chat");
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [cart, setCart] = useState<Cart | null>(null);

  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingText, setStreamingText] = useState("");
  const [liveStatus, setLiveStatus] = useState<string | null>(null);
  const [liveTrace, setLiveTrace] = useState<ToolTraceEntry[]>([]);

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);

  const bootstrapUserData = async () => {
    const [{ conversations: convs }, { cart: initialCart }] = await Promise.all([
      api.listConversations(),
      api.getCart(),
    ]);
    setConversations(convs);
    setCart(initialCart);
  };

  useEffect(() => {
    api
      .me()
      .then(async ({ user: u }) => {
        setUser(u);
        await bootstrapUserData();
      })
      .catch(() => {
        setUser(null);
      })
      .finally(() => setAuthChecked(true));
  }, []);

  const handleAuthenticated = async (u: UserProfile) => {
    setUser(u);
    setActiveConvId(null);
    setMessages([]);
    await bootstrapUserData();
  };

  const handleLogout = async () => {
    await api.logout().catch(() => {});
    setUser(null);
    setConversations([]);
    setActiveConvId(null);
    setMessages([]);
    setCart(null);
  };

  const handleSelectConversation = async (id: string) => {
    setActiveConvId(id);
    const { messages: msgs } = await api.getConversation(id);
    setMessages(msgs);
  };

  const handleNewChat = () => {
    setActiveConvId(null);
    setMessages([]);
    setLiveTrace([]);
    setStreamingText("");
  };

  const handleDeleteConversation = async (id: string) => {
    await api.deleteConversation(id);
    setConversations((prev) => prev.filter((c) => c.id !== id));
    if (activeConvId === id) {
      setActiveConvId(null);
      setMessages([]);
    }
  };

  const handleSendMessage = async (text: string) => {
    if (isStreaming) return;
    setActiveTab("chat");

    const tempUserMsg: ChatMessage = {
      id: `local-${Date.now()}`,
      role: "user",
      content: text,
      tool_trace: [],
      created_at: new Date().toISOString(),
    };

    setMessages((prev) => [...prev, tempUserMsg]);
    setIsStreaming(true);
    setStreamingText("");
    setLiveStatus("Connecting to Twiggy MCP server...");
    setLiveTrace([]);

    try {
      await streamGenieChat(text, activeConvId ?? undefined, {
        onStatus: (msg) => setLiveStatus(msg),
        onToolStart: (tool, args, label) => {
          setLiveTrace((prev) => [
            ...prev,
            {
              tool,
              arguments: args,
              status: "running",
              summary: label,
              durationMs: 0,
              isError: false,
            },
          ]);
        },
        onToolResult: (entry) => {
          setLiveTrace((prev) => {
            const idx = [...prev]
              .reverse()
              .findIndex((t) => t.tool === entry.tool && t.status === "running");
            if (idx === -1) return [...prev, entry];
            const realIdx = prev.length - 1 - idx;
            const copy = prev.slice();
            copy[realIdx] = entry;
            return copy;
          });
        },
        onCartUpdate: (updatedCart) => setCart(updatedCart),
        onToken: (chunk) => setStreamingText((prev) => prev + chunk),
        onDone: async (payload) => {
          setActiveConvId(payload.conversationId);
          setIsStreaming(false);
          setStreamingText("");
          setLiveStatus(null);
          setLiveTrace([]);
          setMessages((prev) => {
            if (prev.some((m) => m.id === payload.messageId)) return prev;
            return [
              ...prev,
              {
                id: payload.messageId,
                role: "assistant",
                content: payload.reply,
                tool_trace: payload.toolTrace ?? [],
                created_at: new Date().toISOString(),
              },
            ];
          });
          const { conversations: freshConvs } = await api.listConversations();
          setConversations(freshConvs);
          const { cart: freshCart } = await api.getCart();
          setCart(freshCart);
        },
        onError: (errMsg) => {
          setMessages((prev) => [
            ...prev,
            {
              id: `err-${Date.now()}`,
              role: "assistant",
              content: `Sorry, something went wrong: ${errMsg}`,
              tool_trace: [],
              created_at: new Date().toISOString(),
            },
          ]);
        },
      });
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: "assistant",
          content: `Error: ${err instanceof Error ? err.message : "Failed to reach Genie"}`,
          tool_trace: [],
          created_at: new Date().toISOString(),
        },
      ]);
    } finally {
      setIsStreaming(false);
      setStreamingText("");
      setLiveStatus(null);
      setLiveTrace([]);
    }
  };

  const handleClearCart = async () => {
    const { cart: cleared } = await api.clearCart();
    setCart(cleared);
  };

  if (!authChecked) {
    return (
      <div className="auth-page">
        <div style={{ fontWeight: 600, color: "var(--text-secondary)" }}>
          Loading Genie...
        </div>
      </div>
    );
  }

  if (!user) {
    return <AuthScreen onAuthenticated={handleAuthenticated} />;
  }

  return (
    <div className="app-shell">
      <Sidebar
        user={user}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        conversations={conversations}
        activeConversationId={activeConvId}
        onSelectConversation={handleSelectConversation}
        onNewChat={handleNewChat}
        onDeleteConversation={handleDeleteConversation}
        onLogout={handleLogout}
        mobileOpen={sidebarOpen}
        onCloseMobile={() => setSidebarOpen(false)}
      />

      <main className="main-area">
        <div className="mobile-bar">
          <button
            type="button"
            className="btn-secondary"
            onClick={() => setSidebarOpen((o) => !o)}
          >
            ☰ Menu
          </button>
          <strong>Genie 🍜</strong>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => setCartOpen((o) => !o)}
          >
            🛒 ({cart?.item_count ?? 0})
          </button>
        </div>

        {activeTab === "chat" && (
          <ChatPanel
            messages={messages}
            streamingText={streamingText}
            liveStatus={liveStatus}
            liveTrace={liveTrace}
            isStreaming={isStreaming}
            onSend={handleSendMessage}
          />
        )}

        {activeTab === "orders" && <OrdersView />}

        {activeTab === "profile" && (
          <ProfileView user={user} onUserUpdated={setUser} />
        )}
      </main>

      <CartPanel
        cart={cart}
        onPreviewOrder={() => handleSendMessage("Preview my order")}
        onClearCart={handleClearCart}
        mobileOpen={cartOpen}
        onCloseMobile={() => setCartOpen(false)}
      />
    </div>
  );
};
