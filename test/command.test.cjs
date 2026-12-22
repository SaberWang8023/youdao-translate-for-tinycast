const { test, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const React = require("react");
const { act, create } = require("react-test-renderer");
const host = require("./host.cjs");
const Main = require("../.test-dist/youdao_translate.js").default;

let view;
beforeEach(host.reset);
afterEach(() => act(() => view?.unmount()));

async function open(props = {}) {
  await act(async () => {
    view = create(React.createElement(Main, props));
  });
}

function list() {
  return view.root.findByType(host.List).props;
}

function action(title, modifiers, key) {
  const props = view.root.findByProps({ title }).props;
  if (key) assert.deepEqual(props.shortcut, { modifiers, key });
  return act(async () => {
    await props.onAction();
  });
}

test("选区启动同时传递两种宿主参数，搜索回显不会覆盖多行原文", async (t) => {
  const text = "第一行\r\n第二行";
  t.mock.method(host, "getSelectedText", async () => text);
  await open();
  assert.deepEqual(host.launch, {
    name: "youdao_translate",
    type: "user",
    fallbackText: text,
    context: { selectionText: text, editOnly: false },
  });
  act(() => view.unmount());
  await open({ fallbackText: text });
  assert.equal(list().searchText, "第一行 第二行");
  act(() => list().onSearchTextChange(text));
  act(() => list().onSearchTextChange("第一行 第二行"));
  assert.equal(host.requests.length, 1);
  assert.equal(host.requests[0].get("q"), "第一行\n第二行");
  await action("编辑原文和语言", ["cmd"], "e");
  assert.equal(host.editor.props.text, text);
  act(() => list().onSearchTextChange("新原文"));
  assert.equal(host.requests.length, 1);
  await action("翻译");
  assert.equal(host.requests[1].get("q"), "新原文");
});

test("无选区时等待提交，旧语对可读，保存后下次沿用且不会自动提交", async () => {
  host.storage.set("languagePair", "en,fr");
  await open();
  assert.equal(host.requests.length, 0);
  await action("编辑原文和语言", ["cmd"], "e");
  assert.deepEqual(host.editor.props.settings, { mode: "custom", pair: { from: "en", to: "fr" } });
  const settings = { mode: "zh-en", pair: { from: "en", to: "ja" } };
  await act(async () => {
    await host.editor.props.onSave("你好", settings);
  });
  assert.equal(host.storage.get("languagePair"), "en,ja,zh-en");
  act(() => view.unmount());
  await open({ launchContext: host.launch.context });
  assert.equal(host.requests.length, 0);
  await action("翻译");
  assert.equal(host.requests[0].get("to"), "en");
});

test("读取选区迟到时保留已输入的文本，非法语对回退到自动识别", async (t) => {
  const selection = Promise.withResolvers();
  t.mock.method(host, "getSelectedText", () => selection.promise);
  host.storage.set("languagePair", "bad,ja,zh-en");
  await open();
  act(() => list().onSearchTextChange("typed"));
  await act(async () => selection.resolve("late"));
  assert.equal(host.launch, undefined);
  await action("翻译");
  const { q, from, to } = Object.fromEntries(host.requests[0]);
  assert.deepEqual([q, from, to], ["typed", "auto", "auto"]);
});

test("失败时可以编辑和重试，复制与朗读使用正确文本和识别语言", async () => {
  host.response = { errorCode: 108 };
  await open({ launchContext: { selectionText: "Hello" } });
  assert.equal(list().navigationTitle, "翻译失败");
  await action("编辑原文和语言", ["cmd"], "e");
  assert.equal(host.editor.props.text, "Hello");
  host.response = { errorCode: 0, translation: ["你好", "您好"], l: "en2zh-CHS" };
  await action("重试");
  assert.equal(host.requests.length, 2);
  assert.equal(view.root.findByType("Copy").props.content, "你好\n您好");
  await action("朗读译文", ["cmd"], "l");
  assert.deepEqual(host.speech, { file: "/usr/bin/say", args: ["-v", "Tingting", "-f", "-"], text: "你好\n您好" });
  await action("朗读原文", ["cmd", "shift"], "l");
  assert.equal(host.speech.args[1], "Samantha");
  assert.equal(host.speech.text, "Hello");
  await action("停止朗读", ["ctrl"], ".");
  assert.equal(host.speech, undefined);
});

test("重启命令失败时，编辑器保存的多行原文仍可在本页提交", async (t) => {
  t.mock.method(host, "launchCommand", async () => {
    throw new Error("无法启动");
  });
  await open({ fallbackText: "旧原文" });
  await action("编辑原文和语言", ["cmd"], "e");
  let editor;
  act(() => {
    editor = create(host.editor);
  });
  const dropdown = editor.root.findByProps({ id: "to" });
  act(() => dropdown.props.onChange("fr"));
  await act(async () => {
    await editor.root.findByType("SubmitForm").props.onSubmit({ text: "第一行\n第二行" });
  });
  act(() => editor.unmount());
  assert.equal(host.editor, undefined);
  assert.equal(host.requests.length, 1);
  await action("翻译");
  assert.equal(host.requests[1].get("q"), "第一行\n第二行");
  assert.equal(host.requests[1].get("to"), "fr");
});

test("选区重启失败时在本页翻译，等待期间的手动输入优先", async (t) => {
  t.mock.method(host, "getSelectedText", async () => "选区");
  const launch = t.mock.method(host, "launchCommand", async () => {
    throw new Error("无法启动");
  });
  await open();
  assert.equal(host.requests[0].get("q"), "选区");
  act(() => view.unmount());
  const pending = Promise.withResolvers();
  launch.mock.mockImplementation(() => pending.promise);
  await open();
  act(() => list().onSearchTextChange("已输入"));
  await act(async () => pending.reject(new Error("无法启动")));
  assert.equal(list().searchText, "已输入");
  assert.equal(host.requests.length, 1);
});
