import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Action,
  ActionPanel,
  clearSearchBar,
  Detail,
  Form,
  getSelectedText,
  Icon,
  List,
  LocalStorage,
  showToast,
  Toast,
  useNavigation,
} from "@raycast/api";
import { languages, languageTitle } from "./languages";
import { useSpeech } from "./speech";
import { Translation, TranslationSettings, translateText } from "./translation";

const defaultSettings: TranslationSettings = { mode: "custom", pair: { from: "auto", to: "auto" } };

function readSettings(stored: unknown): TranslationSettings {
  // 保留旧版本读取的前两列，回退后仍能使用已保存的语对。
  if (typeof stored !== "string") return defaultSettings;
  const [from, to, mode] = stored.split(",");
  if (languages.some(([id]) => id === from) && languages.some(([id]) => id === to)) {
    return { mode: mode === "zh-en" ? "zh-en" : "custom", pair: { from, to } };
  }
  return defaultSettings;
}

function singleLine(text: string) {
  return text
    .split(/[\n\r\v\f\u0085\u2028\u2029]+/)
    .filter(Boolean)
    .join(" ");
}

function plainMarkdown(text: string) {
  return text.replace(/[\\`*_{}[\]()#+.!<>|~-]/g, "\\$&").replace(/\r\n?|\n/g, "  \n");
}

function DraftEditor({
  text,
  settings,
  onSave,
}: {
  text: string;
  settings: TranslationSettings;
  onSave: (text: string, settings: TranslationSettings) => Promise<void>;
}) {
  const { pop } = useNavigation();
  const [mode, setMode] = useState(settings.mode);
  const [from, setFrom] = useState(settings.pair.from);
  const [to, setTo] = useState(settings.pair.to);
  return (
    <Form
      navigationTitle="编辑原文和语言"
      actions={
        <ActionPanel>
          <Action.SubmitForm
            title="保存"
            onSubmit={async (values: { text: string }) => {
              await onSave(values.text, { mode, pair: { from, to } });
              pop();
            }}
          />
        </ActionPanel>
      }
    >
      <Form.TextArea id="text" title="原文" defaultValue={text} placeholder="输入或粘贴多行文字" />
      <Form.Dropdown
        id="mode"
        title="翻译模式"
        value={mode}
        onChange={(value) => setMode(value === "zh-en" ? "zh-en" : "custom")}
      >
        <Form.Dropdown.Item value="custom" title="自定义语言" />
        <Form.Dropdown.Item value="zh-en" title="中英快捷互译" />
      </Form.Dropdown>
      {mode === "custom" && (
        <>
          <Form.Dropdown id="from" title="原文语言" value={from} onChange={setFrom}>
            {languages.map(([id, title]) => (
              <Form.Dropdown.Item key={id} value={id} title={title} />
            ))}
          </Form.Dropdown>
          <Form.Dropdown id="to" title="目标语言" value={to} onChange={setTo}>
            {languages.map(([id, title]) => (
              <Form.Dropdown.Item key={id} value={id} title={title} />
            ))}
          </Form.Dropdown>
        </>
      )}
    </Form>
  );
}

function ResultActions({
  result,
  text,
  speech,
}: {
  result: Translation;
  text: string;
  speech: ReturnType<typeof useSpeech>;
}) {
  return (
    <ActionPanel>
      <Action.CopyToClipboard title="复制译文" content={text} />
      <Action
        title="朗读译文"
        icon={Icon.SpeakerOn}
        shortcut={{ modifiers: ["cmd"], key: "l" }}
        onAction={() => speech.speak(text, result.to)}
      />
      <Action
        title="朗读原文"
        icon={Icon.SpeakerOn}
        shortcut={{ modifiers: ["cmd", "shift"], key: "l" }}
        onAction={() => speech.speak(result.source, result.from)}
      />
      {speech.isSpeaking && (
        <Action title="停止朗读" icon={Icon.Stop} shortcut={{ modifiers: ["ctrl"], key: "." }} onAction={speech.stop} />
      )}
      {result.url && <Action.OpenInBrowser title="打开有道词典" url={result.url} />}
    </ActionPanel>
  );
}

type ResultState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; result: Translation };

function Result({ text, settings, onClose }: { text: string; settings: TranslationSettings; onClose: () => void }) {
  const [state, setState] = useState<ResultState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const speech = useSpeech();
  const { pop } = useNavigation();

  useEffect(() => onClose, [onClose]);
  useEffect(() => {
    const controller = new AbortController();
    setState({ status: "loading" });
    translateText(text, settings, controller.signal).then(
      (result) => {
        if (!controller.signal.aborted) setState({ status: "ready", result });
      },
      (error: Error) => {
        if (!controller.signal.aborted) setState({ status: "error", message: error.message });
      }
    );
    return () => controller.abort();
  }, [text, settings, attempt]);

  if (state.status === "loading") return <Detail navigationTitle="正在翻译" markdown="" isLoading />;
  if (state.status === "error") {
    return (
      <Detail
        navigationTitle="翻译失败"
        markdown={plainMarkdown(state.message)}
        actions={
          <ActionPanel>
            <Action title="重试" icon={Icon.ArrowClockwise} onAction={() => setAttempt((attempt) => attempt + 1)} />
            <Action title="返回编辑" icon={Icon.Pencil} onAction={pop} />
          </ActionPanel>
        }
      />
    );
  }

  const { result } = state;
  const direction = `${languageTitle(result.from)} → ${languageTitle(result.to)}`;
  const translation = result.lines.join("\n");
  if (result.isWord && (result.explanations.length > 0 || result.web.length > 0 || result.phonetic)) {
    return (
      <List navigationTitle={direction}>
        <List.Section title="译文">
          <List.Item
            title={result.lines.join(" / ")}
            subtitle={result.phonetic ? `[${result.phonetic}]` : undefined}
            icon={Icon.Text}
            actions={<ResultActions result={result} text={translation} speech={speech} />}
          />
        </List.Section>
        {result.explanations.length > 0 && (
          <List.Section title="词典释义">
            {result.explanations.map((line, index) => (
              <List.Item
                key={index}
                title={line}
                actions={<ResultActions result={result} text={line} speech={speech} />}
              />
            ))}
          </List.Section>
        )}
        {result.web.length > 0 && (
          <List.Section title="网络释义">
            {result.web.map(({ key, lines }, index) => (
              <List.Item
                key={index}
                title={lines.join(" / ")}
                subtitle={key}
                actions={<ResultActions result={result} text={lines.join("\n")} speech={speech} />}
              />
            ))}
          </List.Section>
        )}
      </List>
    );
  }

  return (
    <Detail
      navigationTitle={direction}
      markdown={plainMarkdown(translation)}
      actions={<ResultActions result={result} text={translation} speech={speech} />}
    />
  );
}

export default function Main({
  fallbackText,
  translateSelection = false,
}: {
  fallbackText?: string;
  translateSelection?: boolean;
}) {
  const { push } = useNavigation();
  const [draft, setDraft] = useState(fallbackText?.trim() ? fallbackText : undefined);
  const [query, setQuery] = useState(singleLine(fallbackText ?? ""));
  const lastQuery = useRef(query);
  const currentDraft = useRef(draft);
  const openingResult = useRef(false);
  const pendingSelection = useRef(translateSelection);
  const [settings, setSettings] = useState<TranslationSettings>();

  const openResult = useCallback(
    (text: string, settings: TranslationSettings) => {
      if (openingResult.current) return;
      openingResult.current = true;
      push(
        <Result
          text={text}
          settings={settings}
          onClose={() => {
            openingResult.current = false;
          }}
        />
      );
    },
    [push]
  );

  useEffect(() => {
    let active = true;
    if (!fallbackText?.trim()) {
      getSelectedText().then(
        (selection) => {
          if (!active || currentDraft.current !== undefined) return;
          currentDraft.current = selection;
          setDraft(selection);
        },
        () => undefined
      );
    }
    return () => {
      active = false;
    };
  }, [fallbackText]);

  useEffect(() => {
    let active = true;
    LocalStorage.getItem<string>("languagePair")
      .catch(() => undefined)
      .then((stored) => {
        if (active) setSettings((current) => current ?? readSettings(stored));
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const text = currentDraft.current?.trim();
    if (!pendingSelection.current || !text || !settings) return;
    pendingSelection.current = false;
    openResult(text, settings);
  }, [draft, settings, openResult]);

  function updateDraft(text: string) {
    currentDraft.current = text;
    setDraft(text);
  }

  function changeQuery(next: string) {
    // 深链接会把选区同步给搜索栏。忽略这一回显，保留原来的换行。
    if (lastQuery.current === next || (next === fallbackText && currentDraft.current === fallbackText)) return;
    pendingSelection.current = false;
    lastQuery.current = next;
    setQuery(next);
    updateDraft(next);
  }

  async function resetQuery() {
    lastQuery.current = "";
    setQuery("");
    await clearSearchBar().catch(() => undefined);
  }

  async function save(text: string, selected: TranslationSettings) {
    await resetQuery();
    updateDraft(text);
    setSettings(selected);
    await LocalStorage.setItem("languagePair", `${selected.pair.from},${selected.pair.to},${selected.mode}`).catch(
      () => undefined
    );
  }

  function translate() {
    const text = currentDraft.current?.trim();
    if (!text) {
      void showToast({ style: Toast.Style.Failure, title: "请输入或选中文字" }).catch(() => undefined);
      return;
    }
    if (!settings) return;
    pendingSelection.current = false;
    openResult(text, settings);
  }

  const hasText = Boolean(draft?.trim());
  const { mode, pair } = settings ?? defaultSettings;
  const languageMode = mode === "zh-en" ? "中英快捷互译" : `${languageTitle(pair.from)} → ${languageTitle(pair.to)}`;
  return (
    <List
      navigationTitle="有道翻译"
      isLoading={!settings}
      searchBarPlaceholder={hasText ? "输入新文字替换原文" : "输入或粘贴要翻译的文字"}
      searchText={query}
      onSearchTextChange={changeQuery}
      filtering={false}
      isShowingDetail={hasText}
    >
      <List.Item
        id="translate"
        title={hasText ? "原文" : "输入要翻译的文字"}
        subtitle={languageMode}
        icon={Icon.Text}
        detail={hasText ? <List.Item.Detail markdown={plainMarkdown(draft ?? "")} /> : undefined}
        actions={
          <ActionPanel>
            <Action title="翻译" icon={Icon.ArrowRight} onAction={translate} />
            <Action
              title="编辑原文和语言"
              icon={Icon.Pencil}
              shortcut={{ modifiers: ["cmd"], key: "e" }}
              onAction={() => {
                if (!settings) return;
                pendingSelection.current = false;
                push(<DraftEditor text={currentDraft.current ?? ""} settings={settings} onSave={save} />);
              }}
            />
            {hasText && (
              <Action
                title="清空原文"
                icon={Icon.Trash}
                onAction={async () => {
                  pendingSelection.current = false;
                  updateDraft("");
                  await resetQuery();
                }}
              />
            )}
          </ActionPanel>
        }
      />
    </List>
  );
}
