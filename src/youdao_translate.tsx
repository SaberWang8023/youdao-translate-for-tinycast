import React, { useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Action,
  ActionPanel,
  clearSearchBar,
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
import { isLanguageCode, languages, languageTitle } from "./languages";
import { useSpeech } from "./speech";
import { Translation, TranslationSettings, translateText } from "./translation";

const defaultSettings: TranslationSettings = { mode: "custom", pair: { from: "auto", to: "auto" } };

async function reopenWithText(text: string, editOnly = false) {
  const options = {
    name: "youdao_translate",
    type: LaunchType.UserInitiated,
    fallbackText: text,
    context: { editOnly },
  };
  try {
    await launchCommand(options);
    return true;
  } catch {
    return false;
  }
}

function readSettings(stored: unknown): TranslationSettings {
  if (typeof stored !== "string") return defaultSettings;
  const [from, to, mode] = stored.split(",");
  if (isLanguageCode(from) && isLanguageCode(to)) {
    return { mode: mode === "zh-en" ? "zh-en" : "custom", pair: { from, to } };
  }
  return defaultSettings;
}

function singleLine(text: string) {
  if (!/[\n\r\v\f\u0085\u2028\u2029]/.test(text)) return text;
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
  const options = useMemo(
    () => mode === "custom" && languages.map(([id, title]) => <Form.Dropdown.Item key={id} value={id} title={title} />),
    [mode]
  );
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
          <Form.Dropdown
            id="from"
            title="原文语言"
            value={from}
            onChange={(code) => isLanguageCode(code) && setFrom(code)}
          >
            {options}
          </Form.Dropdown>
          <Form.Dropdown id="to" title="目标语言" value={to} onChange={(code) => isLanguageCode(code) && setTo(code)}>
            {options}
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
  editAction: React.ReactElement;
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
  | { status: "error"; message: string; retry: () => void }
  | { status: "ready"; result: Translation; translation: string; markdown?: string };

const loading: ResultState = { status: "loading" };

function readyState(result: Translation): ResultState {
  const translation = result.lines.join("\n");
  const showDictionary = result.isWord && (result.explanations.length > 0 || result.web.length > 0 || result.phonetic);
  return { status: "ready", result, translation, markdown: showDictionary ? undefined : plainMarkdown(translation) };
}

interface ResultInput {
  query: string;
  onChange: (text: string) => void;
  onEdit: () => void;
}

function Result({ state, input }: { state: ResultState; input: ResultInput }) {
  const speech = useSpeech();

  const search = {
    searchText: input.query,
    searchBarPlaceholder: "输入新文字替换原文",
    onSearchTextChange: input.onChange,
    filtering: false,
  };
  const editAction = (
    <Action
      title="编辑原文和语言"
      icon={Icon.Pencil}
      shortcut={{ modifiers: ["cmd"], key: "e" }}
      onAction={input.onEdit}
    />
  );

  function renderDetail(title: string, markdown: string, actions: React.ReactElement, rowTitle = title) {
    return (
      <List {...search} navigationTitle={title} isShowingDetail>
        <List.Item title={rowTitle} detail={<List.Item.Detail markdown={markdown} />} actions={actions} />
      </List>
    );
  }

  if (state.status === "loading") {
    return (
      <List {...search} navigationTitle="正在翻译" isLoading>
        <List.EmptyView title="正在翻译" />
      </List>
    );
  }
  if (state.status === "error") {
    return renderDetail(
      "翻译失败",
      plainMarkdown(state.message),
      <ActionPanel>
        <Action title="重试" icon={Icon.ArrowClockwise} onAction={state.retry} />
        {editAction}
      </ActionPanel>
    );
  }

  const { result, translation, markdown } = state;
  const direction = `${languageTitle(result.from)} → ${languageTitle(result.to)}`;
  if (markdown === undefined) {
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
    markdown,
    <ResultActions result={result} text={translation} speech={speech} editAction={editAction} />,
    "译文"
  );
}

interface CommandInput {
  draft?: string;
  query: string;
  submittedText?: string;
  settings?: TranslationSettings;
}

export default function Main({
  fallbackText,
  launchContext,
}: {
  fallbackText?: string;
  launchContext?: { editOnly?: boolean };
}) {
  const { push } = useNavigation();
  const editOnly = launchContext?.editOnly;
  const initialText = useMemo(
    () => (editOnly || fallbackText?.trim() ? fallbackText : undefined),
    [editOnly, fallbackText]
  );
  const [view, setView] = useState<CommandInput & { result?: ResultState }>(() => ({
    draft: initialText,
    query: singleLine(initialText ?? ""),
    submittedText: editOnly ? undefined : initialText?.trim(),
  }));
  const { draft, query, settings, result } = view;
  const latest = useRef<CommandInput>(view);
  const pendingSelection = useRef(!editOnly && initialText === undefined);
  const request = useRef<AbortController>();

  // 原文和语对都就绪后立即请求，加载界面与网络并行。
  function updateInput(next: CommandInput) {
    if (next.draft !== undefined) pendingSelection.current = false;
    latest.current = next;
    request.current?.abort();
    request.current = undefined;
    if (!next.submittedText || !next.settings) {
      setView(next);
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    const task = translateText(next.submittedText, next.settings, controller.signal);
    setView({ ...next, result: loading });
    task.then(
      (value) => {
        if (!controller.signal.aborted) setView({ ...next, result: readyState(value) });
      },
      (error: Error) => {
        if (controller.signal.aborted) return;
        const retry = () => {
          if (!controller.signal.aborted) updateInput(next);
        };
        setView({ ...next, result: { status: "error", message: error.message, retry } });
      }
    );
  }

  useLayoutEffect(() => {
    let active = true;
    if (initialText === undefined && pendingSelection.current) {
      getSelectedText().then(
        async (selection) => {
          if (!active || !pendingSelection.current) return;
          const text = selection.trim();
          if (!text) return;
          if (await reopenWithText(selection)) return;
          if (!active || !pendingSelection.current) return;
          updateInput({
            draft: selection,
            query: singleLine(selection),
            submittedText: text,
            settings: latest.current.settings,
          });
        },
        () => undefined
      );
    }
    return () => {
      active = false;
    };
  }, [initialText]);

  useLayoutEffect(() => {
    let active = true;
    LocalStorage.getItem<string>("languagePair")
      .catch(() => undefined)
      .then((stored) => {
        if (active && !latest.current.settings) updateInput({ ...latest.current, settings: readSettings(stored) });
      });
    return () => {
      active = false;
      request.current?.abort();
    };
  }, []);

  function changeQuery(next: string) {
    if (latest.current.query === next || (next === initialText && latest.current.draft === initialText)) return;
    updateInput({ draft: next, query: next, settings: latest.current.settings });
  }

  async function resetQuery(text: string, selected = latest.current.settings) {
    updateInput({ draft: text, query: "", settings: selected });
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
    if (persisted && (await reopenWithText(text, true))) return true;
    await resetQuery(text, selected);
    return false;
  }

  function editDraft() {
    if (!settings) return;
    pendingSelection.current = false;
    push(<DraftEditor text={latest.current.draft ?? ""} settings={settings} onSave={save} />);
  }

  function translate() {
    const text = latest.current.draft?.trim();
    if (!text) {
      void showToast({ style: Toast.Style.Failure, title: "请输入或选中文字" }).catch(() => undefined);
      return;
    }
    if (!settings || latest.current.submittedText) return;
    updateInput({ ...latest.current, submittedText: text });
  }

  const hasText = Boolean(draft?.trim());
  // 操作执行时从 latest 读取原文，连续输入不必重建整组菜单。
  const actions = useMemo(
    () => (
      <ActionPanel>
        <Action title="翻译" icon={Icon.ArrowRight} onAction={translate} />
        <Action
          title="编辑原文和语言"
          icon={Icon.Pencil}
          shortcut={{ modifiers: ["cmd"], key: "e" }}
          onAction={editDraft}
        />
        {hasText && <Action title="清空原文" icon={Icon.Trash} onAction={() => resetQuery("")} />}
      </ActionPanel>
    ),
    [hasText, settings, push]
  );

  if (result) {
    return <Result state={result} input={{ query, onChange: changeQuery, onEdit: editDraft }} />;
  }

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
        actions={actions}
      />
    </List>
  );
}
