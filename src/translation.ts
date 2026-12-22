import { getPreferenceValues } from "@raycast/api";
import crypto from "crypto";
import type { LanguageCode } from "./languages";

// Tinycast 提供的网络接口。
declare const fetch: (
  url: string,
  options: { signal: AbortSignal }
) => Promise<{ ok: boolean; json(): Promise<unknown> }>;

export interface LanguagePair {
  from: LanguageCode;
  to: LanguageCode;
}

export interface TranslationSettings {
  mode: "custom" | "zh-en";
  pair: LanguagePair;
}

interface YoudaoResponse {
  errorCode?: string | number;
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

const errorMessages: Record<string, string> = {
  "101": "翻译请求缺少必要参数",
  "102": "有道不支持当前语言组合，请更换语言",
  "103": "原文太长，请缩短文字或分段翻译",
  "108": "应用 ID 无效，请检查扩展设置",
  "110": "应用没有可用的翻译服务，请在有道智云控制台检查服务绑定",
  "111": "开发者账号无效，请检查有道智云账号",
  "112": "当前翻译服务不可用，请检查有道智云控制台",
  "113": "请先输入要翻译的文字",
  "202": "请求校验失败，请检查扩展设置中的应用 ID 和应用密钥",
  "401": "有道智云账号已欠费，请充值后重试",
  "411": "翻译请求过于频繁，请稍后重试",
  "412": "长文本请求过于频繁，请稍后重试",
};

function responseError(code: string) {
  if (!/^\d+$/.test(code)) return "有道翻译返回了无效响应。";
  return `${errorMessages[code] ?? "有道翻译失败"}（错误码 ${code}）。`;
}

function resolvePair(text: string, settings: TranslationSettings): LanguagePair {
  if (settings.mode === "custom") return settings.pair;

  const toChinese: LanguagePair = { from: "auto", to: "zh-CHS" };
  if (!/\p{Script=Han}/u.test(text) || /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(text)) {
    return toChinese;
  }
  const otherWords = text.replace(/\p{Script=Han}+/gu, " ").match(/\p{L}+/gu)?.length ?? 0;
  if (otherWords <= 1 || (text.match(/\p{Script=Han}/gu)?.length ?? 0) >= otherWords) {
    return { from: "zh-CHS", to: "en" };
  }
  return toChinese;
}

function splitCamelCase(text: string) {
  if (!/^[a-z][a-z\d]*$/i.test(text)) return text;

  const words = text
    .replace(/([A-Z]{2})([A-Z][a-z])/g, "$1 $2")
    .replace(/([a-z\d])([A-Z])/g, "$1 $2")
    .split(" ");
  if (words.length === 1) return text;
  return words.map((word) => (/^[A-Z\d]+$/.test(word) ? word : word.toLowerCase())).join(" ");
}

function stripComments(text: string) {
  if (!text.includes("/*")) {
    // 只按换行符分行，保留空行和行内的注释标记。
    return text.includes("//") ? text.replace(/(^|\n)[^\S\n]*\/\/[!/]?[ \t]?/g, "$1") : text;
  }
  const lines = text.split("\n");
  const output: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trimStart().startsWith("/*")) {
      output.push(line.replace(/^\s*\/\/[!/]?[ \t]?/, ""));
      continue;
    }

    const start = i;
    let end = line.indexOf("*/", line.indexOf("/*") + 2);
    while (end === -1 && i + 1 < lines.length) end = lines[++i].indexOf("*/");
    const block = lines.slice(start, i + 1).join("\n");
    if (end === -1 || lines[i].slice(end + 2).trim()) {
      output.push(block);
      continue;
    }

    const body = block.trim().slice(2, -2).replace(/^\*/, "");
    output.push(body.replace(/\n[ \t]*\*(?:[ \t]|(?=\n|$))/g, "\n").trim());
  }
  return output.join("\n");
}

function strings(values: unknown): string[] {
  return Array.isArray(values)
    ? values.filter((value): value is string => typeof value === "string" && value.trim() !== "")
    : [];
}

async function requestTranslation(url: string, signal: AbortSignal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error();
  return response.json() as Promise<YoudaoResponse | null>;
}

export async function translateText(
  text: string,
  settings: TranslationSettings,
  signal: AbortSignal
): Promise<Translation> {
  const { app_key, app_secret, handle_annotation, split_camel_case } = getPreferenceValues<{
    app_key: string;
    app_secret: string;
    handle_annotation?: boolean;
    split_camel_case?: boolean;
  }>();
  const normalized = text.replace(/\r\n?/g, "\n");
  const source = (handle_annotation ? stripComments(normalized) : normalized).trim();
  if (!source) throw new Error("请输入要翻译的文字。");
  const pair = resolvePair(source, settings);
  const query = split_camel_case === false ? source : splitCamelCase(source);
  const salt = String(Date.now());
  const sign = crypto
    .createHash("md5")
    .update(app_key + query + salt + app_secret)
    .digest("hex")
    .toUpperCase();
  const params = new URLSearchParams({
    q: query,
    appKey: app_key,
    from: pair.from,
    to: pair.to,
    salt,
    sign,
  });
  const url = `https://openapi.youdao.com/api?${params}`;

  const request = new AbortController();
  const cancel = () => request.abort();
  // Tinycast 可能等网络返回后才检查取消信号，界面仍须按时结束等待。
  const cancelled = new Promise<never>((_, reject) => {
    request.signal.addEventListener("abort", () => reject(new Error()), { once: true });
  });
  signal.addEventListener("abort", cancel, { once: true });
  if (signal.aborted) cancel();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    cancel();
  }, timeoutMs);

  let data: YoudaoResponse | null;
  try {
    data = await Promise.race([requestTranslation(url, request.signal), cancelled]);
  } catch {
    throw new Error(timedOut ? "请求超时，请重试。" : "无法读取有道翻译响应，请检查网络后重试。");
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", cancel);
  }

  const value = data?.errorCode;
  const code = typeof value === "string" || typeof value === "number" ? String(value) : "";
  if (!data || code !== "0") {
    throw new Error(responseError(code));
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
