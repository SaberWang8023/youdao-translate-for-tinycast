import { showToast, Toast } from "@raycast/api";
import { ChildProcess, execFile, spawn } from "child_process";
import { useEffect, useRef, useState } from "react";
import { languageTitle } from "./languages";

interface Voice {
  name: string;
  locale: string;
}

const locales: Record<string, string[]> = {
  en: ["en-us", "en-gb"],
  es: ["es-es", "es-mx"],
  fr: ["fr-fr", "fr-ca"],
  pt: ["pt-br", "pt-pt"],
  "zh-chs": ["zh-cn", "zh"],
  "zh-cht": ["zh-tw", "zh-hk"],
  yue: ["yue-hk", "zh-hk", "yue"],
  jw: ["jv"],
};

const preferredNames: Record<string, string> = {
  "en-us": "Samantha",
  "en-gb": "Daniel",
  "zh-cn": "Tingting",
  "zh-tw": "Meijia",
  "zh-hk": "Sinji",
};

let voices: Promise<Voice[]> | undefined;

function availableVoices() {
  if (!voices) {
    voices = new Promise<Voice[]>((resolve, reject) => {
      execFile("/usr/bin/say", ["-v", "?"], { timeout: 5000 }, (error, stdout) => {
        if (error) {
          reject(error);
          return;
        }
        resolve(
          stdout.split("\n").flatMap((line) => {
            const match = line.match(/^(.+?)\s+([a-z]{2,3}(?:[_-][a-z\d]+)*)\s+#/i);
            return match ? [{ name: match[1].trim(), locale: match[2].replace(/_/g, "-").toLowerCase() }] : [];
          })
        );
      });
    }).catch((error) => {
      voices = undefined;
      throw error;
    });
  }
  return voices;
}

async function selectVoice(code: string) {
  const language = code.toLowerCase();
  if (!language || language === "auto") return undefined;
  const installed = await availableVoices();
  const preferred = locales[language] ?? [language];
  for (const locale of preferred) {
    const matching = installed.filter((voice) => voice.locale === locale);
    const name = preferredNames[locale];
    const exact =
      (name && matching.find((voice) => voice.name === name || voice.name.startsWith(name + " ("))) || matching[0];
    if (exact) return exact.name;
  }
  const generic = preferred.find((locale) => !locale.includes("-")) ?? language.split("-")[0];
  const match = language.startsWith("zh-")
    ? undefined
    : installed.find((voice) => voice.locale === generic || voice.locale.startsWith(generic + "-"));
  return match?.name;
}

export function useSpeech() {
  const active = useRef<{ child?: ChildProcess }>();
  const [isSpeaking, setIsSpeaking] = useState(false);

  useEffect(
    () => () => {
      const pending = active.current;
      active.current = undefined;
      pending?.child?.kill();
    },
    []
  );

  function stop() {
    const pending = active.current;
    active.current = undefined;
    pending?.child?.kill();
    setIsSpeaking(false);
  }

  async function speak(text: string, language: string) {
    stop();
    const playback: { child?: ChildProcess } = {};
    active.current = playback;
    setIsSpeaking(true);

    function finish(message?: string) {
      if (active.current !== playback) return;
      active.current = undefined;
      setIsSpeaking(false);
      if (message) void showToast({ style: Toast.Style.Failure, title: "朗读失败", message }).catch(() => undefined);
    }

    try {
      const voice = await selectVoice(language);
      if (active.current !== playback) return;
      if (!voice && language && language.toLowerCase() !== "auto") {
        finish(`macOS 尚未安装「${languageTitle(language)}」语音。`);
        return;
      }

      const args = voice ? ["-v", voice, "-f", "-"] : ["-f", "-"];
      const child = spawn("/usr/bin/say", args, { stdio: ["pipe", "ignore", "ignore"] });
      playback.child = child;
      child.once("error", () => finish("无法启动 macOS 朗读。"));
      child.once("close", (code) => finish(code === 0 ? undefined : "macOS 朗读未能完成。"));
      child.stdin?.once("error", () => finish("无法向 macOS 朗读传入文字。"));
      child.stdin?.end(text);
    } catch {
      finish("无法读取 macOS 语音列表。");
    }
  }

  return { speak, stop, isSpeaking };
}
