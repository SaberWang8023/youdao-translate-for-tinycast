import React, { useEffect, useRef, useState } from "react";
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
import { LanguagePair, Translation, translateText } from "./translation";

const auto = { from: "auto", to: "auto" };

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
  pair,
  onSave,
}: {
  text: string;
  pair: LanguagePair;
  onSave: (text: string, pair: LanguagePair) => Promise<void>;
}) {
  const { pop } = useNavigation();
  return (
    <Form
      navigationTitle="编辑原文和语言"
      actions={
        <ActionPanel>
          <Action.SubmitForm
            title="保存"
            onSubmit={async (values: LanguagePair & { text: string }) => {
              await onSave(values.text, { from: values.from, to: values.to });
              pop();
            }}
          />
        </ActionPanel>
      }
    >
      <Form.TextArea id="text" title="原文" defaultValue={text} placeholder="输入或粘贴多行文字" />
      <Form.Dropdown id="from" title="原文语言" defaultValue={pair.from}>
        {languages.map(([id, title]) => (
          <Form.Dropdown.Item key={id} value={id} title={title} />
        ))}
      </Form.Dropdown>
      <Form.Dropdown id="to" title="目标语言" defaultValue={pair.to}>
        {languages.map(([id, title]) => (
          <Form.Dropdown.Item key={id} value={id} title={title} />
        ))}
      </Form.Dropdown>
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

function Result({ text, pair, onClose }: { text: string; pair: LanguagePair; onClose: () => void }) {
  const [state, setState] = useState<ResultState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const speech = useSpeech();
  const { pop } = useNavigation();

  useEffect(() => onClose, [onClose]);
  useEffect(() => {
    const controller = new AbortController();
    setState({ status: "loading" });
    translateText(text, pair, controller.signal).then(
      (result) => {
        if (!controller.signal.aborted) setState({ status: "ready", result });
      },
      (error: Error) => {
        if (!controller.signal.aborted) setState({ status: "error", message: error.message });
      }
    );
    return () => controller.abort();
  }, [text, pair, attempt]);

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

export default function Main({ fallbackText }: { fallbackText?: string }) {
  const { push } = useNavigation();
  const [draft, setDraft] = useState(fallbackText || undefined);
  const [query, setQuery] = useState(singleLine(fallbackText ?? ""));
  const lastQuery = useRef(query);
  const currentDraft = useRef(draft);
  const openingResult = useRef(false);
  const [pair, setPair] = useState<LanguagePair>(auto);

  useEffect(() => {
    let active = true;
    if (!fallbackText) {
      getSelectedText().then(
        (selection) => {
          if (!active || currentDraft.current !== undefined) return;
          currentDraft.current = selection;
          setDraft(selection);
        },
        () => undefined
      );
    }
    LocalStorage.getItem<string>("languagePair")
      .then((stored) => {
        if (!active || !stored) return;
        const [from, to] = stored.split(",");
        if (languages.some(([id]) => id === from) && languages.some(([id]) => id === to)) {
          setPair((current) => (current === auto ? { from, to } : current));
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [fallbackText]);

  function updateDraft(text: string) {
    currentDraft.current = text;
    setDraft(text);
  }

  function changeQuery(next: string) {
    // 深链接会把选区同步给搜索栏。忽略这一回显，保留原来的换行。
    if (lastQuery.current === next) return;
    lastQuery.current = next;
    setQuery(next);
    updateDraft(next);
  }

  async function resetQuery() {
    lastQuery.current = "";
    setQuery("");
    await clearSearchBar().catch(() => undefined);
  }

  async function save(text: string, selected: LanguagePair) {
    await resetQuery();
    updateDraft(text);
    setPair(selected);
    void LocalStorage.setItem("languagePair", `${selected.from},${selected.to}`).catch(() => undefined);
  }

  function translate() {
    const text = currentDraft.current?.trim();
    if (!text) {
      void showToast({ style: Toast.Style.Failure, title: "请输入或选中文字" }).catch(() => undefined);
      return;
    }
    if (openingResult.current) return;
    openingResult.current = true;
    push(
      <Result
        text={text}
        pair={pair}
        onClose={() => {
          openingResult.current = false;
        }}
      />
    );
  }

  const hasText = Boolean(draft?.trim());
  return (
    <List
      navigationTitle="有道翻译"
      searchBarPlaceholder={hasText ? "输入新文字替换原文" : "输入或粘贴要翻译的文字"}
      searchText={query}
      onSearchTextChange={changeQuery}
      filtering={false}
      isShowingDetail={hasText}
    >
      <List.Item
        id="translate"
        title={hasText ? "原文" : "输入要翻译的文字"}
        subtitle={hasText ? undefined : `${languageTitle(pair.from)} → ${languageTitle(pair.to)}`}
        icon={Icon.Text}
        detail={hasText ? <List.Item.Detail markdown={plainMarkdown(draft ?? "")} /> : undefined}
        actions={
          <ActionPanel>
            <Action title="翻译" icon={Icon.ArrowRight} onAction={translate} />
            <Action
              title="编辑原文和语言"
              icon={Icon.Pencil}
              shortcut={{ modifiers: ["cmd"], key: "e" }}
              onAction={() => push(<DraftEditor text={currentDraft.current ?? ""} pair={pair} onSave={save} />)}
            />
            {hasText && (
              <Action
                title="清空原文"
                icon={Icon.Trash}
                onAction={async () => {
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
