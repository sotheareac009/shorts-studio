/**
 * A browser, driven frame by frame.
 *
 * Chrome is already on this machine and it is the best 2D renderer there is:
 * gradients, blur, rounded borders, glow, and a text engine that knows what to
 * do with Khmer. All that is missing is a way to ask it for one frame at a
 * time, which is what this does — it speaks the DevTools protocol over a
 * socket, nothing is installed, and no npm package is involved.
 *
 * The loop is deliberately lock-step: set the clock, take the picture, repeat.
 * Nothing in the page animates on its own, so a frame is the same pixels every
 * time it is asked for, and a render can be stopped and started without a
 * seam.
 */

import { spawn, type ChildProcess } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { existsSync } from "node:fs";

const CHROMES = [
  process.env.CHROME_BIN,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
].filter(Boolean) as string[];

export class ChromeError extends Error {}

/** The browser this machine can use for drawing. */
export function findChrome(): string {
  const found = CHROMES.find((c) => existsSync(c));
  if (!found) {
    throw new ChromeError(
      "Google Chrome was not found. Install it, or set CHROME_BIN to a Chromium build.",
    );
  }
  return found;
}

interface Pending {
  resolve: (value: Record<string, unknown>) => void;
  reject: (reason: Error) => void;
}

export class Shutter {
  private browser: ChildProcess | null = null;
  private socket: WebSocket | null = null;
  private profile = "";
  private session = "";
  private next = 1;
  private waiting = new Map<number, Pending>();
  private events = new Map<string, (() => void)[]>();

  /** Open a browser and point it at a page, sized exactly. */
  async open(fileUrl: string, width: number, height: number): Promise<void> {
    this.profile = await mkdtemp(path.join(tmpdir(), "motion-"));
    const bin = findChrome();
    const browser = spawn(bin, [
      "--headless=new",
      "--remote-debugging-port=0",
      `--user-data-dir=${this.profile}`,
      `--window-size=${width},${height}`,
      "--hide-scrollbars",
      "--force-color-profile=srgb",
      "--force-device-scale-factor=1",
      "--allow-file-access-from-files",
      "--disable-extensions",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-background-timer-throttling",
      "--disable-renderer-backgrounding",
      "about:blank",
    ]);
    this.browser = browser;

    // Chrome prints the socket it is listening on, and only then is it up.
    const endpoint = await new Promise<string>((resolve, reject) => {
      let said = "";
      const timer = setTimeout(() => reject(new ChromeError("Chrome did not start")), 25_000);
      browser.stderr?.on("data", (d) => {
        said += d;
        const m = /ws:\/\/[^\s]+/.exec(said);
        if (m) {
          clearTimeout(timer);
          resolve(m[0]);
        }
      });
      browser.on("error", (e) => reject(new ChromeError(e.message)));
      browser.on("exit", (code) =>
        reject(new ChromeError(`Chrome exited (${code}) before it was ready: ${said.slice(-300)}`)),
      );
    });

    this.socket = new WebSocket(endpoint);
    await new Promise<void>((resolve, reject) => {
      this.socket!.addEventListener("open", () => resolve(), { once: true });
      this.socket!.addEventListener("error", () => reject(new ChromeError("socket refused")), {
        once: true,
      });
    });
    this.socket.addEventListener("message", (e) => this.heard(String(e.data)));

    const { targetId } = (await this.send("Target.createTarget", { url: "about:blank" })) as {
      targetId: string;
    };
    const { sessionId } = (await this.send("Target.attachToTarget", {
      targetId,
      flatten: true,
    })) as { sessionId: string };
    this.session = sessionId;

    await this.send("Page.enable");
    await this.send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });

    const loaded = this.once("Page.loadEventFired");
    await this.send("Page.navigate", { url: fileUrl });
    await loaded;
    // Fonts load after the page does, and a frame grabbed before they arrive
    // is a frame in the wrong typeface.
    await this.eval("document.fonts.ready.then(() => true)", true);
    // Only now can type be measured, so only now can it be made to fit.
    await this.eval("window.fitAll && window.fitAll()");
  }

  private heard(raw: string) {
    const msg = JSON.parse(raw) as {
      id?: number;
      method?: string;
      result?: Record<string, unknown>;
      error?: { message: string };
    };
    if (msg.id !== undefined) {
      const pending = this.waiting.get(msg.id);
      if (!pending) return;
      this.waiting.delete(msg.id);
      if (msg.error) pending.reject(new ChromeError(msg.error.message));
      else pending.resolve(msg.result ?? {});
      return;
    }
    if (msg.method) {
      const list = this.events.get(msg.method);
      if (list) {
        this.events.delete(msg.method);
        for (const fn of list) fn();
      }
    }
  }

  private once(method: string): Promise<void> {
    return new Promise((resolve) => {
      const list = this.events.get(method) ?? [];
      list.push(resolve);
      this.events.set(method, list);
    });
  }

  private send(method: string, params: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
    if (!this.socket) throw new ChromeError("the browser is not open");
    const id = this.next++;
    const message: Record<string, unknown> = { id, method, params };
    if (this.session && !method.startsWith("Target.")) message.sessionId = this.session;
    this.socket.send(JSON.stringify(message));
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      setTimeout(() => {
        if (this.waiting.delete(id)) reject(new ChromeError(`${method} did not answer`));
      }, 60_000);
    });
  }

  /** Run something in the page. */
  async eval(expression: string, awaitPromise = false): Promise<void> {
    const result = (await this.send("Runtime.evaluate", {
      expression,
      awaitPromise,
      returnByValue: true,
    })) as { exceptionDetails?: { text: string; exception?: { description?: string } } };
    if (result.exceptionDetails) {
      throw new ChromeError(
        result.exceptionDetails.exception?.description ?? result.exceptionDetails.text,
      );
    }
  }

  /**
   * Run something in the page and keep what it returns.
   *
   * `eval` throws the answer away, which is right for setting a clock and
   * useless for asking a page how long it is.
   */
  async read(expression: string): Promise<string> {
    const result = (await this.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
    })) as {
      result?: { value?: unknown };
      exceptionDetails?: { text: string; exception?: { description?: string } };
    };
    if (result.exceptionDetails) {
      throw new ChromeError(
        result.exceptionDetails.exception?.description ?? result.exceptionDetails.text,
      );
    }
    return String(result.result?.value ?? "");
  }

  /**
   * One frame.
   *
   * The format is the whole speed of a render. Chrome's PNG encoder spends
   * 378 milliseconds on a 1080×1920 frame — two and a half frames a second,
   * which is nine minutes for a ninety-second film and nearly all of it
   * zlib. The same frame as JPEG is a fraction of that, and the frames are
   * on their way into an H.264 encoder that will quantise them again anyway.
   */
  async shoot(format: "png" | "jpeg" = "jpeg", quality = 96): Promise<Buffer> {
    const { data } = (await this.send("Page.captureScreenshot", {
      format,
      ...(format === "jpeg" ? { quality } : {}),
      captureBeyondViewport: false,
      fromSurface: true,
    })) as { data: string };
    return Buffer.from(data, "base64");
  }

  async close(): Promise<void> {
    try {
      this.socket?.close();
    } catch {
      /* already gone */
    }
    this.browser?.kill();
    this.browser = null;
    this.socket = null;
    if (this.profile) await rm(this.profile, { recursive: true, force: true }).catch(() => {});
  }
}
