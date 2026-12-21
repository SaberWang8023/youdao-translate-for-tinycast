import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Action,
  ActionPanel,
  clearSearchBar,
  Detail,
  Form,
  getSelectedText,
  Icon,
  launchCommand,
  LaunchType,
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

export interface SelectionLaunchContext {
  selectionText?: string;
  editOnly?: boolean;
}

function launchSelection(text: string, editOnly = false) {
  // Tinycast 用 fallbackText 回填搜索栏。Raycast 可通过启动上下文读取原文。
  const options = {
    name: "translate_selection",
    type: LaunchType.UserInitiated,
    fallbackText: text,
    context: { selectionText: text, editOnly },
  };
  return launchCommand(options);
}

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
  onSave: (text: string, settings: TranslationSettings) => Promise<boolean>;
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
              const relaunched = await onSave(values.text, { mode, pair: { from, to } });
              if (!relaunched) pop();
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
  editAction,
}: {
  result: Translation;
  text: string;
  speech: ReturnType<typeof useSpeech>;
  editAction?: React.ReactNode;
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
      {editAction}
    </ActionPanel>
  );
}

type ResultState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; result: Translation };

interface ResultInput {
  query: string;
  onChange: (text: string) => void;
  onEdit: () => void;
}

function Result({
  text,
  settings,
  onClose,
  input,
}: {
  text: string;
  settings: TranslationSettings;
  onClose?: () => void;
  input?: ResultInput;
}) {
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

  const search = input && {
    searchText: input.query,
    searchBarPlaceholder: "输入新文字替换原文",
    onSearchTextChange: input.onChange,
    filtering: false,
  };
  const editAction = input && (
    <Action
      title="编辑原文和语言"
      icon={Icon.Pencil}
      shortcut={{ modifiers: ["cmd"], key: "e" }}
      onAction={input.onEdit}
    />
  );

  function renderDetail(title: string, markdown: string, actions: React.ReactElement, rowTitle = title) {
    if (!input) return <Detail navigationTitle={title} markdown={markdown} actions={actions} />;
    return (
      <List {...search} navigationTitle={title} isShowingDetail>
        <List.Item title={rowTitle} detail={<List.Item.Detail markdown={markdown} />} actions={actions} />
      </List>
    );
  }

  if (state.status === "loading") {
    return input ? (
      <List {...search} navigationTitle="正在翻译" isLoading>
        <List.EmptyView title="正在翻译" />
      </List>
    ) : (
      <Detail navigationTitle="正在翻译" markdown="" isLoading />
    );
  }
  if (state.status === "error") {
    return renderDetail(
      "翻译失败",
      plainMarkdown(state.message),
      <ActionPanel>
        <Action title="重试" icon={Icon.ArrowClockwise} onAction={() => setAttempt((attempt) => attempt + 1)} />
        {editAction ?? <Action title="返回编辑" icon={Icon.Pencil} onAction={pop} />}
      </ActionPanel>
    );
  }

  const { result } = state;
  const direction = `${languageTitle(result.from)} → ${languageTitle(result.to)}`;
  const translation = result.lines.join("\n");
  if (result.isWord && (result.explanations.length > 0 || result.web.length > 0 || result.phonetic)) {
    return (
      <List {...search} navigationTitle={direction}>
        <List.Section title="译文">
          <List.Item
            title={result.lines.join(" / ")}
            subtitle={result.phonetic ? `[${result.phonetic}]` : undefined}
            icon={Icon.Text}
            actions={<ResultActions result={result} text={translation} speech={speech} editAction={editAction} />}
          />
        </List.Section>
        {result.explanations.length > 0 && (
          <List.Section title="词典释义">
            {result.explanations.map((line, index) => (
              <List.Item
                key={index}
                title={line}
                actions={<ResultActions result={result} text={line} speech={speech} editAction={editAction} />}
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
                actions={
                  <ResultActions result={result} text={lines.join("\n")} speech={speech} editAction={editAction} />
                }
              />
            ))}
          </List.Section>
        )}
      </List>
    );
  }

  return renderDetail(
    direction,
    plainMarkdown(translation),
    <ResultActions result={result} text={translation} speech={speech} editAction={editAction} />,
    "译文"
  );
}

export default function Main({
  fallbackText,
  launchContext,
  translateSelection = false,
}: {
  fallbackText?: string;
  launchContext?: SelectionLaunchContext;
  translateSelection?: boolean;
}) {
  const { push } = useNavigation();
  const initialText = fallbackText?.trim() ? fallbackText : launchContext?.selectionText;
  const [draft, setDraft] = useState(initialText);
  const [query, setQuery] = useState(singleLine(initialText ?? ""));
  const [inlineText, setInlineText] = useState<string>();
  const lastQuery = useRef(query);
  const currentDraft = useRef(draft);
  const openingResult = useRef(false);
  const pendingSelection = useRef(translateSelection && !launchContext?.editOnly);
  const [settings, setSettings] = useState<TranslationSettings>();

  const openResult = useCallback(
    (text: string, settings: TranslationSettings) => {
      if (translateSelection) {
        setInlineText(text);
        return;
      }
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
    [push, translateSelection]
  );

  useEffect(() => {
    let active = true;
    if (initialText === undefined) {
      getSelectedText().then(
        async (selection) => {
          if (!active || currentDraft.current !== undefined || !selection.trim()) return;
          if (pendingSelection.current) {
            try {
              await launchSelection(selection);
              return;
            } catch {
              if (!active || currentDraft.current !== undefined) return;
            }
          }
          currentDraft.current = selection;
          setDraft(selection);
          if (pendingSelection.current) {
            lastQuery.current = singleLine(selection);
            setQuery(lastQuery.current);
          }
        },
        () => undefined
      );
    }
    return () => {
      active = false;
    };
  }, [initialText]);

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
    if (lastQuery.current === next || (next === initialText && currentDraft.current === initialText)) return;
    pendingSelection.current = false;
    setInlineText(undefined);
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
    const persisted = await LocalStorage.setItem(
      "languagePair",
      `${selected.pair.from},${selected.pair.to},${selected.mode}`
    ).then(
      () => true,
      () => false
    );
    if (translateSelection && persisted) {
      try {
        await launchSelection(text, true);
        return true;
      } catch {
        // 重新打开失败时，当前命令保留编辑结果。
      }
    }
    setInlineText(undefined);
    await resetQuery();
    updateDraft(text);
    setSettings(selected);
    return false;
  }

  function editDraft() {
    if (!settings) return;
    pendingSelection.current = false;
    push(<DraftEditor text={currentDraft.current ?? ""} settings={settings} onSave={save} />);
  }

  if (inlineText && settings) {
    return <Result text={inlineText} settings={settings} input={{ query, onChange: changeQuery, onEdit: editDraft }} />;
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
              onAction={editDraft}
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
