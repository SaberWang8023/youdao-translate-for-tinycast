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

test("选区只通过 fallbackText 传递，搜索回显不会覆盖多行原文", async (t) => {
  const text = "第一行\r\n第二行";
  t.mock.method(host, "getSelectedText", async () => text);
  await open();
  assert.deepEqual(host.launch, {
    name: "youdao_translate",
    type: "user",
    fallbackText: text,
    context: { editOnly: false },
  });
  act(() => view.unmount());
  await open({ fallbackText: host.launch.fallbackText, launchContext: host.launch.context });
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
  assert.deepEqual(host.launch.context, { editOnly: true });
  await open({ fallbackText: host.launch.fallbackText, launchContext: host.launch.context });
  assert.equal(host.requests.length, 0);
  await action("翻译");
  assert.equal(host.requests[0].get("to"), "en");
});

test("保存空白原文后重新打开编辑页，不会再次读取选区或自动翻译", async (t) => {
  const selection = t.mock.method(host, "getSelectedText", async () => "旧选区");
  await open({ fallbackText: "  \n  ", launchContext: { editOnly: true } });
  assert.equal(selection.mock.callCount(), 0);
  assert.equal(host.requests.length, 0);
  await action("编辑原文和语言");
  assert.equal(host.editor.props.text, "  \n  ");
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
  await open({ fallbackText: "Hello" });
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

test("等待语对期间修改或清空选文，不会自动提交旧原文", async (t) => {
  const storage = t.mock.method(host.LocalStorage, "getItem");
  for (const next of ["新原文", ""]) {
    const pending = Promise.withResolvers();
    storage.mock.mockImplementation(() => pending.promise);
    await open({ fallbackText: "第一行\n第二行" });
    if (next) act(() => list().onSearchTextChange(next));
    else await action("清空原文");
    await act(async () => pending.resolve("fr,ja"));
    assert.equal(list().searchText, next);
    assert.equal(host.requests.length, 0);
    act(() => view.unmount());
  }
});

test("切换原文取消在途翻译，迟到的响应不能覆盖新译文", async (t) => {
  const pending = Promise.withResolvers();
  let signal;
  t.mock.method(
    globalThis,
    "fetch",
    async (url, options) => {
      signal = options.signal;
      return pending.promise;
    },
    { times: 1 }
  );
  await open({ fallbackText: "旧原文" });
  assert.equal(list().isLoading, true);
  act(() => list().onSearchTextChange("新原文"));
  assert.equal(signal.aborted, true);
  await action("翻译");
  await act(async () => pending.resolve({ ok: true, json: async () => ({ errorCode: 0, translation: ["旧译文"] }) }));
  assert.equal(view.root.findByType("Copy").props.content, "译文");
});

test("朗读和停止后保留转义后的预览和原始复制内容，重复提交重新获取译文", async () => {
  host.response.translation = ["*标题*", "<详情>"];
  await open({ fallbackText: "test" });
  const preview = () => view.root.findByType(host.List.Item).props.detail.props.markdown;
  const expected = "\\*标题\\*  \n\\<详情\\>";
  assert.equal(preview(), expected);
  await action("朗读译文");
  assert.equal(host.speech.text, "*标题*\n<详情>");
  assert.equal(preview(), expected);
  await action("停止朗读");
  assert.equal(preview(), expected);
  act(() => list().onSearchTextChange("test2"));
  act(() => list().onSearchTextChange("test"));
  host.response.translation = ["新结果"];
  await action("翻译");
  assert.equal(host.requests.length, 2);
  assert.equal(view.root.findByType("Copy").props.content, "新结果");
});

test("单词保留音标、词典和网络释义，逐项复制使用换行分隔", async () => {
  Object.assign(host.response, {
    isWord: true,
    translation: ["测试", "检验"],
    basic: { phonetic: "test", explains: ["测验"] },
    web: [{ key: "test case", value: ["测试用例", "测试案例"] }],
  });
  await open({ fallbackText: "test" });
  const items = view.root.findAllByType(host.List.Item);
  assert.deepEqual(
    items.map((item) => item.props.title),
    ["测试 / 检验", "测验", "测试用例 / 测试案例"]
  );
  assert.equal(items[0].props.subtitle, "[test]");
  assert.equal(items[2].props.subtitle, "test case");
  assert.deepEqual(
    view.root.findAllByType("Copy").map((item) => item.props.content),
    ["测试\n检验", "测验", "测试用例\n测试案例"]
  );
});

test("连续输入后立即编辑和提交，复用的菜单始终读取最新原文", async () => {
  await open({ fallbackText: "初始值", launchContext: { editOnly: true } });
  const edit = view.root.findByProps({ title: "编辑原文和语言" }).props.onAction;
  const submit = view.root.findByProps({ title: "翻译" }).props.onAction;
  await act(async () => {
    list().onSearchTextChange("第一版");
    list().onSearchTextChange("第二版");
    edit();
    submit();
  });
  assert.equal(host.editor.props.text, "第二版");
  assert.equal(host.requests.length, 1);
  assert.equal(host.requests[0].get("q"), "第二版");
});

test("同一批次连续提交或重试只发一次请求，旧重试操作不能恢复旧原文", async () => {
  await open({ fallbackText: "原文", launchContext: { editOnly: true } });
  const submit = view.root.findByProps({ title: "翻译" }).props.onAction;
  host.response = { errorCode: "411" };
  await act(async () => {
    submit();
    submit();
    assert.equal(host.requests.length, 1);
  });
  const retry = view.root.findByProps({ title: "重试" }).props.onAction;
  host.response = { errorCode: 0, translation: ["成功"] };
  await act(async () => {
    retry();
    retry();
  });
  assert.equal(view.root.findByType("Copy").props.content, "成功");
  act(() => list().onSearchTextChange("修改后"));
  act(() => retry());
  assert.equal(list().searchText, "修改后");
  assert.equal(host.requests.length, 2);
});

test("选区回退早于语对返回时只按已保存的语言提交一次，关闭时立即取消", async (t) => {
  const storage = Promise.withResolvers();
  const pending = Promise.withResolvers();
  t.mock.method(host.LocalStorage, "getItem", () => storage.promise);
  t.mock.method(host, "getSelectedText", async () => "选区");
  t.mock.method(host, "launchCommand", async () => {
    throw new Error("无法启动");
  });
  const fetch = t.mock.method(globalThis, "fetch", () => pending.promise);
  await open();
  assert.equal(fetch.mock.callCount(), 0);
  await act(async () => storage.resolve("fr,ja"));
  assert.equal(fetch.mock.callCount(), 1);
  const [url, options] = fetch.mock.calls[0].arguments;
  const params = new URL(url).searchParams;
  assert.deepEqual(
    ["q", "from", "to"].map((key) => params.get(key)),
    ["选区", "fr", "ja"]
  );
  assert.equal(list().isLoading, true);
  act(() => view.unmount());
  assert.equal(options.signal.aborted, true);
  pending.resolve({ ok: true, json: async () => host.response });
});
