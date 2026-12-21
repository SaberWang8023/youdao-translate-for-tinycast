import { getPreferenceValues } from "@raycast/api";
import crypto from "crypto";
import fetch from "node-fetch";

export interface LanguagePair {
  from: string;
  to: string;
}

interface YoudaoResponse {
  errorCode?: string;
  l?: string;
  isWord?: boolean;
  translation?: string[];
  basic?: { phonetic?: string; explains?: string[] };
  web?: { key: string; value: string[] }[];
  webdict?: { url: string };
}

export interface Translation {
  source: string;
  from: string;
  to: string;
  lines: string[];
  isWord: boolean;
  phonetic?: string;
  explanations: string[];
  web: { key: string; lines: string[] }[];
  url?: string;
}

const timeoutMs = 15_000;

function strings(values: unknown): string[] {
  return Array.isArray(values)
    ? values.filter((value): value is string => typeof value === "string" && value.trim() !== "")
    : [];
}

export async function translateText(text: string, pair: LanguagePair, signal: AbortSignal): Promise<Translation> {
  const { app_key, app_secret, handle_annotation } = getPreferenceValues<{
    app_key: string;
    app_secret: string;
    handle_annotation?: boolean;
  }>();
  const normalized = text.replace(/\r\n?/g, "\n");
  const source = (handle_annotation ? normalized.replace(/\/\/\/|\/\/!|\/\*|\*\/|\/\//g, "") : normalized).trim();
  if (!source) throw new Error("请输入要翻译的文字。");
  const salt = String(Date.now());
  const sign = crypto
    .createHash("md5")
    .update(app_key + source + salt + app_secret)
    .digest("hex")
    .toUpperCase();
  const url = new URL("https://openapi.youdao.com/api");
  url.search = new URLSearchParams({
    q: source,
    appKey: app_key,
    from: pair.from,
    to: pair.to,
    salt,
    sign,
  }).toString();

  const request = new AbortController();
  const cancel = () => request.abort();
  signal.addEventListener("abort", cancel, { once: true });
  if (signal.aborted) cancel();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    cancel();
  }, timeoutMs);

  let data: YoudaoResponse | null;
  try {
    const response = await fetch(url.toString(), { signal: request.signal });
    if (!response.ok) throw new Error();
    data = (await response.json()) as YoudaoResponse | null;
  } catch {
    throw new Error(timedOut ? "请求超时，请重试。" : "无法读取有道翻译响应，请检查网络后重试。");
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", cancel);
  }

  const code = data?.errorCode;
  if (!data || code !== "0") {
    throw new Error(
      typeof code === "string" && /^\d+$/.test(code) ? `有道翻译返回错误代码 ${code}。` : "有道翻译返回了无效响应。"
    );
  }

  const lines = strings(data.translation);
  if (lines.length === 0) throw new Error("有道翻译没有返回译文。");

  const [from, to] = typeof data.l === "string" ? data.l.split("2") : [];
  return {
    source,
    from: from || pair.from,
    to: to || pair.to,
    lines,
    isWord: data.isWord === true,
    phonetic: typeof data.basic?.phonetic === "string" ? data.basic.phonetic : undefined,
    explanations: strings(data.basic?.explains),
    web: Array.isArray(data.web)
      ? data.web.flatMap((entry) => {
          const lines = strings(entry?.value);
          return typeof entry?.key === "string" && lines.length > 0 ? [{ key: entry.key, lines }] : [];
        })
      : [],
    url: typeof data.webdict?.url === "string" && /^https?:\/\//i.test(data.webdict.url) ? data.webdict.url : undefined,
  };
}
