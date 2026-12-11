export type RPC2ConnectionState = "disconnected" | "connecting" | "connected" | "reconnecting";

interface JSONRPC2Request<T = unknown> {
  jsonrpc: "2.0";
  method: string;
  params?: T;
  id?: number;
}

interface JSONRPC2Response<T = unknown> {
  jsonrpc: "2.0";
  result?: T;
  error?: { code: number; message: string; data?: unknown };
  id: number | null;
}

/**
 * Komari JSON-RPC 2.0 client aligned with komari-web:
 * Prefers WebSocket on /api/rpc2 and automatically falls back to HTTP POST.
 */
export class KomariRPC2Client {
  private ws: WebSocket | null = null;
  private state: RPC2ConnectionState = "disconnected";
  private requestId = 0;
  private pending = new Map<
    number,
    {
      resolve: (val: unknown) => void;
      reject: (err: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  private heartbeatTimer?: ReturnType<typeof setInterval>;
  private reconnectTimer?: ReturnType<typeof setTimeout>;
  private reconnectAttempts = 0;
  private manualClose = false;
  private readonly maxReconnectAttempts = 4;
  private readonly baseUrl: string;

  constructor(baseUrl = "/api/rpc2") {
    this.baseUrl = baseUrl;
  }

  get connectionState(): RPC2ConnectionState {
    return this.state;
  }

  connect(): void {
    if (typeof window === "undefined") return;
    if (this.state === "connected" || this.state === "connecting") return;

    this.manualClose = false;
    this.state = "connecting";

    try {
      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      const wsUrl = `${protocol}//${window.location.host}${this.baseUrl}`;
      const socket = new WebSocket(wsUrl);
      this.ws = socket;

      socket.onopen = () => {
        if (this.ws !== socket) return;
        this.state = "connected";
        this.reconnectAttempts = 0;
        this.startHeartbeat();
      };

      socket.onmessage = (event) => {
        if (this.ws !== socket) return;
        try {
          const payload = JSON.parse(event.data) as JSONRPC2Response;
          if (payload.id === undefined || payload.id === null) return;
          const entry = this.pending.get(payload.id);
          if (!entry) return;
          this.pending.delete(payload.id);
          clearTimeout(entry.timer);
          if (payload.error) {
            entry.reject(new Error(`RPC ${payload.error.code}: ${payload.error.message}`));
          } else {
            entry.resolve(payload.result);
          }
        } catch {
          // ignore malformed frames
        }
      };

      socket.onerror = () => {
        // close event will handle fallback & reconnect
      };

      socket.onclose = () => {
        if (this.ws !== socket) return;
        this.ws = null;
        this.stopHeartbeat();
        this.state = "disconnected";
        for (const [id, entry] of this.pending.entries()) {
          clearTimeout(entry.timer);
          entry.reject(new Error("RPC2 WebSocket disconnected"));
          this.pending.delete(id);
        }
        if (!this.manualClose && this.reconnectAttempts < this.maxReconnectAttempts) {
          this.reconnectAttempts++;
          this.state = "reconnecting";
          this.reconnectTimer = setTimeout(() => {
            this.reconnectTimer = undefined;
            if (!this.manualClose) this.connect();
          }, 3000 * this.reconnectAttempts);
        }
      };
    } catch {
      this.state = "disconnected";
    }
  }

  disconnect(): void {
    this.manualClose = true;
    this.stopHeartbeat();
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = undefined;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.state = "disconnected";
  }

  async call<TParams = unknown, TResult = unknown>(
    method: string,
    params?: TParams,
    timeoutMs = 15000,
  ): Promise<TResult> {
    if (this.state === "connected" && this.ws?.readyState === WebSocket.OPEN) {
      try {
        return await this.callViaWS<TParams, TResult>(method, params, timeoutMs);
      } catch {
        return this.callViaHTTP<TParams, TResult>(method, params, timeoutMs);
      }
    }
    return this.callViaHTTP<TParams, TResult>(method, params, timeoutMs);
  }

  private callViaWS<TParams, TResult>(
    method: string,
    params: TParams | undefined,
    timeoutMs: number,
  ): Promise<TResult> {
    return new Promise<TResult>((resolve, reject) => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
        reject(new Error("WebSocket not open"));
        return;
      }
      const id = ++this.requestId;
      const req: JSONRPC2Request<TParams> = {
        jsonrpc: "2.0",
        method,
        params,
        id,
      };
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`RPC2 WS timeout: ${method}`));
      }, timeoutMs);

      this.pending.set(id, {
        resolve: resolve as (v: unknown) => void,
        reject,
        timer,
      });

      try {
        this.ws.send(JSON.stringify(req));
      } catch (err) {
        this.pending.delete(id);
        clearTimeout(timer);
        reject(err instanceof Error ? err : new Error("WS send failed"));
      }
    });
  }

  async callViaHTTP<TParams = unknown, TResult = unknown>(
    method: string,
    params?: TParams,
    timeoutMs = 15000,
  ): Promise<TResult> {
    const id = ++this.requestId;
    const req: JSONRPC2Request<TParams> = {
      jsonrpc: "2.0",
      method,
      params,
      id,
    };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resp = await fetch(this.baseUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(req),
        signal: controller.signal,
      });
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status}`);
      }
      const json = (await resp.json()) as JSONRPC2Response<TResult>;
      if (json.error) {
        throw new Error(`RPC ${json.error.code}: ${json.error.message}`);
      }
      return json.result as TResult;
    } finally {
      clearTimeout(timer);
    }
  }

  private startHeartbeat() {
    this.stopHeartbeat();
    this.heartbeatTimer = setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        try {
          this.ws.send(
            JSON.stringify({
              jsonrpc: "2.0",
              method: "rpc.ping",
              params: { timestamp: Date.now() },
            }),
          );
        } catch {
          // ignore
        }
      }
    }, 15000);
  }

  private stopHeartbeat() {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = undefined;
    }
  }
}
