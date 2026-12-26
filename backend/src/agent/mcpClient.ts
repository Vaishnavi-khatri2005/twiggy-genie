import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

export interface ToolTraceEntry {
  tool: string;
  arguments: Record<string, unknown>;
  status: "running" | "success" | "error";
  summary: string;
  durationMs: number;
  isError: boolean;
  data?: unknown;
}

export interface GenieEventCallbacks {
  onStatus?: (message: string) => void;
  onToolStart?: (tool: string, args: Record<string, unknown>, label: string) => void;
  onToolResult?: (entry: ToolTraceEntry) => void;
  onCartUpdate?: (cart: unknown) => void;
  onToken?: (chunk: string) => void;
}

const TOOL_LABELS: Record<string, string> = {
  search_restaurants: "Searching restaurants...",
  get_menu: "Checking menus & applying dietary restrictions...",
  add_to_cart: "Adding dish to cart...",
  view_cart: "Checking cart & validation status...",
  preview_order: "Calculating final price & ETA...",
  place_order: "Placing confirmed order...",
  track_order: "Fetching live order status...",
  cancel_order: "Cancelling order...",
};

export class GenieMcpClient {
  private client: Client | null = null;
  private transport: StreamableHTTPClientTransport | null = null;
  public readonly trace: ToolTraceEntry[] = [];

  constructor(
    private readonly mcpUrl: string,
    private readonly bearerToken: string,
    private readonly callbacks: GenieEventCallbacks = {}
  ) {}

  async connect(): Promise<void> {
    this.transport = new StreamableHTTPClientTransport(new URL(this.mcpUrl), {
      requestInit: {
        headers: {
          Authorization: `Bearer ${this.bearerToken}`,
        },
      },
    });
    this.client = new Client({
      name: "twiggy-genie-agent",
      version: "1.0.0",
    });
    await this.client.connect(this.transport);
  }

  async listTools() {
    if (!this.client) throw new Error("MCP client not connected");
    const res = await this.client.listTools();
    return res.tools;
  }

  async callTool<T = any>(
    name: string,
    args: Record<string, unknown> = {}
  ): Promise<{ isError: boolean; data: T }> {
    if (!this.client) throw new Error("MCP client not connected");

    const label = TOOL_LABELS[name] ?? `Calling ${name}...`;
    this.callbacks.onStatus?.(label);
    this.callbacks.onToolStart?.(name, args, label);

    const start = Date.now();
    const raw = await this.client.callTool({ name, arguments: args });
    const durationMs = Date.now() - start;

    const textBlock = (raw.content as Array<{ type: string; text?: string }> | undefined)?.find(
      (c) => c.type === "text"
    );
    let parsed: any = null;
    try {
      parsed = textBlock?.text ? JSON.parse(textBlock.text) : null;
    } catch {
      parsed = { raw: textBlock?.text };
    }

    const isError = Boolean(raw.isError) || parsed?.ok === false;
    const summary = summarizeToolResult(name, isError, parsed);

    const entry: ToolTraceEntry = {
      tool: name,
      arguments: args,
      status: isError ? "error" : "success",
      summary,
      durationMs,
      isError,
      data: parsed,
    };

    this.trace.push(entry);
    this.callbacks.onToolResult?.(entry);

    if (!isError && (name === "add_to_cart" || name === "view_cart") && parsed?.cart) {
      this.callbacks.onCartUpdate?.(parsed.cart);
    }

    return { isError, data: parsed as T };
  }

  async close(): Promise<void> {
    try {
      await this.transport?.close();
    } catch {
      // ignore close errors
    }
    try {
      await this.client?.close();
    } catch {
      // ignore close errors
    }
    this.transport = null;
    this.client = null;
  }
}

function summarizeToolResult(tool: string, isError: boolean, data: any): string {
  if (isError) {
    const code = data?.error?.code ? `[${data.error.code}] ` : "";
    return `${code}${data?.error?.message ?? "Tool returned an error"}`;
  }
  switch (tool) {
    case "search_restaurants": {
      const count = data?.restaurants?.length ?? 0;
      return `Found ${count} matching restaurant${count === 1 ? "" : "s"}`;
    }
    case "get_menu": {
      const rName = data?.restaurant?.name ?? "restaurant";
      const total = data?.dishes?.length ?? 0;
      const eligible = (data?.dishes ?? []).filter(
        (d: any) => d.dietary_eligibility?.eligible
      ).length;
      const inj = data?.restaurant?.description?.suspected_prompt_injection
        ? " (prompt injection flagged & isolated)"
        : "";
      return `Checked ${rName}: ${eligible}/${total} dishes match your profile${inj}`;
    }
    case "add_to_cart":
      return `Cart updated: ${data?.cart?.item_count ?? 0} item(s), total ₹${data?.cart?.total ?? 0}`;
    case "view_cart":
      return `Cart has ${data?.cart?.item_count ?? 0} item(s), total ₹${data?.cart?.total ?? 0}`;
    case "preview_order":
      return `Preview ready (${data?.preview?.confirmation_id}): ₹${data?.preview?.total_amount ?? 0}, ETA ${data?.preview?.estimated_eta_mins ?? "?"} min`;
    case "place_order":
      return `Order placed: ${data?.order?.id} (${data?.order?.status})`;
    case "track_order":
      return `Order ${data?.order?.order_id}: ${data?.order?.status}`;
    case "cancel_order":
      return `Order ${data?.order?.order_id}: ${data?.order?.status}`;
    default:
      return "Completed";
  }
}
