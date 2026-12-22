const { beforeEach, test } = require("node:test");
const assert = require("node:assert/strict");
const host = require("./host.cjs");
const { translateText } = require("../.test-dist/translation.js");
const { languages } = require("../.test-dist/languages.js");
const manifest = require("../package.json");

beforeEach(host.reset);

async function send(text, mode = "custom") {
  const result = await translateText(text, { mode, pair: { from: "fr", to: "ja" } }, new AbortController().signal);
  const { q, from, to } = Object.fromEntries(host.requests.at(-1));
  return { source: result.source, q, from, to };
}

test("清单只公开一个翻译入口，凭证必填，拆词默认开启", () => {
  assert.deepEqual(
    manifest.commands.map((command) => command.name),
    ["youdao_translate"]
  );
  const prefs = Object.fromEntries(manifest.preferences.map((pref) => [pref.name, pref]));
  assert.ok(prefs.app_key.required && prefs.app_secret.required);
  assert.equal(prefs.app_secret.type, "password");
  assert.equal(prefs.split_camel_case.default, true);
  assert.equal(prefs.handle_annotation.type, "checkbox");
  assert.notEqual(prefs.handle_annotation.default, true);
  const codes = new Set(languages.map(([code]) => code));
  assert.equal(codes.size, languages.length);
  assert.ok(codes.delete("auto"));
  assert.ok(codes.size >= 111);
});

test("只拆单个标识符，保留缩写、原文和自定义语对", async () => {
  assert.deepEqual(await send("URLSession"), { source: "URLSession", q: "URL session", from: "fr", to: "ja" });
  assert.equal((await send("getSelectedText")).q, "get selected text");
  assert.equal((await send("use getSelectedText")).q, "use getSelectedText");
  host.preferences.split_camel_case = false;
  assert.equal((await send("getSelectedText")).q, "getSelectedText");
});

test("先清理注释再拆词，清空后不请求服务", async () => {
  assert.equal((await send("// getSelectedText")).q, "// getSelectedText");
  host.preferences.handle_annotation = true;
  assert.equal((await send("// getSelectedText")).q, "get selected text");
  assert.equal((await send("/* 你好 */")).source, "你好");
  await assert.rejects(send("// "), /请输入/);
  assert.equal(host.requests.length, 3);
});

test("快捷互译区分汉字、英文、假名和韩文", async () => {
  for (const [text, from, to] of [
    ["翻译 API", "zh-CHS", "en"],
    ["Hello", "auto", "zh-CHS"],
    ["日本語です", "auto", "zh-CHS"],
    ["한국 漢字", "auto", "zh-CHS"],
  ]) {
    const request = await send(text, "zh-en");
    assert.deepEqual([request.from, request.to], [from, to]);
  }
});

test("错误码兼容数字和字符串，拒绝无效响应和空译文", async () => {
  for (const [response, pattern] of [
    [{ errorCode: 108 }, /应用 ID.*108/],
    [{ errorCode: "411" }, /频繁.*411/],
    [{ errorCode: "999" }, /失败.*999/],
    [null, /无效响应/],
    [{ errorCode: 0, translation: [" ", null] }, /没有返回译文/],
  ]) {
    host.response = response;
    await assert.rejects(send("test"), pattern);
  }
});

test("开启清理后，网址、行内标记和未配对的块标记保持原样", async () => {
  host.preferences.handle_annotation = true;
  for (const text of ["https://example.org/x//y", "x // y /* z */", "a//b", "/* start", "end */", "a\n * b"]) {
    const { source, q } = await send(text);
    assert.equal(source, text);
    assert.equal(q, text);
  }
});

test("只清理外围标记，保留正文、空行和不同注释之间的普通文本", async () => {
  host.preferences.handle_annotation = true;
  for (const [input, expected] of [
    ["  /// 开始\r\n\t//! 第二行\r// 结束", "开始\n第二行\n结束"],
    ["// https://a/b", "https://a/b"],
    ["/* abc // def */", "abc // def"],
    ["/* * item */", "* item"],
    ["/** hi */", "hi"],
    ["/**\r\n * one\r\n *\r\n * two\r\n */", "one\n\ntwo"],
    ["/* a */\n * 普通正文\n/* b */", "a\n * 普通正文\nb"],
    ["/**\n * // 示例\n * https://example.com\n */", "// 示例\nhttps://example.com"],
  ]) {
    const { source, q } = await send(input);
    assert.equal(source, expected);
    assert.equal(q, expected);
  }
  await assert.rejects(send("/**/"), /请输入/);
});

test("大量连续标记和长空白不会丢失正文", async () => {
  host.preferences.handle_annotation = true;
  const lines = Array(5000).fill("https://a/b//c");
  const result = await send(lines.map((line) => "// " + line).join("\n"));
  assert.ok(result.q === lines.join("\n"));
  for (const text of [
    "/* " + " ".repeat(60000) + "x",
    "/" + "*".repeat(60000) + "x",
    "/* 未闭合\n".repeat(5000).trim(),
  ]) {
    assert.ok((await send(text)).source === text);
  }
});
